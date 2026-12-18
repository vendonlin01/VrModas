// ==========================================================================
// VR MODAS - GESTÃO DE PEDIDOS, CENTRAL DE DESPACHO & NOTIFICAÇÃO MOBILE
// js/admin/pedidos.js
// ==========================================================================

let listaPedidosGeral = [];
let listaPedidosCarregada = false;
let filtroStatusPedidoAtivo = 'todos';
let ultimoIdPedidoConhecido = null;
let novosPedidosNaoVistos = 0;
let timerMonitorPedidos = null;
let alterandoStatusPedido = false;

const INTERVALO_MONITOR_PEDIDOS_MS = 15000;

// Funções de proteção compartilhadas (js/db.js)
const escaparAdminPedidos = vrEscaparHtml;
const urlImagemSeguraPedido = vrUrlImagemSegura;

const NOMES_FORMA_PEDIDO = {
    PIX: '💠 Pix',
    CREDITO: '💳 Crédito',
    DEBITO: '💳 Débito',
    DINHEIRO: '💵 Dinheiro'
};

function podeGerirPedidos() {
    return typeof adminTemPermissao === 'function' ? adminTemPermissao('pedidos') : true;
}

function formatarMoedaPedido(valor) {
    return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function nomeFormaPagamento(forma) {
    const chave = String(forma || 'PIX').toUpperCase();
    return NOMES_FORMA_PEDIDO[chave] || chave;
}

// Lê itens e dados extras do pedido
function extrairDadosPedido(pedido) {
    let itens = [];
    let extra = {};
    try {
        const raw = typeof pedido.itens === 'string' ? JSON.parse(pedido.itens) : (pedido.itens || {});
        if (Array.isArray(raw)) {
            itens = raw;
        } else {
            itens = Array.isArray(raw.itens) ? raw.itens : [];
            extra = raw;
        }
    } catch (e) {
        itens = [];
    }
    return {
        itens,
        extra,
        formaPagamento: extra.forma_pagamento || pedido.forma_pagamento || 'PIX',
        ehBalcao: extra.origem === 'balcao' || extra.tipo_envio === 'balcao'
    };
}

function extrairTextoCor(corRaw) {
    if (!corRaw) return 'Padrão';
    if (typeof corRaw === 'string') {
        try {
            if (corRaw.trim().startsWith('{')) {
                const parsed = JSON.parse(corRaw);
                return parsed.nome || parsed.cor || 'Padrão';
            }
            return corRaw;
        } catch (e) {
            return corRaw;
        }
    }
    if (typeof corRaw === 'object') return corRaw.nome || corRaw.cor || 'Padrão';
    return String(corRaw);
}

function extrairTextoTamanho(tamRaw) {
    if (!tamRaw) return 'Padrão';
    if (typeof tamRaw === 'object') return tamRaw.tamanho || tamRaw.tam || 'Padrão';
    return String(tamRaw);
}

function formatarObjetoEndereco(end) {
    if (!end) return 'Retirada na Loja / A combinar';
    if (end.enderecoFormatado) return end.enderecoFormatado;
    const rua = end.rua || end.logradouro || '';
    const num = end.numero || 'S/N';
    const bairro = end.bairro || '';
    const cidade = end.cidade || '';
    const cep = end.cep ? `(CEP: ${end.cep})` : '';
    const partes = [rua ? `${rua}, Nº ${num}` : '', bairro, cidade, cep].filter(p => String(p).trim() !== '');
    return partes.length > 0 ? partes.join(' - ') : 'Retirada na Loja / A combinar';
}

function tratarEnderecoVisual(enderecoRaw) {
    if (!enderecoRaw) return 'Retirada na Loja / A combinar';
    if (typeof enderecoRaw === 'string') {
        const t = enderecoRaw.trim();
        if (t.startsWith('{')) {
            try { return formatarObjetoEndereco(JSON.parse(t)); } catch (e) { return t; }
        }
        return t;
    }
    if (typeof enderecoRaw === 'object') return formatarObjetoEndereco(enderecoRaw);
    return String(enderecoRaw);
}

function normalizarStatus(statusRaw) {
    const s = String(statusRaw || 'pendente').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    if (s.includes('cancel')) return 'cancelado';
    if (s.includes('separ')) return 'separacao';
    if (s.includes('envi')) return 'enviado';
    if (s.includes('pago') || s.includes('conclu')) return 'concluido';
    return 'pendente';
}

// Monta o link do WhatsApp sem duplicar o 55
function linkWhatsCliente(numeroRaw, texto) {
    let d = String(numeroRaw || '').replace(/\D/g, '');
    if (d.length < 10) return '';
    if (!(d.startsWith('55') && d.length >= 12)) d = `55${d}`;
    return `https://wa.me/${d}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
}

// Chama a rota segura de estoque/pedidos no servidor
async function chamarApiEstoque(corpo) {
    const token = typeof obterTokenSessao === 'function' ? obterTokenSessao() : '';
    const resposta = await fetch('/api/estoque', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify(corpo)
    });
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok || !dados.sucesso) {
        throw new Error(dados.erro || `Erro ${resposta.status} no servidor.`);
    }
    return dados;
}

// ==========================================================================
// NOTIFICAÇÃO NO CELULAR DO ADMINISTRADOR
// ==========================================================================
function tocarSomNovoPedido() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        [587.33, 880].forEach((freq, i) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(0.14, ctx.currentTime + i * 0.16);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.16 + 0.35);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(ctx.currentTime + i * 0.16);
            osc.stop(ctx.currentTime + i * 0.16 + 0.36);
        });
        setTimeout(() => ctx.close().catch(() => {}), 1000);
    } catch {
        // Navegador bloqueou o som antes de uma interação
    }
}

function atualizarBadgePedidosMenu() {
    const btnNavPedidos = document.getElementById('btn-nav-pedidos');
    if (!btnNavPedidos) return;
    btnNavPedidos.innerHTML = novosPedidosNaoVistos > 0
        ? `🛍️ Pedidos <span style="background:#ff4444; color:#fff; font-size:10px; font-weight:900; padding:1px 6px; border-radius:10px; margin-left:4px;">+${novosPedidosNaoVistos}</span>`
        : '🛍️ Pedidos';
}

function dispararNotificacaoCelularNovoPedido(pedido) {
    const idPed = parseInt(pedido.id, 10);
    const cliente = pedido.cliente_nome || 'Cliente';
    const totalFmt = formatarMoedaPedido(pedido.total);

    if (navigator.vibrate) navigator.vibrate([250, 120, 250]);
    tocarSomNovoPedido();

    if ('Notification' in window && Notification.permission === 'granted') {
        try {
            const notif = new Notification(`🛍️ Novo Pedido #${idPed} - VR Modas`, {
                body: `${cliente} • Total: ${totalFmt}`,
                tag: `vr-pedido-${idPed}`,
                renotify: true
            });
            notif.onclick = () => {
                window.focus();
                if (typeof alternarAbaAdmin === 'function') alternarAbaAdmin('secao-pedidos');
                abrirModalDetalhesPedido(idPed);
                notif.close();
            };
        } catch (e) {
            console.warn('Falha ao exibir notificação nativa:', e.message);
        }
    }

    let banner = document.getElementById('vr-banner-novo-pedido');
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'vr-banner-novo-pedido';
        banner.setAttribute('role', 'status');
        banner.style.cssText = `
            position: fixed; bottom: 18px; right: 18px; left: 18px; max-width: 420px; margin: 0 auto;
            background: #141414; border: 1px solid var(--dourado, #d4af37); border-left: 5px solid var(--dourado, #d4af37);
            color: #fff; padding: 14px 16px; border-radius: 10px; z-index: 99998;
            box-shadow: 0 12px 35px rgba(0,0,0,0.9); display: flex; align-items: center; justify-content: space-between; gap: 10px;
        `;
        document.body.appendChild(banner);
    }

    banner.innerHTML = `
        <div style="min-width: 0;">
            <div style="color: var(--dourado, #d4af37); font-weight: 800; font-size: 12.5px;">🛍️ Novo Pedido #${idPed}!</div>
            <div style="font-size: 12px; color: #ddd; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                ${escaparAdminPedidos(cliente)} • <strong>${totalFmt}</strong>
            </div>
        </div>
        <div style="display: flex; gap: 6px; flex-shrink: 0;">
            <button type="button" id="btn-ver-novo-pedido-banner" style="background: var(--dourado, #d4af37); color: #000; border: none; padding: 7px 11px; border-radius: 6px; font-weight: 800; font-size: 11px; cursor: pointer;">Ver</button>
            <button type="button" id="btn-fechar-novo-pedido-banner" aria-label="Fechar aviso" style="background: #252525; color: #aaa; border: none; padding: 7px 9px; border-radius: 6px; font-weight: 700; font-size: 11px; cursor: pointer;">✕</button>
        </div>
    `;

    document.getElementById('btn-ver-novo-pedido-banner').onclick = () => {
        banner.remove();
        novosPedidosNaoVistos = 0;
        atualizarBadgePedidosMenu();
        if (typeof alternarAbaAdmin === 'function') alternarAbaAdmin('secao-pedidos');
        abrirModalDetalhesPedido(idPed);
    };
    document.getElementById('btn-fechar-novo-pedido-banner').onclick = () => banner.remove();
}

