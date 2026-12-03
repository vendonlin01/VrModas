// js/db.js - Cliente seguro (sem credenciais no navegador) + utilidades compartilhadas da loja
let instanciaSeguraSql = null;
let redirecionandoSessaoExpirada = false;
let sincronizacaoProdutosEmAndamento = null;

const CHAVES_SESSAO_VR = [
    'vr_auth_token', 'vr_token', 'vr_usuario_ativo', 'vr_cliente_dados',
    'vr_admin_logado', 'usuarioLogado', 'vr_modas_pedidos'
];
const VALIDADE_CACHE_PRODUTOS_MS = 60 * 1000; // 60 segundos
const TEMPO_LIMITE_REQUISICAO_MS = 20000;

/* =====================================================
   UTILIDADES COMPARTILHADAS (antes repetidas em 5 arquivos)
   ===================================================== */
function vrEscaparHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// Só aceita fotos de origem segura
function vrUrlImagemSegura(src) {
    const val = String(src || '').trim();
    if (!val) return 'img/produto1.jpg';
    if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/.test(val)) {
        return val.replace(/\s/g, '');
    }
    if (/^(https:\/\/|\/(?!\/)|\.\/|img\/)/i.test(val)) {
        return vrEscaparHtml(val);
    }
    return 'img/produto1.jpg';
}

// Só aceita links internos ou https (bloqueia "javascript:")
function vrLinkSeguro(url, padrao = 'produtos.html') {
    const val = String(url || '').trim();
    if (!val) return padrao;
    if (/^(https:\/\/|\/(?!\/)|\.\/|#[\w-]*$|[a-zA-Z0-9_-]+\.html([?#].*)?$)/i.test(val)) {
        return vrEscaparHtml(val);
    }
    return padrao;
}

function vrLerJson(armazenamento, chave, padrao = null) {
    try {
        const valor = JSON.parse(armazenamento.getItem(chave));
        return valor ?? padrao;
    } catch (e) {
        return padrao;
    }
}

function vrPrecoEfetivo(prod) {
    const normal = Number(prod && prod.preco) || 0;
    const promo = Number(prod && (prod.precoPromocional ?? prod.preco_promocional)) || 0;
    return (promo > 0 && promo < normal) ? promo : normal;
}

// Aviso rápido (toast) disponível em todas as páginas
if (typeof window.mostrarToast !== 'function') {
    window.mostrarToast = function (mensagem) {
        let caixa = document.getElementById('toast-container');
        if (!caixa) {
            caixa = document.createElement('div');
            caixa.id = 'toast-container';
            caixa.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:12000;display:flex;flex-direction:column;gap:8px;align-items:center;pointer-events:none;';
            document.body.appendChild(caixa);
        }
        const toast = document.createElement('div');
        toast.className = 'toast mostrar';
        toast.style.cssText = 'background:#141414;color:#fff;border:1px solid #d4af37;padding:10px 16px;border-radius:6px;font-size:13px;font-family:Montserrat,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.6);transition:opacity .35s ease;max-width:90vw;text-align:center;';
        toast.textContent = `✨ ${String(mensagem || '')}`;
        caixa.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 400);
        }, 3000);
    };
}

window.vrEscaparHtml = vrEscaparHtml;
window.vrUrlImagemSegura = vrUrlImagemSegura;
window.vrLinkSeguro = vrLinkSeguro;
window.vrLerJson = vrLerJson;
window.vrPrecoEfetivo = vrPrecoEfetivo;

/* =====================================================
   SESSÃO E TOKEN
   ===================================================== */
function obterTokenSessao() {
    try {
        const tokenDireto = sessionStorage.getItem('vr_auth_token') ||
            localStorage.getItem('vr_auth_token') ||
            sessionStorage.getItem('vr_token') ||
            localStorage.getItem('vr_token') || '';
        if (tokenDireto) return String(tokenDireto).trim();

        const usuarioRaw = sessionStorage.getItem('vr_usuario_ativo') ||
            localStorage.getItem('vr_usuario_ativo') ||
            localStorage.getItem('usuarioLogado') || '';
        if (usuarioRaw) {
            const parsed = JSON.parse(usuarioRaw);
            if (parsed && (parsed.token || parsed.jwt)) {
                return String(parsed.token || parsed.jwt).trim();
            }
        }
    } catch (e) {
        console.warn('Erro ao recuperar token da sessão:', e.message);
    }
    return '';
}

window.obterTokenSessao = obterTokenSessao;

function limparSessaoERedirecionarLogin() {
    if (redirecionandoSessaoExpirada) return;
    redirecionandoSessaoExpirada = true;

    CHAVES_SESSAO_VR.forEach(k => {
        sessionStorage.removeItem(k);
        localStorage.removeItem(k);
    });

    window.location.replace('login.html');
}

/* =====================================================
   CONEXÃO SEGURA COM O BANCO (via /api/db)
   ===================================================== */
