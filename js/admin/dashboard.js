// ==========================================================================
// VR MODAS - DASHBOARD, FILTROS DE PERÍODO & GRÁFICOS (NEON DB)
// js/admin/dashboard.js
// ==========================================================================

let instanciaGraficoVendas = null;
let instanciaGraficoCategorias = null;
let periodoDashboardAtivo = 'todos';
let cachePedidosDashboard = [];
let cacheProdutosDashboard = [];
let dashboardCarregando = false;

const NOMES_CATEGORIAS_DASH = {
    vestidos: 'Vestidos',
    conjuntos: 'Conjuntos',
    calcas: 'Calças & Saias',
    camisas: 'Camisas',
    bermudas: 'Bermudas & Calças',
    bolsas: 'Bolsas',
    cintos: 'Cintos',
    joias: 'Joias',
    acessorios: 'Acessórios',
    geral: 'Geral'
};

const CORES_GRAFICO_CATEGORIAS = ['#d4af37', '#4a90e2', '#50e3c2', '#e67e22', '#9b59b6', '#e74c3c', '#7f8c8d', '#2ecc71', '#f1c40f', '#1abc9c'];

function formatarMoedaDash(valor) {
    return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function ehStatusConcluidoOuPago(statusRaw) {
    if (!statusRaw) return false;
    const s = String(statusRaw).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    return s.includes('concluid') || s.includes('pago') || s.includes('finaliz');
}

function extrairDataPedido(p) {
    const dataCrua = p.criado_em || p.data_criacao || p.data || p.created_at;
    if (!dataCrua) return null;
    const d = new Date(dataCrua);
    return Number.isNaN(d.getTime()) ? null : d;
}

function chaveDiaLocal(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function obterIntervaloPeriodo(periodo) {
    const agora = new Date();
    const inicioHoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), 0, 0, 0, 0);
    const fimHoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), 23, 59, 59, 999);

    if (periodo === 'hoje') return { inicio: inicioHoje, fim: fimHoje, label: 'Hoje' };

    if (periodo === 'ontem') {
        const inicio = new Date(inicioHoje); inicio.setDate(inicio.getDate() - 1);
        const fim = new Date(fimHoje); fim.setDate(fim.getDate() - 1);
        return { inicio, fim, label: 'Ontem' };
    }

    const mapaDias = { '5d': 5, '7d': 7, '15d': 15, '30d': 30 };
    if (mapaDias[periodo]) {
        const dias = mapaDias[periodo];
        const inicio = new Date(inicioHoje);
        inicio.setDate(inicio.getDate() - (dias - 1));
        return { inicio, fim: fimHoje, dias, label: `Últimos ${dias} dias` };
    }

    return { inicio: null, fim: null, label: 'Todo o período' };
}

function garantirBarraFiltrosDashboard() {
    const secaoDash = document.getElementById('secao-dashboard');
    if (!secaoDash || document.getElementById('barra-filtros-dashboard')) return;

    const opcoes = [
        { id: 'hoje', texto: 'Hoje' },
        { id: 'ontem', texto: 'Ontem' },
        { id: '5d', texto: '5 Dias' },
        { id: '7d', texto: '7 Dias' },
        { id: '15d', texto: '15 Dias' },
        { id: '30d', texto: '30 Dias' },
        { id: 'todos', texto: 'Todo Período' }
    ];

    const barra = document.createElement('div');
    barra.id = 'barra-filtros-dashboard';
    barra.style.cssText = `
        display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
        background: #141414; border: 1px solid #282828; border-radius: 10px; padding: 12px 14px; margin-bottom: 18px;
    `;

    barra.innerHTML = `
        <div style="display: flex; align-items: center; gap: 6px; font-size: 12px; color: #bbb; font-weight: 700;">
            <span style="color: var(--dourado, #d4af37);">📅 Período:</span>
            <span id="label-periodo-dashboard" style="color: #fff;">Todo o período</span>
        </div>
        <div style="display: flex; flex-wrap: wrap; gap: 6px;">
            ${opcoes.map(op => `
                <button type="button" class="btn-filtro-dash" data-periodo="${op.id}" style="padding: 6px 11px; border-radius: 6px; border: 1px solid #333; background: #1c1c1c; color: #ddd; font-size: 11.5px; font-weight: 700; cursor: pointer; transition: all 0.15s ease;">${op.texto}</button>
            `).join('')}
        </div>
    `;

    secaoDash.insertBefore(barra, secaoDash.firstChild);

    barra.querySelectorAll('.btn-filtro-dash').forEach(btn => {
        btn.addEventListener('click', () => {
            periodoDashboardAtivo = btn.getAttribute('data-periodo') || 'todos';
            atualizarVisualBotoesPeriodo();
            aplicarFiltroDashboard(); // usa os dados já carregados (sem nova busca)
        });
    });
}

