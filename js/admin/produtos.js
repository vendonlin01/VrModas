// ==========================================================================
// VR MODAS - GESTÃO DE PRODUTOS, CATÁLOGO, ESTOQUE & EDIÇÃO (NEON DB)
// js/admin/produtos.js
// ==========================================================================

let listaImagensProdutoBase64 = [];
let coresAdicionadas = [];
let categoriaAtivaAdmin = 'todos';
let listaProdutosGeral = [];
let salvandoProduto = false;

const LIMITE_FOTOS_PRODUTO = 5;
const TAMANHO_MAX_ARQUIVO_MB = 15;

// Funções de proteção compartilhadas (js/db.js)
const escaparAdminProdutos = vrEscaparHtml;
const urlImagemSeguraAdmin = vrUrlImagemSegura;

const gradeTamanhosPorCategoria = {
    'vestidos': ['PP', 'P', 'M', 'G', 'GG', 'Único'],
    'conjuntos': ['PP', 'P', 'M', 'G', 'GG', 'Único'],
    'calcas': ['34', '36', '38', '40', '42', '44', '46'],
    'camisas': ['1', '2', '3', '4', 'P', 'M', 'G', 'GG'],
    'bermudas': ['36', '38', '40', '42', '44', '46'],
    'bolsas': ['Único'],
    'cintos': ['P', 'M', 'G', 'Único'],
    'joias': ['Ajustável', 'Único'],
    'acessorios': ['Único']
};

// Abas que agrupam várias categorias (igual à loja)
const GRUPOS_CATEGORIA_ADMIN = {
    acessorios: ['acessorios', 'bolsas', 'cintos', 'joias']
};

function pertenceCategoriaAdmin(produto, aba) {
    const cat = String(produto.categoria || '').toLowerCase().trim();
    const grupo = GRUPOS_CATEGORIA_ADMIN[aba];
    return grupo ? grupo.includes(cat) : cat === aba;
}

function ehOfertaAdmin(p) {
    const normal = Number(p.preco || 0);
    const promo = Number(p.preco_promocional || 0);
    return p.destaque === true || (promo > 0 && promo < normal);
}

// ==========================================================================
// FOTOS (WebP quando possível, JPG como reserva)
// ==========================================================================
function configurarUploadImagensProduto() {
    const inputImagens = document.getElementById('foto-produto') || document.getElementById('produto-imagens');
    const previewContainer = document.getElementById('preview-fotos') || document.getElementById('preview-imagens-produto');
    if (!inputImagens || !previewContainer) return;

    inputImagens.addEventListener('change', async (e) => {
        const ficheiros = Array.from(e.target.files || []);
        let recusadas = 0;

        for (const ficheiro of ficheiros) {
            if (!ficheiro.type.startsWith('image/')) { recusadas++; continue; }
            if (ficheiro.size > TAMANHO_MAX_ARQUIVO_MB * 1024 * 1024) { recusadas++; continue; }
            if (listaImagensProdutoBase64.length >= LIMITE_FOTOS_PRODUTO) {
                alert(`Limite máximo de ${LIMITE_FOTOS_PRODUTO} fotos por peça atingido.`);
                break;
            }
            const base64 = await redimensionarEConverterImagem(ficheiro);
            if (base64) listaImagensProdutoBase64.push(base64);
            else recusadas++;
        }

        inputImagens.value = '';
        renderizarPreviewImagens();

        if (recusadas > 0) {
            alert(`${recusadas} foto(s) não puderam ser usadas. Envie JPG, PNG ou WebP com até ${TAMANHO_MAX_ARQUIVO_MB} MB.`);
        }
    });
}

