// ==========================================================================
// VR MODAS - RELATÓRIOS, INTERVALOS & FECHAMENTO DE CAIXA (COMPACTO MOBILE)
// js/admin/relatorios.js
// ==========================================================================

let modoIntervaloAtivo = 'hoje';
let dataInicioRelatorio = obterDataLocalHoje();
let dataFimRelatorio = obterDataLocalHoje();
let pedidosFiltradosPeriodo = [];
let numeroBuscaRelatorio = 0;

// Função de proteção compartilhada (js/db.js)
const escaparAdminRelatorios = vrEscaparHtml;

const NOMES_FORMA_RELATORIO = {
    PIX: 'Pix',
    CREDITO: 'Crédito',
    DEBITO: 'Débito',
    DINHEIRO: 'Dinheiro'
};

function formatarMoedaRelatorio(valor) {
    return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function obterDataLocalHoje() {
    return formatarDataParaIso(new Date());
}

function formatarDataParaIso(d) {
    const ano = d.getFullYear();
    const mes = String(d.getMonth() + 1).padStart(2, '0');
    const dia = String(d.getDate()).padStart(2, '0');
    return `${ano}-${mes}-${dia}`;
}

function formatarDataBr(dataIso) {
    if (!dataIso) return '';
    const partes = String(dataIso).split('-');
    if (partes.length === 3) return `${partes[2]}/${partes[1]}/${partes[0]}`;
    return dataIso;
}

// Converte o período (no fuso do celular/PC) em horários exatos.
// Assim uma venda às 22h não "pula" para o dia seguinte.
function limitesPeriodoLocal(inicioIso, fimIso) {
    const [a1, m1, d1] = inicioIso.split('-').map(Number);
    const [a2, m2, d2] = fimIso.split('-').map(Number);
    const inicio = new Date(a1, m1 - 1, d1, 0, 0, 0, 0);
    const fim = new Date(a2, m2 - 1, d2 + 1, 0, 0, 0, 0); // início do dia seguinte
    return { inicio: inicio.toISOString(), fim: fim.toISOString() };
}

// Classifica a forma de pagamento em um dos 4 grupos
function chaveFormaPagamento(forma) {
    const f = String(forma || 'PIX').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (f.includes('DINHEIRO')) return 'DINHEIRO';
    if (f.includes('CREDITO')) return 'CREDITO';
    if (f.includes('DEBITO')) return 'DEBITO';
    return 'PIX';
}

function statusNormalizadoRelatorio(status) {
    return String(status || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

// Lê um pedido vindo da consulta leve OU da consulta completa (reserva)
function lerPedidoRelatorio(p) {
    let itens = [];
    let forma = 'PIX';
    let origem = '';

    if (p.itens_resumo !== undefined) {
        // Consulta leve: o banco já devolveu código, nome, quantidade, cor, tamanho e preço
        try {
            itens = typeof p.itens_resumo === 'string' ? JSON.parse(p.itens_resumo) : p.itens_resumo;
        } catch (e) {
            itens = [];
        }
        if (!Array.isArray(itens)) itens = [];
        forma = p.forma_json || 'PIX';
        origem = p.origem || '';
    } else {
        try {
            const raw = typeof p.itens === 'string' ? JSON.parse(p.itens) : (p.itens || {});
            if (Array.isArray(raw)) {
                itens = raw;
            } else {
                itens = Array.isArray(raw.itens) ? raw.itens : [];
                forma = raw.forma_pagamento || p.forma_pagamento || 'PIX';
                origem = raw.origem || (raw.tipo_envio === 'balcao' ? 'balcao' : '');
            }
        } catch (e) {
            itens = [];
        }
    }

    const statusNorm = statusNormalizadoRelatorio(p.status);
    return {
        id: parseInt(p.id, 10),
        cliente: p.cliente_nome || 'Cliente',
        status: p.status || 'Pendente',
        total: Number(p.total || p.valor_total || 0),
        criadoEm: p.criado_em,
        itens,
        formaChave: chaveFormaPagamento(forma),
        ehBalcao: origem === 'balcao',
        concluido: statusNorm.includes('concluid') || statusNorm.includes('pago'),
        cancelado: statusNorm.includes('cancel')
    };
}

// Texto das peças: "1x Camisa Wover (Preto, Tam P)"
function textoPecasRelatorio(itens, separador = ', ') {
    return itens.map(i => {
        const cor = i.cor && typeof i.cor === 'object' ? (i.cor.nome || i.cor.cor || '') : (i.cor || '');
        const tam = i.tamanho && typeof i.tamanho === 'object' ? (i.tamanho.tamanho || '') : (i.tamanho || '');
        const detalhes = [cor, tam ? `Tam ${tam}` : ''].filter(Boolean).join(', ');
        return `${parseInt(i.quantidade, 10) || 1}x ${i.nome || 'Peça'}${detalhes ? ` (${detalhes})` : ''}`;
    }).join(separador);
}

// Soma tudo do período (usado na tela E no fechamento impresso)
function calcularResumoPeriodo(pedidos) {
    const r = {
        faturamento: 0,
        concluidos: 0,
        pecas: 0,
        pix: 0,
        credito: 0,
        debito: 0,
        dinheiro: 0,
        balcao: 0,
        site: 0,
        qtdBalcao: 0,
        qtdSite: 0
    };

    pedidos.forEach(p => {
        if (!p.concluido) return;

        r.faturamento += p.total;
        r.concluidos++;
        p.itens.forEach(i => { r.pecas += parseInt(i.quantidade || 1, 10) || 1; });

        if (p.formaChave === 'DINHEIRO') r.dinheiro += p.total;
        else if (p.formaChave === 'CREDITO') r.credito += p.total;
        else if (p.formaChave === 'DEBITO') r.debito += p.total;
        else r.pix += p.total;

        if (p.ehBalcao) { r.balcao += p.total; r.qtdBalcao++; }
        else { r.site += p.total; r.qtdSite++; }
    });

    r.ticketMedio = r.concluidos > 0 ? r.faturamento / r.concluidos : 0;
    return r;
}

function caixaPagamento(rotulo, id, cor) {
    return `
        <div style="background: #161616; padding: 8px; border-radius: 6px; border: 1px solid #2a2a2a; text-align: center;">
            <small style="color: #777; font-size: 10px; display: block;">${rotulo}</small>
            <strong id="${id}" style="font-size: 13.5px; color: ${cor};">R$ 0,00</strong>
        </div>
    `;
}

function botaoPeriodo(periodo, rotulo, ativo) {
    return `<button type="button" class="btn-filtro-periodo${ativo ? ' ativo' : ''}" data-periodo="${periodo}" style="background: ${ativo ? 'var(--dourado, #d4af37)' : '#181818'}; color: ${ativo ? '#000' : '#fff'}; border: 1px solid ${ativo ? 'var(--dourado, #d4af37)' : '#333'}; padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer;">${rotulo}</button>`;
}

function injetarEstruturaRelatorios() {
    const container = document.getElementById('secao-relatorios');
    if (!container || container.innerHTML.trim() !== '') return;

    container.innerHTML = `
        <div class="admin-card" style="padding: 16px 14px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 16px;">
                <div>
                    <h2 style="margin: 0; font-size: 17px;">📅 Relatório de Vendas & Caixa</h2>
                    <p class="subtexto-card" style="margin: 3px 0 0 0; font-size: 12px;">Site + Balcão, consolidados por período.</p>
                </div>
                <button type="button" id="btn-imprimir-fechamento-dia" style="background: var(--dourado, #d4af37); color: #000; border: none; padding: 8px 14px; border-radius: 6px; font-weight: 700; font-size: 11.5px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px;">
                    🖨️ Imprimir Fechamento
                </button>
            </div>

            <div style="background: #0e0e0e; border: 1px solid #242424; padding: 12px; border-radius: 8px; margin-bottom: 16px;">
                <label for="filtro-data-relatorio" style="font-size: 10.5px; text-transform: uppercase; color: var(--dourado, #d4af37); font-weight: 700; display: block; margin-bottom: 8px;">Filtrar Período:</label>

                <div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center;">
                    ${botaoPeriodo('hoje', 'Hoje', true)}
                    ${botaoPeriodo('ontem', 'Ontem', false)}
                    ${botaoPeriodo('7dias', '7 Dias', false)}
                    ${botaoPeriodo('15dias', '15 Dias', false)}
                    ${botaoPeriodo('30dias', '30 Dias', false)}

                    <div style="display: inline-flex; align-items: center; gap: 5px; margin-left: auto;">
                        <input type="date" id="filtro-data-relatorio" style="background: #181818; border: 1px solid #333; color: #fff; padding: 5px 8px; border-radius: 6px; font-size: 11px; font-weight: 700; font-family: 'Montserrat', sans-serif;">
                    </div>
                </div>

                <div id="aviso-periodo-atual" style="margin-top: 6px; font-size: 11px; color: #777;">
                    Período: <strong style="color: var(--dourado, #d4af37);" id="texto-periodo-vigente">Hoje</strong>
                </div>
            </div>

            <div class="dashboard-cards" style="margin-bottom: 16px; gap: 8px;">
                <div class="dash-card borda-dourada" style="padding: 12px 10px;">
                    <h3 style="font-size: 10px; margin-bottom: 6px;">Faturamento</h3>
                    <p id="relatorio-total-dia" style="font-size: 18px;">R$ 0,00</p>
                </div>
                <div class="dash-card borda-azul" style="padding: 12px 10px;">
                    <h3 style="font-size: 10px; margin-bottom: 6px;">Concluídos</h3>
                    <p id="relatorio-pedidos-dia" style="font-size: 18px;">0</p>
                </div>
                <div class="dash-card borda-verde" style="padding: 12px 10px;">
                    <h3 style="font-size: 10px; margin-bottom: 6px;">Peças Vendidas</h3>
                    <p id="relatorio-pecas-dia" style="font-size: 18px;">0 un</p>
                </div>
                <div class="dash-card borda-vermelha" style="padding: 12px 10px;">
                    <h3 style="font-size: 10px; margin-bottom: 6px;">Ticket Médio</h3>
                    <p id="relatorio-ticket-medio" style="font-size: 18px;">R$ 0,00</p>
                </div>
            </div>

            <div style="background: #101010; border: 1px solid #222; border-radius: 8px; padding: 12px; margin-bottom: 18px;">
                <h3 style="color: var(--dourado, #d4af37); font-size: 11.5px; margin: 0 0 8px 0; text-transform: uppercase;">💳 Formas de Pagamento</h3>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px;">
                    ${caixaPagamento('PIX', 'rel-pag-pix', '#4cd137')}
                    ${caixaPagamento('Crédito', 'rel-pag-credito', '#4a90e2')}
                    ${caixaPagamento('Débito', 'rel-pag-debito', '#e67e22')}
                    ${caixaPagamento('💵 Dinheiro', 'rel-pag-dinheiro', '#f1c40f')}
                </div>
                <div id="rel-origem-vendas" style="margin-top: 10px; padding-top: 8px; border-top: 1px dashed #2a2a2a; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 6px; font-size: 11.5px; color: #aaa;">
                    <span>🌐 Site: <strong id="rel-origem-site" style="color: #fff;">R$ 0,00</strong></span>
                    <span>🏪 Balcão: <strong id="rel-origem-balcao" style="color: #66bb6a;">R$ 0,00</strong></span>
                </div>
            </div>

            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                <h3 style="font-size: 13px; margin: 0; color: #ddd; text-transform: uppercase; letter-spacing: 0.5px;">📦 Extrato de Pedidos</h3>
                <span id="contagem-pedidos-box" style="font-size: 11px; color: #777;">0 registro(s)</span>
            </div>

            <div id="container-extrato-pedidos" style="background: #0d0d0d; border: 1px solid #222; border-radius: 8px; padding: 6px; max-height: 380px; overflow-y: auto; -webkit-overflow-scrolling: touch; display: flex; flex-direction: column; gap: 6px;">
                <p style="text-align: center; color: #777; font-size: 12px; padding: 20px 0; margin: 0;">Abra esta aba para carregar o extrato.</p>
            </div>
        </div>
    `;

    configurarEventosFiltros();
}

function desmarcarBotoesPeriodo(botoes) {
    botoes.forEach(b => {
        b.classList.remove('ativo');
        b.style.background = '#181818';
        b.style.color = '#fff';
        b.style.borderColor = '#333';
    });
}

function configurarEventosFiltros() {
    const botoesPeriodo = document.querySelectorAll('.btn-filtro-periodo');
    const inputData = document.getElementById('filtro-data-relatorio');
    const btnImprimir = document.getElementById('btn-imprimir-fechamento-dia');

    botoesPeriodo.forEach(btn => {
        btn.onclick = () => {
            desmarcarBotoesPeriodo(botoesPeriodo);
            btn.classList.add('ativo');
            btn.style.background = 'var(--dourado, #d4af37)';
            btn.style.color = '#000';
            btn.style.borderColor = 'var(--dourado, #d4af37)';

            definirIntervaloDatas(btn.getAttribute('data-periodo'));
            carregarRelatorioDataSelecionada();
        };
    });

    if (inputData) {
        inputData.value = dataInicioRelatorio;
        inputData.max = obterDataLocalHoje();
        inputData.onchange = (e) => {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) return;
            desmarcarBotoesPeriodo(botoesPeriodo);
            modoIntervaloAtivo = 'custom';
            dataInicioRelatorio = e.target.value;
            dataFimRelatorio = e.target.value;
            atualizarTextoPeriodoVigente(`Data: ${formatarDataBr(dataInicioRelatorio)}`);
            carregarRelatorioDataSelecionada();
        };
    }

    if (btnImprimir) btnImprimir.onclick = imprimirFechamentoDoDia;
}

function definirIntervaloDatas(periodo) {
    modoIntervaloAtivo = periodo;
    dataFimRelatorio = obterDataLocalHoje();

    const diasAtras = { '7dias': 6, '15dias': 14, '30dias': 29 };

    if (periodo === 'ontem') {
        const d = new Date();
        d.setDate(d.getDate() - 1);
        dataInicioRelatorio = formatarDataParaIso(d);
        dataFimRelatorio = dataInicioRelatorio;
        atualizarTextoPeriodoVigente(`Ontem (${formatarDataBr(dataInicioRelatorio)})`);
    } else if (diasAtras[periodo] !== undefined) {
        const d = new Date();
        d.setDate(d.getDate() - diasAtras[periodo]);
        dataInicioRelatorio = formatarDataParaIso(d);
        atualizarTextoPeriodoVigente(`Últimos ${diasAtras[periodo] + 1} dias (${formatarDataBr(dataInicioRelatorio)} até ${formatarDataBr(dataFimRelatorio)})`);
    } else {
        modoIntervaloAtivo = 'hoje';
        dataInicioRelatorio = dataFimRelatorio;
        atualizarTextoPeriodoVigente(`Hoje (${formatarDataBr(dataInicioRelatorio)})`);
    }

    const inputData = document.getElementById('filtro-data-relatorio');
    if (inputData) inputData.value = dataInicioRelatorio;
}

function atualizarTextoPeriodoVigente(texto) {
    const el = document.getElementById('texto-periodo-vigente');
    if (el) el.innerText = texto;
}

// Busca os pedidos do período. Primeiro tenta a consulta LEVE (sem fotos);
// se o banco recusar, usa a consulta completa como reserva.
async function buscarPedidosPeriodo(sql, inicio, fim) {
    try {
        return await sql`
            SELECT id, cliente_nome, status, total, criado_em,
                   itens::jsonb ->> 'forma_pagamento' AS forma_json,
                   itens::jsonb ->> 'origem' AS origem,
                   (
                       SELECT COALESCE(jsonb_agg(jsonb_build_object(
                           'nome', e ->> 'nome',
                           'quantidade', e ->> 'quantidade',
                           'cor', e ->> 'cor',
                           'tamanho', e ->> 'tamanho',
                           'preco', e ->> 'preco',
                           'idProduto', COALESCE(e ->> 'idProduto', e ->> 'id')
                       )), '[]'::jsonb)
                       FROM jsonb_array_elements(
                           CASE WHEN jsonb_typeof(itens::jsonb) = 'array' THEN itens::jsonb
                                ELSE COALESCE(itens::jsonb -> 'itens', '[]'::jsonb) END
                       ) AS e
                   ) AS itens_resumo
            FROM pedidos
            WHERE criado_em >= ${inicio}::timestamptz
              AND criado_em < ${fim}::timestamptz
            ORDER BY id DESC;
        `;
    } catch (e) {
        console.warn('Consulta leve do relatório indisponível, usando completa:', e.message);
        return await sql`
            SELECT * FROM pedidos
            WHERE criado_em >= ${inicio}::timestamptz
              AND criado_em < ${fim}::timestamptz
            ORDER BY id DESC;
        `;
    }
}

async function carregarRelatorioDataSelecionada() {
    injetarEstruturaRelatorios();

    const minhaBusca = ++numeroBuscaRelatorio;
    const containerExtrato = document.getElementById('container-extrato-pedidos');
    const elContagem = document.getElementById('contagem-pedidos-box');

    if (containerExtrato) {
        containerExtrato.innerHTML = `<p style="text-align: center; color: #777; font-size: 12px; padding: 20px 0; margin: 0;">Buscando vendas...</p>`;
    }

    try {
        const sql = await getSql();
        const { inicio, fim } = limitesPeriodoLocal(dataInicioRelatorio, dataFimRelatorio);
        const linhas = await buscarPedidosPeriodo(sql, inicio, fim);

        // Se o usuário trocou de período durante a busca, ignora este resultado
        if (minhaBusca !== numeroBuscaRelatorio) return;

        pedidosFiltradosPeriodo = (Array.isArray(linhas) ? linhas : []).map(lerPedidoRelatorio);
        const r = calcularResumoPeriodo(pedidosFiltradosPeriodo);

        const definir = (id, texto) => {
            const el = document.getElementById(id);
            if (el) el.innerText = texto;
        };

        definir('relatorio-total-dia', formatarMoedaRelatorio(r.faturamento));
        definir('relatorio-pedidos-dia', String(r.concluidos));
        definir('relatorio-pecas-dia', `${r.pecas} un`);
        definir('relatorio-ticket-medio', formatarMoedaRelatorio(r.ticketMedio));
        definir('rel-pag-pix', formatarMoedaRelatorio(r.pix));
        definir('rel-pag-credito', formatarMoedaRelatorio(r.credito));
        definir('rel-pag-debito', formatarMoedaRelatorio(r.debito));
        definir('rel-pag-dinheiro', formatarMoedaRelatorio(r.dinheiro));
        definir('rel-origem-site', `${formatarMoedaRelatorio(r.site)} (${r.qtdSite})`);
        definir('rel-origem-balcao', `${formatarMoedaRelatorio(r.balcao)} (${r.qtdBalcao})`);

        if (elContagem) elContagem.innerText = `${pedidosFiltradosPeriodo.length} registro(s)`;
        if (!containerExtrato) return;

        if (pedidosFiltradosPeriodo.length === 0) {
            containerExtrato.innerHTML = `<p style="text-align: center; color: #777; font-size: 12px; padding: 25px 0; margin: 0;">Nenhum pedido no período selecionado.</p>`;
            return;
        }

        containerExtrato.innerHTML = pedidosFiltradosPeriodo.map(p => {
            const dataObj = p.criadoEm ? new Date(p.criadoEm) : null;
            const hora = dataObj && !isNaN(dataObj) ? dataObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '--:--';
            const diaCurto = dataObj && !isNaN(dataObj) && dataInicioRelatorio !== dataFimRelatorio
                ? `${dataObj.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} `
                : '';

            const resumoPecas = escaparAdminRelatorios(textoPecasRelatorio(p.itens) || 'Peça');
            const corBadge = p.cancelado ? '#ff4d4d' : (p.concluido ? '#4cd137' : '#e67e22');
            const bgBadge = p.cancelado ? 'rgba(255,77,77,0.1)' : (p.concluido ? 'rgba(76,209,55,0.1)' : 'rgba(230,126,34,0.1)');
            const seloBalcao = p.ehBalcao
                ? '<span style="font-size: 10px; padding: 1px 5px; border-radius: 3px; background: rgba(76,175,80,0.15); color: #66bb6a; border: 1px solid rgba(76,175,80,0.4); font-weight: 700;">🏪 Balcão</span>'
                : '';

            return `
                <div style="background: #141414; border: 1px solid #242424; border-radius: 6px; padding: 9px 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                    <div style="flex: 1; min-width: 0;">
                        <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 2px; flex-wrap: wrap;">
                            <strong style="color: var(--dourado, #d4af37); font-size: 12.5px;">#${p.id}</strong>
                            <span style="color: #777; font-size: 11px;">• ${escaparAdminRelatorios(diaCurto + hora)}</span>
                            <span style="font-size: 10px; padding: 1px 5px; border-radius: 3px; background: #222; color: #aaa; text-transform: uppercase;">${escaparAdminRelatorios(NOMES_FORMA_RELATORIO[p.formaChave])}</span>
                            ${seloBalcao}
                        </div>
                        <div style="font-size: 12px; font-weight: 600; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                            ${escaparAdminRelatorios(p.cliente)}
                        </div>
                        <div style="font-size: 11px; color: #888; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                            ${resumoPecas}
                        </div>
                    </div>

                    <div style="text-align: right; flex-shrink: 0;">
                        <div style="color: var(--dourado, #d4af37); font-weight: 700; font-size: 13.5px; margin-bottom: 3px;">
                            ${formatarMoedaRelatorio(p.total)}
                        </div>
                        <span style="font-size: 10px; font-weight: 700; color: ${corBadge}; background: ${bgBadge}; border: 1px solid ${corBadge}; padding: 2px 6px; border-radius: 4px; display: inline-block;">
                            ${escaparAdminRelatorios(p.status)}
                        </span>
                    </div>
                </div>
            `;
        }).join('');
    } catch (e) {
        if (minhaBusca !== numeroBuscaRelatorio) return;
        console.error('Erro ao carregar relatório do período:', e);
        if (containerExtrato) {
            containerExtrato.innerHTML = `<p style="color: #ff5252; text-align: center; padding: 15px; font-size: 12px; margin: 0;">Falha: ${escaparAdminRelatorios(e.message)}</p>`;
        }
    }
}
window.carregarRelatorioDataSelecionada = carregarRelatorioDataSelecionada;

// Separa os dados de uma peça (aceita os formatos antigos e novos)
function dadosPecaRelatorio(i) {
    const cor = i.cor && typeof i.cor === 'object' ? (i.cor.nome || i.cor.cor || '') : (i.cor || '');
    const tam = i.tamanho && typeof i.tamanho === 'object' ? (i.tamanho.tamanho || '') : (i.tamanho || '');
    const qtd = parseInt(i.quantidade, 10) || 1;
    const preco = Number(i.preco) || 0;
    const codigo = i.idProduto || i.id_produto || i.produto_id || i.id || '';
    return {
        codigo: codigo ? `#${codigo}` : '-',
        nome: i.nome || 'Peça',
        cor: cor || 'Padrão',
        tamanho: tam || 'Único',
        qtd,
        preco,
        subtotal: preco * qtd
    };
}

function imprimirFechamentoDoDia() {
    if (!pedidosFiltradosPeriodo || pedidosFiltradosPeriodo.length === 0) {
        alert('Não há vendas no período selecionado para emitir fechamento.');
        return;
    }

    const r = calcularResumoPeriodo(pedidosFiltradosPeriodo);
    const esc = escaparAdminRelatorios;
    const moeda = formatarMoedaRelatorio;

    // 1) Cada venda com a tabela completa das peças
    const blocosVendas = pedidosFiltradosPeriodo.map(p => {
        const dataObj = p.criadoEm ? new Date(p.criadoEm) : null;
        const dataHora = dataObj && !isNaN(dataObj)
            ? dataObj.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
            : '';
        const pecas = p.itens.map(dadosPecaRelatorio);

        const linhasPecas = pecas.length
            ? pecas.map(d => `
                <tr>
                    <td>${esc(d.codigo)}</td>
                    <td>${esc(d.nome)}</td>
                    <td>${esc(d.cor)}</td>
                    <td class="c">${esc(d.tamanho)}</td>
                    <td class="c">${d.qtd}</td>
                    <td class="d">${d.preco ? moeda(d.preco) : '-'}</td>
                    <td class="d">${d.preco ? moeda(d.subtotal) : '-'}</td>
                </tr>
            `).join('')
            : '<tr><td colspan="7" style="color:#888;">Peças não descritas neste pedido.</td></tr>';

        const somaPecas = pecas.reduce((acc, d) => acc + d.subtotal, 0);
        const desconto = somaPecas > p.total + 0.009 ? somaPecas - p.total : 0;

        return `
            <div class="venda ${p.cancelado ? 'cancelada' : ''}">
                <div class="venda-topo">
                    <span><strong>Pedido #${p.id}</strong> • ${esc(dataHora)} • ${p.ehBalcao ? '🏪 Balcão' : '🌐 Site'}</span>
                    <span><strong>${moeda(p.total)}</strong></span>
                </div>
                <div class="venda-info">
                    Cliente: <strong>${esc(p.cliente)}</strong> &nbsp;|&nbsp;
                    Pagamento: <strong>${esc(NOMES_FORMA_RELATORIO[p.formaChave])}</strong> &nbsp;|&nbsp;
                    Status: <strong>${esc(p.status)}</strong>
                    ${desconto > 0 ? ` &nbsp;|&nbsp; Desconto/Frete: <strong>${moeda(desconto)}</strong>` : ''}
                </div>
                <table class="pecas">
                    <thead>
                        <tr>
                            <th>Cód.</th>
                            <th>Produto</th>
                            <th>Cor</th>
                            <th class="c">Tam.</th>
                            <th class="c">Qtd</th>
                            <th class="d">Valor un.</th>
                            <th class="d">Subtotal</th>
                        </tr>
                    </thead>
                    <tbody>${linhasPecas}</tbody>
                </table>
            </div>
        `;
    }).join('');

    // 2) Resumo das peças vendidas (só pedidos concluídos)
    const mapaPecas = {};
    pedidosFiltradosPeriodo.filter(p => p.concluido).forEach(p => {
        p.itens.map(dadosPecaRelatorio).forEach(d => {
            const chave = `${d.codigo}|${d.nome}|${d.cor}|${d.tamanho}`;
            if (!mapaPecas[chave]) mapaPecas[chave] = { ...d, qtd: 0, subtotal: 0 };
            mapaPecas[chave].qtd += d.qtd;
            mapaPecas[chave].subtotal += d.subtotal;
        });
    });
    const resumoPecas = Object.values(mapaPecas).sort((a, b) => b.qtd - a.qtd);
    const linhasResumo = resumoPecas.length
        ? resumoPecas.map(d => `
            <tr>
                <td>${esc(d.codigo)}</td>
                <td>${esc(d.nome)}</td>
                <td>${esc(d.cor)}</td>
                <td class="c">${esc(d.tamanho)}</td>
                <td class="c">${d.qtd}</td>
                <td class="d">${d.subtotal ? moeda(d.subtotal) : '-'}</td>
            </tr>
        `).join('')
        : '<tr><td colspan="6" style="color:#888;">Nenhuma peça em pedidos concluídos.</td></tr>';

    const periodoStr = dataInicioRelatorio === dataFimRelatorio
        ? formatarDataBr(dataInicioRelatorio)
        : `${formatarDataBr(dataInicioRelatorio)} até ${formatarDataBr(dataFimRelatorio)}`;

    const win = window.open('', '_blank', 'width=900,height=900');
    if (!win) {
        alert('Permita pop-ups no navegador para imprimir o fechamento.');
        return;
    }

    win.document.write(`
        <!DOCTYPE html>
        <html lang="pt-BR">
        <head>
            <meta charset="UTF-8">
            <title>Fechamento de Caixa - VR Modas - ${esc(periodoStr)}</title>
            <style>
                body { font-family: 'Helvetica Neue', Arial, sans-serif; padding: 25px; color: #111; font-size: 12.5px; }
                .recibo { max-width: 760px; margin: 0 auto; border: 1px solid #ccc; padding: 20px; border-radius: 6px; }
                h1 { margin: 0; font-size: 20px; text-align: center; }
                h3 { margin: 18px 0 8px 0; font-size: 14px; border-bottom: 2px solid #111; padding-bottom: 4px; }
                .sub { text-align: center; color: #666; font-size: 12px; margin-top: 4px; margin-bottom: 16px; }
                .totais { background: #f8f8f8; padding: 12px; border: 1px solid #e0e0e0; border-radius: 6px; line-height: 1.6; }
                table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
                th { text-align: left; background: #eee; padding: 5px 6px; border-bottom: 1px solid #ccc; }
                td { padding: 5px 6px; border-bottom: 1px solid #e5e5e5; }
                .c { text-align: center; }
                .d { text-align: right; white-space: nowrap; }
                .venda { border: 1px solid #ddd; border-radius: 6px; padding: 10px; margin-bottom: 10px; page-break-inside: avoid; }
                .venda.cancelada { opacity: 0.55; }
                .venda-topo { display: flex; justify-content: space-between; gap: 10px; font-size: 13px; margin-bottom: 4px; }
                .venda-info { font-size: 11.5px; color: #444; margin-bottom: 8px; }
                @media print { body { padding: 0; } .recibo { border: none; padding: 0; } }
            </style>
        </head>
        <body>
            <div class="recibo">
                <h1>VR MODAS - FECHAMENTO DE CAIXA</h1>
                <div class="sub">Período: ${esc(periodoStr)} | Emissão: ${esc(new Date().toLocaleString('pt-BR'))}</div>

                <div class="totais">
                    <div><strong>Faturamento Total Concluído:</strong> ${moeda(r.faturamento)}</div>
                    <div><strong>Vendas Concluídas:</strong> ${r.concluidos} | <strong>Total de Peças:</strong> ${r.pecas} un | <strong>Ticket Médio:</strong> ${moeda(r.ticketMedio)}</div>
                    <hr style="border: 0; border-top: 1px dashed #ccc; margin: 8px 0;">
                    <div>• <strong>PIX:</strong> ${moeda(r.pix)}</div>
                    <div>• <strong>Cartão de Crédito:</strong> ${moeda(r.credito)}</div>
                    <div>• <strong>Cartão de Débito:</strong> ${moeda(r.debito)}</div>
                    <div>• <strong>Dinheiro:</strong> ${moeda(r.dinheiro)}</div>
                    <hr style="border: 0; border-top: 1px dashed #ccc; margin: 8px 0;">
                    <div>🌐 <strong>Vendas no Site:</strong> ${moeda(r.site)} (${r.qtdSite})</div>
                    <div>🏪 <strong>Vendas no Balcão:</strong> ${moeda(r.balcao)} (${r.qtdBalcao})</div>
                </div>

                <h3>👗 Peças Vendidas no Período (pedidos concluídos)</h3>
                <table>
                    <thead>
                        <tr>
                            <th>Cód.</th>
                            <th>Produto</th>
                            <th>Cor</th>
                            <th class="c">Tam.</th>
                            <th class="c">Qtd</th>
                            <th class="d">Total</th>
                        </tr>
                    </thead>
                    <tbody>${linhasResumo}</tbody>
                </table>

                <h3>📦 Detalhe de Cada Venda</h3>
                ${blocosVendas}

                <p style="font-size: 11px; color: #777; margin-top: 10px;">Só pedidos "Concluído" entram nos totais. Pedidos cancelados aparecem apagados.</p>
            </div>
            <script>window.onload = function () { window.print(); };<\/script>
        </body>
        </html>
    `);
    win.document.close();
}

document.addEventListener('DOMContentLoaded', () => {
    // Só monta a tela; os dados carregam quando a aba "Relatórios" é aberta (core.js)
    injetarEstruturaRelatorios();
    definirIntervaloDatas('hoje');
});