function configurarBotaoPermissaoNotificacoes() {
    const abasPedidos = document.getElementById('abas-status-pedidos');
    if (!abasPedidos || document.getElementById('barra-notificacao-celular')) return;

    const barra = document.createElement('div');
    barra.id = 'barra-notificacao-celular';
    barra.style.cssText = `
        display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
        background: #111; border: 1px solid #282828; border-radius: 8px; padding: 10px 12px; margin-bottom: 14px; font-size: 12px;
    `;

    const permissaoAtual = ('Notification' in window) ? Notification.permission : 'unsupported';
    const textoAtivo = '🔔 <strong style="color:#4cd137;">Alertas no celular ativos!</strong> Você será notificado assim que entrar um pedido.';

    barra.innerHTML = `
        <span id="texto-status-notif-celular" style="color: #bbb;">
            ${permissaoAtual === 'granted' ? textoAtivo : '🔕 Ative as notificações para receber alerta no celular quando um cliente fizer um pedido.'}
        </span>
        <button type="button" id="btn-ativar-notif-celular" style="background: var(--dourado, #d4af37); color: #000; border: none; padding: 6px 12px; border-radius: 6px; font-weight: 800; font-size: 11px; cursor: pointer;">
            ${permissaoAtual === 'granted' ? '🔔 Testar Alerta' : '🔔 Ativar Alertas no Celular'}
        </button>
    `;

    abasPedidos.parentNode.insertBefore(barra, abasPedidos);

    document.getElementById('btn-ativar-notif-celular').onclick = async () => {
        tocarSomNovoPedido();
        if (navigator.vibrate) navigator.vibrate([150, 80, 150]);

        if (!('Notification' in window)) {
            alert('Este navegador não suporta notificações nativas, mas o alerta sonoro e visual no painel já está ativo!');
            return;
        }

        if (Notification.permission === 'granted') {
            new Notification('🔔 Alertas Ativos - VR Modas', {
                body: 'Você receberá notificações neste celular sempre que um novo pedido chegar!'
            });
            return;
        }

        const resultado = await Notification.requestPermission();
        const textoEl = document.getElementById('texto-status-notif-celular');
        const btnEl = document.getElementById('btn-ativar-notif-celular');

        if (resultado === 'granted') {
            if (textoEl) textoEl.innerHTML = textoAtivo;
            if (btnEl) btnEl.innerText = '🔔 Testar Alerta';
            new Notification('🔔 Alertas Ativados - VR Modas', {
                body: 'Pronto! Novos pedidos vão notificar diretamente neste aparelho.'
            });
        } else {
            alert('Permissão de notificação bloqueada no navegador. Libere nas configurações do site no seu celular para receber alertas.');
        }
    };
}

