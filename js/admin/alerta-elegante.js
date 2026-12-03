// ==========================================================================
// VR MODAS - SISTEMA DE ALERTAS & NOTIFICAÇÕES ELEGANTES (PAINEL ADMIN)
// js/admin/alerta-elegante.js
// ==========================================================================

(function () {
    const CHAVES_SESSAO = [
        'vr_auth_token', 'vr_token', 'vr_usuario_ativo', 'vr_cliente_dados',
        'vr_admin_logado', 'usuarioLogado', 'vr_modas_pedidos'
    ];

    const filaAlertas = [];
    let alertaAberto = false;
    let elementoFocadoAntes = null;

    function injetarEstilosAlertaVR() {
        if (document.getElementById('vr-alerta-estilos')) return;
        const style = document.createElement('style');
        style.id = 'vr-alerta-estilos';
        style.textContent = `
            #vr-modal-alerta-overlay {
                position: fixed; inset: 0; background: rgba(0, 0, 0, 0.82);
                backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
                display: none; align-items: center; justify-content: center;
                z-index: 99999; padding: 18px; animation: vrFadeIn 0.2s ease-out;
            }
            #vr-modal-alerta-box {
                background: linear-gradient(180deg, #181818 0%, #101010 100%);
                border: 1px solid #2e2e2e; border-top: 3px solid var(--dourado, #d4af37);
                border-radius: 12px; max-width: 400px; width: 100%; padding: 24px 20px 20px;
                color: #fff; text-align: center;
                box-shadow: 0 20px 50px rgba(0, 0, 0, 0.9), 0 0 25px rgba(212, 175, 55, 0.12);
                font-family: 'Montserrat', sans-serif; animation: vrPopIn 0.22s ease-out forwards;
            }
            #vr-modal-alerta-icone {
                width: 48px; height: 48px; margin: 0 auto 12px; border-radius: 50%;
                display: flex; align-items: center; justify-content: center; font-size: 22px;
                background: rgba(212, 175, 55, 0.12); border: 1px solid rgba(212, 175, 55, 0.35);
            }
            #vr-modal-alerta-titulo {
                margin: 0 0 8px 0; font-size: 16px; font-weight: 800;
                color: var(--dourado, #d4af37); letter-spacing: 0.3px;
            }
            #vr-modal-alerta-texto {
                margin: 0 0 20px 0; font-size: 13px; line-height: 1.5;
                color: #d0d0d0; word-break: break-word; white-space: pre-line;
            }
            .vr-alerta-acoes { display: flex; gap: 10px; justify-content: center; }
            .vr-btn-alerta-primario {
                flex: 1; background: linear-gradient(135deg, var(--dourado, #d4af37) 0%, #b5952f 100%);
                color: #000; border: none; padding: 11px 16px; border-radius: 8px;
                font-family: 'Montserrat', sans-serif; font-size: 13px; font-weight: 800;
                text-transform: uppercase; letter-spacing: 0.5px; cursor: pointer;
                transition: transform 0.15s ease, opacity 0.15s ease;
            }
            .vr-btn-alerta-primario:active { transform: scale(0.97); }
            .vr-btn-alerta-primario:focus-visible,
            .vr-btn-alerta-secundario:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
            .vr-btn-alerta-secundario {
                background: #222; color: #ccc; border: 1px solid #383838; padding: 11px 14px;
                border-radius: 8px; font-family: 'Montserrat', sans-serif; font-size: 12px;
                font-weight: 700; cursor: pointer;
            }
            @keyframes vrFadeIn { from { opacity: 0; } to { opacity: 1; } }
            @keyframes vrPopIn { from { transform: scale(0.92); opacity: 0; } to { transform: scale(1); opacity: 1; } }
        `;
        document.head.appendChild(style);
    }

    function criarModalAlertaVR() {
        injetarEstilosAlertaVR();
        let overlay = document.getElementById('vr-modal-alerta-overlay');
        if (overlay) return overlay;

        overlay = document.createElement('div');
        overlay.id = 'vr-modal-alerta-overlay';
        overlay.innerHTML = `
            <div id="vr-modal-alerta-box" role="alertdialog" aria-modal="true" aria-labelledby="vr-modal-alerta-titulo" aria-describedby="vr-modal-alerta-texto">
                <div id="vr-modal-alerta-icone" aria-hidden="true">✨</div>
                <h3 id="vr-modal-alerta-titulo">Aviso VR Modas</h3>
                <p id="vr-modal-alerta-texto"></p>
                <div class="vr-alerta-acoes" id="vr-modal-alerta-acoes"></div>
            </div>
        `;
        document.body.appendChild(overlay);

        // Tocar fora da caixa fecha (exceto no aviso de sessão expirada)
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay && overlay.dataset.tipo !== 'sessao') fecharAlerta();
        });

        return overlay;
    }

    function fecharAlerta() {
        const overlay = document.getElementById('vr-modal-alerta-overlay');
        if (overlay) overlay.style.display = 'none';
        alertaAberto = false;

        if (elementoFocadoAntes && typeof elementoFocadoAntes.focus === 'function') {
            try { elementoFocadoAntes.focus(); } catch (e) { /* elemento saiu da tela */ }
        }
        elementoFocadoAntes = null;

        // Mostra o próximo da fila
        if (filaAlertas.length > 0) setTimeout(() => exibirAlerta(filaAlertas.shift()), 120);
    }

    function aplicarVisual(box, iconeEl, tituloEl, cor, fundoIcone, bordaIcone, icone, titulo) {
        box.style.borderTopColor = cor;
        iconeEl.style.background = fundoIcone;
        iconeEl.style.borderColor = bordaIcone;
        iconeEl.textContent = icone;
        tituloEl.style.color = cor;
        tituloEl.textContent = titulo;
    }

    function exibirAlerta(mensagemBruta) {
        const overlay = criarModalAlertaVR();
        const box = document.getElementById('vr-modal-alerta-box');
        const iconeEl = document.getElementById('vr-modal-alerta-icone');
        const tituloEl = document.getElementById('vr-modal-alerta-titulo');
        const textoEl = document.getElementById('vr-modal-alerta-texto');
        const acoesEl = document.getElementById('vr-modal-alerta-acoes');

        alertaAberto = true;
        elementoFocadoAntes = document.activeElement;

        const bruta = String(mensagemBruta ?? '');
        let msg = bruta
            .replace(/^Falha ao salvar produto no Neon:\s*/i, '')
            .replace(/\s*->\s*[a-z0-9_]+\s*$/i, '') // esconde códigos técnicos do final
            .replace(/^✅\s*/, '')
            .trim();

        const ehErroSessao = /sess[aã]o administrativa expirada|assinatura_invalida|fa[çc]a login novamente/i.test(bruta);
        const ehSemPermissao = !ehErroSessao && /n[aã]o tem permiss|apenas o propriet|acesso restrito|⛔/i.test(bruta);
        const ehErro = !ehErroSessao && !ehSemPermissao && /erro|falha|inv[aá]lid|negad|proibid|insuficiente|n[aã]o foi poss[ií]vel|sem permiss|n[aã]o pode/i.test(msg);
        const ehSucesso = /sucesso|salvo|publicado|atualizad|conclu[ií]do|baixado|✅/i.test(bruta);

        overlay.dataset.tipo = ehErroSessao ? 'sessao' : '';

        if (ehErroSessao) {
            aplicarVisual(box, iconeEl, tituloEl, '#ff6b6b', 'rgba(255, 82, 82, 0.14)', 'rgba(255, 82, 82, 0.4)', '🔒', 'Sessão Expirada');
            box.style.borderTopColor = '#ff5252';
            textoEl.textContent = 'Sua sessão de administrador precisa ser renovada. Faça login novamente para continuar.';
            acoesEl.innerHTML = `
                <button type="button" class="vr-btn-alerta-secundario" id="vr-btn-alerta-fechar">Fechar</button>
                <button type="button" class="vr-btn-alerta-primario" id="vr-btn-alerta-ok">Fazer Login</button>
            `;
            document.getElementById('vr-btn-alerta-fechar').onclick = fecharAlerta;
            document.getElementById('vr-btn-alerta-ok').onclick = () => {
                CHAVES_SESSAO.forEach(k => {
                    sessionStorage.removeItem(k);
                    localStorage.removeItem(k);
                });
                window.location.replace('login.html');
            };
        } else if (ehSemPermissao) {
            aplicarVisual(box, iconeEl, tituloEl, '#ffb74d', 'rgba(255, 183, 77, 0.14)', 'rgba(255, 183, 77, 0.4)', '🔒', 'Acesso Negado');
            textoEl.textContent = msg.replace(/^⛔\s*/, '');
            acoesEl.innerHTML = '<button type="button" class="vr-btn-alerta-primario" id="vr-btn-alerta-ok">Entendi</button>';
            document.getElementById('vr-btn-alerta-ok').onclick = fecharAlerta;
        } else if (ehErro) {
            aplicarVisual(box, iconeEl, tituloEl, '#ff6b6b', 'rgba(255, 82, 82, 0.14)', 'rgba(255, 82, 82, 0.4)', '⚠️', 'Atenção');
            box.style.borderTopColor = '#ff5252';
            textoEl.textContent = msg;
            acoesEl.innerHTML = '<button type="button" class="vr-btn-alerta-primario" id="vr-btn-alerta-ok">Entendi</button>';
            document.getElementById('vr-btn-alerta-ok').onclick = fecharAlerta;
        } else if (ehSucesso) {
            aplicarVisual(box, iconeEl, tituloEl, '#66bb6a', 'rgba(76, 175, 80, 0.14)', 'rgba(76, 175, 80, 0.4)', '✅', 'Tudo Certo!');
            box.style.borderTopColor = '#4caf50';
            textoEl.textContent = msg;
            acoesEl.innerHTML = '<button type="button" class="vr-btn-alerta-primario" id="vr-btn-alerta-ok">Continuar</button>';
            document.getElementById('vr-btn-alerta-ok').onclick = fecharAlerta;
        } else {
            aplicarVisual(box, iconeEl, tituloEl, 'var(--dourado, #d4af37)', 'rgba(212, 175, 55, 0.12)', 'rgba(212, 175, 55, 0.35)', '✨', 'VR Modas');
            textoEl.textContent = msg;
            acoesEl.innerHTML = '<button type="button" class="vr-btn-alerta-primario" id="vr-btn-alerta-ok">OK</button>';
            document.getElementById('vr-btn-alerta-ok').onclick = fecharAlerta;
        }

        overlay.style.display = 'flex';
        setTimeout(() => document.getElementById('vr-btn-alerta-ok')?.focus(), 50);
    }

    function mostrarAlertaEleganteVR(mensagem) {
        // Se já tem um aviso aberto, entra na fila em vez de apagar o atual
        if (alertaAberto) {
            if (filaAlertas.length < 5) filaAlertas.push(mensagem);
            return;
        }
        exibirAlerta(mensagem);
    }

    // Esc fecha; Enter confirma o botão principal
    document.addEventListener('keydown', (e) => {
        if (!alertaAberto) return;
        const overlay = document.getElementById('vr-modal-alerta-overlay');
        if (e.key === 'Escape' && overlay && overlay.dataset.tipo !== 'sessao') {
            e.preventDefault();
            fecharAlerta();
        } else if (e.key === 'Enter') {
            const ativo = document.activeElement;
            if (!ativo || !ativo.closest || !ativo.closest('#vr-modal-alerta-box')) {
                e.preventDefault();
                document.getElementById('vr-btn-alerta-ok')?.click();
            }
        }
    });

    window.mostrarAlertaVR = mostrarAlertaEleganteVR;
    window.alert = mostrarAlertaEleganteVR;
})();