function redimensionarEConverterImagem(ficheiro, larguraMax = 720) {
    return new Promise((resolve) => {
        const leitor = new FileReader();
        leitor.onerror = () => resolve(null);
        leitor.onload = (e) => {
            const img = new Image();
            img.onerror = () => resolve(null); // formato que o navegador não abre (ex.: HEIC)
            img.onload = () => {
                let largura = img.width;
                let altura = img.height;
                if (largura > larguraMax) {
                    altura = Math.round((altura * larguraMax) / largura);
                    largura = larguraMax;
                }

                const canvas = document.createElement('canvas');
                canvas.width = largura;
                canvas.height = altura;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff'; // evita fundo preto em PNG transparente
                ctx.fillRect(0, 0, largura, altura);
                ctx.drawImage(img, 0, 0, largura, altura);

                let resultado = canvas.toDataURL('image/webp', 0.78);
                if (!resultado.startsWith('data:image/webp')) {
                    resultado = canvas.toDataURL('image/jpeg', 0.75);
                }
                resolve(resultado);
            };
            img.src = e.target.result;
        };
        leitor.readAsDataURL(ficheiro);
    });
}

function renderizarPreviewImagens() {
    const container = document.getElementById('preview-fotos') || document.getElementById('preview-imagens-produto');
    if (!container) return;

    container.innerHTML = listaImagensProdutoBase64.map((img, idx) => `
        <div style="position: relative; width: 70px; height: 70px; border-radius: 6px; overflow: hidden; border: 1px solid ${idx === 0 ? 'var(--dourado, #d4af37)' : '#444'};">
            <img src="${urlImagemSeguraAdmin(img)}" alt="Foto ${idx + 1}" style="width: 100%; height: 100%; object-fit: cover;">
            ${idx === 0 ? '<span style="position:absolute; bottom:0; left:0; right:0; background:rgba(0,0,0,0.75); color:#d4af37; font-size:9px; font-weight:700; text-align:center;">CAPA</span>' : ''}
            <button type="button" onclick="removerImagemUpload(${idx})" aria-label="Remover foto ${idx + 1}" style="position: absolute; top: 2px; right: 2px; background: rgba(0,0,0,0.75); color: #ff4444; border: none; border-radius: 50%; width: 20px; height: 20px; cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 11px;">&times;</button>
        </div>
    `).join('');
}

function removerImagemUpload(index) {
    listaImagensProdutoBase64.splice(index, 1);
    renderizarPreviewImagens();
}
window.removerImagemUpload = removerImagemUpload;

// ==========================================================================
// CORES & ESTOQUE POR COR
// ==========================================================================
function adicionarCorPendenteDosInputs(silencioso = false) {
    const inputNomeCor = document.getElementById('input-nome-cor');
    const inputQtdCor = document.getElementById('input-qtd-cor');
    if (!inputNomeCor || !inputQtdCor) return false;

    const nomeCor = inputNomeCor.value.trim().slice(0, 40);
    const qtdCor = parseInt(inputQtdCor.value, 10);

    if (!nomeCor && isNaN(qtdCor)) return false;

    if (!nomeCor) {
        if (!silencioso) {
            alert('Digite o nome da cor (Ex: Azul Marinho, Bege, Preto).');
            inputNomeCor.focus();
        }
        return false;
    }

    if (isNaN(qtdCor) || qtdCor <= 0) {
        if (!silencioso) {
            alert('Digite uma quantidade válida maior que zero para esta cor.');
            inputQtdCor.focus();
        }
        return false;
    }

    const existente = coresAdicionadas.find(c => c.nome.toLowerCase() === nomeCor.toLowerCase());
    if (existente) existente.qtd += qtdCor;
    else coresAdicionadas.push({ nome: nomeCor, qtd: qtdCor });

    inputNomeCor.value = '';
    inputQtdCor.value = '';
    renderizarCoresAdicionadas();
    return true;
}