// ==========================================================================
// MONITOR LEVE: pergunta só o número do último pedido
// ==========================================================================
async function verificarNovosPedidosEmSegundoPlano() {
    if (document.hidden || !podeGerirPedidos()) return;

    try {
        const sql = await getSql();
        const [resumo] = await sql`SELECT MAX(id) AS max_id FROM pedidos;`;
        const maiorIdAtual = parseInt(resumo && resumo.max_id, 10) || 0;

        if (ultimoIdPedidoConhecido === null) {
            ultimoIdPedidoConhecido = maiorIdAtual;
            return;
        }
        if (maiorIdAtual <= ultimoIdPedidoConhecido) return;

        const recemChegados = await sql`
            SELECT * FROM pedidos WHERE id > ${ultimoIdPedidoConhecido} ORDER BY id DESC;
        `;
        ultimoIdPedidoConhecido = maiorIdAtual;
        if (!Array.isArray(recemChegados) || recemChegados.length === 0) return;

        // Vendas do balcão não disparam alerta (foram feitas pela própria loja)
        const doSite = recemChegados.filter(p => !extrairDadosPedido(p).ehBalcao);
        if (doSite.length > 0) {
            novosPedidosNaoVistos += doSite.length;
            atualizarBadgePedidosMenu();
            dispararNotificacaoCelularNovoPedido(doSite[0]);
        }

        if (listaPedidosCarregada) {
            const idsExistentes = new Set(listaPedidosGeral.map(p => String(p.id)));
            listaPedidosGeral = [
                ...recemChegados.filter(p => !idsExistentes.has(String(p.id))),
                ...listaPedidosGeral
            ];
            atualizarContadoresStatusPedidos(listaPedidosGeral);
            filtrarERenderizarTabelaPedidos();
        }

        const dashboardVisivel = document.getElementById('secao-dashboard')?.classList.contains('ativa');
        if (dashboardVisivel && typeof atualizarDashboard === 'function') atualizarDashboard();
    } catch {
        // Falha pontual de rede: tenta de novo no próximo ciclo
    }
}

function iniciarMonitoramentoPedidosCelular() {
    if (!podeGerirPedidos()) return;
    if (timerMonitorPedidos) clearInterval(timerMonitorPedidos);
    verificarNovosPedidosEmSegundoPlano();
    timerMonitorPedidos = setInterval(verificarNovosPedidosEmSegundoPlano, INTERVALO_MONITOR_PEDIDOS_MS);
}

function copiarEnderecoSeguro(idBotao) {
    const btn = document.getElementById(idBotao);
    const texto = btn ? (btn.getAttribute('data-endereco') || '') : '';
    if (!texto) return;

    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(texto)
            .then(() => alert('📋 Endereço copiado para a área de transferência!'))
            .catch(() => {});
    } else {
        const inputTemp = document.createElement('input');
        inputTemp.value = texto;
        document.body.appendChild(inputTemp);
        inputTemp.select();
        document.execCommand('copy');
        document.body.removeChild(inputTemp);
        alert('📋 Endereço copiado!');
    }
}
window.copiarEnderecoSeguro = copiarEnderecoSeguro;

// ==========================================================================
// LISTA DE PEDIDOS (carrega ao abrir a aba)
// ==========================================================================
async function carregarEAtualizarTabelaPedidos() {
    configurarBotaoPermissaoNotificacoes();
    novosPedidosNaoVistos = 0;
    atualizarBadgePedidosMenu();

    const tabelaCorpo = document.getElementById('lista-pedidos-admin');
    if (!tabelaCorpo) return;

    tabelaCorpo.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--cinza-texto, #888); padding: 25px; font-size: 12px;">Carregando pedidos...</td></tr>`;

    try {
        const sql = await getSql();
        const pedidos = await sql`SELECT * FROM pedidos ORDER BY id DESC;`;

        listaPedidosGeral = Array.isArray(pedidos) ? pedidos : [];
        listaPedidosCarregada = true;

        const maiorId = listaPedidosGeral.length > 0 ? parseInt(listaPedidosGeral[0].id, 10) : 0;
        if (ultimoIdPedidoConhecido === null || maiorId > ultimoIdPedidoConhecido) {
            ultimoIdPedidoConhecido = maiorId;
        }

        atualizarContadoresStatusPedidos(listaPedidosGeral);
        filtrarERenderizarTabelaPedidos();
    } catch (e) {
        console.error('Erro ao carregar lista de pedidos:', e);
        tabelaCorpo.innerHTML = `<tr><td colspan="6" style="color: #ff6b6b; text-align: center; padding: 20px; font-size: 12px;">Falha ao obter pedidos: ${escaparAdminPedidos(e.message)}</td></tr>`;
    }
}
window.carregarEAtualizarTabelaPedidos = carregarEAtualizarTabelaPedidos;

function atualizarContadoresStatusPedidos(pedidos) {
    const contadores = { todos: pedidos.length, pendente: 0, separacao: 0, enviado: 0, concluido: 0, cancelado: 0 };
    pedidos.forEach(p => {
        const s = normalizarStatus(p.status);
        if (contadores[s] !== undefined) contadores[s]++;
    });
    for (const [chave, valor] of Object.entries(contadores)) {
        const el = document.getElementById(`cont-ped-${chave}`);
        if (el) el.innerText = valor;
    }
}

