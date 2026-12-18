// ==========================================================================
// VR MODAS - NÚCLEO ADMINISTRATIVO & CONTROLE DE ACESSO (RBAC)
// js/admin/core.js
// ==========================================================================

let usuarioAdminLogado = null;

const mapaTitulos = {
    'secao-dashboard': { titulo: '📊 Dashboard de Vendas', sub: 'Métricas gerais e faturamento da VR Modas' },
    'secao-balcao': { titulo: '🏪 Venda no Balcão', sub: 'Registre vendas da loja física com baixa automática no estoque' },
    'secao-relatorios': { titulo: '📅 Relatórios & Caixa', sub: 'Extrato diário, formas de pagamento e fechamento' },
    'secao-cadastro': { titulo: '➕ Cadastrar Nova Peça', sub: 'Adicione novidades e variações ao catálogo' },
    'secao-catalogo': { titulo: '📦 Catálogo & Estoque', sub: 'Gerencie peças ativas, preços e quantidades' },
    'secao-pedidos': { titulo: '🛍️ Gestão de Pedidos', sub: 'Acompanhe envios, pagamentos e notificações' },
    'secao-banners': { titulo: '🎨 Banners da Vitrine', sub: 'Personalize os destaques da página inicial' },
    'secao-config': { titulo: '⚙️ Configurações da Loja', sub: 'Dados de contato, cupons e regras' },
    'secao-equipe': { titulo: '👥 Gestão de Equipe', sub: 'Controle de acessos e permissões administrativas' }
};

// Qual módulo de permissão cada seção exige
const MODULO_POR_SECAO = {
    'secao-dashboard': 'dashboard',
    'secao-balcao': 'pedidos',
    'secao-relatorios': 'dashboard',
    'secao-cadastro': 'produtos',
    'secao-catalogo': 'produtos',
    'secao-pedidos': 'pedidos',
    'secao-banners': 'banners',
    'secao-config': 'configuracoes',
    'secao-equipe': 'equipe'
};

// O que carregar quando cada aba é aberta (carregamento sob demanda)
const CARREGADORES_SECAO = {
    'secao-dashboard': () => typeof atualizarDashboard === 'function' && atualizarDashboard(),
    'secao-balcao': () => typeof carregarTelaBalcao === 'function' && carregarTelaBalcao(),
    'secao-relatorios': () => typeof carregarRelatorioDataSelecionada === 'function' && carregarRelatorioDataSelecionada(),
    'secao-catalogo': () => typeof carregarEAtualizarTabelaProdutos === 'function' && carregarEAtualizarTabelaProdutos(),
    'secao-pedidos': () => typeof carregarEAtualizarTabelaPedidos === 'function' && carregarEAtualizarTabelaPedidos(),
    'secao-banners': () => typeof carregarEAtualizarListaBanners === 'function' && carregarEAtualizarListaBanners(),
    'secao-config': () => {
        if (typeof carregarConfiguracoesAdmin === 'function') carregarConfiguracoesAdmin();
        if (typeof carregarEAtualizarListaCupons === 'function') carregarEAtualizarListaCupons();
    },
    'secao-equipe': () => typeof carregarListaEquipe === 'function' && carregarListaEquipe()
};

function lerPermissoesUsuario(usuario) {
    let p = usuario && usuario.permissoes;
    if (typeof p === 'string') {
        try { p = JSON.parse(p); } catch { p = {}; }
    }
    return (p && typeof p === 'object' && !Array.isArray(p)) ? p : {};
}

// Usada por todos os módulos do painel
function adminTemPermissao(modulo) {
    if (!usuarioAdminLogado) return false;
    const role = String(usuarioAdminLogado.role || '').trim().toLowerCase();

    if (role === 'owner') return true;
    if (role !== 'admin') return false;
    if (modulo === 'equipe') return false;

    const p = lerPermissoesUsuario(usuarioAdminLogado);
    // Admin antigo sem nenhuma permissão definida = acesso total (mesma regra do servidor)
    if (Object.keys(p).length === 0) return true;
    if (modulo === 'configuracoes') return p.configuracoes === true || p.config === true;
    return p[modulo] === true;
}
window.adminTemPermissao = adminTemPermissao;