function atualizarVisualBotoesPeriodo() {
    const barra = document.getElementById('barra-filtros-dashboard');
    if (!barra) return;

    const labelEl = document.getElementById('label-periodo-dashboard');
    if (labelEl) labelEl.innerText = obterIntervaloPeriodo(periodoDashboardAtivo).label;

    barra.querySelectorAll('.btn-filtro-dash').forEach(btn => {
        const ativo = btn.getAttribute('data-periodo') === periodoDashboardAtivo;
        btn.style.borderColor = ativo ? 'var(--dourado, #d4af37)' : '#333';
        btn.style.background = ativo ? 'var(--dourado, #d4af37)' : '#1c1c1c';
        btn.style.color = ativo ? '#000' : '#ddd';
        btn.setAttribute('aria-pressed', ativo ? 'true' : 'false');
    });
}

function filtrarPedidosPorPeriodo(pedidos, periodo) {
    const { inicio, fim } = obterIntervaloPeriodo(periodo);
    if (!inicio || !fim) return pedidos;
    return pedidos.filter(p => {
        const d = extrairDataPedido(p);
        return d && d >= inicio && d <= fim;
    });
}

function aplicarFiltroDashboard() {
    const pedidosFiltrados = filtrarPedidosPorPeriodo(cachePedidosDashboard, periodoDashboardAtivo);

    let faturamentoConcluido = 0;
    let qtdPedidosConcluidos = 0;
    pedidosFiltrados.forEach(p => {
        if (ehStatusConcluidoOuPago(p.status)) {
            faturamentoConcluido += Number(p.total || 0);
            qtdPedidosConcluidos++;
        }
    });

    let estoqueBaixo = 0;
    const contagemCategorias = {};
    cacheProdutosDashboard.forEach(p => {
        if ((parseInt(p.estoque, 10) || 0) < 5) estoqueBaixo++;
        const cat = String(p.categoria || 'geral').toLowerCase();
        contagemCategorias[cat] = (contagemCategorias[cat] || 0) + 1;
    });

    const definirTexto = (id, valor) => {
        const el = document.getElementById(id);
        if (el) el.innerText = valor;
    };
    definirTexto('dash-faturamento', formatarMoedaDash(faturamentoConcluido));
    definirTexto('dash-total-pedidos', qtdPedidosConcluidos);
    definirTexto('dash-estoque-baixo', estoqueBaixo);
    definirTexto('dash-total-produtos', cacheProdutosDashboard.length);

    renderizarGraficoVendas(pedidosFiltrados, periodoDashboardAtivo);
    renderizarGraficoCategorias(contagemCategorias);
}

async function atualizarDashboard() {
    if (typeof adminTemPermissao === 'function' && !adminTemPermissao('dashboard')) return;
    if (dashboardCarregando) return;

    garantirBarraFiltrosDashboard();
    atualizarVisualBotoesPeriodo();
    dashboardCarregando = true;

    try {
        const sql = await getSql();

        // Busca SÓ os campos usados (sem fotos e sem itens) e em paralelo
        const [pedidos, produtos] = await Promise.all([
            sql`SELECT id, total, status, criado_em FROM pedidos;`,
            sql`SELECT id, estoque, categoria FROM produtos;`
        ]);

        cachePedidosDashboard = Array.isArray(pedidos) ? pedidos : [];
        cacheProdutosDashboard = Array.isArray(produtos) ? produtos : [];

        aplicarFiltroDashboard();
    } catch (erro) {
        console.error('Erro ao atualizar métricas do Dashboard:', erro);
    } finally {
        dashboardCarregando = false;
    }
}
window.atualizarDashboard = atualizarDashboard;