function filtrarERenderizarTabelaPedidos() {
    const tabelaCorpo = document.getElementById('lista-pedidos-admin');
    if (!tabelaCorpo) return;

    const filtrados = filtroStatusPedidoAtivo === 'todos'
        ? listaPedidosGeral
        : listaPedidosGeral.filter(p => normalizarStatus(p.status) === filtroStatusPedidoAtivo);

    if (filtrados.length === 0) {
        tabelaCorpo.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--cinza-texto, #888); padding: 25px; font-size: 12px;">Nenhum pedido encontrado neste status.</td></tr>`;
        return;
    }

    tabelaCorpo.innerHTML = filtrados.map(p => {
        const idPed = parseInt(p.id, 10);
        const totalFmt = formatarMoedaPedido(p.total);
        const dataObj = p.criado_em ? new Date(p.criado_em) : null;
        const dataFmt = dataObj && !isNaN(dataObj) ? dataObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '--:--';
        const clienteNome = escaparAdminPedidos(p.cliente_nome || 'Cliente');

        const { itens, formaPagamento, ehBalcao } = extrairDadosPedido(p);
        const resumoItens = escaparAdminPedidos(itens.map(i => `${i.quantidade || 1}x ${i.nome}`).join(', ') || 'Ver peças');
        const formaPagSegura = escaparAdminPedidos(nomeFormaPagamento(formaPagamento));
        const statusAtual = normalizarStatus(p.status);
        const seloBalcao = ehBalcao
            ? '<span style="font-size: 10px; padding: 1px 6px; border-radius: 3px; background: rgba(76,175,80,0.15); color: #66bb6a; border: 1px solid rgba(76,175,80,0.4); font-weight: 700;">🏪 Balcão</span>'
            : '';

        return `
            <tr>
                <td style="flex: 1; min-width: 0; text-align: left;">
                    <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 2px; flex-wrap: wrap;">
                        <button type="button" onclick="abrirModalDetalhesPedido(${idPed})" style="background: none; border: none; padding: 0; cursor: pointer; color: var(--dourado, #d4af37); font-weight: 700; font-size: 12.5px; text-decoration: underline;">#${idPed}</button>
                        <span style="color: #777; font-size: 11px;">• ${escaparAdminPedidos(dataFmt)}</span>
                        <span style="font-size: 10px; padding: 1px 5px; border-radius: 3px; background: #222; color: #aaa;">${formaPagSegura}</span>
                        ${seloBalcao}
                    </div>
                    <div onclick="abrirModalDetalhesPedido(${idPed})" style="cursor: pointer; font-size: 12px; font-weight: 600; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${clienteNome}</div>
                    <div onclick="abrirModalDetalhesPedido(${idPed})" style="cursor: pointer; font-size: 11px; color: #888; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${resumoItens}</div>
                </td>

                <td>${escaparAdminPedidos(dataFmt)}</td>
                <td>${resumoItens}</td>
                <td style="color: var(--dourado, #d4af37); font-weight: 700;">${totalFmt}</td>

                <td style="text-align: right; flex-shrink: 0; display: flex; flex-direction: column; align-items: flex-end; gap: 4px;">
                    <div style="color: var(--dourado, #d4af37); font-weight: 700; font-size: 13.5px;">${totalFmt}</div>
                    <div style="display: flex; align-items: center; gap: 4px;">
                        <select onchange="atualizarStatusPedidoAdmin(${idPed}, this.value)" aria-label="Status do pedido ${idPed}" style="background: #111; color: #fff; border: 1px solid #333; padding: 3px 6px; border-radius: 4px; font-size: 11px; font-weight: 700; cursor: pointer; height: 28px;">
                            <option value="Pendente" ${statusAtual === 'pendente' ? 'selected' : ''}>⏳ Pendente</option>
                            <option value="Em Separação" ${statusAtual === 'separacao' ? 'selected' : ''}>📦 Separação</option>
                            <option value="Enviado" ${statusAtual === 'enviado' ? 'selected' : ''}>🚚 Enviado</option>
                            <option value="Concluído" ${statusAtual === 'concluido' ? 'selected' : ''}>✅ Concluído</option>
                            <option value="Cancelado" ${statusAtual === 'cancelado' ? 'selected' : ''}>❌ Cancelado</option>
                        </select>
                        <button type="button" onclick="imprimirComprovantePedido(${idPed})" title="Imprimir Recibo" aria-label="Imprimir recibo" style="background: #1a1a1a; border: 1px solid #444; color: #fff; padding: 3px 8px; border-radius: 4px; cursor: pointer; font-size: 11px; height: 28px;">🖨️</button>
                        <button type="button" onclick="excluirPedidoAdmin(${idPed})" title="Excluir Pedido" aria-label="Excluir pedido" style="background: #1a1a1a; border: 1px solid #ff4444; color: #ff4444; padding: 3px 8px; border-radius: 4px; cursor: pointer; font-size: 11px; height: 28px;">🗑️</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

// ==========================================================================
// DETALHES DO PEDIDO (bottom sheet)
// ==========================================================================
function abrirModalDetalhesPedido(idPedido) {
    const pedido = listaPedidosGeral.find(p => String(p.id) === String(idPedido));
    if (!pedido) return;

    const modal = document.getElementById('modal-detalhes-pedido');
    if (!modal) return;

    const { itens, extra: dadosExtra, formaPagamento, ehBalcao } = extrairDadosPedido(pedido);

    const idPedNum = parseInt(pedido.id, 10);
    const dataObj = pedido.criado_em ? new Date(pedido.criado_em) : null;
    const dataFmt = dataObj && !isNaN(dataObj) ? dataObj.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'Data recente';
    const telefone = pedido.cliente_telefone || pedido.cliente_whatsapp || '';
    const statusAtual = normalizarStatus(pedido.status);
    const enderecoLimpo = tratarEnderecoVisual(dadosExtra.endereco_entrega || pedido.endereco);
    const ehRetirada = !ehBalcao && (dadosExtra.tipo_envio === 'retirada' || String(enderecoLimpo).toLowerCase().includes('retirada'));

    const clienteNomeSeguro = escaparAdminPedidos(pedido.cliente_nome || 'Cliente');
    const enderecoSeguro = escaparAdminPedidos(enderecoLimpo);
    const formaPagSegura = escaparAdminPedidos(nomeFormaPagamento(formaPagamento));

    const linkWhats = linkWhatsCliente(telefone);
    const linkNotificacaoWhats = linkWhatsCliente(
        telefone,
        `Olá, ${pedido.cliente_nome || 'Cliente'}! Passando para informar que seu pedido #${idPedNum} na VR Modas está com status: ${pedido.status || 'Em Separação'}. Em breve você receberá suas peças! ✨`
    );

    const itensHtml = itens.map(i => {
        const qtd = parseInt(i.quantidade || 1, 10) || 1;
        const precoItem = formatarMoedaPedido(i.preco);
        const subtotal = formatarMoedaPedido(Number(i.preco || 0) * qtd);
        const img = urlImagemSeguraPedido(i.imagem);

        return `
            <div style="display: flex; gap: 12px; align-items: center; background: #161616; border: 1px solid #282828; padding: 10px 12px; border-radius: 8px;">
                <img src="${img}" alt="" loading="lazy" style="width: 46px; height: 54px; object-fit: cover; border-radius: 6px; border: 1px solid #333; flex-shrink: 0;" onerror="this.onerror=null;this.src='img/produto1.jpg'">
                <div style="flex: 1; min-width: 0;">
                    <div style="font-weight: 700; color: #fff; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-bottom: 3px;">${escaparAdminPedidos(i.nome)}</div>
                    <div style="display: flex; gap: 6px; align-items: center;">
                        <span style="background: #202020; border: 1px solid #333; color: #bbb; padding: 1px 6px; border-radius: 4px; font-size: 10.5px; font-weight: 700;">Tam: ${escaparAdminPedidos(extrairTextoTamanho(i.tamanho))}</span>
                        <span style="background: #202020; border: 1px solid #333; color: #bbb; padding: 1px 6px; border-radius: 4px; font-size: 10.5px; font-weight: 700;">Cor: ${escaparAdminPedidos(extrairTextoCor(i.cor))}</span>
                    </div>
                </div>
                <div style="text-align: right; flex-shrink: 0;">
                    <small style="color: #777; font-size: 11px; display: block;">${qtd}x ${precoItem}</small>
                    <strong style="color: var(--dourado, #d4af37); font-size: 13.5px;">${subtotal}</strong>
                </div>
            </div>
        `;
    }).join('') || '<p style="color: #777; font-size: 12px; text-align: center; margin: 10px 0;">Nenhuma peça descrita.</p>';

    const botaoEtapa = (valor, rotulo, chave, corAtiva) => `
        <button type="button" onclick="alterarStatusPeloModal(${idPedNum}, '${valor}')" style="flex: 1; white-space: nowrap; padding: 8px 10px; border-radius: 6px; border: 1px solid ${statusAtual === chave ? corAtiva : '#262626'}; background: ${statusAtual === chave ? corAtiva : '#181818'}; color: ${statusAtual === chave ? '#000' : '#aaa'}; font-size: 11px; font-weight: 700; cursor: pointer;">${rotulo}</button>
    `;

    // Bloco de entrega OU de venda no balcão
    let blocoEntrega;
    if (ehBalcao) {
        blocoEntrega = `
            <div style="border-top: 1px solid #242424; padding-top: 10px; display: flex; gap: 8px; align-items: flex-start;">
                <span style="font-size: 16px; line-height: 1.2;">🏪</span>
                <div>
                    <strong style="color: #ddd; font-size: 11.5px; display: block;">Venda no Balcão (loja física)</strong>
                    ${dadosExtra.vendedor ? `<p style="margin: 2px 0 0 0; color: #aaa; font-size: 11.5px;">Vendido por: ${escaparAdminPedidos(dadosExtra.vendedor)}</p>` : ''}
                    ${Number(dadosExtra.desconto_aplicado) > 0 ? `<p style="margin: 2px 0 0 0; color: #aaa; font-size: 11.5px;">Desconto: ${formatarMoedaPedido(dadosExtra.desconto_aplicado)}</p>` : ''}
                </div>
            </div>
        `;
    } else {
        blocoEntrega = `
            <div style="border-top: 1px solid #242424; padding-top: 10px;">
                <div style="display: flex; gap: 8px; align-items: flex-start; margin-bottom: 10px;">
                    <span style="font-size: 16px; line-height: 1.2;">${ehRetirada ? '🏬' : '📍'}</span>
                    <div style="flex: 1; min-width: 0;">
                        <strong style="color: #ddd; font-size: 11.5px; display: block;">${ehRetirada ? 'Retirada no Ponto Físico' : 'Entrega em Domicílio'}</strong>
                        <p style="margin: 2px 0 0 0; color: #aaa; font-size: 11.5px; line-height: 1.4;">${enderecoSeguro}</p>
                    </div>
                </div>
                <div style="display: flex; gap: 8px;">
                    ${!ehRetirada ? `
                        <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(enderecoLimpo)}" target="_blank" rel="noopener noreferrer" style="flex: 1; background: #202020; border: 1px solid #383838; color: #4fc3f7; padding: 7px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; justify-content: center; gap: 5px;">🗺️ Ver no Mapa / GPS</a>
                    ` : `
                        <span style="font-size: 11px; color: #777; flex: 1; display: flex; align-items: center;">Cliente fará a retirada no balcão.</span>
                    `}
                    <button type="button" id="btn-copiar-end-${idPedNum}" data-endereco="${enderecoSeguro}" onclick="copiarEnderecoSeguro('btn-copiar-end-${idPedNum}')" style="background: #202020; border: 1px solid #383838; color: #fff; padding: 7px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 4px;">📋 Copiar</button>
                </div>
            </div>
        `;
    }

    modal.style.cssText = `
        display: flex; position: fixed; inset: 0; background: rgba(0, 0, 0, 0.82); z-index: 10000;
        align-items: flex-end; justify-content: center; backdrop-filter: blur(6px);
    `;

    modal.innerHTML = `
        <div id="card-bottom-sheet" role="dialog" aria-modal="true" aria-label="Detalhes do pedido ${idPedNum}" style="background: #111111; border: 1px solid #2a2a2a; border-radius: 20px 20px 0 0; width: 100%; max-width: 560px; max-height: 88vh; display: flex; flex-direction: column; color: #fff; box-shadow: 0 -10px 40px rgba(0,0,0,0.9);">

            <div style="width: 100%; padding: 10px 0 4px 0; display: flex; justify-content: center; cursor: pointer;" onclick="fecharModalDetalhesPedido()">
                <div style="width: 44px; height: 5px; background: #333; border-radius: 10px;"></div>
            </div>

            <div style="padding: 10px 18px 14px 18px; border-bottom: 1px solid #222; display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <h3 style="margin: 0; font-size: 17px; font-weight: 800; color: #fff;">Pedido #${idPedNum}</h3>
                        <span style="font-size: 10.5px; padding: 2px 7px; border-radius: 12px; background: rgba(212, 175, 55, 0.15); color: var(--dourado, #d4af37); border: 1px solid var(--dourado, #d4af37); font-weight: 700;">${formaPagSegura}</span>
                        ${ehBalcao ? '<span style="font-size: 10.5px; padding: 2px 7px; border-radius: 12px; background: rgba(76,175,80,0.15); color: #66bb6a; border: 1px solid rgba(76,175,80,0.4); font-weight: 700;">🏪 Balcão</span>' : ''}
                    </div>
                    <small style="color: #777; font-size: 11px;">Realizado em: ${escaparAdminPedidos(dataFmt)}</small>
                </div>
                <button type="button" onclick="fecharModalDetalhesPedido()" aria-label="Fechar" style="background: #1e1e1e; border: 1px solid #333; color: #aaa; width: 32px; height: 32px; border-radius: 50%; font-size: 14px; cursor: pointer; display: flex; align-items: center; justify-content: center;">✕</button>
            </div>

            <div style="padding: 16px 18px; overflow-y: auto; -webkit-overflow-scrolling: touch; display: flex; flex-direction: column; gap: 14px;">

                <div style="background: #171717; border: 1px solid #282828; border-radius: 10px; padding: 14px;">
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px;">
                        <div>
                            <span style="font-size: 10px; text-transform: uppercase; color: #777; font-weight: 700; letter-spacing: 0.5px;">Cliente</span>
                            <div style="font-size: 14px; font-weight: 700; color: #fff; margin-top: 2px;">${clienteNomeSeguro}</div>
                        </div>
                        ${linkWhats ? `
                            <div style="display: flex; gap: 6px;">
                                ${!ehBalcao ? `<a href="${escaparAdminPedidos(linkNotificacaoWhats)}" target="_blank" rel="noopener noreferrer" title="Enviar Notificação" style="background: #18281b; border: 1px solid #284e2e; color: #4cd137; padding: 6px 10px; border-radius: 20px; font-size: 11px; font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; gap: 4px;">📢 Notificar</a>` : ''}
                                <a href="${escaparAdminPedidos(linkWhats)}" target="_blank" rel="noopener noreferrer" title="Abrir Conversa" style="background: #1e3820; border: 1px solid #2d6632; color: #4cd137; padding: 6px 10px; border-radius: 20px; font-size: 11px; font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; gap: 4px;">💬 Conversar</a>
                            </div>
                        ` : ''}
                    </div>
                    ${blocoEntrega}
                </div>

                <div>
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                        <span style="font-size: 11px; text-transform: uppercase; color: #888; font-weight: 700; letter-spacing: 0.5px;">Peças</span>
                        <span style="font-size: 11px; color: #666;">${itens.length} produto(s)</span>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 8px;">${itensHtml}</div>
                </div>

                <div>
                    <span style="font-size: 11px; text-transform: uppercase; color: var(--dourado, #d4af37); font-weight: 700; letter-spacing: 0.5px; display: block; margin-bottom: 8px;">Atualizar Etapa do Pedido</span>
                    <div style="display: flex; gap: 6px; overflow-x: auto; padding-bottom: 4px; scrollbar-width: none;">
                        ${botaoEtapa('Pendente', '⏳ Pendente', 'pendente', 'var(--dourado, #d4af37)')}
                        ${botaoEtapa('Em Separação', '📦 Separação', 'separacao', 'var(--dourado, #d4af37)')}
                        ${botaoEtapa('Enviado', '🚚 Enviado', 'enviado', 'var(--dourado, #d4af37)')}
                        ${botaoEtapa('Concluído', '✅ Concluído', 'concluido', '#4cd137')}
                        ${botaoEtapa('Cancelado', '❌ Cancelado', 'cancelado', '#ff4d4d')}
                    </div>
                </div>
            </div>

            <div style="padding: 12px 18px 16px 18px; border-top: 1px solid #222; background: #0d0d0d; display: flex; align-items: center; justify-content: space-between; gap: 12px;">
                <div>
                    <small style="color: #777; font-size: 10.5px; display: block; text-transform: uppercase;">Valor do Pedido</small>
                    <strong style="color: var(--dourado, #d4af37); font-size: 18px; font-weight: 900;">${formatarMoedaPedido(pedido.total)}</strong>
                </div>
                <div style="display: flex; gap: 8px;">
                    <button type="button" onclick="imprimirComprovantePedido(${idPedNum})" style="background: #1c1c1c; border: 1px solid #3a3a3a; color: #fff; padding: 10px 14px; border-radius: 8px; font-size: 12px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">🖨️ Recibo</button>
                    <button type="button" onclick="fecharModalDetalhesPedido()" style="background: var(--dourado, #d4af37); border: none; color: #000; padding: 10px 18px; border-radius: 8px; font-size: 12px; font-weight: 900; cursor: pointer; text-transform: uppercase;">Concluir</button>
                </div>
            </div>
        </div>
    `;

    modal.onclick = (e) => {
        if (e.target === modal) fecharModalDetalhesPedido();
    };
}
window.abrirModalDetalhesPedido = abrirModalDetalhesPedido;

