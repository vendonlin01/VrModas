// ==========================================================================
// VR MODAS - GESTÃO DE EQUIPE & ADMINISTRADORES (NEON DB)
// js/admin/equipe.js
// ==========================================================================

let listaMembrosEquipe = [];
let salvandoEquipe = false;

// Função de proteção compartilhada (js/db.js)
const escaparAdminEquipe = vrEscaparHtml;

const MODULOS_EQUIPE = [
    { chave: 'dashboard', idCheck: 'perm-dashboard', rotulo: '📊 Dashboard' },
    { chave: 'produtos', idCheck: 'perm-produtos', rotulo: '👗 Produtos' },
    { chave: 'pedidos', idCheck: 'perm-pedidos', rotulo: '🛍️ Pedidos' },
    { chave: 'banners', idCheck: 'perm-banners', rotulo: '🎨 Banners' },
    { chave: 'configuracoes', idCheck: 'perm-config', rotulo: '⚙️ Configurações' }
];

function ehDonoLogado() {
    return typeof adminTemPermissao === 'function' ? adminTemPermissao('equipe') : false;
}

function emailDoUsuarioLogado() {
    const u = vrLerJson(sessionStorage, 'vr_usuario_ativo') || vrLerJson(localStorage, 'vr_usuario_ativo') || {};
    return String(u.email || '').toLowerCase().trim();
}

function lerPermissoesMembro(membro) {
    let p = membro && membro.permissoes;
    if (typeof p === 'string') {
        try { p = JSON.parse(p); } catch { p = {}; }
    }
    return (p && typeof p === 'object' && !Array.isArray(p)) ? p : {};
}

function checkModulo(idCheck) {
    return document.getElementById(idCheck) || (idCheck === 'perm-config' ? document.getElementById('perm-configs') : null);
}

// ==========================================================================
// LISTA (carrega ao abrir a aba — só para o dono)
// ==========================================================================
async function carregarListaEquipe() {
    const listaEquipeAdmin = document.getElementById('lista-equipe-admin');
    if (!listaEquipeAdmin || !ehDonoLogado()) return;

    listaEquipeAdmin.innerHTML = '<p style="color: var(--cinza-texto, #888); text-align: center; padding: 20px;">Carregando equipe...</p>';

    try {
        const sql = await getSql();
        const membros = await sql`
            SELECT id, nome, email, role, permissoes
            FROM usuarios
            WHERE role IN ('admin', 'owner')
            ORDER BY role DESC, id ASC;
        `;

        listaMembrosEquipe = Array.isArray(membros) ? membros : [];

        if (listaMembrosEquipe.length === 0) {
            listaEquipeAdmin.innerHTML = '<p style="color: var(--cinza-texto, #888); text-align: center; padding: 20px;">Nenhum membro administrativo cadastrado.</p>';
            return;
        }

        listaEquipeAdmin.innerHTML = listaMembrosEquipe.map(m => {
            const idNum = parseInt(m.id, 10);
            const ehDono = m.role === 'owner';
            const perms = lerPermissoesMembro(m);
            const semPermissoesDefinidas = Object.keys(perms).length === 0;

            let tagsPermissoes;
            if (ehDono) {
                tagsPermissoes = '<span style="color: #4cd137; font-weight: 700; font-size: 11px;">👑 Acesso Total Irrestrito</span>';
            } else if (semPermissoesDefinidas) {
                tagsPermissoes = '<span style="color: #ffb74d; font-weight: 700; font-size: 11px;">⚠️ Acesso total (permissões não definidas). Clique em Editar para limitar.</span>';
            } else {
                tagsPermissoes = MODULOS_EQUIPE
                    .filter(mod => mod.chave === 'configuracoes' ? (perms.configuracoes || perms.config) : perms[mod.chave])
                    .map(mod => `<span style="background: rgba(255,255,255,0.08); border: 1px solid #444; padding: 3px 7px; border-radius: 4px; font-size: 11px; margin-right: 4px; display: inline-block; margin-top: 3px;">${mod.rotulo}</span>`)
                    .join('') || '<span style="color: #ff6b6b; font-size: 11px;">Sem áreas liberadas</span>';
            }

            return `
                <div style="display: flex; align-items: center; justify-content: space-between; padding: 14px; background: rgba(255,255,255,0.02); border: 1px solid #282828; border-radius: 6px; margin-bottom: 8px; gap: 12px; flex-wrap: wrap;">
                    <div style="min-width: 0;">
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <strong style="color: #fff; font-size: 14px;">${escaparAdminEquipe(m.nome || 'Usuário')}</strong>
                            <span style="font-size: 10px; padding: 2px 6px; border-radius: 10px; font-weight: 700; background: ${ehDono ? 'rgba(212,175,55,0.15)' : 'rgba(74,144,226,0.15)'}; color: ${ehDono ? '#d4af37' : '#4a90e2'}; border: 1px solid ${ehDono ? 'rgba(212,175,55,0.4)' : 'rgba(74,144,226,0.4)'};">
                                ${ehDono ? 'PROPRIETÁRIO' : 'ADMINISTRADOR'}
                            </span>
                        </div>
                        <small style="color: var(--cinza-texto, #888); font-size: 12px;">${escaparAdminEquipe(m.email)}</small>
                        <div style="margin-top: 6px;">${tagsPermissoes}</div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 6px;">
                        ${ehDono ? '' : `
                            <button type="button" class="btn-editar-membro" data-id="${idNum}" title="Editar Permissões" style="background: rgba(212,175,55,0.1); border: 1px solid var(--dourado, #d4af37); color: var(--dourado, #d4af37); padding: 6px 12px; border-radius: 4px; cursor: pointer; font-size: 12px; font-weight: 600;">✏️ Editar</button>
                            <button type="button" class="btn-revogar-membro" data-id="${idNum}" title="Revogar Acesso" style="background: rgba(255,68,68,0.1); border: 1px solid #ff4444; color: #ff4444; padding: 6px 10px; border-radius: 4px; cursor: pointer; font-size: 12px; font-weight: 600;">🗑️ Revogar</button>
                        `}
                    </div>
                </div>
            `;
        }).join('');
    } catch (e) {
        console.error('Erro ao carregar lista de membros:', e);
        listaEquipeAdmin.innerHTML = `<p style="color: #ff4444; text-align: center; padding: 20px;">Falha ao obter equipe: ${escaparAdminEquipe(e.message)}</p>`;
    }
}
window.carregarListaEquipe = carregarListaEquipe;

