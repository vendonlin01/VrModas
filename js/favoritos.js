/* =====================================================
   MÓDULO DE FAVORITOS - VR MODAS
   Compatível com a Gaveta Lateral e com favoritos.html
   ===================================================== */

// Funções de proteção compartilhadas (definidas no js/db.js)
const escaparHtmlFavoritos = vrEscaparHtml;
const urlImagemSeguraFavoritos = vrUrlImagemSegura;

const LIMITE_FAVORITOS = 100;

function avisarFavoritos(mensagem) {
    if (typeof window.mostrarToast === 'function') window.mostrarToast(mensagem);
}

function obterFavoritos() {
    const lista = vrLerJson(localStorage, 'vr_modas_favoritos', []);
    return Array.isArray(lista) ? lista.filter(f => f && typeof f === 'object') : [];
}

function salvarFavoritos(lista) {
    const listaFinal = (Array.isArray(lista) ? lista : []).slice(-LIMITE_FAVORITOS);
    try {
        localStorage.setItem('vr_modas_favoritos', JSON.stringify(listaFinal));
    } catch (e) {
        console.warn('Não foi possível salvar os favoritos:', e.message);
    }
    atualizarContadorFavoritos();
    renderizarListaFavoritos();
    renderizarPaginaFavoritos();
}

function atualizarContadorFavoritos() {
    const total = obterFavoritos().length;
    document.querySelectorAll('.contador-favoritos').forEach(el => {
        el.innerText = total;
    });
}

// Junta o favorito salvo com os dados ATUAIS do catálogo (preço, foto, estoque)
function dadosAtualizadosFavorito(item) {
    const catalogo = vrLerJson(localStorage, 'vr_modas_db', []);
    const idItem = String(item.id ?? '').trim();
    const atual = (Array.isArray(catalogo) ? catalogo : []).find(p => String(p.id).trim() === idItem);

    if (!atual) {
        // Catálogo ainda não carregou ou a peça foi removida
        const catalogoCarregado = Array.isArray(catalogo) && catalogo.length > 0;
        return {
            id: idItem,
            nome: item.nome || 'Produto sem nome',
            preco: Number(item.preco) || 0,
            imagem: item.imagem,
            situacao: catalogoCarregado ? 'indisponivel' : 'normal'
        };
    }

    const fotos = parseListaSeguraDb(atual.imagens, []);
    const estoque = parseInt(atual.estoque, 10);

    return {
        id: idItem,
        nome: atual.nome || item.nome || 'Produto sem nome',
        preco: vrPrecoEfetivo(atual),
        imagem: fotos[0] || atual.imagem || item.imagem,
        situacao: (!Number.isNaN(estoque) && estoque <= 0) ? 'esgotado' : 'normal'
    };
}

function etiquetaSituacao(situacao) {
    if (situacao === 'esgotado') {
        return '<span style="display:inline-block; font-size:10px; font-weight:700; color:#ff8a65; border:1px solid #ff8a65; border-radius:10px; padding:1px 7px; margin-left:6px;">Esgotado</span>';
    }
    if (situacao === 'indisponivel') {
        return '<span style="display:inline-block; font-size:10px; font-weight:700; color:#999; border:1px solid #555; border-radius:10px; padding:1px 7px; margin-left:6px;">Indisponível</span>';
    }
    return '';
}