async function alterarStatusPeloModal(idPedido, novoStatus) {
    await atualizarStatusPedidoAdmin(idPedido, novoStatus);
    abrirModalDetalhesPedido(idPedido);
}
window.alterarStatusPeloModal = alterarStatusPeloModal;

function fecharModalDetalhesPedido() {
    const modal = document.getElementById('modal-detalhes-pedido');
    if (modal) modal.style.display = 'none';
}
window.fecharModalDetalhesPedido = fecharModalDetalhesPedido;

document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const modal = document.getElementById('modal-detalhes-pedido');
    if (modal && modal.style.display !== 'none') fecharModalDetalhesPedido();
});

// ==========================================================================
// STATUS E EXCLUSÃO (estoque ajustado pelo SERVIDOR)
// ==========================================================================
async function atualizarStatusPedidoAdmin(idPedido, novoStatus) {
    if (alterandoStatusPedido) return;

    const pedido = listaPedidosGeral.find(p => String(p.id) === String(idPedido));
    if (pedido && pedido.status === novoStatus) return;

    const antes = normalizarStatus(pedido && pedido.status);
    const depois = normalizarStatus(novoStatus);

    if (depois === 'cancelado' && antes !== 'cancelado') {
        if (!confirm(`Cancelar o pedido #${idPedido}? As peças voltarão automaticamente para o estoque (inclusive a cor).`)) {
            filtrarERenderizarTabelaPedidos();
            return;
        }
    }

    alterandoStatusPedido = true;
    try {
        const resultado = await chamarApiEstoque({
            acao: 'alterar_status',
            pedidoId: parseInt(idPedido, 10),
            status: novoStatus
        });

        if (pedido) pedido.status = resultado.status;
        if (resultado.aviso) alert(resultado.aviso);
        if (resultado.estoqueAjustado && typeof sincronizarProdutosNeon === 'function') sincronizarProdutosNeon(true);

        atualizarContadoresStatusPedidos(listaPedidosGeral);
        filtrarERenderizarTabelaPedidos();

        const dashboardVisivel = document.getElementById('secao-dashboard')?.classList.contains('ativa');
        if (dashboardVisivel && typeof atualizarDashboard === 'function') atualizarDashboard();
    } catch (e) {
        console.error('Erro ao atualizar status do pedido:', e);
        alert(e.message || 'Falha ao atualizar status do pedido.');
        filtrarERenderizarTabelaPedidos();
    } finally {
        alterandoStatusPedido = false;
    }
}
window.atualizarStatusPedidoAdmin = atualizarStatusPedidoAdmin;