function configurarGerenciadorCores() {
    const btnAddCor = document.getElementById('btn-adicionar-cor');
    const inputNomeCor = document.getElementById('input-nome-cor');
    const inputQtdCor = document.getElementById('input-qtd-cor');
    if (!btnAddCor) return;

    btnAddCor.addEventListener('click', () => {
        if (adicionarCorPendenteDosInputs(false)) inputNomeCor?.focus();
    });

    [inputNomeCor, inputQtdCor].forEach(inp => {
        if (!inp) return;
        inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                if (adicionarCorPendenteDosInputs(false)) inputNomeCor?.focus();
            }
        });
    });
}

function renderizarCoresAdicionadas() {
    const container = document.getElementById('lista-cores-adicionadas');
    const inputEstoqueGeral = document.getElementById('estoque-produto');
    const inputCoresOculto = document.getElementById('cores-produto');
    const inputEstoqueCorOculto = document.getElementById('estoque-por-cor-produto');
    if (!container) return;

    if (coresAdicionadas.length === 0) {
        container.innerHTML = '<span style="color: #666; font-size: 11.5px; font-style: italic;">Nenhuma cor adicionada ainda. Digite o nome, quantidade e aperte (+).</span>';
        if (inputEstoqueGeral) inputEstoqueGeral.value = 0;
        if (inputCoresOculto) inputCoresOculto.value = '';
        if (inputEstoqueCorOculto) inputEstoqueCorOculto.value = '';
        return;
    }

    let somaEstoque = 0;
    container.innerHTML = coresAdicionadas.map((c, idx) => {
        const qtdNum = Math.max(0, parseInt(c.qtd, 10) || 0);
        somaEstoque += qtdNum;
        return `
            <div style="display: inline-flex; align-items: center; gap: 6px; background: #1c1c1c; border: 1px solid var(--dourado, #d4af37); padding: 5px 10px; border-radius: 16px; font-size: 12px; color: #fff;">
                <strong>${escaparAdminProdutos(c.nome)}</strong>: <span style="color: var(--dourado, #d4af37);">${qtdNum} un</span>
                <button type="button" onclick="removerCorAdicionada(${idx})" aria-label="Remover cor ${escaparAdminProdutos(c.nome)}" style="background: transparent; border: none; color: #ff5252; cursor: pointer; font-size: 14px; margin-left: 4px; line-height: 1;">&times;</button>
            </div>
        `;
    }).join('');

    if (inputEstoqueGeral) inputEstoqueGeral.value = somaEstoque;
    if (inputCoresOculto) inputCoresOculto.value = JSON.stringify(coresAdicionadas.map(c => c.nome));
    if (inputEstoqueCorOculto) inputEstoqueCorOculto.value = JSON.stringify(coresAdicionadas);
}

function removerCorAdicionada(idx) {
    coresAdicionadas.splice(idx, 1);
    renderizarCoresAdicionadas();
}
window.removerCorAdicionada = removerCorAdicionada;

// ==========================================================================
// TAMANHOS & DESCONTO
// ==========================================================================
function montarGradeTamanhos(categoria, marcados = []) {
    const containerTamanhos = document.getElementById('container-tamanhos-dinamicos');
    if (!containerTamanhos) return;

    const listaTamanhos = gradeTamanhosPorCategoria[categoria] || ['P', 'M', 'G', 'GG', 'Único'];
    const marcadosTexto = marcados.map(t => String(typeof t === 'object' && t !== null ? (t.tamanho || '') : t));

    containerTamanhos.innerHTML = `
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            ${listaTamanhos.map(tam => `
                <label style="display: inline-flex; align-items: center; gap: 5px; background: #181818; border: 1px solid #333; padding: 6px 12px; border-radius: 6px; cursor: pointer; color: #fff; font-size: 12px; font-weight: 700;">
                    <input type="checkbox" class="check-tamanho" value="${escaparAdminProdutos(tam)}" ${marcadosTexto.includes(tam) ? 'checked' : ''} style="accent-color: var(--dourado, #d4af37); width: 14px; height: 14px;">
                    ${escaparAdminProdutos(tam)}
                </label>
            `).join('')}
        </div>
    `;
}