function formatarMoedaFavoritos(valor) {
    return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

// ========== GAVETA LATERAL ==========
function renderizarListaFavoritos() {
    const listaFavoritosEl = document.getElementById('lista-favoritos');
    if (!listaFavoritosEl) return;

    const lista = obterFavoritos();

    if (lista.length === 0) {
        listaFavoritosEl.innerHTML = '<p style="color: var(--cinza-texto, #aaa); text-align: center; padding: 30px;">Sua lista de favoritos está vazia.</p>';
        return;
    }

    listaFavoritosEl.innerHTML = lista.map(original => {
        const item = dadosAtualizadosFavorito(original);
        const foto = urlImagemSeguraFavoritos(item.imagem || 'img/produto1.jpg');
        const nomeSeguro = escaparHtmlFavoritos(item.nome);
        const idSeguro = escaparHtmlFavoritos(item.id);
        const linkDetalhes = item.situacao === 'indisponivel'
            ? 'produtos.html'
            : `detalhes.html?id=${encodeURIComponent(item.id)}`;

        return `
            <div class="item-na-sacola" style="display: flex; gap: 12px; align-items: center; justify-content: space-between; border-bottom: 1px solid #333; padding-bottom: 10px; margin-bottom: 10px;">
                <img src="${foto}" alt="${nomeSeguro}" loading="lazy" decoding="async" style="width: 50px; height: 50px; object-fit: cover; border-radius: 4px; border: 1px solid #333;" onerror="this.onerror=null;this.src='img/produto1.jpg'">
                <div style="flex: 1; min-width: 0;">
                    <a href="${linkDetalhes}" style="color: var(--branco, #fff); text-decoration: none; font-size: 13px; font-weight: 700; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${nomeSeguro}</a>
                    <span style="color: var(--dourado, #d4af37); font-size: 13px;">${formatarMoedaFavoritos(item.preco)}</span>${etiquetaSituacao(item.situacao)}
                </div>
                <button type="button" class="btn-remover-favorito" data-id="${idSeguro}" aria-label="Remover dos favoritos" title="Remover dos favoritos" style="background: transparent; color: #ff4444; border: none; font-size: 18px; cursor: pointer; padding: 6px;">✕</button>
            </div>
        `;
    }).join('');
}

// ========== PÁGINA favoritos.html ==========
function renderizarPaginaFavoritos() {
    const gradeFav = document.getElementById('vitrine-pagina-favoritos');
    if (!gradeFav) return;

    const lista = obterFavoritos();

    if (lista.length === 0) {
        gradeFav.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; width: 100%; grid-column: 1 / -1;">
                <p style="color: var(--cinza-texto, #aaa); font-size: 16px; margin-bottom: 18px;">Você ainda não favoritou nenhuma peça.</p>
                <a href="produtos.html" class="btn-dourado" style="display: inline-block; padding: 12px 24px; text-decoration: none;">Explorar Coleção</a>
            </div>
        `;
        return;
    }

    gradeFav.innerHTML = lista.map((original, indice) => {
        const item = dadosAtualizadosFavorito(original);
        const idSeguro = escaparHtmlFavoritos(item.id);
        const linkDetalhes = item.situacao === 'indisponivel'
            ? 'produtos.html'
            : `detalhes.html?id=${encodeURIComponent(item.id)}`;
        const foto = urlImagemSeguraFavoritos(item.imagem || 'img/produto1.jpg');
        const nomeSeguro = escaparHtmlFavoritos(item.nome);
        const carregamento = indice < 4 ? 'eager' : 'lazy';
        const textoBotao = item.situacao === 'indisponivel' ? 'Ver Catálogo' : 'Ver Detalhes';

        return `
            <div class="card-produto" data-id="${idSeguro}" style="position: relative;">
                <button type="button" class="btn-favoritar-card" data-id="${idSeguro}" title="Remover dos Favoritos" aria-label="Remover dos favoritos" style="position: absolute; top: 10px; right: 10px; background: rgba(0,0,0,0.6); border: none; font-size: 18px; cursor: pointer; border-radius: 50%; width: 34px; height: 34px; display: flex; align-items: center; justify-content: center; z-index: 5;">
                    ❤️
                </button>
                <a href="${linkDetalhes}" class="card-link-foto">
                    <img src="${foto}" class="imagem-produto" alt="${nomeSeguro}" loading="${carregamento}" decoding="async" onerror="this.onerror=null;this.src='img/produto1.jpg'">
                </a>
                <div class="card-info">
                    <a href="${linkDetalhes}" style="text-decoration: none; color: inherit;">
                        <h3>${nomeSeguro}</h3>
                    </a>
                    <p class="preco" style="color: var(--dourado, #d4af37); font-weight: 800; margin: 8px 0;">${formatarMoedaFavoritos(item.preco)}${etiquetaSituacao(item.situacao)}</p>
                    <a href="${linkDetalhes}" class="btn-comprar">${textoBotao}</a>
                </div>
            </div>
        `;
    }).join('');
}

// ========== AÇÕES ==========
function removerItemFavorito(id) {
    const idAlvo = String(id ?? '').trim();
    const lista = obterFavoritos();
    const removido = lista.find(item => String(item.id).trim() === idAlvo);
    const novaLista = lista.filter(item => String(item.id).trim() !== idAlvo);

    salvarFavoritos(novaLista);
    avisarFavoritos(`"${(removido && removido.nome) || 'Produto'}" removido dos favoritos.`);
    atualizarIconesCoracaoNaPagina(novaLista);
}

function alternarFavorito(id) {
    const idAlvo = String(id ?? '').trim();
    const lista = obterFavoritos();
    const index = lista.findIndex(f => String(f.id).trim() === idAlvo);

    if (index > -1) {
        const removido = lista.splice(index, 1)[0];
        salvarFavoritos(lista);
        avisarFavoritos(`"${removido.nome || 'Produto'}" removido dos favoritos.`);
    } else {
        const catalogo = vrLerJson(localStorage, 'vr_modas_db', []);
        const prod = (Array.isArray(catalogo) ? catalogo : []).find(p => String(p.id).trim() === idAlvo);
        if (!prod) return;

        if (lista.length >= LIMITE_FAVORITOS) {
            avisarFavoritos(`Limite de ${LIMITE_FAVORITOS} favoritos atingido. Remova algum para salvar novos.`);
            return;
        }

        const fotos = parseListaSeguraDb(prod.imagens, []);
        lista.push({
            id: prod.id,
            nome: prod.nome,
            preco: vrPrecoEfetivo(prod),
            imagem: fotos[0] || prod.imagem || 'img/produto1.jpg'
        });
        salvarFavoritos(lista);
        avisarFavoritos(`"${prod.nome}" salvo nos favoritos! ❤️`);
    }

    atualizarIconesCoracaoNaPagina(lista);
}

window.alternarFavorito = alternarFavorito;

function atualizarIconesCoracaoNaPagina(lista) {
    // No catálogo, a vitrine é redesenhada já com os corações certos
    if (typeof window.filtrarEOrdenarCatalogo === 'function') {
        window.filtrarEOrdenarCatalogo();
        return;
    }

    const ids = new Set((lista || []).map(f => String(f.id).trim()));
    document.querySelectorAll('.card-produto').forEach(card => {
        const btnFav = card.querySelector('.btn-favorito, .card-favorito, .btn-favoritar-card');
        const cardId = String(card.getAttribute('data-id') || '').trim();
        if (!btnFav || !cardId) return;

        const estaFav = ids.has(cardId);
        btnFav.classList.toggle('ativo', estaFav);
        if (btnFav.innerText.includes('🤍') || btnFav.innerText.includes('❤️')) {
            btnFav.innerText = estaFav ? '❤️' : '🤍';
        }
    });
}

// Remover pelo ✕ da gaveta (um ouvinte só para a página toda)
document.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-remover-favorito');
    if (!btn) return;

    e.preventDefault();
    e.stopPropagation();
    removerItemFavorito(btn.getAttribute('data-id'));
});

document.addEventListener('DOMContentLoaded', () => {
    const abrirFavoritos = document.getElementById('abrir-favoritos');
    const fecharFavoritos = document.getElementById('fechar-favoritos');
    const favoritosLateral = document.getElementById('favoritos-lateral');
    const btnLimparTodos = document.getElementById('btn-limpar-todos-favoritos');
    const gradeFav = document.getElementById('vitrine-pagina-favoritos');

    if (abrirFavoritos && favoritosLateral) {
        abrirFavoritos.onclick = (e) => {
            e.preventDefault();
            renderizarListaFavoritos();
            favoritosLateral.classList.add('aberto');
        };
    }

    if (fecharFavoritos && favoritosLateral) {
        fecharFavoritos.onclick = (e) => {
            e.preventDefault();
            favoritosLateral.classList.remove('aberto');
        };
    }

    // Corações da página de favoritos: um ouvinte só
    if (gradeFav) {
        gradeFav.addEventListener('click', (e) => {
            const btn = e.target.closest('.btn-favoritar-card');
            if (!btn) return;
            e.preventDefault();
            e.stopPropagation();
            removerItemFavorito(btn.getAttribute('data-id'));
        });
    }

    if (btnLimparTodos) {
        btnLimparTodos.onclick = () => {
            if (obterFavoritos().length === 0) {
                avisarFavoritos('Sua lista de favoritos já está vazia.');
                return;
            }
            if (confirm('Tem certeza de que deseja limpar todos os favoritos?')) {
                salvarFavoritos([]);
                avisarFavoritos('Lista de favoritos limpa!');
            }
        };
    }

    atualizarContadorFavoritos();
    renderizarPaginaFavoritos();

    // Quando o catálogo terminar de atualizar, refaz com preços e fotos atuais
    setTimeout(() => {
        renderizarPaginaFavoritos();
        if (favoritosLateral && favoritosLateral.classList.contains('aberto')) renderizarListaFavoritos();
    }, 2500);
});