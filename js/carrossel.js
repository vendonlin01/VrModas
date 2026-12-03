/* =====================================================
   CARROSSEL DE BANNERS - VR MODAS
   Deslize (Swipe) + 3s Automático + Setas + Conteúdo Seguro
   ===================================================== */

const VALIDADE_CACHE_BANNERS_MS = 60 * 1000;

// Foto do banner: só origens seguras (devolve o valor puro, para uso via DOM)
function imagemBannerSegura(src) {
    const val = String(src || '').trim();
    if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/.test(val)) return val.replace(/\s/g, '');
    if (/^(https:\/\/|\/(?!\/)|\.\/|img\/)/i.test(val)) return val;
    return '';
}

// Link do botão: só páginas da loja ou https (bloqueia "javascript:")
function linkBannerSeguro(url) {
    const val = String(url || '').trim();
    if (/^(https:\/\/|\/(?!\/)|\.\/|#[\w-]*$|[a-zA-Z0-9_-]+\.html([?#].*)?$)/i.test(val)) return val;
    return 'produtos.html';
}

// Protege o endereço dentro do url("...") do CSS
function cssUrlSegura(valor) {
    return String(valor).replace(/["\\\n\r]/g, c => encodeURIComponent(c));
}

function lerBannersCache() {
    try {
        const lista = JSON.parse(localStorage.getItem('vr_modas_banners'));
        return Array.isArray(lista) ? lista : [];
    } catch (e) {
        return [];
    }
}

async function sincronizarBannersNeon(forcar = false) {
    const ultimaSync = parseInt(localStorage.getItem('vr_modas_banners_sync') || '0', 10);
    const temCache = localStorage.getItem('vr_modas_banners') !== null;
    if (!forcar && temCache && (Date.now() - ultimaSync) < VALIDADE_CACHE_BANNERS_MS) return;

    try {
        const sql = (typeof getSql === 'function') ? await getSql() : window.sql;
        if (!sql) return;

        const dadosBanners = await sql`SELECT * FROM banners WHERE ativo = true ORDER BY ordem ASC, id ASC;`;
        if (!Array.isArray(dadosBanners)) return;

        const formatados = dadosBanners.map(b => ({
            id: b.id,
            titulo: String(b.titulo || '').slice(0, 120),
            subtitulo: String(b.subtitulo || '').slice(0, 200),
            imagem: imagemBannerSegura(b.imagem),
            btnLink: linkBannerSeguro(b.btn_link),
            btnTexto: String(b.btn_texto || 'Ver Coleção').slice(0, 40)
        }));

        const novoJson = JSON.stringify(formatados);
        const mudou = novoJson !== localStorage.getItem('vr_modas_banners');

        try {
            localStorage.setItem('vr_modas_banners', novoJson);
            localStorage.setItem('vr_modas_banners_sync', String(Date.now()));
        } catch (erroEspaco) {
            console.warn('Banners grandes demais para o cache do navegador:', erroEspaco.message);
        }

        // Só redesenha se algo mudou (evita piscar e voltar ao 1º slide)
        if (mudou && typeof window.inicializarCarrosselUI === 'function') {
            window.inicializarCarrosselUI(formatados);
        }
    } catch (erro) {
        console.warn('⚠️ Usando banners locais temporários:', erro.message);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const container = document.getElementById('carrossel-home');
    if (!container) return;

    const trilho = document.getElementById('trilho-banners') || container;
    const btnPrev = document.getElementById('btn-banner-prev');
    const btnNext = document.getElementById('btn-banner-next');
    const containerIndicadores = document.getElementById('carrossel-indicadores');

    const TEMPO_ROTATIVO = 3000;
    const reduzirMovimento = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    let slideAtual = 0;
    let totalSlides = 0;
    let timerAuto = null;
    let pausadoPorMenu = false;

    function atualizarIndicadores() {
        if (!containerIndicadores) return;
        containerIndicadores.querySelectorAll('.ponto-ind').forEach((p, idx) => {
            p.classList.toggle('ativo', idx === slideAtual);
            p.setAttribute('aria-current', idx === slideAtual ? 'true' : 'false');
        });
    }

    function irPara(indice) {
        if (totalSlides === 0) return;
        slideAtual = (indice + totalSlides) % totalSlides;
        trilho.style.transform = `translateX(-${slideAtual * 100}%)`;
        atualizarIndicadores();
    }

    function proximo() { irPara(slideAtual + 1); }
    function anterior() { irPara(slideAtual - 1); }

    function pararAuto() {
        if (timerAuto) {
            clearInterval(timerAuto);
            timerAuto = null;
        }
    }

    function iniciarAuto() {
        pararAuto();
        if (totalSlides <= 1 || reduzirMovimento || pausadoPorMenu || document.hidden) return;
        timerAuto = setInterval(proximo, TEMPO_ROTATIVO);
    }

    // Usadas pela home ao abrir/fechar o menu lateral
    window.pausarCarrossel = function () {
        pausadoPorMenu = true;
        pararAuto();
    };
    window.retomarCarrossel = function () {
        pausadoPorMenu = false;
        iniciarAuto();
    };

    // Para de girar quando a aba fica em segundo plano
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) pararAuto();
        else iniciarAuto();
    });

    // ----- Controles (registrados uma única vez) -----
    if (btnNext) {
        btnNext.onclick = (e) => {
            e.stopPropagation();
            proximo();
            iniciarAuto();
        };
    }
    if (btnPrev) {
        btnPrev.onclick = (e) => {
            e.stopPropagation();
            anterior();
            iniciarAuto();
        };
    }

    container.addEventListener('mouseenter', pararAuto);
    container.addEventListener('mouseleave', iniciarAuto);

    let toqueInicioX = 0;
    let toqueInicioY = 0;
    let toqueFimX = 0;
    let toqueFimY = 0;

    container.addEventListener('touchstart', (e) => {
        toqueInicioX = toqueFimX = e.changedTouches[0].screenX;
        toqueInicioY = toqueFimY = e.changedTouches[0].screenY;
        pararAuto();
    }, { passive: true });

    container.addEventListener('touchmove', (e) => {
        toqueFimX = e.changedTouches[0].screenX;
        toqueFimY = e.changedTouches[0].screenY;
    }, { passive: true });

    container.addEventListener('touchend', () => {
        const diffX = toqueInicioX - toqueFimX;
        const diffY = toqueInicioY - toqueFimY;
        const DISTANCIA_MINIMA = 35;

        if (totalSlides > 1 && Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > DISTANCIA_MINIMA) {
            if (diffX > 0) proximo();
            else anterior();
        }
        iniciarAuto();
    }, { passive: true });

    container.addEventListener('touchcancel', iniciarAuto, { passive: true });

    // ----- Montagem dos slides (via DOM: textos nunca viram código) -----
    function criarSlide(banner) {
        const slide = document.createElement('div');
        slide.className = 'slide';

        const img = imagemBannerSegura(banner.imagem);
        slide.style.backgroundImage = img
            ? `linear-gradient(rgba(0,0,0,0.5), rgba(0,0,0,0.5)), url("${cssUrlSegura(img)}")`
            : 'linear-gradient(rgba(0,0,0,0.5), rgba(0,0,0,0.5))';

        const conteudo = document.createElement('div');
        conteudo.className = 'slide-content';

        const titulo = document.createElement('h1');
        titulo.textContent = banner.titulo || '';

        const subtitulo = document.createElement('p');
        subtitulo.textContent = banner.subtitulo || '';

        const botao = document.createElement('a');
        botao.className = 'btn-dourado';
        botao.href = linkBannerSeguro(banner.btnLink);
        botao.textContent = banner.btnTexto || 'Ver Coleção';

        conteudo.append(titulo, subtitulo, botao);
        slide.appendChild(conteudo);
        return slide;
    }

    window.inicializarCarrosselUI = function (listaRecebida) {
        const banners = Array.isArray(listaRecebida) ? listaRecebida : lerBannersCache();
        const cacheVazioConfirmado = localStorage.getItem('vr_modas_banners') === '[]';

        if (banners.length > 0) {
            const fragmento = document.createDocumentFragment();
            banners.forEach(b => fragmento.appendChild(criarSlide(b)));
            trilho.innerHTML = '';
            trilho.appendChild(fragmento);
            container.style.display = '';
        } else if (cacheVazioConfirmado) {
            // Nenhum banner ativo no admin: esconde o espaço vazio
            trilho.innerHTML = '';
            totalSlides = 0;
            pararAuto();
            container.style.display = 'none';
            return;
        }

        totalSlides = trilho.querySelectorAll('.slide').length;

        if (totalSlides <= 1) {
            if (btnPrev) btnPrev.style.display = 'none';
            if (btnNext) btnNext.style.display = 'none';
            if (containerIndicadores) containerIndicadores.innerHTML = '';
            slideAtual = 0;
            trilho.style.transform = '';
            pararAuto();
            return;
        }

        if (btnPrev) btnPrev.style.display = '';
        if (btnNext) btnNext.style.display = '';

        if (containerIndicadores) {
            containerIndicadores.innerHTML = '';
            for (let i = 0; i < totalSlides; i++) {
                const ponto = document.createElement('div');
                ponto.className = 'ponto-ind';
                ponto.setAttribute('role', 'button');
                ponto.setAttribute('aria-label', `Ir para o banner ${i + 1}`);
                ponto.onclick = () => {
                    irPara(i);
                    iniciarAuto();
                };
                containerIndicadores.appendChild(ponto);
            }
        }

        if (slideAtual >= totalSlides) slideAtual = 0;
        irPara(slideAtual);
        iniciarAuto();
    };

    window.inicializarCarrosselUI();
    sincronizarBannersNeon();
});