function configurarTamanhosPorCategoria() {
    const selectCategoria = document.getElementById('categoria-produto');
    if (!selectCategoria) return;
    selectCategoria.addEventListener('change', () => montarGradeTamanhos(selectCategoria.value));
}

function configurarCalculoDesconto() {
    const inputPreco = document.getElementById('preco-produto');
    const inputPromo = document.getElementById('preco-promocional-produto');
    const avisoDesconto = document.getElementById('aviso-desconto');

    function calcular() {
        if (!inputPreco || !inputPromo || !avisoDesconto) return;
        const pNormal = parseFloat(inputPreco.value) || 0;
        const pPromo = parseFloat(inputPromo.value) || 0;

        if (pNormal > 0 && pPromo > 0 && pPromo < pNormal) {
            const perc = Math.round(((pNormal - pPromo) / pNormal) * 100);
            avisoDesconto.innerText = `Economia de ${perc}% para o cliente!`;
            avisoDesconto.style.color = '#4caf50';
            avisoDesconto.style.display = 'block';
        } else if (pNormal > 0 && pPromo > 0 && pPromo >= pNormal) {
            avisoDesconto.innerText = 'O preço promocional precisa ser MENOR que o preço normal.';
            avisoDesconto.style.color = '#ff6b6b';
            avisoDesconto.style.display = 'block';
        } else {
            avisoDesconto.style.display = 'none';
        }
    }

    if (inputPreco) inputPreco.addEventListener('input', calcular);
    if (inputPromo) inputPromo.addEventListener('input', calcular);
}

// ==========================================================================
// TABELA DO CATÁLOGO (carrega ao abrir a aba)
// ==========================================================================
async function carregarEAtualizarTabelaProdutos() {
    const tabelaCorpo = document.getElementById('lista-produtos-admin') || document.getElementById('tabela-produtos-corpo');
    if (!tabelaCorpo) return;

    tabelaCorpo.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--cinza-texto, #888); padding: 25px; font-size: 12px;">Carregando produtos...</td></tr>`;

    try {
        const sql = await getSql();
        const produtos = await sql`SELECT * FROM produtos ORDER BY id DESC;`;

        listaProdutosGeral = Array.isArray(produtos) ? produtos : [];
        atualizarContadoresCategorias(listaProdutosGeral);
        filtrarERenderizarTabelaProdutos();
    } catch (e) {
        console.error('Erro ao carregar lista de produtos:', e);
        tabelaCorpo.innerHTML = `<tr><td colspan="6" style="color: #ff6b6b; text-align: center; padding: 20px; font-size: 12px;">Falha ao obter produtos: ${escaparAdminProdutos(e.message)}</td></tr>`;
    }
}
window.carregarEAtualizarTabelaProdutos = carregarEAtualizarTabelaProdutos;