async function getSql() {
    if (!instanciaSeguraSql) {
        instanciaSeguraSql = async function (strings, ...values) {
            let query = strings[0];
            for (let i = 0; i < values.length; i++) {
                query += `$${i + 1}${strings[i + 1]}`;
            }

            const headers = { 'Content-Type': 'application/json' };
            const token = obterTokenSessao();
            if (token) {
                headers['Authorization'] = `Bearer ${token}`;
            }

            const controle = new AbortController();
            const timer = setTimeout(() => controle.abort(), TEMPO_LIMITE_REQUISICAO_MS);

            let resposta;
            try {
                resposta = await fetch('/api/db', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ query, params: values }),
                    signal: controle.signal
                });
            } catch (erroRede) {
                throw new Error(erroRede.name === 'AbortError'
                    ? 'O servidor demorou para responder. Tente novamente.'
                    : 'Falha de conexão com o servidor.');
            } finally {
                clearTimeout(timer);
            }

            if (!resposta.ok) {
                const errData = await resposta.json().catch(() => ({}));
                const mensagemErro = errData.error || errData.message || `Erro HTTP ${resposta.status}`;
                const detalhe = errData.detalhe ? ` -> ${errData.detalhe}` : '';

                if (
                    (resposta.status === 401 || resposta.status === 403) &&
                    /expirado|assinatura_invalida|sess[aã]o administrativa/i.test(`${mensagemErro} ${detalhe}`) &&
                    window.location.pathname.includes('admin')
                ) {
                    limparSessaoERedirecionarLogin();
                }

                throw new Error(`${mensagemErro}${detalhe}`);
            }

            const dados = await resposta.json();
            return dados.rows || [];
        };

        window.sql = instanciaSeguraSql;
    }
    return instanciaSeguraSql;
}

window.getSql = getSql;

/* =====================================================
   CONVERSÃO DE LISTAS DO BANCO
   ===================================================== */
function parseListaSeguraDb(raw, fallback) {
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (!trimmed) return fallback;
        try {
            if (trimmed.startsWith('[')) {
                const parsed = JSON.parse(trimmed);
                return Array.isArray(parsed) ? parsed : fallback;
            }
            return trimmed.split(',').map(s => s.trim()).filter(Boolean);
        } catch (e) {
            return trimmed.split(',').map(s => s.trim()).filter(Boolean);
        }
    }
    return fallback;
}

function limparArrayCoresDb(coresRaw) {
    const arr = parseListaSeguraDb(coresRaw, ['Padrão']);
    if (arr.length === 0) return ['Padrão'];

    return arr.map(c => {
        if (typeof c === 'object' && c !== null) {
            return String(c.nome || c.cor || 'Padrão').trim();
        }
        return String(c).trim();
    }).filter(Boolean);
}

function formatarProdutoDb(item) {
    const imagens = parseListaSeguraDb(item.imagens, [item.imagem || 'img/produto1.jpg']);
    const tamanhos = parseListaSeguraDb(item.tamanhos, ['P', 'M', 'G']);
    const estoqueNum = (item.estoque !== null && item.estoque !== undefined && !Number.isNaN(parseInt(item.estoque, 10)))
        ? parseInt(item.estoque, 10)
        : 10;

    return {
        id: item.id,
        nome: item.nome,
        preco: parseFloat(item.preco),
        precoPromocional: item.preco_promocional ? parseFloat(item.preco_promocional) : null,
        descricao: item.descricao || '',
        categoria: item.categoria || 'geral',
        destaque: Boolean(item.destaque),
        estoque: estoqueNum,
        imagem: item.imagem || imagens[0] || 'img/produto1.jpg',
        imagens,
        tamanhos,
        cores: limparArrayCoresDb(item.cores)
    };
}

window.formatarProdutoDb = formatarProdutoDb;

/* =====================================================
   SINCRONIZAÇÃO DO CATÁLOGO (com cache de 60 s)
   ===================================================== */
async function sincronizarProdutosNeon(forcar = false) {
    const ultimaSync = parseInt(localStorage.getItem('vr_modas_db_sync') || '0', 10);
    const temCache = Boolean(localStorage.getItem('vr_modas_db'));
    const ehAdmin = window.location.pathname.includes('admin');

    if (!forcar && !ehAdmin && temCache && (Date.now() - ultimaSync) < VALIDADE_CACHE_PRODUTOS_MS) {
        return; // Catálogo recente: não baixa tudo de novo
    }

    // Evita duas sincronizações ao mesmo tempo
    if (sincronizacaoProdutosEmAndamento) return sincronizacaoProdutosEmAndamento;

    sincronizacaoProdutosEmAndamento = (async () => {
        try {
            const sql = await getSql();
            const dadosNeon = await sql`SELECT * FROM produtos ORDER BY id DESC;`;

            if (Array.isArray(dadosNeon)) {
                const produtosFormatados = dadosNeon.map(formatarProdutoDb);

                try {
                    localStorage.setItem('vr_modas_db', JSON.stringify(produtosFormatados));
                    localStorage.setItem('vr_modas_db_sync', String(Date.now()));
                } catch (erroEspaco) {
                    console.warn('Catálogo grande demais para o cache do navegador:', erroEspaco.message);
                }

                if (typeof window.filtrarEOrdenarCatalogo === 'function') {
                    window.filtrarEOrdenarCatalogo();
                }
            }
        } catch (erro) {
            console.warn('⚠️ Operando com cache local:', erro.message);
        } finally {
            sincronizacaoProdutosEmAndamento = null;
        }
    })();

    return sincronizacaoProdutosEmAndamento;
}

window.sincronizarProdutosNeon = sincronizarProdutosNeon;

document.addEventListener('DOMContentLoaded', () => {
    // A tela de abertura (index.html) já faz o próprio pré-carregamento
    if (document.getElementById('splash-card')) return;
    sincronizarProdutosNeon();
});