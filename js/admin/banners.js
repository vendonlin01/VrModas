// ==========================================================================
// VR MODAS - GESTÃO DE BANNERS DA VITRINE (NEON DB)
// js/admin/banners.js
// ==========================================================================

let bannerImagemBase64 = null;
let publicandoBanner = false;

const TAMANHO_MAX_BANNER_MB = 15;

// Funções de proteção compartilhadas (js/db.js)
const escaparAdminBanners = vrEscaparHtml;
const urlBannerSegura = vrUrlImagemSegura;

function podeGerirBanners() {
    return typeof adminTemPermissao === 'function' ? adminTemPermissao('banners') : true;
}

// Mesma regra do carrossel da home: só páginas da loja ou https
function linkBannerValido(url) {
    const val = String(url || '').trim();
    if (!val) return '#vitrine';
    if (/^(https:\/\/|\/(?!\/)|\.\/|#[\w-]*$|[a-zA-Z0-9_-]+\.html([?#].*)?$)/i.test(val)) return val.slice(0, 200);
    return null;
}

// Faz a home deste aparelho buscar os banners novos na hora
function invalidarCacheBannersLoja() {
    localStorage.removeItem('vr_modas_banners_sync');
}

function ehAtivo(banner) {
    return banner.ativo === true || banner.ativo === 'true' || banner.ativo === 1 || banner.ativo === null || banner.ativo === undefined;
}

// ==========================================================================
// FOTO DO BANNER (WebP quando possível, JPG como reserva)
// ==========================================================================
function converterFotoBanner(ficheiro, larguraMax = 1200) {
    return new Promise((resolve) => {
        const leitor = new FileReader();
        leitor.onerror = () => resolve(null);
        leitor.onload = (evento) => {
            const img = new Image();
            img.onerror = () => resolve(null);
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
                ctx.fillStyle = '#000000';
                ctx.fillRect(0, 0, largura, altura);
                ctx.drawImage(img, 0, 0, largura, altura);

                let resultado = canvas.toDataURL('image/webp', 0.8);
                if (!resultado.startsWith('data:image/webp')) {
                    resultado = canvas.toDataURL('image/jpeg', 0.8);
                }
                resolve(resultado);
            };
            img.src = evento.target.result;
        };
        leitor.readAsDataURL(ficheiro);
    });
}

function configurarUploadBanner() {
    const inputBanner = document.getElementById('foto-banner') || document.getElementById('banner-imagem-arquivo');
    if (!inputBanner) return;

    inputBanner.addEventListener('change', async (e) => {
        const ficheiro = e.target.files && e.target.files[0];
        if (!ficheiro) return;

        if (!ficheiro.type.startsWith('image/') || ficheiro.size > TAMANHO_MAX_BANNER_MB * 1024 * 1024) {
            alert(`Envie uma imagem JPG, PNG ou WebP com até ${TAMANHO_MAX_BANNER_MB} MB.`);
            inputBanner.value = '';
            return;
        }

        const convertida = await converterFotoBanner(ficheiro);
        if (!convertida) {
            alert('Não foi possível abrir esta imagem. Tente salvar a foto como JPG e envie de novo.');
            inputBanner.value = '';
            return;
        }

        bannerImagemBase64 = convertida;
        renderizarPreviewBanner();
    });
}

function renderizarPreviewBanner() {
    const previewContainer = document.getElementById('preview-banner');
    if (!previewContainer) return;

    if (!bannerImagemBase64) {
        previewContainer.innerHTML = '';
        return;
    }

    previewContainer.innerHTML = `
        <div style="margin-top: 10px; position: relative; border-radius: 6px; overflow: hidden; border: 1px solid #444; max-width: 320px;">
            <img src="${urlBannerSegura(bannerImagemBase64)}" alt="Prévia do banner" style="width: 100%; height: auto; display: block; object-fit: cover;">
            <button type="button" onclick="limparPreviewBanner()" aria-label="Remover foto" style="position: absolute; top: 4px; right: 4px; background: rgba(0,0,0,0.8); color: #ff4444; border: none; border-radius: 50%; width: 24px; height: 24px; cursor: pointer; font-weight: bold;">&times;</button>
        </div>
    `;
}

function limparPreviewBanner() {
    bannerImagemBase64 = null;
    const inputBanner = document.getElementById('foto-banner') || document.getElementById('banner-imagem-arquivo');
    if (inputBanner) inputBanner.value = '';
    renderizarPreviewBanner();
}
window.limparPreviewBanner = limparPreviewBanner;

// ==========================================================================
// LISTA DE BANNERS (carrega ao abrir a aba)
// ==========================================================================
async function carregarEAtualizarListaBanners() {
    if (!podeGerirBanners()) return;

    const containerLista = document.getElementById('lista-banners-admin');
    if (!containerLista) return;

    containerLista.innerHTML = '<p style="color: var(--cinza-texto, #888); text-align: center; padding: 20px;">Carregando banners...</p>';

    try {
        const sql = await getSql();
        const banners = await sql`SELECT * FROM banners ORDER BY id DESC;`;

        if (!Array.isArray(banners) || banners.length === 0) {
            containerLista.innerHTML = '<p style="color: var(--cinza-texto, #888); text-align: center; padding: 20px;">Nenhum banner cadastrado no momento.</p>';
            return;
        }

        containerLista.innerHTML = banners.map(b => {
            const idNum = parseInt(b.id, 10);
            const ativo = ehAtivo(b);
            const img = urlBannerSegura(b.imagem || b.foto || b.url);
            const titulo = escaparAdminBanners(b.titulo || 'Sem título');
            const subtitulo = escaparAdminBanners(b.subtitulo || b.descricao || '');
            const linkBruto = b.btn_link || b.link || '#vitrine';
            const linkOk = linkBannerValido(linkBruto) !== null;
            const btnTexto = escaparAdminBanners(b.btn_texto || b.texto_botao || 'Ver Coleção');

            return `
                <div style="display: flex; align-items: center; justify-content: space-between; background: rgba(255,255,255,0.03); border: 1px solid ${ativo ? '#2e2e2e' : '#3a2a2a'}; border-radius: 8px; padding: 12px; margin-bottom: 12px; gap: 14px; flex-wrap: wrap; ${ativo ? '' : 'opacity: 0.6;'}">
                    <div style="display: flex; align-items: center; gap: 14px; min-width: 0;">
                        <img src="${img}" alt="" loading="lazy" style="width: 100px; height: 50px; object-fit: cover; border-radius: 4px; border: 1px solid #444; flex-shrink: 0;" onerror="this.onerror=null;this.src='img/produto1.jpg'">
                        <div style="min-width: 0;">
                            <strong style="color: #fff; font-size: 14px;">${titulo}</strong>
                            ${ativo ? '' : '<span style="margin-left:6px; font-size:10px; color:#ff8a65; border:1px solid #ff8a65; border-radius:10px; padding:1px 6px;">OCULTO</span>'}
                            <div style="color: #aaa; font-size: 12px;">${subtitulo}</div>
                            <small style="color: ${linkOk ? 'var(--dourado, #d4af37)' : '#ff6b6b'}; font-size: 11px;">
                                Botão: ${btnTexto} ➔ ${escaparAdminBanners(linkBruto)}${linkOk ? '' : ' (link inválido: a home usará o catálogo)'}
                            </small>
                        </div>
                    </div>
                    <div style="display: flex; gap: 6px;">
                        <button type="button" class="btn-alternar-banner" data-id="${idNum}" data-ativo="${ativo}" title="${ativo ? 'Ocultar da home' : 'Mostrar na home'}" style="background: transparent; border: 1px solid #666; color: #ccc; padding: 6px 10px; border-radius: 4px; cursor: pointer; font-size: 12px;">
                            ${ativo ? '🙈 Ocultar' : '👁️ Mostrar'}
                        </button>
                        <button type="button" class="btn-excluir-banner" data-id="${idNum}" title="Excluir Banner" style="background: transparent; border: 1px solid #ff4444; color: #ff4444; padding: 6px 10px; border-radius: 4px; cursor: pointer; font-size: 12px;">
                            🗑️ Excluir
                        </button>
                    </div>
                </div>
            `;
        }).join('');
    } catch (e) {
        console.error('Erro ao listar banners:', e);
        containerLista.innerHTML = `<p style="color: #ff6b6b; text-align: center; padding: 15px;">Falha ao carregar banners: ${escaparAdminBanners(e.message)}</p>`;
    }
}
window.carregarEAtualizarListaBanners = carregarEAtualizarListaBanners;

// ==========================================================================
// PUBLICAR / OCULTAR / EXCLUIR
// ==========================================================================
async function salvarNovoBanner(e) {
    e.preventDefault();
    if (publicandoBanner) return;

    const titulo = (document.getElementById('titulo-banner')?.value || '').trim().slice(0, 80);
    const subtitulo = (document.getElementById('subtitulo-banner')?.value || '').trim().slice(0, 140);
    const btnTexto = ((document.getElementById('btn-texto-banner')?.value || '').trim() || 'Ver Coleção').slice(0, 30);
    const btnLink = linkBannerValido(document.getElementById('btn-link-banner')?.value);

    if (!bannerImagemBase64) {
        alert('Por favor, selecione uma foto para o banner.');
        return;
    }
    if (btnLink === null) {
        alert('Link do botão inválido. Use uma página da loja (ex.: produtos.html, produtos.html?categoria=vestidos, #vitrine) ou um endereço que comece com https://');
        document.getElementById('btn-link-banner')?.focus();
        return;
    }

    publicandoBanner = true;
    const btnSubmit = document.querySelector('#form-cadastro-banner button[type="submit"]');
    const textoOriginal = btnSubmit ? btnSubmit.innerText : '';
    if (btnSubmit) {
        btnSubmit.disabled = true;
        btnSubmit.innerText = 'Publicando Banner...';
    }

    try {
        const sql = await getSql();
        try {
            await sql`
                INSERT INTO banners (titulo, subtitulo, imagem, btn_texto, btn_link, ativo)
                VALUES (${titulo}, ${subtitulo}, ${bannerImagemBase64}, ${btnTexto}, ${btnLink}, true);
            `;
        } catch (err) {
            // Só tenta o formato antigo se a tabela for de uma versão antiga (sem as colunas novas)
            if (!/column .* does not exist|coluna .* não existe/i.test(err.message || '')) throw err;
            await sql`
                INSERT INTO banners (titulo, subtitulo, imagem, link)
                VALUES (${titulo}, ${subtitulo}, ${bannerImagemBase64}, ${btnLink});
            `;
        }

        alert('🎨 Banner publicado com sucesso na Home!');
        document.getElementById('form-cadastro-banner')?.reset();
        limparPreviewBanner();
        invalidarCacheBannersLoja();
        await carregarEAtualizarListaBanners();
    } catch (err) {
        console.error('Erro ao cadastrar banner:', err);
        alert('Falha ao salvar o banner: ' + err.message);
    } finally {
        publicandoBanner = false;
        if (btnSubmit) {
            btnSubmit.disabled = false;
            btnSubmit.innerText = textoOriginal || 'Publicar Banner na Home';
        }
    }
}

async function alternarVisibilidadeBanner(idBanner, estaAtivo) {
    try {
        const sql = await getSql();
        await sql`UPDATE banners SET ativo = ${!estaAtivo} WHERE id = ${parseInt(idBanner, 10)};`;
        invalidarCacheBannersLoja();
        await carregarEAtualizarListaBanners();
    } catch (e) {
        console.error('Erro ao alterar banner:', e);
        alert('Erro ao alterar a visibilidade do banner: ' + e.message);
    }
}

async function excluirBannerAdmin(idBanner) {
    if (!confirm('Deseja realmente EXCLUIR este banner? Se quiser só tirar da home por um tempo, use "Ocultar".')) return;

    try {
        const sql = await getSql();
        await sql`DELETE FROM banners WHERE id = ${parseInt(idBanner, 10)};`;
        invalidarCacheBannersLoja();
        await carregarEAtualizarListaBanners();
    } catch (e) {
        console.error('Erro ao excluir banner:', e);
        alert('Erro ao excluir banner: ' + e.message);
    }
}
window.excluirBannerAdmin = excluirBannerAdmin;

document.addEventListener('DOMContentLoaded', () => {
    configurarUploadBanner();

    const formBanner = document.getElementById('form-cadastro-banner');
    if (formBanner) formBanner.addEventListener('submit', salvarNovoBanner);

    // Botões da lista: um ouvinte só
    const containerLista = document.getElementById('lista-banners-admin');
    if (containerLista) {
        containerLista.addEventListener('click', (e) => {
            const btnAlternar = e.target.closest('.btn-alternar-banner');
            if (btnAlternar) {
                alternarVisibilidadeBanner(btnAlternar.getAttribute('data-id'), btnAlternar.getAttribute('data-ativo') === 'true');
                return;
            }
            const btnExcluir = e.target.closest('.btn-excluir-banner');
            if (btnExcluir) excluirBannerAdmin(btnExcluir.getAttribute('data-id'));
        });
    }

    // A lista carrega quando a aba "Banners" é aberta (core.js)
});