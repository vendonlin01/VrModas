/* =====================================================
   DETALHES DO PRODUTO, FAVORITOS & AVALIAÇÕES - VR MODAS
   ===================================================== */

// Funções de proteção compartilhadas (definidas no js/db.js)
const escaparHtmlDetalhes = vrEscaparHtml;
const urlImagemSeguraDetalhes = vrUrlImagemSegura;

function avisarDetalhes(mensagem) {
    if (typeof window.mostrarToast === 'function') window.mostrarToast(mensagem);
}

function mostrarPecaNaoEncontrada() {
    const wrap = document.getElementById('container-detalhes');
    if (wrap) {
        wrap.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: #aaa;">
                <div style="font-size: 34px; margin-bottom: 10px;">🔍</div>
                <p style="color: #fff; font-weight: 700; margin: 0 0 6px 0;">Peça não encontrada.</p>
                <p style="font-size: 13px; margin: 0 0 18px 0;">Ela pode ter sido removida ou o link está incorreto.</p>
                <a href="produtos.html" class="btn-comprar" style="display: inline-block; padding: 11px 22px; text-decoration: none;">Ver Catálogo</a>
            </div>
        `;
    }
    document.title = 'Peça não encontrada - VR Modas';
}

document.addEventListener('DOMContentLoaded', async () => {
    const urlParams = new URLSearchParams(window.location.search);
    const produtoIdUrl = String(urlParams.get('id') || '').trim();

    if (!produtoIdUrl) {
        mostrarPecaNaoEncontrada();
        return;
    }

    // 1. Procura no cache do catálogo
    const produtos = vrLerJson(localStorage, 'vr_modas_db', []);
    let produto = (Array.isArray(produtos) ? produtos : [])
        .find(p => String(p.id).trim() === produtoIdUrl) || null;

    // 2. Se não achou (link direto / F5), busca no banco
    if (!produto) {
        const idNumUrl = parseInt(produtoIdUrl, 10);
        if (!isNaN(idNumUrl) && idNumUrl > 0) {
            try {
                const sql = await getSql();
                const res = await sql`SELECT * FROM produtos WHERE id = ${idNumUrl} LIMIT 1;`;
                if (res.length > 0) produto = formatarProdutoDb(res[0]);
            } catch (e) {
                console.warn('Aviso ao buscar peça no banco:', e.message);
            }
        }
    }

    if (!produto) {
        mostrarPecaNaoEncontrada();
        return;
    }

    // Disponível para a sacola, mesmo que a peça não esteja no cache
    window.produtoDetalheAtual = produto;

    const prodIdFinal = String(produto.id);
    const prodNomeFinal = produto.nome || 'Peça VR Modas';
    const prodPrecoFinal = vrPrecoEfetivo(produto);

    document.title = `${prodNomeFinal} - VR Modas`;

    // ==========================================
    // 1. DADOS PRINCIPAIS
    // ==========================================
    const elNome = document.getElementById('detalhe-nome');
    const elPreco = document.getElementById('detalhe-preco');
    const elDesc = document.getElementById('detalhe-descricao');
    const elImg = document.getElementById('detalhe-img');
    const galeriaEl = document.querySelector('.galeria');

    if (elNome) elNome.innerText = prodNomeFinal;

    if (elPreco) {
        const precoVal = Number(produto.preco || 0);
        const promoVal = Number(produto.precoPromocional || 0);
        const precoFormatado = precoVal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

        if (promoVal > 0 && promoVal < precoVal) {
            const promoFormatado = promoVal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
            elPreco.innerHTML = `
                <span style="text-decoration: line-through; color: #777; font-size: 16px; margin-right: 8px;">${escaparHtmlDetalhes(precoFormatado)}</span>
                <span style="color: var(--dourado, #d4af37); font-weight: bold;">${escaparHtmlDetalhes(promoFormatado)}</span>
            `;
        } else {
            elPreco.innerText = precoFormatado;
        }
    }

    if (elDesc) elDesc.innerText = produto.descricao || 'Peça exclusiva confeccionada com tecido e acabamento de alto padrão.';

    const listaFotos = parseListaSeguraDb(produto.imagens, []);
    const fotos = listaFotos.length > 0 ? listaFotos : [produto.imagem || 'img/produto1.jpg'];

    if (elImg) {
        elImg.onerror = () => { elImg.onerror = null; elImg.src = 'img/produto1.jpg'; };
        elImg.src = urlImagemSeguraDetalhes(fotos[0]);
        elImg.alt = prodNomeFinal;
    }

    if (galeriaEl && fotos.length > 1) {
        const miniaturasExistentes = galeriaEl.querySelector('.miniaturas');
        if (miniaturasExistentes) miniaturasExistentes.remove();

        const containerMinis = document.createElement('div');
        containerMinis.className = 'miniaturas';
        fotos.forEach((foto, idx) => {
            const fotoSegura = urlImagemSeguraDetalhes(foto);
            const thumb = document.createElement('img');
            thumb.src = fotoSegura;
            thumb.alt = `${prodNomeFinal} - foto ${idx + 1}`;
            thumb.loading = 'lazy';
            thumb.decoding = 'async';
            thumb.className = `miniatura-foto ${idx === 0 ? 'ativa' : ''}`;
            thumb.onclick = () => {
                if (elImg) elImg.src = fotoSegura;
                containerMinis.querySelectorAll('.miniatura-foto').forEach(t => t.classList.remove('ativa'));
                thumb.classList.add('ativa');
            };
            containerMinis.appendChild(thumb);
        });
        galeriaEl.appendChild(containerMinis);
    }

    // ==========================================
    // 2. TAMANHOS E CORES
    // ==========================================
    const containerTamanhos = document.getElementById('detalhe-tamanhos');
    if (containerTamanhos) {
        let gradeTamanhos = parseListaSeguraDb(produto.tamanhos, []);
        if (gradeTamanhos.length === 0) gradeTamanhos = ['P', 'M', 'G'];

        containerTamanhos.innerHTML = gradeTamanhos.map((tam, idx) => {
            const tamTexto = escaparHtmlDetalhes(typeof tam === 'object' && tam !== null ? (tam.tamanho || 'Único') : String(tam));
            return `
                <label style="cursor: pointer; margin-right: 6px;">
                    <input type="radio" name="tamanho" value="${tamTexto}" ${idx === 0 ? 'checked' : ''}>
                    <span class="box-tamanho">${tamTexto}</span>
                </label>
            `;
        }).join('');
    }

    const containerCores = document.getElementById('detalhe-cores');
    if (containerCores) {
        const mapaCoresHex = {
            'preto': '#000000', 'preta': '#000000',
            'branco': '#ffffff', 'branca': '#ffffff',
            'dourado': '#d4af37', 'amarelo': '#fbc02d', 'amarela': '#fbc02d',
            'vermelho': '#d32f2f', 'vermelha': '#d32f2f',
            'azul': '#1e88e5', 'azul marinho': '#0d1b2a', 'azul claro': '#81d4fa',
            'rosa': '#e91e63', 'pink': '#ec407a',
            'verde': '#2e7d32', 'verde militar': '#4b5320',
            'bege': '#f5f5dc', 'nude': '#e3bc9a', 'marrom': '#5d4037',
            'vinho': '#58111a', 'roxo': '#7b1fa2', 'lilás': '#ce93d8',
            'cinza': '#757575', 'laranja': '#f57c00'
        };

        containerCores.innerHTML = limparArrayCoresDb(produto.cores).map((nomeCor, idx) => {
            const corSegura = escaparHtmlDetalhes(nomeCor);
            const corHex = mapaCoresHex[nomeCor.toLowerCase()] || '#d4af37';
            return `
                <label title="${corSegura}" style="cursor: pointer; margin-right: 8px; display: inline-flex; align-items: center; gap: 5px;">
                    <input type="radio" name="cor" value="${corSegura}" ${idx === 0 ? 'checked' : ''} style="display:none;">
                    <span class="box-cor" style="background-color: ${corHex}; border: 1px solid #555;"></span>
                    <small style="color: #ccc; font-size: 11px;">${corSegura}</small>
                </label>
            `;
        }).join('');
    }

    // ==========================================
    // 3. QUANTIDADE E ESTOQUE
    // ==========================================
    const inputQtd = document.getElementById('qtd-produto');
    const controleQtd = document.querySelector('.controle-quantidade') || document.querySelector('.controle-qtd');
    const estoqueLido = parseInt(produto.estoque, 10);
    const estoqueMax = Number.isNaN(estoqueLido) ? 10 : Math.max(0, estoqueLido);
    const btnAddSacola = document.getElementById('btn-adicionar-sacola');

    if (estoqueMax <= 0 && btnAddSacola) {
        btnAddSacola.disabled = true;
        btnAddSacola.innerText = 'Produto Esgotado';
        btnAddSacola.classList.add('btn-desativado');
        if (inputQtd) inputQtd.value = 0;
    }

    if (controleQtd && inputQtd && estoqueMax > 0) {
        controleQtd.onclick = (e) => {
            const alvo = e.target.closest('button');
            if (!alvo) return;
            const val = parseInt(inputQtd.value || '1', 10) || 1;

            if (alvo.classList.contains('btn-mais')) {
                if (val < estoqueMax) inputQtd.value = val + 1;
                else avisarDetalhes(`Estoque máximo: ${estoqueMax} unidade(s).`);
            } else if (alvo.classList.contains('btn-menos')) {
                if (val > 1) inputQtd.value = val - 1;
            }
        };
    }

    // ==========================================
    // 4. CORAÇÃO DE FAVORITOS (usa o favoritos.js)
    // ==========================================
    const btnFav = document.getElementById('btn-favorito-detalhes');

    function estaNosFavoritos() {
        const favs = typeof obterFavoritos === 'function' ? obterFavoritos() : [];
        return favs.some(f => String(f.id) === prodIdFinal);
    }

    if (btnFav) {
        btnFav.classList.toggle('ativo', estaNosFavoritos());

        btnFav.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (typeof obterFavoritos !== 'function' || typeof salvarFavoritos !== 'function') return;

            const favs = obterFavoritos();
            const idx = favs.findIndex(f => String(f.id) === prodIdFinal);

            if (idx !== -1) {
                favs.splice(idx, 1);
                btnFav.classList.remove('ativo');
                avisarDetalhes('Peça removida dos seus favoritos!');
            } else {
                favs.push({
                    id: produto.id,
                    nome: prodNomeFinal,
                    preco: prodPrecoFinal,
                    imagem: fotos[0]
                });
                btnFav.classList.add('ativo');
                avisarDetalhes('Peça salva nos seus favoritos! ❤️');
            }

            salvarFavoritos(favs);
        });
    }

    // ==========================================
    // 5. AVALIAÇÕES
    // ==========================================
    const containerListaAv = document.getElementById('lista-avaliacoes-peca') || document.getElementById('grid-avaliacoes');
    const formAv = document.getElementById('form-avaliacao-cliente') || document.getElementById('form-avaliacao');
    const btnAbrirFormAv = document.getElementById('btn-abrir-form-avaliacao') || document.getElementById('btn-abrir-form-av');
    const btnCancelarFormAv = document.getElementById('btn-cancelar-av');
    const btnSubmitAv = document.getElementById('btn-submit-av');
    const estrelasClique = document.querySelectorAll('.estrela-opcao');
    const inputNotaOculto = document.getElementById('nota-avaliacao-val');

    let notaSelecionada = 5;

    if (btnAbrirFormAv && formAv) {
        btnAbrirFormAv.onclick = (e) => {
            e.preventDefault();
            const fechado = formAv.style.display === 'none' || formAv.style.display === '';
            formAv.style.display = fechado ? 'block' : 'none';

            // Preenche o nome se o cliente estiver logado
            const inputAutor = document.getElementById('autor-avaliacao');
            const cliente = vrLerJson(sessionStorage, 'vr_usuario_ativo') || vrLerJson(localStorage, 'vr_usuario_ativo');
            if (fechado && inputAutor && !inputAutor.value && cliente && cliente.nome) {
                inputAutor.value = String(cliente.nome).slice(0, 80);
            }
        };
    }

    if (btnCancelarFormAv && formAv) {
        btnCancelarFormAv.onclick = (e) => {
            e.preventDefault();
            formAv.style.display = 'none';
        };
    }

    estrelasClique.forEach(star => {
        star.onclick = function () {
            const val = parseInt(this.getAttribute('data-valor') || this.getAttribute('data-nota') || '5', 10);
            notaSelecionada = val;
            if (inputNotaOculto) inputNotaOculto.value = val;
            estrelasClique.forEach((s, idx) => s.classList.toggle('ativa', idx < val));
        };
    });

    function pertenceAPeca(av) {
        const id = String(av.produto_id ?? av.produtoId ?? '').trim();
        const nome = String(av.produto_nome || av.produtoNome || '').toLowerCase().trim();
        return id === prodIdFinal || (!id && nome === prodNomeFinal.toLowerCase().trim());
    }

    async function carregarAvaliacoes() {
        let daPeca = [];

        try {
            // Só as avaliações desta peça
            const resp = await fetch(`/api/avaliacoes?produto_id=${encodeURIComponent(prodIdFinal)}`);
            if (resp.ok) {
                const dados = await resp.json();
                if (Array.isArray(dados.avaliacoes)) daPeca = dados.avaliacoes;
            }
        } catch (e) {
            console.warn('Buscando avaliações em cache:', e.message);
        }

        // Inclui avaliações antigas salvas só com o nome da peça
        const cacheGeral = vrLerJson(localStorage, 'vr_modas_avaliacoes', []);
        if (Array.isArray(cacheGeral)) {
            const idsJa = new Set(daPeca.map(a => String(a.id)));
            cacheGeral.filter(pertenceAPeca).forEach(a => {
                if (!idsJa.has(String(a.id))) daPeca.push(a);
            });
        }

        const txtQtdTopo = document.getElementById('detalhe-qtd-avaliacoes');
        const estrelasSpans = document.querySelectorAll('#detalhe-estrelas .est-item');

        if (daPeca.length > 0) {
            const soma = daPeca.reduce((acc, cur) => acc + (Number(cur.nota) || 5), 0);
            const mediaExata = soma / daPeca.length;
            const estrelasCheias = Math.round(mediaExata);

            if (txtQtdTopo) {
                txtQtdTopo.innerHTML = `<strong>${mediaExata.toFixed(1)}</strong> (${daPeca.length} ${daPeca.length === 1 ? 'avaliação' : 'avaliações'})`;
                txtQtdTopo.style.color = '#ffffff';
            }
            estrelasSpans.forEach((span, i) => {
                span.classList.toggle('cheia', i < estrelasCheias);
                span.style.color = i < estrelasCheias ? 'var(--dourado, #d4af37)' : '#444';
            });
        } else {
            if (txtQtdTopo) {
                txtQtdTopo.innerHTML = `<strong>0.0</strong> (0 avaliações)`;
                txtQtdTopo.style.color = '#777777';
            }
            estrelasSpans.forEach(span => {
                span.classList.remove('cheia');
                span.style.color = '#444';
            });
        }

        if (!containerListaAv) return;

        if (daPeca.length === 0) {
            containerListaAv.innerHTML = `
                <div style="text-align: center; color: #777; padding: 25px 10px; font-size: 13px; grid-column: 1 / -1;">
                    <p style="margin: 0 0 4px 0; color: #eee; font-weight: bold;">Esta peça ainda não possui avaliações.</p>
                    <small>Seja a primeira pessoa a avaliar após sua compra!</small>
                </div>
            `;
            return;
        }

        containerListaAv.innerHTML = daPeca.map(av => {
            const textoComentario = escaparHtmlDetalhes(av.texto || av.comentario || '');
            const autorSeguro = escaparHtmlDetalhes(av.autor || 'Cliente');
            const notaVal = Math.min(5, Math.max(1, parseInt(av.nota || 5, 10) || 5));
            const estrelasTxt = '★'.repeat(notaVal) + '☆'.repeat(5 - notaVal);
            // Selo só quando o servidor confirmou a compra
            const selo = av.verificado === true ? '<span class="badge-verificado">✓ Compra Verificada</span>' : '';

            return `
                <div class="card-avaliacao-item">
                    <div class="estrelas-card" aria-label="Nota ${notaVal} de 5">${estrelasTxt}</div>
                    <p class="comentario-card">"${textoComentario}"</p>
                    <small class="autor-card">— ${autorSeguro} ${selo}</small>
                </div>
            `;
        }).join('');
    }

    await carregarAvaliacoes();

    const linkAv = document.getElementById('link-avaliacoes');
    if (linkAv) {
        linkAv.onclick = () => {
            const sec = document.getElementById('secao-avaliacoes') || containerListaAv;
            if (sec) sec.scrollIntoView({ behavior: 'smooth' });
        };
    }

    if (formAv) {
        let enviandoAvaliacao = false;

        formAv.onsubmit = async function (e) {
            e.preventDefault();
            if (enviandoAvaliacao) return;

            const inputAutor = document.getElementById('autor-avaliacao') || document.getElementById('av-nome-autor');
            const inputTexto = document.getElementById('texto-avaliacao') || document.getElementById('av-comentario');

            const autor = inputAutor ? inputAutor.value.trim().slice(0, 80) : '';
            const texto = inputTexto ? inputTexto.value.trim().slice(0, 1000) : '';

            if (autor.length < 2 || texto.length < 3) {
                alert('Por favor, preencha o seu nome e o comentário.');
                return;
            }

            enviandoAvaliacao = true;
            if (btnSubmitAv) {
                btnSubmitAv.disabled = true;
                btnSubmitAv.innerText = 'Publicando...';
            }

            try {
                const headers = { 'Content-Type': 'application/json' };
                const token = typeof obterTokenSessao === 'function' ? obterTokenSessao() : '';
                if (token) headers['Authorization'] = `Bearer ${token}`;

                const resp = await fetch('/api/avaliacoes', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                        produto_id: prodIdFinal,
                        produto_nome: prodNomeFinal,
                        autor,
                        texto,
                        nota: notaSelecionada
                    })
                });

                const dados = await resp.json().catch(() => ({}));

                if (!resp.ok || !dados.sucesso) {
                    alert(dados.erro || 'Não foi possível publicar a avaliação.');
                    return;
                }

                // Faz a vitrine buscar as estrelas atualizadas
                localStorage.removeItem('vr_modas_avaliacoes_sync');

                formAv.reset();
                notaSelecionada = 5;
                estrelasClique.forEach(s => s.classList.add('ativa'));
                formAv.style.display = 'none';
                await carregarAvaliacoes();
                avisarDetalhes(dados.avaliacao && dados.avaliacao.verificado
                    ? 'Avaliação publicada com selo de compra verificada! ✨'
                    : 'Avaliação publicada com sucesso! ✨');
            } catch (erroRede) {
                console.error('Erro ao publicar avaliação:', erroRede);
                alert('Erro de conexão ao salvar avaliação.');
            } finally {
                enviandoAvaliacao = false;
                if (btnSubmitAv) {
                    btnSubmitAv.disabled = false;
                    btnSubmitAv.innerText = 'Publicar Avaliação';
                }
            }
        };
    }

    // ==========================================
    // 6. GUIA DE MEDIDAS
    // (fechar com Esc e tocando fora fica no detalhes.html)
    // ==========================================
    const modalGuia = document.getElementById('modal-guia-medidas');
    const btnAbrirGuia = document.getElementById('btn-abrir-guia-medidas');
    const btnFecharGuia = document.getElementById('btn-fechar-guia-medidas') || document.getElementById('btn-fechar-guia');

    if (btnAbrirGuia && modalGuia) {
        btnAbrirGuia.onclick = (e) => {
            e.preventDefault();
            modalGuia.style.display = 'flex';
        };
    }
    if (btnFecharGuia && modalGuia) {
        btnFecharGuia.onclick = () => {
            modalGuia.style.display = 'none';
        };
    }
});