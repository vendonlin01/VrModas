/* =====================================================
   CATÁLOGO, VITRINE, FILTROS & AVALIAÇÕES - VR MODAS
   ===================================================== */

// Funções de proteção compartilhadas (definidas no js/db.js)
const escaparHtmlCatalogo = vrEscaparHtml;
const urlImagemSeguraCatalogo = vrUrlImagemSegura;

const VALIDADE_CACHE_AVALIACOES_MS = 60 * 1000;

// Chips que agrupam várias categorias do admin
const GRUPOS_CATEGORIA = {
    acessorios: ['acessorios', 'bolsas', 'cintos', 'joias']
};

let mapaAvaliacoesProdutos = {};

function obterResumoAvaliacaoProduto(produto) {
    const idChave = produto && produto.id !== undefined && produto.id !== null
        ? `id_${String(produto.id).trim()}`
        : null;
    const nomeChave = produto && produto.nome
        ? `nome_${String(produto.nome).toLowerCase().trim()}`
        : null;

    if (idChave && mapaAvaliacoesProdutos[idChave] && mapaAvaliacoesProdutos[idChave].qtd > 0) {
        const dados = mapaAvaliacoesProdutos[idChave];
        return { media: dados.soma / dados.qtd, qtd: dados.qtd };
    }
    if (nomeChave && mapaAvaliacoesProdutos[nomeChave] && mapaAvaliacoesProdutos[nomeChave].qtd > 0) {
        const dados = mapaAvaliacoesProdutos[nomeChave];
        return { media: dados.soma / dados.qtd, qtd: dados.qtd };
    }

    return { media: 0, qtd: 0 };
}

function gerarHtmlEstrelasCard(produto) {
    const { media, qtd } = obterResumoAvaliacaoProduto(produto);

    if (qtd === 0) {
        return `
            <div class="card-avaliacao-badge" style="display: flex; align-items: center; gap: 4px; margin: 3px 0 6px 0; min-height: 16px;">
                <span style="color: #555; font-size: 13px; line-height: 1;">★</span>
                <span style="color: #777; font-size: 11px; font-weight: 600;">0.0</span>
                <span style="color: #555; font-size: 10.5px;">(0)</span>
            </div>
        `;
    }

    return `
        <div class="card-avaliacao-badge" style="display: flex; align-items: center; gap: 4px; margin: 3px 0 6px 0; min-height: 16px;">
            <span style="color: var(--dourado, #d4af37); font-size: 13px; line-height: 1;">★</span>
            <span style="color: #fff; font-size: 11.5px; font-weight: 700;">${media.toFixed(1)}</span>
            <span style="color: #888; font-size: 10.5px;">(${qtd})</span>
        </div>
    `;
}

function agruparAvaliacoes(listaAv) {
    const agrupado = {};
    listaAv.forEach(av => {
        const nota = Math.min(5, Math.max(1, Number(av.nota) || 5));
        const prodId = av.produto_id !== undefined && av.produto_id !== null ? av.produto_id : av.produtoId;
        const prodNome = av.produto_nome || av.produtoNome;

        const chaveId = prodId ? `id_${String(prodId).trim()}` : null;
        const chaveNome = prodNome ? `nome_${String(prodNome).toLowerCase().trim()}` : null;

        [chaveId, chaveNome].filter(Boolean).forEach(chave => {
            if (!agrupado[chave]) agrupado[chave] = { soma: 0, qtd: 0 };
            agrupado[chave].soma += nota;
            agrupado[chave].qtd += 1;
        });
    });
    return agrupado;
}

