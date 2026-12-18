// ==========================================================================
// VR MODAS - VENDA NO BALCÃO (loja física) com baixa de estoque por cor
// js/admin/balcao.js
// ==========================================================================

const CHAVE_CARRINHO_BALCAO = 'vr_balcao_carrinho';
const LIMITE_RESULTADOS_BALCAO = 20;

let produtosBalcao = [];
let carrinhoBalcao = [];
let formaPagamentoBalcao = null;
let produtoAbertoBalcao = null;
let finalizandoBalcao = false;
let telaBalcaoConfigurada = false;

// Funções de proteção compartilhadas (js/db.js)
const escaparBalcao = vrEscaparHtml;

const NOMES_FORMAS_BALCAO = {
    DINHEIRO: '💵 Dinheiro',
    PIX: '💠 Pix',
    CREDITO: '💳 Crédito',
    DEBITO: '💳 Débito'
};

function moedaBalcao(valor) {
    return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function normalizarTextoBalcao(txt) {
    return String(txt || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function precoEfetivoBalcao(p) {
    const normal = Number(p.preco) || 0;
    const promo = Number(p.preco_promocional) || 0;
    return (promo > 0 && promo < normal) ? promo : normal;
}

// ==========================================================================
// PRODUTOS (dados do banco + fotos do cache do catálogo)
// ==========================================================================
function lerCoresComQuantidade(raw) {
    const lista = parseListaSeguraDb(raw, []);
    const temQtd = lista.some(c => c && typeof c === 'object' && c.qtd !== undefined && c.qtd !== null);
    if (!temQtd) {
        return {
            controlaPorCor: false,
            cores: lista.map(c => ({ nome: String(typeof c === 'object' && c !== null ? (c.nome || c.cor || 'Padrão') : c), qtd: null }))
        };
    }
    return {
        controlaPorCor: true,
        cores: lista.map(c => (c && typeof c === 'object')
            ? { nome: String(c.nome || c.cor || 'Padrão'), qtd: Math.max(0, parseInt(c.qtd, 10) || 0) }
            : { nome: String(c), qtd: 0 })
    };
}

function fotoDoCacheBalcao(id) {
    const cache = vrLerJson(localStorage, 'vr_modas_db', []);
    const p = (Array.isArray(cache) ? cache : []).find(x => String(x.id) === String(id));
    if (!p) return 'img/produto1.jpg';
    const imagens = parseListaSeguraDb(p.imagens, []);
    return imagens[0] || p.imagem || 'img/produto1.jpg';
}

async function carregarProdutosBalcao() {
    try {
        const sql = await getSql();
        // Sem as fotos (pesadas): a foto vem do cache do catálogo
        const linhas = await sql`
            SELECT id, nome, preco, preco_promocional, estoque, cores, tamanhos, categoria
            FROM produtos
            ORDER BY nome ASC;
        `;

        produtosBalcao = (Array.isArray(linhas) ? linhas : []).map(p => {
            const coresInfo = lerCoresComQuantidade(p.cores);
            const tamanhos = parseListaSeguraDb(p.tamanhos, []).map(t => String(typeof t === 'object' && t !== null ? (t.tamanho || 'Único') : t));
            return {
                id: Number(p.id),
                nome: p.nome || 'Peça',
                preco: precoEfetivoBalcao(p),
                estoque: Math.max(0, parseInt(p.estoque, 10) || 0),
                controlaPorCor: coresInfo.controlaPorCor,
                cores: coresInfo.cores,
                tamanhos: tamanhos.length ? tamanhos : ['Único'],
                busca: normalizarTextoBalcao(`${p.nome} ${p.categoria || ''}`)
            };
        });

        // Ajusta o carrinho salvo ao estoque atual
        carrinhoBalcao = carrinhoBalcao.filter(item => produtosBalcao.some(p => p.id === item.idProduto));
        salvarCarrinhoBalcao();
        renderizarCarrinhoBalcao();
        renderizarResultadosBalcao();
    } catch (e) {
        console.error('Erro ao carregar produtos do balcão:', e);
        const caixa = document.getElementById('balcao-resultados');
        if (caixa) caixa.innerHTML = `<p style="color:#ff6b6b; font-size:12px; text-align:center; padding:14px 0; margin:0;">Falha ao carregar o catálogo: ${escaparBalcao(e.message)}</p>`;
    }
}

// Quanto ainda dá para pôr na venda (desconta o que já está no carrinho)
function disponivelBalcao(produto, nomeCor) {
    const noCarrinhoProduto = carrinhoBalcao
        .filter(i => i.idProduto === produto.id)
        .reduce((acc, i) => acc + i.quantidade, 0);
    const livreTotal = Math.max(0, produto.estoque - noCarrinhoProduto);

    if (!produto.controlaPorCor || !nomeCor) return livreTotal;

    const cor = produto.cores.find(c => normalizarTextoBalcao(c.nome) === normalizarTextoBalcao(nomeCor));
    if (!cor) return livreTotal;

    const noCarrinhoCor = carrinhoBalcao
        .filter(i => i.idProduto === produto.id && normalizarTextoBalcao(i.cor) === normalizarTextoBalcao(nomeCor))
        .reduce((acc, i) => acc + i.quantidade, 0);

    return Math.min(livreTotal, Math.max(0, cor.qtd - noCarrinhoCor));
}

// ==========================================================================
// BUSCA E ESCOLHA DA PEÇA
// ==========================================================================
function renderizarResultadosBalcao() {
    const caixa = document.getElementById('balcao-resultados');
    const inputBusca = document.getElementById('balcao-busca');
    if (!caixa) return;

    const termoBruto = (inputBusca ? inputBusca.value : '').trim();
    if (!termoBruto) {
        caixa.innerHTML = '<p style="color:#777; font-size:12px; text-align:center; padding:16px 0; margin:0;">Digite para buscar no catálogo.</p>';
        return;
    }

    let resultados;
    const codigo = termoBruto.match(/^#?(\d+)$/);
    if (codigo) {
        resultados = produtosBalcao.filter(p => String(p.id) === codigo[1]);
    } else {
        const termo = normalizarTextoBalcao(termoBruto);
        resultados = produtosBalcao.filter(p => p.busca.includes(termo));
    }
    resultados = resultados.slice(0, LIMITE_RESULTADOS_BALCAO);

    if (resultados.length === 0) {
        caixa.innerHTML = '<p style="color:#777; font-size:12px; text-align:center; padding:16px 0; margin:0;">Nenhuma peça encontrada.</p>';
        return;
    }

    caixa.innerHTML = resultados.map(p => {
        const livre = disponivelBalcao(p);
        const esgotado = livre <= 0;
        const aberto = produtoAbertoBalcao === p.id;

        return `
            <div style="background:#141414; border:1px solid ${aberto ? 'var(--dourado, #d4af37)' : '#2a2a2a'}; border-radius:8px; padding:10px; ${esgotado ? 'opacity:0.55;' : ''}">
                <div style="display:flex; gap:10px; align-items:center;">
                    <img src="${vrUrlImagemSegura(fotoDoCacheBalcao(p.id))}" alt="" loading="lazy" style="width:44px; height:52px; object-fit:cover; border-radius:5px; border:1px solid #333; flex-shrink:0;" onerror="this.onerror=null;this.src='img/produto1.jpg'">
                    <div style="flex:1; min-width:0;">
                        <div style="font-size:12.5px; font-weight:700; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escaparBalcao(p.nome)}</div>
                        <div style="font-size:11px; color:#888;">#${p.id} • <span style="color:var(--dourado, #d4af37); font-weight:700;">${moedaBalcao(p.preco)}</span></div>
                        <div style="font-size:10.5px; color:${esgotado ? '#ff6b6b' : '#4cd137'}; font-weight:700;">${esgotado ? 'Esgotado' : `${livre} un. disponível(is)`}</div>
                    </div>
                    <button type="button" class="btn-escolher-balcao" data-id="${p.id}" ${esgotado ? 'disabled' : ''} style="background:${aberto ? '#333' : 'var(--dourado, #d4af37)'}; color:${aberto ? '#fff' : '#000'}; border:none; padding:8px 10px; border-radius:6px; font-size:11px; font-weight:800; cursor:${esgotado ? 'not-allowed' : 'pointer'}; flex-shrink:0;">
                        ${aberto ? 'Fechar' : 'Escolher'}
                    </button>
                </div>
                ${aberto && !esgotado ? montarSeletorBalcao(p) : ''}
            </div>
        `;
    }).join('');
}

function montarSeletorBalcao(p) {
    const opcoesTamanho = p.tamanhos.map(t => `<option value="${escaparBalcao(t)}">${escaparBalcao(t)}</option>`).join('');

    let blocoCores;
    if (p.cores.length === 0) {
        blocoCores = '<input type="hidden" class="balcao-cor-escolhida" value="Padrão">';
    } else {
        blocoCores = `
            <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
                ${p.cores.map((c, idx) => {
                    const livre = disponivelBalcao(p, c.nome);
                    const semEstoque = p.controlaPorCor && livre <= 0;
                    const rotulo = p.controlaPorCor ? `${escaparBalcao(c.nome)} (${livre})` : escaparBalcao(c.nome);
                    return `
                        <label style="display:inline-flex; align-items:center; gap:5px; background:#0d0d0d; border:1px solid #333; padding:6px 9px; border-radius:16px; font-size:11.5px; color:${semEstoque ? '#555' : '#fff'}; cursor:${semEstoque ? 'not-allowed' : 'pointer'};">
                            <input type="radio" name="balcao-cor-${p.id}" class="balcao-cor-escolhida" value="${escaparBalcao(c.nome)}" ${semEstoque ? 'disabled' : ''} ${idx === 0 && !semEstoque ? 'checked' : ''} style="accent-color: var(--dourado, #d4af37);">
                            ${rotulo}
                        </label>
                    `;
                }).join('')}
            </div>
        `;
    }

    return `
        <div class="seletor-balcao" data-id="${p.id}" style="margin-top:10px; border-top:1px dashed #333; padding-top:10px;">
            <label style="font-size:11px; color:#aaa; display:block; margin-bottom:4px;">Tamanho</label>
            <select class="balcao-tamanho" style="width:100%; background:#0d0d0d; border:1px solid #333; color:#fff; padding:8px; border-radius:6px; font-size:16px; margin-bottom:8px;">${opcoesTamanho}</select>

            ${p.cores.length ? '<label style="font-size:11px; color:#aaa; display:block; margin-bottom:4px;">Cor</label>' : ''}
            ${blocoCores}

            <div style="display:flex; gap:8px; align-items:center;">
                <div style="display:flex; align-items:center; background:#0d0d0d; border:1px solid #333; border-radius:6px;">
                    <button type="button" class="balcao-qtd-menos" aria-label="Diminuir" style="background:none; border:none; color:#fff; font-size:16px; width:34px; height:38px; cursor:pointer;">−</button>
                    <input type="number" class="balcao-qtd" value="1" min="1" inputmode="numeric" aria-label="Quantidade" style="width:46px; text-align:center; background:transparent; border:none; color:#fff; font-size:16px;">
                    <button type="button" class="balcao-qtd-mais" aria-label="Aumentar" style="background:none; border:none; color:#fff; font-size:16px; width:34px; height:38px; cursor:pointer;">+</button>
                </div>
                <button type="button" class="btn-adicionar-balcao" data-id="${p.id}" style="flex:1; background:var(--dourado, #d4af37); color:#000; border:none; padding:11px; border-radius:6px; font-size:12px; font-weight:800; cursor:pointer;">+ Adicionar</button>
            </div>
        </div>
    `;
}

function adicionarAoCarrinhoBalcao(idProduto, seletor) {
    const produto = produtosBalcao.find(p => p.id === idProduto);
    if (!produto || !seletor) return;

    const tamanho = seletor.querySelector('.balcao-tamanho')?.value || 'Único';
    const corEl = seletor.querySelector('.balcao-cor-escolhida:checked') || seletor.querySelector('input[type="hidden"].balcao-cor-escolhida');
    const cor = corEl ? corEl.value : 'Padrão';

    if (produto.cores.length > 0 && !corEl) {
        alert('Escolha uma cor disponível.');
        return;
    }

    const qtd = Math.max(1, parseInt(seletor.querySelector('.balcao-qtd')?.value, 10) || 1);
    const livre = disponivelBalcao(produto, cor);

    if (qtd > livre) {
        alert(livre > 0
            ? `Só há ${livre} un. disponível(is) de "${produto.nome}"${produto.controlaPorCor ? ` na cor ${cor}` : ''}.`
            : `"${produto.nome}"${produto.controlaPorCor ? ` na cor ${cor}` : ''} está esgotado.`);
        return;
    }

    const existente = carrinhoBalcao.find(i =>
        i.idProduto === idProduto &&
        normalizarTextoBalcao(i.cor) === normalizarTextoBalcao(cor) &&
        i.tamanho === tamanho
    );

    if (existente) {
        existente.quantidade += qtd;
    } else {
        carrinhoBalcao.push({
            chave: `${idProduto}|${normalizarTextoBalcao(cor)}|${tamanho}`,
            idProduto,
            nome: produto.nome,
            preco: produto.preco,
            cor,
            tamanho,
            quantidade: qtd
        });
    }

    produtoAbertoBalcao = null;
    salvarCarrinhoBalcao();
    renderizarCarrinhoBalcao();
    renderizarResultadosBalcao();
    if (typeof window.mostrarToast === 'function') window.mostrarToast(`${qtd}x ${produto.nome} adicionado(s).`);
}

// ==========================================================================
// CARRINHO, TOTAIS E TROCO
// ==========================================================================
function salvarCarrinhoBalcao() {
    try {
        sessionStorage.setItem(CHAVE_CARRINHO_BALCAO, JSON.stringify(carrinhoBalcao));
    } catch (e) { /* sem espaço: segue sem salvar */ }
}

function calcularTotaisBalcao() {
    const subtotal = carrinhoBalcao.reduce((acc, i) => acc + i.preco * i.quantidade, 0);
    const descontoDigitado = parseFloat(document.getElementById('balcao-desconto')?.value) || 0;
    const desconto = Math.min(Math.max(0, descontoDigitado), subtotal);
    return { subtotal, desconto, total: Math.max(0, subtotal - desconto) };
}

function atualizarTotaisBalcao() {
    const { subtotal, total } = calcularTotaisBalcao();
    const definir = (id, valor) => { const el = document.getElementById(id); if (el) el.innerText = valor; };
    definir('balcao-subtotal', moedaBalcao(subtotal));
    definir('balcao-total', moedaBalcao(total));

    const trocoWrap = document.getElementById('balcao-troco-wrap');
    if (trocoWrap) trocoWrap.style.display = formaPagamentoBalcao === 'DINHEIRO' ? 'block' : 'none';

    const recebido = parseFloat(document.getElementById('balcao-recebido')?.value) || 0;
    const trocoEl = document.getElementById('balcao-troco');
    if (trocoEl) {
        if (recebido > 0 && recebido < total) {
            trocoEl.innerText = `Faltam ${moedaBalcao(total - recebido)}`;
            trocoEl.style.color = '#ff6b6b';
        } else {
            trocoEl.innerText = moedaBalcao(Math.max(0, recebido - total));
            trocoEl.style.color = '#4cd137';
        }
    }
}

function renderizarCarrinhoBalcao() {
    const caixa = document.getElementById('balcao-itens');
    if (!caixa) return;

    if (carrinhoBalcao.length === 0) {
        caixa.innerHTML = '<p style="color:#777; font-size:12px; text-align:center; padding:12px 0; margin:0;">Nenhuma peça adicionada.</p>';
        atualizarTotaisBalcao();
        return;
    }

    caixa.innerHTML = carrinhoBalcao.map((i, idx) => `
        <div style="display:flex; align-items:center; gap:8px; background:#141414; border:1px solid #2a2a2a; border-radius:6px; padding:8px 10px;">
            <div style="flex:1; min-width:0;">
                <div style="font-size:12px; font-weight:700; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escaparBalcao(i.nome)}</div>
                <div style="font-size:10.5px; color:#888;">${escaparBalcao(i.cor)} • Tam ${escaparBalcao(i.tamanho)} • ${moedaBalcao(i.preco)}</div>
            </div>
            <div style="display:flex; align-items:center; background:#0d0d0d; border:1px solid #333; border-radius:5px;">
                <button type="button" class="balcao-item-menos" data-idx="${idx}" aria-label="Diminuir" style="background:none; border:none; color:#fff; width:28px; height:30px; cursor:pointer;">−</button>
                <span style="min-width:20px; text-align:center; font-size:12px; font-weight:700;">${i.quantidade}</span>
                <button type="button" class="balcao-item-mais" data-idx="${idx}" aria-label="Aumentar" style="background:none; border:none; color:#fff; width:28px; height:30px; cursor:pointer;">+</button>
            </div>
            <strong style="font-size:12px; color:var(--dourado, #d4af37); min-width:70px; text-align:right;">${moedaBalcao(i.preco * i.quantidade)}</strong>
            <button type="button" class="balcao-item-remover" data-idx="${idx}" aria-label="Remover" style="background:none; border:none; color:#ff4444; font-size:14px; cursor:pointer;">✕</button>
        </div>
    `).join('');

    atualizarTotaisBalcao();
}

function alterarQuantidadeItemBalcao(idx, delta) {
    const item = carrinhoBalcao[idx];
    if (!item) return;

    if (delta > 0) {
        const produto = produtosBalcao.find(p => p.id === item.idProduto);
        if (produto && disponivelBalcao(produto, item.cor) <= 0) {
            alert('Não há mais unidades disponíveis desta peça/cor.');
            return;
        }
        item.quantidade += 1;
    } else {
        item.quantidade -= 1;
        if (item.quantidade <= 0) carrinhoBalcao.splice(idx, 1);
    }

    salvarCarrinhoBalcao();
    renderizarCarrinhoBalcao();
    renderizarResultadosBalcao();
}

function selecionarFormaBalcao(forma) {
    formaPagamentoBalcao = forma;
    document.querySelectorAll('.btn-forma-balcao').forEach(btn => {
        const ativo = btn.getAttribute('data-forma') === forma;
        btn.style.background = ativo ? 'var(--dourado, #d4af37)' : '#1a1a1a';
        btn.style.color = ativo ? '#000' : '#fff';
        btn.style.borderColor = ativo ? 'var(--dourado, #d4af37)' : '#333';
        btn.setAttribute('aria-pressed', ativo ? 'true' : 'false');
    });
    atualizarTotaisBalcao();
}

function limparVendaBalcao(perguntar = true) {
    if (perguntar && carrinhoBalcao.length > 0 && !confirm('Limpar todos os itens desta venda?')) return;

    carrinhoBalcao = [];
    produtoAbertoBalcao = null;
    salvarCarrinhoBalcao();

    ['balcao-desconto', 'balcao-recebido', 'balcao-cliente-nome', 'balcao-cliente-whats', 'balcao-cliente-email'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    selecionarFormaBalcao(null);
    renderizarCarrinhoBalcao();
    renderizarResultadosBalcao();
}

// ==========================================================================
// FINALIZAR VENDA
// ==========================================================================
async function finalizarVendaBalcao() {
    if (finalizandoBalcao) return;

    if (carrinhoBalcao.length === 0) {
        alert('Adicione pelo menos uma peça à venda.');
        return;
    }
    if (!formaPagamentoBalcao) {
        alert('Escolha a forma de pagamento.');
        return;
    }

    const { total } = calcularTotaisBalcao();
    if (formaPagamentoBalcao === 'DINHEIRO') {
        const recebido = parseFloat(document.getElementById('balcao-recebido')?.value) || 0;
        if (recebido > 0 && recebido < total) {
            alert(`O valor recebido é menor que o total. Faltam ${moedaBalcao(total - recebido)}.`);
            return;
        }
    }

    const nomeForma = NOMES_FORMAS_BALCAO[formaPagamentoBalcao].replace(/^\S+\s/, '');
    if (!confirm(`Confirmar venda de ${moedaBalcao(total)} em ${nomeForma}?`)) return;

    finalizandoBalcao = true;
    // Cópia das peças para o recibo (o carrinho é limpo depois da venda)
    const itensDaVenda = carrinhoBalcao.map(i => ({
        nome: i.nome,
        cor: i.cor,
        tamanho: i.tamanho,
        quantidade: i.quantidade,
        preco: i.preco
    }));
    const btn = document.getElementById('btn-finalizar-balcao');
    if (btn) {
        btn.disabled = true;
        btn.innerText = 'Registrando venda...';
    }

    try {
        const token = typeof obterTokenSessao === 'function' ? obterTokenSessao() : '';
        const resposta = await fetch('/api/estoque', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {})
            },
            body: JSON.stringify({
                acao: 'venda_balcao',
                itens: carrinhoBalcao.map(i => ({
                    idProduto: i.idProduto,
                    quantidade: i.quantidade,
                    cor: i.cor,
                    tamanho: i.tamanho
                })),
                formaPagamento: formaPagamentoBalcao,
                desconto: calcularTotaisBalcao().desconto,
                clienteNome: document.getElementById('balcao-cliente-nome')?.value.trim() || '',
                clienteWhats: document.getElementById('balcao-cliente-whats')?.value.trim() || '',
                clienteEmail: document.getElementById('balcao-cliente-email')?.value.trim() || ''
            })
        });

        const dados = await resposta.json().catch(() => ({}));

        if (!resposta.ok || !dados.sucesso) {
            alert(dados.erro || 'Não foi possível registrar a venda.');
            if (resposta.status === 409) await carregarProdutosBalcao(); // estoque mudou
            return;
        }

        const recebido = parseFloat(document.getElementById('balcao-recebido')?.value) || 0;
        const itensServidor = Array.isArray(dados.itens) ? dados.itens : [];
        const vendaParaRecibo = {
            ...dados,
            itens: itensServidor.length && itensServidor.every(i => i && i.nome) ? itensServidor : itensDaVenda,
            clienteNome: document.getElementById('balcao-cliente-nome')?.value.trim() || 'Cliente Balcão',
            recebido: formaPagamentoBalcao === 'DINHEIRO' ? recebido : 0
        };

        limparVendaBalcao(false);
        await Promise.all([carregarProdutosBalcao(), carregarVendasHojeBalcao()]);
        if (typeof sincronizarProdutosNeon === 'function') sincronizarProdutosNeon(true);

        if (confirm(`✅ Venda #${dados.idPedido} registrada: ${moedaBalcao(dados.total)}.\n\nDeseja imprimir o recibo?`)) {
            imprimirReciboBalcao(vendaParaRecibo);
        }
    } catch (e) {
        console.error('Erro ao finalizar venda no balcão:', e);
        alert('Falha de conexão ao registrar a venda. Confira a internet e tente de novo.');
    } finally {
        finalizandoBalcao = false;
        if (btn) {
            btn.disabled = false;
            btn.innerText = '✅ Finalizar Venda';
        }
    }
}

function imprimirReciboBalcao(venda) {
    const janela = window.open('', '_blank', 'width=420,height=700');
    if (!janela) {
        alert('Permita pop-ups no navegador para imprimir o recibo.');
        return;
    }

    const linhas = (venda.itens || []).map(i => `
        <tr>
            <td style="padding:4px 0;">${escaparBalcao(i.quantidade)}x ${escaparBalcao(i.nome)}<br><small>${escaparBalcao(i.cor)} • Tam ${escaparBalcao(i.tamanho)}</small></td>
            <td style="padding:4px 0; text-align:right; vertical-align:top;">${moedaBalcao(Number(i.preco || 0) * (parseInt(i.quantidade, 10) || 1))}</td>
        </tr>
    `).join('');

    const troco = venda.recebido > 0 ? Math.max(0, venda.recebido - venda.total) : 0;

    janela.document.write(`
        <!DOCTYPE html>
        <html lang="pt-BR">
        <head>
            <meta charset="UTF-8">
            <title>Recibo #${parseInt(venda.idPedido, 10)} - VR Modas</title>
            <style>
                body { font-family: 'Courier New', monospace; font-size: 12px; color: #000; padding: 12px; max-width: 300px; margin: 0 auto; }
                h1 { font-size: 16px; text-align: center; margin: 0; }
                .centro { text-align: center; }
                hr { border: 0; border-top: 1px dashed #000; margin: 8px 0; }
                table { width: 100%; border-collapse: collapse; }
                .linha { display: flex; justify-content: space-between; }
                @media print { body { padding: 0; } }
            </style>
        </head>
        <body>
            <h1>VR MODAS</h1>
            <div class="centro">Venda no Balcão #${parseInt(venda.idPedido, 10)}</div>
            <div class="centro">${escaparBalcao((venda.criadoEm ? new Date(venda.criadoEm) : new Date()).toLocaleString('pt-BR'))}</div>
            <hr>
            <div>Cliente: ${escaparBalcao(venda.clienteNome)}</div>
            <hr>
            <table>${linhas}</table>
            <hr>
            <div class="linha"><span>Subtotal</span><span>${moedaBalcao(venda.subtotal)}</span></div>
            ${venda.desconto > 0 ? `<div class="linha"><span>Desconto</span><span>- ${moedaBalcao(venda.desconto)}</span></div>` : ''}
            <div class="linha" style="font-weight:bold; font-size:14px;"><span>TOTAL</span><span>${moedaBalcao(venda.total)}</span></div>
            <div class="linha"><span>Pagamento</span><span>${escaparBalcao((NOMES_FORMAS_BALCAO[venda.formaPagamento] || venda.formaPagamento).replace(/^\S+\s/, ''))}</span></div>
            ${venda.recebido > 0 ? `<div class="linha"><span>Recebido</span><span>${moedaBalcao(venda.recebido)}</span></div><div class="linha"><span>Troco</span><span>${moedaBalcao(troco)}</span></div>` : ''}
            <hr>
            <div class="centro">Obrigada pela preferência! ✨</div>
            <div class="centro">Trocas em até 7 dias com etiqueta.</div>
            <script>window.onload = function () { window.print(); };<\/script>
        </body>
        </html>
    `);
    janela.document.close();
}

// ==========================================================================
// VENDAS DE HOJE NO BALCÃO
// ==========================================================================
let vendasHojeBalcaoCache = [];

// Lê a lista de peças devolvida pelo banco (texto ou já convertida)
function lerItensVendaBalcao(raw) {
    let lista = raw;
    if (typeof lista === 'string') {
        try { lista = JSON.parse(lista); } catch (e) { lista = []; }
    }
    return Array.isArray(lista) ? lista : [];
}

function resumoItensVendaBalcao(itens) {
    return itens.map(i => {
        const detalhes = [i.cor, i.tamanho ? `Tam ${i.tamanho}` : ''].filter(Boolean).join(', ');
        return `${parseInt(i.quantidade, 10) || 1}x ${i.nome || 'Peça'}${detalhes ? ` (${detalhes})` : ''}`;
    }).join(' • ');
}

async function buscarVendasRecentesBalcao(sql) {
    try {
        // Consulta leve: traz as peças sem as fotos
        return await sql`
            SELECT id, cliente_nome, total, status, criado_em,
                   itens::jsonb ->> 'forma_pagamento' AS forma_pagamento,
                   itens::jsonb ->> 'vendedor' AS vendedor,
                   itens::jsonb ->> 'desconto_aplicado' AS desconto_aplicado,
                   (
                       SELECT COALESCE(jsonb_agg(jsonb_build_object(
                           'nome', e ->> 'nome',
                           'quantidade', e ->> 'quantidade',
                           'cor', e ->> 'cor',
                           'tamanho', e ->> 'tamanho',
                           'preco', e ->> 'preco'
                       )), '[]'::jsonb)
                       FROM jsonb_array_elements(COALESCE(itens::jsonb -> 'itens', '[]'::jsonb)) AS e
                   ) AS lista_itens
            FROM pedidos
            WHERE itens::jsonb ->> 'origem' = 'balcao'
              AND criado_em >= NOW() - INTERVAL '2 days'
            ORDER BY id DESC;
        `;
    } catch (e) {
        console.warn('Consulta leve das vendas de hoje indisponível, usando a completa:', e.message);
        const linhas = await sql`
            SELECT id, cliente_nome, total, status, criado_em, itens
            FROM pedidos
            WHERE itens::jsonb ->> 'origem' = 'balcao'
              AND criado_em >= NOW() - INTERVAL '2 days'
            ORDER BY id DESC;
        `;
        return (Array.isArray(linhas) ? linhas : []).map(v => {
            let extra = {};
            try { extra = typeof v.itens === 'string' ? JSON.parse(v.itens) : (v.itens || {}); } catch (err) { extra = {}; }
            return {
                ...v,
                forma_pagamento: extra.forma_pagamento,
                vendedor: extra.vendedor,
                desconto_aplicado: extra.desconto_aplicado,
                lista_itens: Array.isArray(extra.itens) ? extra.itens : []
            };
        });
    }
}

async function carregarVendasHojeBalcao() {
    const caixa = document.getElementById('balcao-vendas-hoje');
    const totalEl = document.getElementById('balcao-total-hoje');
    if (!caixa) return;

    try {
        const sql = await getSql();
        const linhas = await buscarVendasRecentesBalcao(sql);

        const hoje = new Date().toDateString();
        const vendasHoje = (Array.isArray(linhas) ? linhas : []).filter(v => {
            const d = new Date(v.criado_em);
            return !isNaN(d) && d.toDateString() === hoje;
        }).map(v => ({ ...v, itensLidos: lerItensVendaBalcao(v.lista_itens) }));

        vendasHojeBalcaoCache = vendasHoje;

        const somaHoje = vendasHoje
            .filter(v => !normalizarTextoBalcao(v.status).includes('cancel'))
            .reduce((acc, v) => acc + Number(v.total || 0), 0);
        if (totalEl) totalEl.innerText = `${vendasHoje.length} venda(s) • ${moedaBalcao(somaHoje)}`;

        if (vendasHoje.length === 0) {
            caixa.innerHTML = '<p style="color:#777; font-size:12px; text-align:center; padding:14px 0; margin:0;">Nenhuma venda no balcão hoje.</p>';
            return;
        }

        caixa.innerHTML = vendasHoje.map(v => {
            const idVenda = parseInt(v.id, 10);
            const cancelada = normalizarTextoBalcao(v.status).includes('cancel');
            const hora = new Date(v.criado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
            const forma = NOMES_FORMAS_BALCAO[String(v.forma_pagamento || '').toUpperCase()] || escaparBalcao(v.forma_pagamento || '');
            const pecas = resumoItensVendaBalcao(v.itensLidos);
            return `
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; background:#141414; border:1px solid #242424; border-radius:6px; padding:8px 12px; ${cancelada ? 'opacity:0.5;' : ''}">
                    <div style="min-width:0; flex:1;">
                        <div style="font-size:12px; color:#fff; font-weight:700;">#${idVenda} • ${escaparBalcao(hora)} • ${escaparBalcao(v.cliente_nome || 'Cliente Balcão')}</div>
                        <div style="font-size:11.5px; color:#ddd; margin:2px 0;">${pecas ? escaparBalcao(pecas) : '<span style="color:#777;">Peças não descritas</span>'}</div>
                        <div style="font-size:10.5px; color:#888;">${forma}${v.vendedor ? ` • por ${escaparBalcao(v.vendedor)}` : ''}${cancelada ? ' • CANCELADA' : ''}</div>
                    </div>
                    <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px; flex-shrink:0;">
                        <strong style="color:var(--dourado, #d4af37); font-size:13px;">${moedaBalcao(v.total)}</strong>
                        <button type="button" class="btn-reimprimir-balcao" data-id="${idVenda}" title="Imprimir recibo" aria-label="Imprimir recibo da venda ${idVenda}" style="background:#1a1a1a; border:1px solid #444; color:#fff; padding:3px 8px; border-radius:4px; font-size:11px; cursor:pointer;">🖨️</button>
                    </div>
                </div>
            `;
        }).join('');
    } catch (e) {
        console.error('Erro ao carregar vendas de hoje:', e);
        caixa.innerHTML = `<p style="color:#ff6b6b; font-size:12px; text-align:center; padding:14px 0; margin:0;">Falha ao carregar: ${escaparBalcao(e.message)}</p>`;
    }
}

// Reimprime o recibo de uma venda de hoje
function reimprimirVendaBalcao(idVenda) {
    const v = vendasHojeBalcaoCache.find(x => parseInt(x.id, 10) === idVenda);
    if (!v) return;

    const itens = v.itensLidos.map(i => ({
        nome: i.nome || 'Peça',
        cor: i.cor || 'Padrão',
        tamanho: i.tamanho || 'Único',
        quantidade: parseInt(i.quantidade, 10) || 1,
        preco: Number(i.preco) || 0
    }));
    const total = Number(v.total) || 0;
    const desconto = Number(v.desconto_aplicado) || 0;

    imprimirReciboBalcao({
        idPedido: idVenda,
        criadoEm: v.criado_em,
        itens,
        subtotal: total + desconto,
        desconto,
        total,
        formaPagamento: String(v.forma_pagamento || '').toUpperCase(),
        clienteNome: v.cliente_nome || 'Cliente Balcão',
        recebido: 0
    });
}

// ==========================================================================
// CONFIGURAÇÃO DA TELA (uma vez) + CARREGAMENTO (a cada abertura da aba)
// ==========================================================================
function configurarTelaBalcao() {
    if (telaBalcaoConfigurada) return;
    telaBalcaoConfigurada = true;

    carrinhoBalcao = vrLerJson(sessionStorage, CHAVE_CARRINHO_BALCAO, []) || [];
    if (!Array.isArray(carrinhoBalcao)) carrinhoBalcao = [];

    let timerBusca = null;
    document.getElementById('balcao-busca')?.addEventListener('input', () => {
        clearTimeout(timerBusca);
        timerBusca = setTimeout(() => {
            produtoAbertoBalcao = null;
            renderizarResultadosBalcao();
        }, 150);
    });

    // Resultados: escolher, quantidade e adicionar
    document.getElementById('balcao-resultados')?.addEventListener('click', (e) => {
        const btnEscolher = e.target.closest('.btn-escolher-balcao');
        if (btnEscolher) {
            const id = parseInt(btnEscolher.getAttribute('data-id'), 10);
            produtoAbertoBalcao = produtoAbertoBalcao === id ? null : id;
            renderizarResultadosBalcao();
            return;
        }

        const seletor = e.target.closest('.seletor-balcao');
        if (!seletor) return;
        const inputQtd = seletor.querySelector('.balcao-qtd');

        if (e.target.closest('.balcao-qtd-mais')) {
            inputQtd.value = (parseInt(inputQtd.value, 10) || 1) + 1;
        } else if (e.target.closest('.balcao-qtd-menos')) {
            inputQtd.value = Math.max(1, (parseInt(inputQtd.value, 10) || 1) - 1);
        } else if (e.target.closest('.btn-adicionar-balcao')) {
            adicionarAoCarrinhoBalcao(parseInt(seletor.getAttribute('data-id'), 10), seletor);
        }
    });

    // Itens da venda
    document.getElementById('balcao-itens')?.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        const idx = parseInt(btn.getAttribute('data-idx'), 10);
        if (btn.classList.contains('balcao-item-mais')) alterarQuantidadeItemBalcao(idx, +1);
        else if (btn.classList.contains('balcao-item-menos')) alterarQuantidadeItemBalcao(idx, -1);
        else if (btn.classList.contains('balcao-item-remover')) {
            carrinhoBalcao.splice(idx, 1);
            salvarCarrinhoBalcao();
            renderizarCarrinhoBalcao();
            renderizarResultadosBalcao();
        }
    });

    document.querySelectorAll('.btn-forma-balcao').forEach(btn => {
        btn.addEventListener('click', () => selecionarFormaBalcao(btn.getAttribute('data-forma')));
    });

    // Vendas de hoje: reimprimir recibo
    document.getElementById('balcao-vendas-hoje')?.addEventListener('click', (e) => {
        const btn = e.target.closest('.btn-reimprimir-balcao');
        if (btn) reimprimirVendaBalcao(parseInt(btn.getAttribute('data-id'), 10));
    });

    document.getElementById('balcao-desconto')?.addEventListener('input', atualizarTotaisBalcao);
    document.getElementById('balcao-recebido')?.addEventListener('input', atualizarTotaisBalcao);
    document.getElementById('btn-finalizar-balcao')?.addEventListener('click', finalizarVendaBalcao);
    document.getElementById('btn-limpar-balcao')?.addEventListener('click', () => limparVendaBalcao(true));

    renderizarCarrinhoBalcao();
}

async function carregarTelaBalcao() {
    if (typeof adminTemPermissao === 'function' && !adminTemPermissao('pedidos')) return;
    configurarTelaBalcao();
    await Promise.all([carregarProdutosBalcao(), carregarVendasHojeBalcao()]);
}
window.carregarTelaBalcao = carregarTelaBalcao;

// A tela é carregada pelo core.js quando a aba "Venda no Balcão" é aberta