// ==========================================================================
// EDITAR / CANCELAR
// ==========================================================================
function editarPermissoesMembro(idMembro) {
    const membro = listaMembrosEquipe.find(m => String(m.id) === String(idMembro));
    if (!membro) {
        alert('Membro não encontrado.');
        return;
    }

    const inputEmail = document.getElementById('equipe-email');
    if (inputEmail) {
        inputEmail.value = membro.email;
        inputEmail.readOnly = true;
        inputEmail.style.borderColor = 'var(--dourado, #d4af37)';
    }

    const perms = lerPermissoesMembro(membro);
    MODULOS_EQUIPE.forEach(mod => {
        const el = checkModulo(mod.idCheck);
        if (!el) return;
        el.checked = mod.chave === 'configuracoes' ? !!(perms.configuracoes || perms.config) : !!perms[mod.chave];
    });

    const btnSubmit = document.getElementById('btn-salvar-equipe');
    if (btnSubmit) btnSubmit.innerText = `💾 Atualizar Permissões de ${membro.nome || 'Colaborador'}`;

    let btnCancelar = document.getElementById('btn-cancelar-edicao-equipe');
    if (!btnCancelar && btnSubmit && btnSubmit.parentNode) {
        btnCancelar = document.createElement('button');
        btnCancelar.type = 'button';
        btnCancelar.id = 'btn-cancelar-edicao-equipe';
        btnCancelar.innerText = '✕ Cancelar';
        btnCancelar.style.cssText = 'width: 100%; margin-top: 8px; background: transparent; border: 1px solid #666; color: #aaa; padding: 10px; border-radius: 6px; cursor: pointer; font-size: 13px; font-weight: 700;';
        btnCancelar.onclick = cancelarEdicaoEquipe;
        btnSubmit.parentNode.appendChild(btnCancelar);
    } else if (btnCancelar) {
        btnCancelar.style.display = 'block';
    }

    if (inputEmail) inputEmail.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
window.editarPermissoesMembro = editarPermissoesMembro;

function cancelarEdicaoEquipe() {
    const inputEmail = document.getElementById('equipe-email');
    if (inputEmail) {
        inputEmail.value = '';
        inputEmail.readOnly = false;
        inputEmail.style.borderColor = '#333';
    }

    MODULOS_EQUIPE.forEach(mod => {
        const el = checkModulo(mod.idCheck);
        if (el) el.checked = false;
    });

    const btnSubmit = document.getElementById('btn-salvar-equipe');
    if (btnSubmit) btnSubmit.innerText = 'Salvar Permissões do Colaborador';

    const btnCancelar = document.getElementById('btn-cancelar-edicao-equipe');
    if (btnCancelar) btnCancelar.style.display = 'none';
}
window.cancelarEdicaoEquipe = cancelarEdicaoEquipe;

// ==========================================================================
// SALVAR / REVOGAR
// ==========================================================================
async function salvarMembroEquipe(e) {
    e.preventDefault();
    if (salvandoEquipe) return;

    if (!ehDonoLogado()) {
        alert('⛔ Apenas o proprietário pode gerenciar a equipe.');
        return;
    }

    const inputEmail = document.getElementById('equipe-email');
    const email = inputEmail ? inputEmail.value.trim().toLowerCase() : '';

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        alert('Digite um e-mail válido do colaborador.');
        inputEmail?.focus();
        return;
    }
    if (email === emailDoUsuarioLogado()) {
        alert('Você não pode alterar a sua própria conta por aqui.');
        return;
    }

    const permissoes = {};
    MODULOS_EQUIPE.forEach(mod => {
        permissoes[mod.chave] = !!checkModulo(mod.idCheck)?.checked;
    });
    permissoes.config = permissoes.configuracoes; // compatibilidade com versões antigas

    const algumaArea = MODULOS_EQUIPE.some(mod => permissoes[mod.chave]);
    if (!algumaArea && !confirm('Nenhuma área foi marcada. Este colaborador NÃO terá acesso a nada no painel. Deseja continuar?')) {
        return;
    }

    salvandoEquipe = true;
    const btnSubmit = document.getElementById('btn-salvar-equipe');
    if (btnSubmit) {
        btnSubmit.disabled = true;
        btnSubmit.innerText = 'Salvando permissões...';
    }

    try {
        const sql = await getSql();
        const usuarios = await sql`SELECT id, role FROM usuarios WHERE LOWER(email) = ${email} LIMIT 1;`;

        if (!usuarios || usuarios.length === 0) {
            alert('⚠️ Usuário não encontrado! O colaborador precisa primeiro criar uma conta de cliente na loja com esse e-mail.');
            return;
        }

        const user = usuarios[0];
        if (user.role === 'owner') {
            alert('A conta do proprietário já possui acesso irrestrito e não pode ser limitada.');
            return;
        }

        await sql`
            UPDATE usuarios
            SET role = 'admin', permissoes = ${JSON.stringify(permissoes)}::jsonb
            WHERE id = ${parseInt(user.id, 10)};
        `;

        alert('✅ Permissões atualizadas com sucesso! Elas já valem no próximo clique do colaborador.');
        cancelarEdicaoEquipe();
        await carregarListaEquipe();
    } catch (err) {
        console.error('Erro ao salvar permissões do membro:', err);
        alert('Falha ao salvar permissões: ' + err.message);
    } finally {
        salvandoEquipe = false;
        if (btnSubmit) {
            btnSubmit.disabled = false;
            if (!document.getElementById('equipe-email')?.readOnly) {
                btnSubmit.innerText = 'Salvar Permissões do Colaborador';
            }
        }
    }
}