async function excluirPedidoAdmin(idPedido) {
    const pedido = listaPedidosGeral.find(p => String(p.id) === String(idPedido));
    const status = normalizarStatus(pedido && pedido.status);
    const devolveEstoque = status === 'pendente' || status === 'separacao';

    const aviso = devolveEstoque
        ? `Excluir o pedido #${idPedido}? As peças voltarão para o estoque.`
        : `Deseja realmente excluir o pedido #${idPedido}? Esta ação não pode ser desfeita.`;
    if (!confirm(aviso)) return;

    try {
        const resultado = await chamarApiEstoque({ acao: 'excluir_pedido', pedidoId: parseInt(idPedido, 10) });
        if (resultado.aviso) alert(resultado.aviso);
        if (resultado.estoqueDevolvido && typeof sincronizarProdutosNeon === 'function') sincronizarProdutosNeon(true);

        listaPedidosGeral = listaPedidosGeral.filter(p => String(p.id) !== String(idPedido));
        atualizarContadoresStatusPedidos(listaPedidosGeral);
        filtrarERenderizarTabelaPedidos();
    } catch (e) {
        console.error('Erro ao excluir pedido:', e);
        alert(e.message || 'Falha ao excluir pedido.');
    }
}
window.excluirPedidoAdmin = excluirPedidoAdmin;

