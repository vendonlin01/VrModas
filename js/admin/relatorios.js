// ==========================================================================
// VR MODAS - RELATÓRIOS, INTERVALOS & FECHAMENTO DE CAIXA (COMPACTO MOBILE)
// js/admin/relatorios.js
// ==========================================================================

let modoIntervaloAtivo = 'hoje';
let dataInicioRelatorio = obterDataLocalHoje();
let dataFimRelatorio = obterDataLocalHoje();
let pedidosFiltradosPeriodo = [];
let relatorioJaIniciado = false;
let numeroBuscaRelatorio = 0;

// Função de proteção compartilhada (js/db.js)
const escaparAdminRelatorios = vrEscaparHtml;

function formatarMoedaRel(valor) {
    return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatarDataParaIso(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function obterDataLocalHoje() {
    return formatarDataParaIso(new Date());
}

function formatarDataBr(dataIso) {
    if (!dataIso) return '';
    const partes = String(dataIso).split('-');
    return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : dataIso;
}

function normalizarTexto(txt) {
    return String(txt || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function ehConcluidoRel(status) {
    const s = normalizarTexto(status);
    return s.includes('concluid') || s.includes('pago');
}

function ehCanceladoRel(status) {
    return normalizarTexto(status).includes('cancel');
}

// Converte qualquer formato de pedido (resumido ou completo) no mesmo padrão
function normalizarLinhaRelatorio(p) {
    let pecas = p.total_pecas !== undefined && p.total_pecas !== null ? parseInt(p.total_pecas, 10) || 0 : null;
    let resumo = p.resumo_pecas !== undefined ? String(p.resumo_pecas || '') : null;
    let forma = p.forma_pagamento || null;

    if (pecas === null || resumo === null) {
        let itens = [];
        try {
            const raw = typeof p.itens === 'string' ? JSON.parse(p.itens) : (p.itens || {});
            if (Array.isArray(raw)) itens = raw;
            else {
                itens = Array.isArray(raw.itens) ? raw.itens : [];
                forma = forma || raw.forma_pagamento;
            }
        } catch (e) { itens = []; }

        pecas = itens.reduce((acc, i) => acc + (parseInt(i.quantidade || 1, 10) || 1), 0);
        resumo = itens.map(i => `${i.quantidade || 1}x ${i.nome}`).join(', ');
    }

    const data = p.criado_em ? new Date(p.criado_em) : null;

    return {
        id: parseInt(p.id, 10),
        cliente: p.cliente_nome || 'Cliente',
        status: p.status || 'Pendente',
        total: Number(p.total || 0),
        data: data && !isNaN(data) ? data : null,
        forma: String(forma || 'PIX').toUpperCase(),
        pecas,
        resumo: resumo || 'Peça'
    };
}

// Uma única conta para a tela e para a impressão
function calcularResumoPeriodo(pedidos) {
    const r = { faturamento: 0, concluidos: 0, pecas: 0, pix: 0, credito: 0, debito: 0 };

    pedidos.forEach(p => {
        if (!ehConcluidoRel(p.status)) return;
        r.faturamento += p.total;
        r.concluidos++;
        r.pecas += p.pecas;

        const forma = normalizarTexto(p.forma).toUpperCase();
        if (forma.includes('CREDITO')) r.credito += p.total;
        else if (forma.includes('DEBITO')) r.debito += p.total;
        else r.pix += p.total;
    });

    r.ticketMedio = r.concluidos > 0 ? r.faturamento / r.concluidos : 0;
    return r;
}

function injetarEstruturaRelatorios() {
    const container = document.getElementById('secao-relatorios');
    if (!container || container.innerHTML.trim() !== '') return;

    const botaoPeriodo = (id, texto, ativo) => `
        <button type="button" class="btn-filtro-periodo ${ativo ? 'ativo' : ''}" data-periodo="${id}" style="background: ${ativo ? 'var(--dourado, #d4af37)' : '#181818'}; color: ${ativo ? '#000' : '#fff'}; border: 1px solid ${ativo ? 'var(--dourado, #d4af37)' : '#333'}; padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer;">${texto}</button>
    `;

    const cartao = (classe, titulo, id, valor) => `
        <div class="dash-card ${classe}" style="padding: 12px 10px;">
            <h3 style="font-size: 10px; margin-bottom: 6px;">${titulo}</h3>
            <p id="${id}" style="font-size: 18px;">${valor}</p>
        </div>
    `;

    const caixaPagamento = (rotulo, id, cor) => `
        <div style="background: #161616; padding: 8px; border-radius: 6px; border: 1px solid #2a2a2a; text-align: center;">
            <small style="color: #777; font-size: 10px; display: block;">${rotulo}</small>
            <strong id="${id}" style="font-size: 13.5px; color: ${cor};">R$ 0,00</strong>
        </div>
    `;

    container.innerHTML = `
        <div class="admin-card" style="padding: 16px 14px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 16px;">
                <div>
                    <h2 style="margin: 0; font-size: 17px;">📅 Relatório de Vendas & Caixa</h2>
                    <p class="subtexto-card" style="margin: 3px 0 0 0; font-size: 12px;">Métricas consolidadas por período da VR Modas.</p>
                </div>
                <button type="button" id="btn-imprimir-fechamento-dia" style="background: var(--dourado, #d4af37); color: #000; border: none; padding: 8px 14px; border-radius: 6px; font-weight: 700; font-size: 11.5px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px;">🖨️ Imprimir Fechamento</button>
            </div>

            <div style="background: #0e0e0e; border: 1px solid #242424; padding: 12px; border-radius: 8px; margin-bottom: 16px;">
                <label style="font-size: 10.5px; text-transform: uppercase; color: var(--dourado, #d4af37); font-weight: 700; display: block; margin-bottom: 8px;">Filtrar Período:</label>
                <div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center;">
                    ${botaoPeriodo('hoje', 'Hoje', true)}
                    ${botaoPeriodo('ontem', 'Ontem', false)}
                    ${botaoPeriodo('7dias', '7 Dias', false)}
                    ${botaoPeriodo('15dias', '15 Dias', false)}
                    ${botaoPeriodo('30dias', '30 Dias', false)}
                    <div style="display: inline-flex; align-items: center; gap: 5px; margin-left: auto;">
                        <input type="date" id="filtro-data-relatorio" aria-label="Escolher data" style="background: #181818; border: 1px solid #333; color: #fff; padding: 5px 8px; border-radius: 6px; font-size: 11px; font-weight: 700; font-family: 'Montserrat', sans-serif;">
                    </div>
                </div>
                <div style="margin-top: 6px; font-size: 11px; color: #777;">
                    Período: <strong style="color: var(--dourado, #d4af37);" id="texto-periodo-vigente">Hoje</strong>
                </div>
            </div>

            <div class="dashboard-cards" style="margin-bottom: 16px; gap: 8px;">
                ${cartao('borda-dourada', 'Faturamento', 'relatorio-total-dia', 'R$ 0,00')}
                ${cartao('borda-azul', 'Concluídos', 'relatorio-pedidos-dia', '0')}
                ${cartao('borda-verde', 'Peças Vendidas', 'relatorio-pecas-dia', '0 un')}
                ${cartao('borda-vermelha', 'Ticket Médio', 'relatorio-ticket-medio', 'R$ 0,00')}
            </div>

            <div style="background: #101010; border: 1px solid #222; border-radius: 8px; padding: 12px; margin-bottom: 18px;">
                <h3 style="color: var(--dourado, #d4af37); font-size: 11.5px; margin: 0 0 8px 0; text-transform: uppercase;">💳 Formas de Pagamento</h3>
                <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;">
                    ${caixaPagamento('PIX', 'rel-pag-pix', '#4cd137')}
                    ${caixaPagamento('Crédito', 'rel-pag-credito', '#4a90e2')}
                    ${caixaPagamento('Débito', 'rel-pag-debito', '#e67e22')}
                </div>
            </div>

            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                <h3 style="font-size: 13px; margin: 0; color: #ddd; text-transform: uppercase; letter-spacing: 0.5px;">📦 Extrato de Pedidos</h3>
                <span id="contagem-pedidos-box" style="font-size: 11px; color: #777;">0 registro(s)</span>
            </div>

            <div id="container-extrato-pedidos" style="background: #0d0d0d; border: 1px solid #222; border-radius: 8px; padding: 6px; max-height: 380px; overflow-y: auto; -webkit-overflow-scrolling: touch; display: flex; flex-direction: column; gap: 6px;">
                <p style="text-align: center; color: #777; font-size: 12px; padding: 20px 0; margin: 0;">Carregando extrato...</p>
            </div>
        </div>
    `;

    configurarEventosFiltros();
}

function marcarBotaoPeriodo(botaoAtivo) {
    document.querySelectorAll('.btn-filtro-periodo').forEach(b => {
        const ativo = b === botaoAtivo;
        b.classList.toggle('ativo', ativo);
        b.style.background = ativo ? 'var(--dourado, #d4af37)' : '#181818';
        b.style.color = ativo ? '#000' : '#fff';
        b.style.borderColor = ativo ? 'var(--dourado, #d4af37)' : '#333';
    });
}

function configurarEventosFiltros() {
    const inputData = document.getElementById('filtro-data-relatorio');
    const btnImprimir = document.getElementById('btn-imprimir-fechamento-dia');

    document.querySelectorAll('.btn-filtro-periodo').forEach(btn => {
        btn.onclick = () => {
            marcarBotaoPeriodo(btn);
            definirIntervaloDatas(btn.getAttribute('data-periodo'));
            carregarRelatorioDataSelecionada();
        };
    });

    if (inputData) {
        inputData.value = dataInicioRelatorio;
        inputData.max = obterDataLocalHoje();
        inputData.onchange = (e) => {
            if (!e.target.value) return;
            marcarBotaoPeriodo(null);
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

    const diasAtras = (n) => {
        const d = new Date();
        d.setDate(d.getDate() - n);
        return formatarDataParaIso(d);
    };

    if (periodo === 'hoje') {
        dataInicioRelatorio = dataFimRelatorio;
        atualizarTextoPeriodoVigente(`Hoje (${formatarDataBr(dataInicioRelatorio)})`);
    } else if (periodo === 'ontem') {
        dataInicioRelatorio = diasAtras(1);
        dataFimRelatorio = dataInicioRelatorio;
        atualizarTextoPeriodoVigente(`Ontem (${formatarDataBr(dataInicioRelatorio)})`);
    } else {
        const mapa = { '7dias': 7, '15dias': 15, '30dias': 30 };
        const dias = mapa[periodo] || 1;
        dataInicioRelatorio = diasAtras(dias - 1);
        atualizarTextoPeriodoVigente(`Últimos ${dias} dias (${formatarDataBr(dataInicioRelatorio)} até ${formatarDataBr(dataFimRelatorio)})`);
    }

    const inputData = document.getElementById('filtro-data-relatorio');
    if (inputData && periodo === 'hoje') inputData.value = dataInicioRelatorio;
}

function atualizarTextoPeriodoVigente(texto) {
    const el = document.getElementById('texto-periodo-vigente');
    if (el) el.innerText = texto;
}

// Busca com 1 dia de folga em cada ponta; o corte exato é feito no HORÁRIO LOCAL
async function buscarPedidosDoPeriodo(sql) {
    try {
        // Versão resumida: sem fotos nem itens completos
        return await sql`
            SELECT
                id, cliente_nome, status, total, criado_em,
                COALESCE(itens::jsonb ->> 'forma_pagamento', 'PIX') AS forma_pagamento,
                COALESCE((
                    SELECT SUM(COALESCE((x ->> 'quantidade')::int, 1))
                    FROM jsonb_array_elements(
                        CASE WHEN jsonb_typeof(itens::jsonb) = 'array'
                             THEN itens::jsonb
                             ELSE COALESCE(itens::jsonb -> 'itens', '[]'::jsonb) END
                    ) x
                ), 0) AS total_pecas,
                COALESCE((
                    SELECT string_agg(COALESCE(x ->> 'quantidade', '1') || 'x ' || COALESCE(x ->> 'nome', ''), ', ')
                    FROM jsonb_array_elements(
                        CASE WHEN jsonb_typeof(itens::jsonb) = 'array'
                             THEN itens::jsonb
                             ELSE COALESCE(itens::jsonb -> 'itens', '[]'::jsonb) END
                    ) x
                ), '') AS resumo_pecas
            FROM pedidos
            WHERE criado_em >= ${dataInicioRelatorio}::date - INTERVAL '1 day'
              AND criado_em < ${dataFimRelatorio}::date + INTERVAL '2 days'
            ORDER BY id DESC;
        `;
    } catch (erroResumo) {
        console.warn('Busca resumida indisponível, usando a completa:', erroResumo.message);
        return await sql`
            SELECT * FROM pedidos
            WHERE criado_em >= ${dataInicioRelatorio}::date - INTERVAL '1 day'
              AND criado_em < ${dataFimRelatorio}::date + INTERVAL '2 days'
            ORDER BY id DESC;
        `;
    }
}

async function carregarRelatorioDataSelecionada() {
    if (typeof adminTemPermissao === 'function' && !adminTemPermissao('dashboard')) return;

    injetarEstruturaRelatorios();
    if (!relatorioJaIniciado) {
        relatorioJaIniciado = true;
        definirIntervaloDatas('hoje');
    }

    const buscaAtual = ++numeroBuscaRelatorio;
    const containerExtrato = document.getElementById('container-extrato-pedidos');
    if (containerExtrato) {
        containerExtrato.innerHTML = `<p style="text-align: center; color: #777; font-size: 12px; padding: 20px 0; margin: 0;">Buscando vendas...</p>`;
    }

    try {
        const sql = await getSql();
        const linhas = await buscarPedidosDoPeriodo(sql);

        // Ignora respostas de cliques anteriores
        if (buscaAtual !== numeroBuscaRelatorio) return;

        pedidosFiltradosPeriodo = (Array.isArray(linhas) ? linhas : [])
            .map(normalizarLinhaRelatorio)
            .filter(p => {
                if (!p.data) return false;
                const dia = formatarDataParaIso(p.data); // dia no horário do Brasil
                return dia >= dataInicioRelatorio && dia <= dataFimRelatorio;
            });

        renderizarRelatorio();
    } catch (e) {
        if (buscaAtual !== numeroBuscaRelatorio) return;
        console.error('Erro ao carregar relatório do período:', e);
        if (containerExtrato) {
            containerExtrato.innerHTML = `<p style="color: #ff5252; text-align: center; padding: 15px; font-size: 12px; margin: 0;">Falha: ${escaparAdminRelatorios(e.message)}</p>`;
        }
    }
}
window.carregarRelatorioDataSelecionada = carregarRelatorioDataSelecionada;

function renderizarRelatorio() {
    const r = calcularResumoPeriodo(pedidosFiltradosPeriodo);

    const definirTexto = (id, valor) => {
        const el = document.getElementById(id);
        if (el) el.innerText = valor;
    };
    definirTexto('relatorio-total-dia', formatarMoedaRel(r.faturamento));
    definirTexto('relatorio-pedidos-dia', r.concluidos);
    definirTexto('relatorio-pecas-dia', `${r.pecas} un`);
    definirTexto('relatorio-ticket-medio', formatarMoedaRel(r.ticketMedio));
    definirTexto('rel-pag-pix', formatarMoedaRel(r.pix));
    definirTexto('rel-pag-credito', formatarMoedaRel(r.credito));
    definirTexto('rel-pag-debito', formatarMoedaRel(r.debito));
    definirTexto('contagem-pedidos-box', `${pedidosFiltradosPeriodo.length} registro(s)`);

    const containerExtrato = document.getElementById('container-extrato-pedidos');
    if (!containerExtrato) return;

    if (pedidosFiltradosPeriodo.length === 0) {
        containerExtrato.innerHTML = `<p style="text-align: center; color: #777; font-size: 12px; padding: 25px 0; margin: 0;">Nenhum pedido no período selecionado.</p>`;
        return;
    }

    containerExtrato.innerHTML = pedidosFiltradosPeriodo.map(p => {
        const hora = p.data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        const mostrarDia = dataInicioRelatorio !== dataFimRelatorio
            ? `${String(p.data.getDate()).padStart(2, '0')}/${String(p.data.getMonth() + 1).padStart(2, '0')} `
            : '';

        const cancelado = ehCanceladoRel(p.status);
        const concluido = ehConcluidoRel(p.status);
        const corBadge = cancelado ? '#ff4d4d' : (concluido ? '#4cd137' : '#e67e22');
        const bgBadge = cancelado ? 'rgba(255,77,77,0.1)' : (concluido ? 'rgba(76,209,55,0.1)' : 'rgba(230,126,34,0.1)');

        return `
            <div style="background: #141414; border: 1px solid #242424; border-radius: 6px; padding: 9px 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                <div style="flex: 1; min-width: 0;">
                    <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 2px;">
                        <strong style="color: var(--dourado, #d4af37); font-size: 12.5px;">#${p.id}</strong>
                        <span style="color: #777; font-size: 11px;">• ${escaparAdminRelatorios(mostrarDia + hora)}</span>
                        <span style="font-size: 10px; padding: 1px 5px; border-radius: 3px; background: #222; color: #aaa; text-transform: uppercase;">${escaparAdminRelatorios(p.forma)}</span>
                    </div>
                    <div style="font-size: 12px; font-weight: 600; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escaparAdminRelatorios(p.cliente)}</div>
                    <div style="font-size: 11px; color: #888; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escaparAdminRelatorios(p.resumo)}</div>
                </div>
                <div style="text-align: right; flex-shrink: 0;">
                    <div style="color: var(--dourado, #d4af37); font-weight: 700; font-size: 13.5px; margin-bottom: 3px;">${formatarMoedaRel(p.total)}</div>
                    <span style="font-size: 10px; font-weight: 700; color: ${corBadge}; background: ${bgBadge}; border: 1px solid ${corBadge}; padding: 2px 6px; border-radius: 4px; display: inline-block;">${escaparAdminRelatorios(p.status)}</span>
                </div>
            </div>
        `;
    }).join('');
}

function imprimirFechamentoDoDia() {
    if (!pedidosFiltradosPeriodo || pedidosFiltradosPeriodo.length === 0) {
        alert('Não há vendas no período selecionado para emitir fechamento.');
        return;
    }

    const r = calcularResumoPeriodo(pedidosFiltradosPeriodo);

    const linhas = pedidosFiltradosPeriodo.map(p => `
        <tr>
            <td style="padding: 6px; border-bottom: 1px solid #ddd;">#${p.id} (${escaparAdminRelatorios(p.data.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))})</td>
            <td style="padding: 6px; border-bottom: 1px solid #ddd;">${escaparAdminRelatorios(p.cliente)}</td>
            <td style="padding: 6px; border-bottom: 1px solid #ddd;">${escaparAdminRelatorios(p.forma)}</td>
            <td style="padding: 6px; border-bottom: 1px solid #ddd;">${escaparAdminRelatorios(p.status)}</td>
            <td style="padding: 6px; border-bottom: 1px solid #ddd; text-align: right;">${formatarMoedaRel(p.total)}</td>
        </tr>
    `).join('');

    const periodoStr = dataInicioRelatorio === dataFimRelatorio
        ? formatarDataBr(dataInicioRelatorio)
        : `${formatarDataBr(dataInicioRelatorio)} até ${formatarDataBr(dataFimRelatorio)}`;

    const win = window.open('', '_blank', 'width=780,height=900');
    if (!win) {
        alert('Permita pop-ups no navegador para imprimir o fechamento.');
        return;
    }

    win.document.write(`
        <!DOCTYPE html>
        <html lang="pt-BR">
        <head>
            <meta charset="UTF-8">
            <title>Fechamento de Caixa - VR Modas - ${escaparAdminRelatorios(periodoStr)}</title>
            <style>
                body { font-family: 'Helvetica Neue', Arial, sans-serif; padding: 25px; color: #111; font-size: 13px; }
                .recibo { max-width: 520px; margin: 0 auto; border: 1px solid #ccc; padding: 20px; border-radius: 6px; }
                h1 { margin: 0; font-size: 20px; text-align: center; }
                .sub { text-align: center; color: #666; font-size: 12px; margin-top: 4px; margin-bottom: 16px; }
                .totais { background: #f8f8f8; padding: 12px; border: 1px solid #e0e0e0; border-radius: 6px; margin-bottom: 16px; line-height: 1.6; }
                table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12px; }
                th { text-align: left; background: #eee; padding: 6px; border-bottom: 2px solid #ccc; }
                @media print { body { padding: 0; } .recibo { border: none; } }
            </style>
        </head>
        <body>
            <div class="recibo">
                <h1>VR MODAS - FECHAMENTO DE CAIXA</h1>
                <div class="sub">Período: ${escaparAdminRelatorios(periodoStr)} | Emissão: ${escaparAdminRelatorios(new Date().toLocaleString('pt-BR'))}</div>
                <div class="totais">
                    <div><strong>Faturamento Total Concluído:</strong> ${formatarMoedaRel(r.faturamento)}</div>
                    <div><strong>Vendas Concluídas:</strong> ${r.concluidos} | <strong>Total de Peças:</strong> ${r.pecas} un | <strong>Ticket Médio:</strong> ${formatarMoedaRel(r.ticketMedio)}</div>
                    <hr style="border: 0; border-top: 1px dashed #ccc; margin: 8px 0;">
                    <div>• <strong>PIX:</strong> ${formatarMoedaRel(r.pix)}</div>
                    <div>• <strong>Cartão de Crédito:</strong> ${formatarMoedaRel(r.credito)}</div>
                    <div>• <strong>Cartão de Débito:</strong> ${formatarMoedaRel(r.debito)}</div>
                </div>
                <h3>Extrato de Vendas do Período</h3>
                <table>
                    <thead>
                        <tr>
                            <th>Pedido</th>
                            <th>Cliente</th>
                            <th>Pagamento</th>
                            <th>Status</th>
                            <th style="text-align: right;">Valor</th>
                        </tr>
                    </thead>
                    <tbody>${linhas}</tbody>
                </table>
            </div>
            <script>window.onload = () => window.print();<\/script>
        </body>
        </html>
    `);
    win.document.close();
}

// O relatório é carregado pelo core.js quando a aba é aberta