async function revogarAcessoAdmin(idUsuario) {
    const membro = listaMembrosEquipe.find(m => String(m.id) === String(idUsuario));
    const nome = membro && membro.nome ? membro.nome : 'este colaborador';

    if (membro && String(membro.email || '').toLowerCase() === emailDoUsuarioLogado()) {
        alert('Você não pode revogar o seu próprio acesso.');
        return;
    }
    if (!confirm(`Deseja realmente revogar o acesso administrativo de ${nome}? A conta volta a ser de cliente.`)) return;

    try {
        const sql = await getSql();
        await sql`
            UPDATE usuarios
            SET role = 'cliente', permissoes = '{}'::jsonb
            WHERE id = ${parseInt(idUsuario, 10)} AND role <> 'owner';
        `;

        alert('Acesso revogado com sucesso. A pessoa perde o acesso ao painel imediatamente.');
        cancelarEdicaoEquipe();
        await carregarListaEquipe();
    } catch (err) {
        console.error('Erro ao revogar acesso:', err);
        alert('Falha ao revogar permissões: ' + err.message);
    }
}
window.revogarAcessoAdmin = revogarAcessoAdmin;

document.addEventListener('DOMContentLoaded', () => {
    const formEquipe = document.getElementById('form-gestao-equipe');
    if (formEquipe) formEquipe.addEventListener('submit', salvarMembroEquipe);

    // Botões da lista: um ouvinte só
    const listaEquipeAdmin = document.getElementById('lista-equipe-admin');
    if (listaEquipeAdmin) {
        listaEquipeAdmin.addEventListener('click', (e) => {
            const btnEditar = e.target.closest('.btn-editar-membro');
            if (btnEditar) {
                editarPermissoesMembro(btnEditar.getAttribute('data-id'));
                return;
            }
            const btnRevogar = e.target.closest('.btn-revogar-membro');
            if (btnRevogar) revogarAcessoAdmin(btnRevogar.getAttribute('data-id'));
        });
    }

    // A lista carrega quando a aba "Equipe" é aberta (core.js)
});