function filtrarERenderizarTabelaProdutos() {
    const tabelaCorpo = document.getElementById('lista-produtos-admin') || document.getElementById('tabela-produtos-corpo');
    if (!tabelaCorpo) return;

    let filtrados = listaProdutosGeral;
    if (categoriaAtivaAdmin === 'ofertas') {
        filtrados = listaProdutosGeral.filter(ehOfertaAdmin);
    } else if (categoriaAtivaAdmin !== 'todos') {
        filtrados = listaProdutosGeral.filter(p => pertenceCategoriaAdmin(p, categoriaAtivaAdmin));
    }

    if (filtrados.length === 0) {
        tabelaCorpo.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--cinza-texto, #888); padding: 25px; font-size: 12px;">Nenhuma peça encontrada nesta categoria.</td></tr>`;
        return;
    }

    tabelaCorpo.innerHTML = filtrados.map(p => {
        const idNum = parseInt(p.id, 10);
        const precoFmt = Number(p.preco || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        const estoqueTotal = parseInt(p.estoque || 0, 10) || 0;

        const imagens = parseListaSeguraDb(p.imagens, []);
        const srcSegura = urlImagemSeguraAdmin(imagens[0] || p.imagem);
        const cat = escaparAdminProdutos((p.categoria || 'Geral').toUpperCase());
        const nomeSeguro = escaparAdminProdutos(p.nome);
        const corEstoque = estoqueTotal < 5 ? '#ff5252' : '#4cd137';
        const bgEstoque = estoqueTotal < 5 ? 'rgba(255,82,82,0.1)' : 'rgba(76,209,55,0.1)';

        const coresArr = parseListaSeguraDb(p.cores, []);
        const resumoCores = coresArr
            .map(c => (typeof c === 'object' && c !== null) ? `${c.nome} (${c.qtd ?? '?'})` : c)
            .join(', ');

        return `
            <tr>
                <td style="display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; text-align: left;">
                    <img src="${srcSegura}" alt="" loading="lazy" decoding="async" style="width: 38px; height: 44px; object-fit: cover; border-radius: 4px; border: 1px solid #333; flex-shrink: 0;" onerror="this.onerror=null;this.src='img/produto1.jpg'">
                    <div style="flex: 1; min-width: 0;">
                        <div style="display: flex; align-items: center; gap: 5px; margin-bottom: 2px;">
                            <span style="font-size: 9.5px; padding: 1px 5px; border-radius: 3px; background: #222; color: var(--dourado, #d4af37); font-weight: 700;">${cat}</span>
                            <small style="color: #666; font-size: 10px;">#${idNum}</small>
                        </div>
                        <div style="font-size: 12px; font-weight: 600; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${nomeSeguro}</div>
                        <div style="display: flex; align-items: center; gap: 6px; margin-top: 2px;">
                            <span style="font-size: 9.5px; color: ${corEstoque}; background: ${bgEstoque}; border: 1px solid ${corEstoque}; padding: 1px 5px; border-radius: 3px; font-weight: 700;">${estoqueTotal} un</span>
                            ${resumoCores ? `<span style="font-size: 10.5px; color: #777; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escaparAdminProdutos(resumoCores)}</span>` : ''}
                        </div>
                    </div>
                </td>

                <td style="text-align: right; flex-shrink: 0; display: flex; flex-direction: column; align-items: flex-end; gap: 4px;">
                    <div style="color: var(--dourado, #d4af37); font-weight: 700; font-size: 13.5px;">${precoFmt}</div>
                    <div style="display: flex; gap: 4px;">
                        <button type="button" onclick="prepararEdicaoProduto(${idNum})" title="Editar Peça" aria-label="Editar ${nomeSeguro}" style="background: #1a1a1a; border: 1px solid var(--dourado, #d4af37); color: var(--dourado, #d4af37); padding: 4px 8px; border-radius: 4px; cursor: pointer; font-size: 11px;">✏️</button>
                        <button type="button" onclick="excluirProdutoAdmin(${idNum})" title="Excluir Peça" aria-label="Excluir ${nomeSeguro}" style="background: #1a1a1a; border: 1px solid #ff4444; color: #ff4444; padding: 4px 8px; border-radius: 4px; cursor: pointer; font-size: 11px;">🗑️</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

function atualizarContadoresCategorias(produtos) {
    const abas = ['vestidos', 'conjuntos', 'calcas', 'camisas', 'bermudas', 'acessorios'];
    const contadores = { todos: produtos.length, ofertas: produtos.filter(ehOfertaAdmin).length };
    abas.forEach(aba => {
        contadores[aba] = produtos.filter(p => pertenceCategoriaAdmin(p, aba)).length;
    });

    for (const [chave, valor] of Object.entries(contadores)) {
        const el = document.getElementById(`cont-cat-${chave}`);
        if (el) el.innerText = valor;
    }
}

// ==========================================================================
// EDIÇÃO
// ==========================================================================
function prepararEdicaoProduto(idProduto) {
    const produto = listaProdutosGeral.find(p => String(p.id) === String(idProduto));
    if (!produto) {
        alert('Produto não encontrado para edição.');
        return;
    }

    const setValor = (id, valor) => {
        const el = document.getElementById(id);
        if (el) el.value = valor;
    };

    setValor('editando-id', produto.id);
    setValor('nome-produto', produto.nome || '');
    setValor('descricao-produto', produto.descricao || '');
    setValor('preco-produto', produto.preco || '');
    setValor('preco-promocional-produto', produto.preco_promocional || '');

    const checkDestaque = document.getElementById('destaque-promocao');
    if (checkDestaque) checkDestaque.checked = !!produto.destaque;

    const categoria = (produto.categoria || '').toLowerCase();
    const selectCategoria = document.getElementById('categoria-produto');
    if (selectCategoria) selectCategoria.value = categoria;
    montarGradeTamanhos(categoria, parseListaSeguraDb(produto.tamanhos, []));

    // Cores: peças antigas podem ter cores sem quantidade
    const coresRaw = parseListaSeguraDb(produto.cores, []);
    const estoqueAtual = Math.max(0, parseInt(produto.estoque, 10) || 0);
    const temQuantidades = coresRaw.some(c => typeof c === 'object' && c !== null && c.qtd !== undefined);

    if (temQuantidades) {
        coresAdicionadas = coresRaw.map(c => (typeof c === 'object' && c !== null)
            ? { nome: String(c.nome || c.cor || 'Padrão'), qtd: Math.max(0, parseInt(c.qtd, 10) || 0) }
            : { nome: String(c), qtd: 0 });
    } else if (coresRaw.length > 0) {
        // Mantém o estoque real: tudo na primeira cor
        coresAdicionadas = coresRaw.map((c, idx) => ({
            nome: String(typeof c === 'object' && c !== null ? (c.nome || c.cor || 'Padrão') : c),
            qtd: idx === 0 ? estoqueAtual : 0
        }));
        if (coresRaw.length > 1) {
            setTimeout(() => alert(`Esta peça foi cadastrada sem quantidade por cor. Todo o estoque (${estoqueAtual} un) foi colocado em "${coresAdicionadas[0].nome}". Confira e ajuste antes de salvar.`), 300);
        }
    } else {
        coresAdicionadas = estoqueAtual > 0 ? [{ nome: 'Padrão', qtd: estoqueAtual }] : [];
    }
    renderizarCoresAdicionadas();

    const imagens = parseListaSeguraDb(produto.imagens, []);
    listaImagensProdutoBase64 = imagens.length > 0 ? [...imagens] : (produto.imagem ? [produto.imagem] : []);
    renderizarPreviewImagens();

    const tituloForm = document.getElementById('titulo-form-produto');
    const btnSubmit = document.getElementById('btn-submit-produto');
    const btnCancelar = document.getElementById('btn-cancelar-edicao');

    if (tituloForm) tituloForm.innerText = `✏️ Editar Peça #${produto.id}`;
    if (btnSubmit) btnSubmit.innerText = '💾 Atualizar Peça no Catálogo';
    if (btnCancelar) btnCancelar.style.display = 'inline-block';

    if (typeof alternarAbaAdmin === 'function') alternarAbaAdmin('secao-cadastro');
    window.scrollTo({ top: 0, behavior: 'smooth' });
}
window.prepararEdicaoProduto = prepararEdicaoProduto;

function limparFormularioProduto() {
    const form = document.getElementById('form-cadastro-produto');
    if (form) form.reset();

    const inputEditId = document.getElementById('editando-id');
    if (inputEditId) inputEditId.value = '';

    listaImagensProdutoBase64 = [];
    coresAdicionadas = [];
    renderizarPreviewImagens();
    renderizarCoresAdicionadas();

    const containerTamanhos = document.getElementById('container-tamanhos-dinamicos');
    if (containerTamanhos) {
        containerTamanhos.innerHTML = '<span style="color: #777; font-size: 12px;">Selecione primeiro uma categoria acima para carregar a grade.</span>';
    }

    const aviso = document.getElementById('aviso-desconto');
    if (aviso) aviso.style.display = 'none';

    const tituloForm = document.getElementById('titulo-form-produto');
    const btnSubmit = document.getElementById('btn-submit-produto');
    const btnCancelar = document.getElementById('btn-cancelar-edicao');
    if (tituloForm) tituloForm.innerText = '➕ Cadastrar Nova Peça';
    if (btnSubmit) btnSubmit.innerText = '💾 Salvar Peça no Catálogo';
    if (btnCancelar) btnCancelar.style.display = 'none';
}

function cancelarEdicaoProduto() {
    limparFormularioProduto();
    if (typeof alternarAbaAdmin === 'function') alternarAbaAdmin('secao-catalogo');
}
window.cancelarEdicaoProduto = cancelarEdicaoProduto;

// ==========================================================================
// SALVAR
// ==========================================================================
async function salvarProduto(e) {
    e.preventDefault();
    if (salvandoProduto) return;

    // Se digitou cor e quantidade mas não clicou no "+", adiciona sozinho
    adicionarCorPendenteDosInputs(true);

    const editandoId = document.getElementById('editando-id')?.value;
    const nome = (document.getElementById('nome-produto')?.value || '').trim().slice(0, 120);
    const categoria = document.getElementById('categoria-produto')?.value;
    const preco = parseFloat(document.getElementById('preco-produto')?.value || '0');
    const precoPromoDigitado = parseFloat(document.getElementById('preco-promocional-produto')?.value || '0');
    const precoPromocional = precoPromoDigitado > 0 ? precoPromoDigitado : null;
    const estoque = Math.max(0, parseInt(document.getElementById('estoque-produto')?.value || '0', 10) || 0);
    const descricao = (document.getElementById('descricao-produto')?.value || '').trim().slice(0, 2000);
    const destaque = document.getElementById('destaque-promocao')?.checked || false;

    const tamanhosSelecionados = Array.from(document.querySelectorAll('.check-tamanho:checked')).map(chk => chk.value);
    const tamanhos = tamanhosSelecionados.length > 0 ? tamanhosSelecionados : ['Único'];

    if (!nome) { alert('Por favor, informe o nome do produto.'); return; }
    if (!categoria) { alert('Por favor, selecione a categoria do produto.'); return; }
    if (!preco || preco <= 0) { alert('Por favor, informe um preço válido.'); return; }
    if (precoPromocional !== null && precoPromocional >= preco) {
        alert('O preço promocional precisa ser menor que o preço normal. Apague o campo se a peça não estiver em promoção.');
        return;
    }
    if (coresAdicionadas.length === 0 && estoque <= 0) {
        alert('Adicione pelo menos uma cor com quantidade usando o botão (+) antes de salvar.');
        return;
    }
    if (listaImagensProdutoBase64.length === 0) {
        alert('Por favor, envie pelo menos uma foto para a peça.');
        return;
    }

    salvandoProduto = true;
    const btnSubmit = document.getElementById('btn-submit-produto');
    if (btnSubmit) {
        btnSubmit.disabled = true;
        btnSubmit.innerText = editandoId ? 'Atualizando peça...' : 'Publicando peça na vitrine...';
    }

    try {
        const sql = await getSql();
        const imagensJson = JSON.stringify(listaImagensProdutoBase64);
        const capa = listaImagensProdutoBase64[0] || 'img/produto1.jpg';

        if (editandoId) {
            await sql`
                UPDATE produtos
                SET
                    nome = ${nome},
                    categoria = ${categoria},
                    preco = ${preco},
                    preco_promocional = ${precoPromocional},
                    estoque = ${estoque},
                    descricao = ${descricao},
                    destaque = ${destaque},
                    imagens = ${imagensJson},
                    imagem = ${capa},
                    tamanhos = ${JSON.stringify(tamanhos)},
                    cores = ${JSON.stringify(coresAdicionadas)}
                WHERE id = ${parseInt(editandoId, 10)};
            `;
            alert('Peça atualizada e publicada na vitrine com sucesso!');
        } else {
            await sql`
                INSERT INTO produtos (
                    nome, categoria, preco, preco_promocional, estoque, descricao,
                    destaque, imagens, imagem, tamanhos, cores
                ) VALUES (
                    ${nome}, ${categoria}, ${preco}, ${precoPromocional}, ${estoque}, ${descricao},
                    ${destaque}, ${imagensJson}, ${capa},
                    ${JSON.stringify(tamanhos)}, ${JSON.stringify(coresAdicionadas)}
                );
            `;
            alert('Peça cadastrada e publicada na vitrine com sucesso!');
        }

        limparFormularioProduto();
        if (typeof alternarAbaAdmin === 'function') alternarAbaAdmin('secao-catalogo');
        if (typeof sincronizarProdutosNeon === 'function') sincronizarProdutosNeon(true);
    } catch (err) {
        console.error('Erro ao salvar produto:', err);
        alert('Falha ao salvar produto: ' + err.message);
    } finally {
        salvandoProduto = false;
        if (btnSubmit) {
            btnSubmit.disabled = false;
            btnSubmit.innerText = document.getElementById('editando-id')?.value
                ? '💾 Atualizar Peça no Catálogo'
                : '💾 Salvar Peça no Catálogo';
        }
    }
}

async function atualizarEstoqueRapido(idProduto, novoEstoque) {
    try {
        const sql = await getSql();
        await sql`
            UPDATE produtos
            SET estoque = ${Math.max(0, parseInt(novoEstoque, 10) || 0)}
            WHERE id = ${parseInt(idProduto, 10)};
        `;
        if (typeof sincronizarProdutosNeon === 'function') sincronizarProdutosNeon(true);
    } catch (e) {
        console.error('Erro ao atualizar estoque:', e);
        alert('Falha ao atualizar estoque.');
    }
}
window.atualizarEstoqueRapido = atualizarEstoqueRapido;

async function excluirProdutoAdmin(idProduto) {
    const produto = listaProdutosGeral.find(p => String(p.id) === String(idProduto));
    const nome = produto && produto.nome ? `"${produto.nome}"` : 'este produto';
    if (!confirm(`Deseja realmente excluir ${nome}? Esta ação não pode ser desfeita.`)) return;

    try {
        const sql = await getSql();
        await sql`DELETE FROM produtos WHERE id = ${parseInt(idProduto, 10)};`;
        await carregarEAtualizarTabelaProdutos();
        if (typeof sincronizarProdutosNeon === 'function') sincronizarProdutosNeon(true);
    } catch (e) {
        console.error('Erro ao excluir produto:', e);
        alert('Erro ao excluir produto.');
    }
}
window.excluirProdutoAdmin = excluirProdutoAdmin;

document.addEventListener('DOMContentLoaded', () => {
    configurarUploadImagensProduto();
    configurarGerenciadorCores();
    configurarTamanhosPorCategoria();
    configurarCalculoDesconto();
    // A tabela carrega quando a aba "Catálogo" é aberta (core.js)

    const formProduto = document.getElementById('form-cadastro-produto');
    if (formProduto) formProduto.addEventListener('submit', salvarProduto);

    const btnCancelar = document.getElementById('btn-cancelar-edicao');
    if (btnCancelar) btnCancelar.addEventListener('click', cancelarEdicaoProduto);

    const botoesCat = document.querySelectorAll('#abas-categorias-admin .btn-aba-cat');
    botoesCat.forEach(btn => {
        btn.addEventListener('click', () => {
            botoesCat.forEach(b => b.classList.remove('ativo'));
            btn.classList.add('ativo');
            categoriaAtivaAdmin = btn.getAttribute('data-cat') || 'todos';
            filtrarERenderizarTabelaProdutos();
        });
    });
});