async function sincronizarAvaliacoesVitrine() {
    let listaAv = vrLerJson(localStorage, 'vr_modas_avaliacoes', []);
    if (!Array.isArray(listaAv)) listaAv = [];

    // Mostra logo o que já está no cache
    mapaAvaliacoesProdutos = agruparAvaliacoes(listaAv);

    const ultimaSync = parseInt(localStorage.getItem('vr_modas_avaliacoes_sync') || '0', 10);
    if (listaAv.length > 0 && (Date.now() - ultimaSync) < VALIDADE_CACHE_AVALIACOES_MS) {
        if (typeof window.filtrarEOrdenarCatalogo === 'function') window.filtrarEOrdenarCatalogo();
        return;
    }

    try {
        const resp = await fetch('/api/avaliacoes');
        if (resp.ok) {
            const dados = await resp.json();
            if (Array.isArray(dados.avaliacoes)) {
                listaAv = dados.avaliacoes;
                try {
                    localStorage.setItem('vr_modas_avaliacoes', JSON.stringify(listaAv));
                    localStorage.setItem('vr_modas_avaliacoes_sync', String(Date.now()));
                } catch (e) { /* cache cheio: segue sem salvar */ }
            }
        }
    } catch (e) {
        console.warn('Usando avaliações em cache na vitrine:', e.message);
    }

    mapaAvaliacoesProdutos = agruparAvaliacoes(listaAv);

    if (typeof window.filtrarEOrdenarCatalogo === 'function') {
        window.filtrarEOrdenarCatalogo();
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const vitrineEl = document.getElementById('vitrine-produtos');
    if (!vitrineEl) return;

    const urlParams = new URLSearchParams(window.location.search);
    let categoriaAtual = (urlParams.get('categoria') || 'todos').toLowerCase().trim();
    let termoBuscaAtual = (urlParams.get('busca') || '').trim().toLowerCase().slice(0, 60);

    const inputBusca = document.getElementById('input-busca');
    const btnBusca = document.getElementById('btn-busca');
    if (inputBusca && termoBuscaAtual) {
        inputBusca.value = termoBuscaAtual;
    }

    // Chips de categoria
    document.querySelectorAll('.chip-cat').forEach(chip => {
        const catChip = (chip.getAttribute('data-categoria') || '').toLowerCase().trim();
        chip.classList.toggle('ativo', catChip === categoriaAtual);
        chip.addEventListener('click', () => {
            document.querySelectorAll('.chip-cat').forEach(c => c.classList.remove('ativo'));
            chip.classList.add('ativo');
            categoriaAtual = catChip || 'todos';
            window.filtrarEOrdenarCatalogo();
        });
    });

    function ehOferta(prod) {
        const normal = Number(prod.preco || 0);
        const promo = Number(prod.precoPromocional || prod.preco_promocional || 0);
        return Boolean(prod.destaque || prod.promocao || (promo > 0 && promo < normal));
    }

    function pertenceCategoria(prod, categoria) {
        const catProduto = String(prod.categoria || '').toLowerCase().trim();
        const grupo = GRUPOS_CATEGORIA[categoria];
        return grupo ? grupo.includes(catProduto) : catProduto === categoria;
    }

    function formatarMoeda(valor) {
        return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    }

    function renderizarProdutos(lista) {
        const contadorTopo = document.getElementById('contagem-produtos-topo');
        if (contadorTopo) {
            contadorTopo.innerText = `${lista.length} ${lista.length === 1 ? 'peça' : 'peças'}`;
        }

        if (!Array.isArray(lista) || lista.length === 0) {
            vitrineEl.innerHTML = `
                <div style="text-align: center; padding: 45px 15px; color: #888; grid-column: 1 / -1;">
                    <p style="color: #fff; font-weight: 700; margin-bottom: 6px;">Nenhuma peça encontrada.</p>
                    <small>Tente alterar os filtros ou buscar por outro termo.</small>
                </div>
            `;
            return;
        }

        const favs = vrLerJson(localStorage, 'vr_modas_favoritos', []);
        const favoritosIds = new Set((Array.isArray(favs) ? favs : []).map(f => String(f.id).trim()));

        // Monta tudo numa string e insere UMA vez (muito mais rápido no celular)
        const html = lista.map((prod, indice) => {
            const idStr = String(prod.id ?? '').trim();
            const idSeguro = escaparHtmlCatalogo(idStr);
            const linkDetalhes = `detalhes.html?id=${encodeURIComponent(idStr)}`;
            const nomeSeguro = escaparHtmlCatalogo(prod.nome || 'Peça VR Modas');
            const fotoRaw = (Array.isArray(prod.imagens) && prod.imagens.length > 0)
                ? prod.imagens[0]
                : (prod.imagem || 'img/produto1.jpg');
            const fotoSegura = urlImagemSeguraCatalogo(fotoRaw);

            const precoNormal = Number(prod.preco || 0);
            const precoPromo = Number(prod.precoPromocional || prod.preco_promocional || 0);
            const temPromo = precoPromo > 0 && precoPromo < precoNormal;

            const precoHtml = temPromo
                ? `<span style="text-decoration: line-through; color: #777; font-size: 11.5px; margin-right: 6px;">${formatarMoeda(precoNormal)}</span><span style="color: var(--dourado, #d4af37); font-weight: 800;">${formatarMoeda(precoPromo)}</span>`
                : `<span style="color: var(--dourado, #d4af37); font-weight: 800;">${formatarMoeda(precoNormal)}</span>`;

            const estaFav = favoritosIds.has(idStr);
            // As 4 primeiras fotos carregam na hora; o resto só quando aparecer na tela
            const carregamento = indice < 4 ? 'eager' : 'lazy';

            return `
                <article class="card-produto" data-id="${idSeguro}" style="position: relative; display: flex; flex-direction: column;">
                    <button type="button" class="btn-favoritar-card ${estaFav ? 'ativo' : ''}" data-id="${idSeguro}" title="Favoritar" aria-label="${estaFav ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}" style="position: absolute; top: 8px; right: 8px; background: rgba(0,0,0,0.65); border: none; font-size: 16px; cursor: pointer; border-radius: 50%; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; z-index: 4;">
                        ${estaFav ? '❤️' : '🤍'}
                    </button>
                    <a href="${linkDetalhes}" class="card-link-foto">
                        <img src="${fotoSegura}" class="imagem-produto" alt="${nomeSeguro}" loading="${carregamento}" decoding="async" onerror="this.onerror=null;this.src='img/produto1.jpg'">
                    </a>
                    <div class="card-info">
                        <a href="${linkDetalhes}" style="text-decoration: none; color: inherit;">
                            <h3 style="margin: 0 0 2px 0; font-size: 13px;">${nomeSeguro}</h3>
                        </a>
                        ${gerarHtmlEstrelasCard(prod)}
                        <p class="preco" style="margin: 2px 0 10px 0; font-size: 13.5px;">${precoHtml}</p>
                        <a href="${linkDetalhes}" class="btn-comprar" style="margin-top: auto !important;">Ver Detalhes</a>
                    </div>
                </article>
            `;
        }).join('');

        vitrineEl.innerHTML = html;
    }

    // Um único ouvinte para todos os corações da vitrine
    vitrineEl.addEventListener('click', (e) => {
        const btn = e.target.closest('.btn-favoritar-card');
        if (!btn || !vitrineEl.contains(btn)) return;
        e.preventDefault();
        e.stopPropagation();
        const idProd = btn.getAttribute('data-id');
        if (typeof window.alternarFavorito === 'function') {
            window.alternarFavorito(idProd);
        }
    });

    function atualizarBadgeFiltros(qtdFiltros) {
        const badge = document.getElementById('badge-filtros-ativos');
        if (!badge) return;
        if (qtdFiltros > 0) {
            badge.innerText = qtdFiltros;
            badge.style.display = 'inline-flex';
        } else {
            badge.style.display = 'none';
        }
    }

    window.filtrarEOrdenarCatalogo = function () {
        const banco = vrLerJson(localStorage, 'vr_modas_db', []);
        let filtrados = Array.isArray(banco) ? [...banco] : [];

        if (categoriaAtual && categoriaAtual !== 'todos') {
            filtrados = categoriaAtual === 'ofertas'
                ? filtrados.filter(ehOferta)
                : filtrados.filter(p => pertenceCategoria(p, categoriaAtual));
        }

        if (termoBuscaAtual) {
            filtrados = filtrados.filter(p => {
                const nome = String(p.nome || '').toLowerCase();
                const desc = String(p.descricao || '').toLowerCase();
                const cat = String(p.categoria || '').toLowerCase();
                return nome.includes(termoBuscaAtual) || desc.includes(termoBuscaAtual) || cat.includes(termoBuscaAtual);
            });
        }

        const faixaPreco = document.querySelector('input[name="filtro-preco"]:checked')?.value || 'todos';
        const tamanhosSel = Array.from(document.querySelectorAll('.filtro-tamanho:checked')).map(c => c.value);

        let qtdFiltrosAtivos = 0;
        if (faixaPreco !== 'todos') {
            qtdFiltrosAtivos++;
            filtrados = filtrados.filter(p => {
                const preco = vrPrecoEfetivo(p);
                if (faixaPreco === 'ate-150') return preco <= 150;
                if (faixaPreco === '150-250') return preco > 150 && preco <= 250;
                if (faixaPreco === 'acima-250') return preco > 250;
                return true;
            });
        }

        if (tamanhosSel.length > 0) {
            qtdFiltrosAtivos++;
            filtrados = filtrados.filter(p => {
                const tams = parseListaSeguraDb(p.tamanhos, []);
                const tamsNorm = tams.map(t => String(typeof t === 'object' && t !== null ? (t.tamanho || '') : t).trim());
                return tamanhosSel.some(sel => tamsNorm.includes(sel));
            });
        }

        atualizarBadgeFiltros(qtdFiltrosAtivos);

        const ordem = document.getElementById('ordenar-produtos')?.value || 'padrao';
        if (ordem === 'menor-preco') {
            filtrados.sort((a, b) => vrPrecoEfetivo(a) - vrPrecoEfetivo(b));
        } else if (ordem === 'maior-preco') {
            filtrados.sort((a, b) => vrPrecoEfetivo(b) - vrPrecoEfetivo(a));
        } else if (ordem === 'recentes') {
            filtrados.sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
        } else if (ordem === 'nome-az') {
            filtrados.sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
        }

        // Na home (sem seletor de ordenação) mostra os 20 lançamentos mais recentes
        const ehPaginaCatalogo = Boolean(document.getElementById('ordenar-produtos'));
        if (!ehPaginaCatalogo && categoriaAtual === 'todos' && !termoBuscaAtual) {
            renderizarProdutos(filtrados.slice(0, 20));
        } else {
            renderizarProdutos(filtrados);
        }
    };

    function irParaBuscaNoCatalogo(termo) {
        window.location.href = `produtos.html?busca=${encodeURIComponent(termo.slice(0, 60))}`;
    }

    // Busca: espera o cliente parar de digitar antes de filtrar
    let timerBusca = null;
    if (inputBusca) {
        inputBusca.addEventListener('input', () => {
            clearTimeout(timerBusca);
            timerBusca = setTimeout(() => {
                termoBuscaAtual = inputBusca.value.trim().toLowerCase().slice(0, 60);
                window.filtrarEOrdenarCatalogo();
            }, 200);
        });
        inputBusca.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            clearTimeout(timerBusca);
            const termo = inputBusca.value.trim();
            if (!document.getElementById('ordenar-produtos') && termo) {
                irParaBuscaNoCatalogo(termo);
            } else {
                termoBuscaAtual = termo.toLowerCase().slice(0, 60);
                window.filtrarEOrdenarCatalogo();
            }
        });
    }

    if (btnBusca && inputBusca) {
        btnBusca.addEventListener('click', (e) => {
            e.preventDefault();
            clearTimeout(timerBusca);
            const termo = inputBusca.value.trim();
            if (!document.getElementById('ordenar-produtos') && termo) {
                irParaBuscaNoCatalogo(termo);
            } else {
                termoBuscaAtual = termo.toLowerCase().slice(0, 60);
                window.filtrarEOrdenarCatalogo();
            }
        });
    }

    const selectOrdenar = document.getElementById('ordenar-produtos');
    if (selectOrdenar) {
        selectOrdenar.addEventListener('change', () => window.filtrarEOrdenarCatalogo());
    }

    const btnLimparFiltros = document.getElementById('btn-limpar-filtros');
    if (btnLimparFiltros) {
        btnLimparFiltros.addEventListener('click', () => {
            const radioTodos = document.querySelector('input[name="filtro-preco"][value="todos"]');
            if (radioTodos) radioTodos.checked = true;
            document.querySelectorAll('.filtro-tamanho:checked').forEach(cb => { cb.checked = false; });
            window.filtrarEOrdenarCatalogo();
        });
    }

    const btnAplicarFiltros = document.getElementById('btn-aplicar-filtros');
    if (btnAplicarFiltros) {
        btnAplicarFiltros.addEventListener('click', () => window.filtrarEOrdenarCatalogo());
    }

    // Mostra o cache na hora e depois atualiza as avaliações
    window.filtrarEOrdenarCatalogo();
    sincronizarAvaliacoesVitrine();
});