function montarDadosGraficoVendas(pedidos, periodo) {
    const rotulos = [];
    let valores = [];
    const hoje = new Date();
    const pagos = pedidos.filter(p => ehStatusConcluidoOuPago(p.status));

    if (periodo === 'hoje' || periodo === 'ontem') {
        rotulos.push('00h-04h', '04h-08h', '08h-12h', '12h-16h', '16h-20h', '20h-24h');
        valores = [0, 0, 0, 0, 0, 0];
        pagos.forEach(p => {
            const d = extrairDataPedido(p);
            if (!d) return;
            valores[Math.min(5, Math.floor(d.getHours() / 4))] += Number(p.total || 0);
        });
    } else if (['5d', '7d', '15d', '30d'].includes(periodo)) {
        const dias = parseInt(periodo, 10);
        const mapaDias = {};
        for (let i = dias - 1; i >= 0; i--) {
            const d = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - i);
            rotulos.push(`${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`);
            mapaDias[chaveDiaLocal(d)] = 0;
        }
        pagos.forEach(p => {
            const d = extrairDataPedido(p);
            if (!d) return;
            const chave = chaveDiaLocal(d);
            if (mapaDias[chave] !== undefined) mapaDias[chave] += Number(p.total || 0);
        });
        valores = Object.values(mapaDias);
    } else {
        const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
        valores = [0, 0, 0, 0, 0, 0];
        for (let i = 5; i >= 0; i--) {
            rotulos.push(meses[new Date(hoje.getFullYear(), hoje.getMonth() - i, 1).getMonth()]);
        }
        pagos.forEach(p => {
            const data = extrairDataPedido(p);
            if (!data) return; // sem data: não entra no gráfico
            const diffMeses = (hoje.getFullYear() - data.getFullYear()) * 12 + (hoje.getMonth() - data.getMonth());
            if (diffMeses >= 0 && diffMeses < 6) valores[5 - diffMeses] += Number(p.total || 0);
        });
    }

    return { rotulos, valores };
}

function renderizarGraficoVendas(pedidos, periodo = 'todos') {
    const canvas = document.getElementById('graficoVendas');
    if (!canvas || typeof Chart === 'undefined') return;

    const { rotulos, valores } = montarDadosGraficoVendas(pedidos, periodo);

    // Atualiza o gráfico existente em vez de recriar
    if (instanciaGraficoVendas) {
        instanciaGraficoVendas.data.labels = rotulos;
        instanciaGraficoVendas.data.datasets[0].data = valores;
        instanciaGraficoVendas.update();
        return;
    }

    instanciaGraficoVendas = new Chart(canvas, {
        type: 'line',
        data: {
            labels: rotulos,
            datasets: [{
                label: 'Faturamento Pago',
                data: valores,
                borderColor: '#d4af37',
                backgroundColor: 'rgba(212, 175, 55, 0.15)',
                borderWidth: 2,
                tension: 0.35,
                fill: true,
                pointBackgroundColor: '#d4af37',
                pointRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: ctx => formatarMoedaDash(ctx.parsed.y) } }
            },
            scales: {
                x: {
                    grid: { color: 'rgba(255, 255, 255, 0.05)' },
                    ticks: { color: '#888', maxRotation: 45 }
                },
                y: {
                    beginAtZero: true,
                    grid: { color: 'rgba(255, 255, 255, 0.05)' },
                    ticks: { color: '#888', callback: val => formatarMoedaDash(val) }
                }
            }
        }
    });
}

function renderizarGraficoCategorias(contagemCategorias) {
    const canvas = document.getElementById('graficoCategorias');
    if (!canvas || typeof Chart === 'undefined') return;

    const chaves = Object.keys(contagemCategorias);
    const labels = chaves.length ? chaves.map(c => NOMES_CATEGORIAS_DASH[c] || c.toUpperCase()) : ['Sem produtos'];
    const dados = chaves.length ? Object.values(contagemCategorias) : [1];
    const cores = labels.map((_, i) => CORES_GRAFICO_CATEGORIAS[i % CORES_GRAFICO_CATEGORIAS.length]);

    if (instanciaGraficoCategorias) {
        instanciaGraficoCategorias.data.labels = labels;
        instanciaGraficoCategorias.data.datasets[0].data = dados;
        instanciaGraficoCategorias.data.datasets[0].backgroundColor = cores;
        instanciaGraficoCategorias.update();
        return;
    }

    instanciaGraficoCategorias = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels,
            datasets: [{
                data: dados,
                backgroundColor: cores,
                borderWidth: 1,
                borderColor: '#141414'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: { color: '#bbb', font: { size: 11 } }
                }
            }
        }
    });
}

// O Dashboard é carregado pelo core.js quando a aba é aberta