// ==========================================================================
// RECIBO PARA IMPRESSÃO
// ==========================================================================
function imprimirComprovantePedido(idPedido) {
    const pedido = listaPedidosGeral.find(p => String(p.id) === String(idPedido));
    if (!pedido) return;

    const { itens, extra: dadosExtra, formaPagamento, ehBalcao } = extrairDadosPedido(pedido);

    const idPedNum = parseInt(pedido.id, 10);
    const dataObj = pedido.criado_em ? new Date(pedido.criado_em) : new Date();
    const dataFmt = (isNaN(dataObj) ? new Date() : dataObj).toLocaleString('pt-BR');
    const endereco = tratarEnderecoVisual(dadosExtra.endereco_entrega || pedido.endereco);
    const whats = pedido.cliente_telefone || pedido.cliente_whatsapp || 'Não informado';
    const modalidade = ehBalcao ? 'Venda no Balcão' : (dadosExtra.tipo_envio === 'retirada' ? 'Retirada na Loja' : 'Entrega em Domicílio');

    const janelaImp = window.open('', '_blank', 'width=800,height=900');
    if (!janelaImp) {
        alert('Permita pop-ups no navegador para imprimir o comprovante.');
        return;
    }

    const itensHtml = itens.map(i => {
        const qtd = parseInt(i.quantidade || 1, 10) || 1;
        return `
            <tr>
                <td style="padding: 8px 4px; border-bottom: 1px solid #ddd;">
                    <strong>${escaparAdminPedidos(i.nome)}</strong><br>
                    <small style="color: #555;">Tam: ${escaparAdminPedidos(extrairTextoTamanho(i.tamanho))} | Cor: ${escaparAdminPedidos(extrairTextoCor(i.cor))}</small>
                </td>
                <td style="padding: 8px 4px; border-bottom: 1px solid #ddd; text-align: center;">${qtd}</td>
                <td style="padding: 8px 4px; border-bottom: 1px solid #ddd; text-align: right;">${formatarMoedaPedido(Number(i.preco || 0) * qtd)}</td>
            </tr>
        `;
    }).join('');

    janelaImp.document.write(`
        <!DOCTYPE html>
        <html lang="pt-BR">
        <head>
            <meta charset="UTF-8">
            <title>Comprovante Pedido #${idPedNum} - VR Modas</title>
            <style>
                body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; margin: 0; padding: 25px; color: #111; font-size: 13px; }
                .recibo-container { max-width: 480px; margin: 0 auto; border: 1px solid #ccc; padding: 20px; border-radius: 6px; }
                .topo { text-align: center; border-bottom: 2px solid #111; padding-bottom: 12px; margin-bottom: 15px; }
                .topo h1 { margin: 0; font-size: 22px; letter-spacing: 1px; }
                .topo p { margin: 4px 0 0 0; font-size: 12px; color: #555; }
                .dados-bloco { margin-bottom: 15px; font-size: 12.5px; line-height: 1.5; }
                table { width: 100%; border-collapse: collapse; margin-bottom: 15px; }
                th { text-align: left; border-bottom: 2px solid #333; padding: 6px 4px; font-size: 12px; text-transform: uppercase; }
                .total-bloco { display: flex; justify-content: space-between; font-size: 16px; font-weight: bold; border-top: 2px solid #111; padding-top: 10px; margin-bottom: 20px; }
                .rodape { text-align: center; font-size: 11px; color: #666; border-top: 1px dashed #bbb; padding-top: 10px; }
                @media print { body { padding: 0; } .recibo-container { border: none; padding: 0; } }
            </style>
        </head>
        <body>
            <div class="recibo-container">
                <div class="topo">
                    <h1>VR MODAS</h1>
                    <p>Comprovante de Compra - Pedido #${idPedNum}</p>
                    <small style="color: #777;">Emissão: ${escaparAdminPedidos(dataFmt)}</small>
                </div>
                <div class="dados-bloco">
                    <div><strong>Cliente:</strong> ${escaparAdminPedidos(pedido.cliente_nome || 'Cliente')}</div>
                    <div><strong>Contato / Whats:</strong> ${escaparAdminPedidos(whats)}</div>
                    <div><strong>Modalidade:</strong> ${modalidade}</div>
                    ${ehBalcao ? '' : `<div><strong>Endereço:</strong> ${escaparAdminPedidos(endereco)}</div>`}
                    <div><strong>Pagamento:</strong> ${escaparAdminPedidos(nomeFormaPagamento(formaPagamento).replace(/^\S+\s/, ''))} | <strong>Status:</strong> ${escaparAdminPedidos(pedido.status || 'Pendente')}</div>
                    ${Number(dadosExtra.desconto_aplicado) > 0 ? `<div><strong>Desconto:</strong> ${formatarMoedaPedido(dadosExtra.desconto_aplicado)}</div>` : ''}
                </div>
                <table>
                    <thead>
                        <tr>
                            <th>Item / Variação</th>
                            <th style="text-align: center;">Qtd</th>
                            <th style="text-align: right;">Total</th>
                        </tr>
                    </thead>
                    <tbody>${itensHtml}</tbody>
                </table>
                <div class="total-bloco">
                    <span>Total do Pedido:</span>
                    <span>${formatarMoedaPedido(pedido.total)}</span>
                </div>
                <div class="rodape"><p>Obrigada por escolher a VR Modas!</p></div>
            </div>
            <script>window.onload = function () { window.print(); };<\/script>
        </body>
        </html>
    `);
    janelaImp.document.close();
}
window.imprimirComprovantePedido = imprimirComprovantePedido;

document.addEventListener('DOMContentLoaded', () => {
    // A lista carrega quando a aba "Pedidos" é aberta (core.js)
    iniciarMonitoramentoPedidosCelular();

    const botoesStatus = document.querySelectorAll('#abas-status-pedidos .btn-aba-cat');
    botoesStatus.forEach(btn => {
        btn.addEventListener('click', () => {
            botoesStatus.forEach(b => b.classList.remove('ativo'));
            btn.classList.add('ativo');
            filtroStatusPedidoAtivo = btn.getAttribute('data-status') || 'todos';
            filtrarERenderizarTabelaPedidos();
        });
    });
});