function verificarAutenticacaoAdmin() {
    usuarioAdminLogado = vrLerJson(sessionStorage, 'vr_usuario_ativo') ||
        vrLerJson(localStorage, 'vr_usuario_ativo') ||
        vrLerJson(localStorage, 'usuarioLogado');

    const role = String((usuarioAdminLogado && usuarioAdminLogado.role) || '').trim().toLowerCase();
    if (usuarioAdminLogado) usuarioAdminLogado.role = role;

    if (role !== 'admin' && role !== 'owner') {
        alert('⛔ Acesso Restrito: entre com uma conta administrativa para acessar o painel.');
        window.location.replace('login.html');
        return false;
    }

    aplicarPermissoesInterface();
    return true;
}

function aplicarPermissoesInterface() {
    document.querySelectorAll('.admin-nav .nav-btn').forEach(btn => {
        const modulo = MODULO_POR_SECAO[btn.getAttribute('data-alvo')];
        const temAcesso = modulo ? adminTemPermissao(modulo) : true;
        btn.style.setProperty('display', temAcesso ? 'inline-flex' : 'none', 'important');
    });
}

function primeiraSecaoPermitida() {
    const ordem = [
        'secao-dashboard', 'secao-balcao', 'secao-pedidos', 'secao-catalogo', 'secao-cadastro',
        'secao-relatorios', 'secao-banners', 'secao-config', 'secao-equipe'
    ];
    return ordem.find(id => adminTemPermissao(MODULO_POR_SECAO[id])) || null;
}

function alternarAbaAdmin(idAlvo) {
    if (!idAlvo) return;

    const modulo = MODULO_POR_SECAO[idAlvo];
    if (modulo && !adminTemPermissao(modulo)) {
        alert(modulo === 'equipe'
            ? '⛔ Acesso Restrito: apenas o proprietário da VR Modas pode gerenciar a equipe.'
            : '⛔ Você não tem permissão para acessar esta área do painel.');
        return;
    }

    document.querySelectorAll('.admin-nav .nav-btn').forEach(btn => {
        btn.classList.toggle('ativo', btn.getAttribute('data-alvo') === idAlvo);
    });

    document.querySelectorAll('.secao-admin, .secao-conteudo').forEach(sec => {
        const ativa = sec.id === idAlvo;
        sec.classList.toggle('ativa', ativa);
        sec.style.setProperty('display', ativa ? 'block' : 'none', 'important');
    });

    const tituloSecao = document.getElementById('titulo-secao-atual');
    const subtituloSecao = document.getElementById('subtitulo-secao-atual');
    if (mapaTitulos[idAlvo]) {
        if (tituloSecao) tituloSecao.innerText = mapaTitulos[idAlvo].titulo;
        if (subtituloSecao) subtituloSecao.innerText = mapaTitulos[idAlvo].sub;
    }

    // Carrega os dados só desta aba
    const carregar = CARREGADORES_SECAO[idAlvo];
    if (carregar) {
        try { carregar(); } catch (e) { console.error(`Erro ao carregar ${idAlvo}:`, e); }
    }

    if (window.innerWidth <= 768) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
}
window.alternarAbaAdmin = alternarAbaAdmin;

document.addEventListener('DOMContentLoaded', () => {
    if (!verificarAutenticacaoAdmin()) return;

    document.querySelectorAll('.admin-nav .nav-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            alternarAbaAdmin(btn.getAttribute('data-alvo'));
        });
    });

    const inicial = primeiraSecaoPermitida();
    if (inicial) {
        alternarAbaAdmin(inicial);
    } else {
        const conteudo = document.querySelector('.admin-conteudo');
        if (conteudo) {
            conteudo.innerHTML = `
                <div style="text-align:center; padding:60px 20px; color:#aaa;">
                    <div style="font-size:34px; margin-bottom:10px;">🔒</div>
                    <p style="color:#fff; font-weight:700;">Nenhuma área do painel está liberada para a sua conta.</p>
                    <p style="font-size:13px;">Peça ao proprietário da loja para ajustar suas permissões.</p>
                </div>
            `;
        }
    }

    // O botão "Desconectar" é tratado no admin.html (com confirmação)
});