// ==========================================================================
// VR MODAS - CONFIGURAÇÕES GERAIS, PAGAMENTOS, ENTREGA, CUPONS & BACKUP
// js/admin/configuracoes.js
// ==========================================================================

// Função de proteção compartilhada (js/db.js)
const escaparTextoConfig = vrEscaparHtml;

// Campo da tela -> chave no banco
const CAMPOS_TEXTO_CONFIG = [
    { id: 'config-whatsapp', chave: 'whatsapp', prop: 'whatsapp' },
    { id: 'config-email', chave: 'email', prop: 'email' },
    { id: 'config-endereco-loja', chave: 'endereco_loja', prop: 'enderecoLoja' },
    { id: 'config-gateway-provedor', chave: 'gateway_provedor', prop: 'gatewayProvedor' },
    { id: 'config-gateway-ambiente', chave: 'gateway_ambiente', prop: 'gatewayAmbiente' },
    { id: 'config-gateway-public-key', chave: 'gateway_public_key', prop: 'gatewayPublicKey' },
    { id: 'config-pix-chave', chave: 'pix_chave', prop: 'pixChave' },
    { id: 'config-pix-titular', chave: 'pix_titular', prop: 'pixTitular' },
    { id: 'config-pix-banco', chave: 'pix_banco', prop: 'pixBanco' },
    { id: 'config-link-cartao', chave: 'link_cartao', prop: 'linkCartao' },
    { id: 'config-instrucoes-pagamento', chave: 'instrucoes_pagamento', prop: 'instrucoesPagamento' }
];

const CAMPOS_CHECK_CONFIG = [
    { id: 'config-permitir-entrega', chave: 'permitir_entrega', prop: 'permitirEntrega' },
    { id: 'config-permitir-retirada', chave: 'permitir_retirada', prop: 'permitirRetirada' },
    { id: 'config-pag-pix', chave: 'pag_pix', prop: 'pagPix' },
    { id: 'config-pag-credito', chave: 'pag_credito', prop: 'pagCredito' },
    { id: 'config-pag-debito', chave: 'pag_debito', prop: 'pagDebito' }
];

// Começos típicos de chaves SECRETAS (nunca podem ficar nas configurações públicas)
const PADROES_CHAVE_SECRETA = /^(sk_|rk_|\$aact_|bearer\s)/i;

function podeGerirConfiguracoes() {
    return typeof adminTemPermissao === 'function' ? adminTemPermissao('configuracoes') : true;
}

function preencherFormularioConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return;

    CAMPOS_TEXTO_CONFIG.forEach(({ id, chave, prop }) => {
        const el = document.getElementById(id);
        const valor = cfg[prop] ?? cfg[chave];
        if (el && valor !== undefined && valor !== null && valor !== '') el.value = valor;
    });

    CAMPOS_CHECK_CONFIG.forEach(({ id, chave, prop }) => {
        const el = document.getElementById(id);
        if (!el) return;
        const valor = cfg[prop] ?? cfg[chave];
        el.checked = (valor === undefined || valor === null || valor === '')
            ? true
            : (valor === true || String(valor).toLowerCase() === 'true' || String(valor) === '1');
    });
}

// ==========================================
// 1. CARREGAR CONFIGURAÇÕES
// ==========================================
async function carregarConfiguracoesAdmin() {
    if (!podeGerirConfiguracoes()) return;

    preencherFormularioConfig(vrLerJson(localStorage, 'vr_modas_config', {}) || {});

    try {
        const sql = await getSql();
        const configs = await sql`SELECT chave, valor FROM configuracoes;`;
        if (!Array.isArray(configs)) return;

        const mapa = {};
        configs.forEach(c => { mapa[c.chave] = c.valor; });

        const consolidada = {};
        CAMPOS_TEXTO_CONFIG.forEach(({ chave, prop }) => { consolidada[prop] = mapa[chave] || ''; });
        CAMPOS_CHECK_CONFIG.forEach(({ chave, prop }) => {
            consolidada[prop] = mapa[chave] !== undefined ? mapa[chave] === 'true' : true;
        });

        preencherFormularioConfig(consolidada);
        localStorage.setItem('vr_modas_config', JSON.stringify(consolidada));
    } catch (e) {
        console.warn('Aviso ao carregar configurações:', e.message);
    }
}
window.carregarConfiguracoesAdmin = carregarConfiguracoesAdmin;

// ==========================================
// 2. CUPONS DE DESCONTO
// ==========================================
async function carregarEAtualizarListaCupons() {
    if (!podeGerirConfiguracoes()) return;

    const listaCuponsAdmin = document.getElementById('lista-cupons-admin');
    if (!listaCuponsAdmin) return;

    listaCuponsAdmin.innerHTML = '<tr><td colspan="4" style="text-align: center; color: #888; padding: 16px;">Carregando cupons...</td></tr>';

    try {
        const sql = await getSql();
        const dados = await sql`SELECT * FROM cupons WHERE ativo = true ORDER BY id DESC;`;
        renderizarTabelaCupons(Array.isArray(dados) ? dados : []);
    } catch (e) {
        console.error('Erro ao buscar cupons:', e);
        listaCuponsAdmin.innerHTML = `<tr><td colspan="4" style="text-align: center; color: #ff6b6b; padding: 16px;">Falha ao carregar cupons: ${escaparTextoConfig(e.message)}</td></tr>`;
    }
}
window.carregarEAtualizarListaCupons = carregarEAtualizarListaCupons;

function renderizarTabelaCupons(cupons) {
    const listaCuponsAdmin = document.getElementById('lista-cupons-admin');
    if (!listaCuponsAdmin) return;

    if (!cupons || cupons.length === 0) {
        listaCuponsAdmin.innerHTML = '<tr><td colspan="4" style="text-align: center; color: var(--cinza-texto, #888); padding: 20px;">Nenhum cupom ativo no momento.</td></tr>';
        return;
    }

    listaCuponsAdmin.innerHTML = cupons.map(cupom => {
        const codigoSeguro = escaparTextoConfig(cupom.codigo);
        const valorNum = Number(cupom.valor || 0);
        const ehPercentual = cupom.tipo === 'porcentagem';
        const desc = ehPercentual
            ? `${valorNum}% OFF`
            : `${valorNum.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} OFF`;

        return `
            <tr>
                <td><strong style="color: var(--dourado, #d4af37); letter-spacing: 1px;">${codigoSeguro}</strong></td>
                <td>${ehPercentual ? 'Percentual' : 'Valor fixo'}</td>
                <td style="font-weight: 700; color: #4cd137;">${escaparTextoConfig(desc)}</td>
                <td>
                    <button type="button" class="btn-excluir-cupom" data-id="${parseInt(cupom.id, 10)}" data-codigo="${codigoSeguro}" style="background: transparent; color: #ff4444; border: 1px solid #ff4444; padding: 5px 10px; border-radius: 4px; cursor: pointer; font-size: 11px; font-weight: 700;">🗑️ Remover</button>
                </td>
            </tr>
        `;
    }).join('');
}

async function excluirCupom(id, codigo) {
    if (!confirm(`Deseja realmente remover o cupom "${codigo}"?`)) return;
    try {
        const sql = await getSql();
        await sql`DELETE FROM cupons WHERE id = ${parseInt(id, 10)};`;
        await carregarEAtualizarListaCupons();
    } catch (err) {
        console.error('Erro ao excluir cupom:', err);
        alert('Erro ao remover cupom: ' + err.message);
    }
}

// ==========================================
// 3. BACKUP REAL (dados do banco)
// ==========================================
async function baixarBackupCompleto(botao) {
    const textoOriginal = botao.innerText;
    botao.disabled = true;
    botao.innerText = 'Gerando backup...';

    const backup = {
        loja: 'VR Modas',
        dataBackup: new Date().toISOString(),
        tabelas: {},
        avisos: []
    };

    try {
        const sql = await getSql();
        const consultas = [
            ['produtos', () => sql`SELECT * FROM produtos ORDER BY id;`],
            ['pedidos', () => sql`SELECT * FROM pedidos ORDER BY id;`],
            ['banners', () => sql`SELECT * FROM banners ORDER BY id;`],
            ['configuracoes', () => sql`SELECT * FROM configuracoes;`],
            ['cupons', () => sql`SELECT * FROM cupons ORDER BY id;`]
        ];

        for (const [nome, consultar] of consultas) {
            try {
                backup.tabelas[nome] = await consultar();
            } catch (e) {
                backup.avisos.push(`${nome}: ${e.message}`);
            }
        }

        const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `backup_vrmodas_${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);

        alert(backup.avisos.length
            ? `Backup baixado, mas algumas partes ficaram de fora (sem permissão): ${backup.avisos.map(a => a.split(':')[0]).join(', ')}.`
            : '✅ Backup completo baixado com sucesso! Guarde o arquivo em local seguro: ele contém dados dos clientes.');
    } catch (e) {
        console.error('Erro ao gerar backup:', e);
        alert('Não foi possível gerar o backup: ' + e.message);
    } finally {
        botao.disabled = false;
        botao.innerText = textoOriginal;
    }
}

// ==========================================
// 4. FORMULÁRIOS
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
    // Remoção de cupons: um ouvinte só para a tabela inteira
    const listaCuponsAdmin = document.getElementById('lista-cupons-admin');
    if (listaCuponsAdmin) {
        listaCuponsAdmin.addEventListener('click', (e) => {
            const btn = e.target.closest('.btn-excluir-cupom');
            if (btn) excluirCupom(btn.getAttribute('data-id'), btn.getAttribute('data-codigo'));
        });
    }

    // ---------- Cadastro de cupom ----------
    const formCupom = document.getElementById('form-cadastro-cupom');
    if (formCupom) {
        formCupom.onsubmit = async function (e) {
            e.preventDefault();

            const inputCodigo = document.getElementById('cupom-codigo');
            const selectTipo = document.getElementById('cupom-tipo');
            const inputValor = document.getElementById('cupom-valor');
            const btnSubmit = formCupom.querySelector('button[type="submit"]');

            const codigo = inputCodigo.value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 30);
            const tipo = selectTipo.value === 'fixo' ? 'fixo' : 'porcentagem';
            const valor = parseFloat(inputValor.value);

            if (!codigo) {
                alert('Digite um código válido para o cupom (apenas letras e números).');
                inputCodigo.focus();
                return;
            }
            if (isNaN(valor) || valor <= 0) {
                alert('Informe um valor de desconto maior que zero.');
                inputValor.focus();
                return;
            }
            if (tipo === 'porcentagem' && valor > 100) {
                alert('O desconto em porcentagem não pode ser maior que 100%.');
                inputValor.focus();
                return;
            }

            if (btnSubmit) {
                btnSubmit.disabled = true;
                btnSubmit.innerText = 'Publicando...';
            }

            try {
                const sql = await getSql();
                await sql`
                    INSERT INTO cupons (codigo, tipo, valor, ativo)
                    VALUES (${codigo}, ${tipo}, ${valor}, true)
                    ON CONFLICT (codigo) DO UPDATE
                    SET tipo = ${tipo}, valor = ${valor}, ativo = true;
                `;
                alert(`✅ Cupom "${codigo}" publicado com sucesso!`);
                formCupom.reset();
                await carregarEAtualizarListaCupons();
            } catch (err) {
                console.error('Erro ao publicar cupom:', err);
                alert('Não foi possível publicar o cupom: ' + err.message);
            } finally {
                if (btnSubmit) {
                    btnSubmit.disabled = false;
                    btnSubmit.innerText = 'Cadastrar Cupom';
                }
            }
        };
    }

    // ---------- Configurações da loja ----------
    const formConfig = document.getElementById('form-config-loja');
    if (formConfig) {
        formConfig.onsubmit = async function (e) {
            e.preventDefault();

            const lerTexto = (id) => (document.getElementById(id)?.value || '').trim();
            const lerCheck = (id) => !!document.getElementById(id)?.checked;

            const whatsappLimpo = lerTexto('config-whatsapp').replace(/\D/g, '');
            const emailLimpo = lerTexto('config-email');
            const chavePublica = lerTexto('config-gateway-public-key');

            if (whatsappLimpo.length < 12 || whatsappLimpo.length > 13) {
                alert('Informe o WhatsApp com 55 + DDD + número. Ex: 5589999999999');
                return;
            }
            if (emailLimpo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLimpo)) {
                alert('Informe um e-mail de atendimento válido.');
                return;
            }
            if (!lerCheck('config-permitir-entrega') && !lerCheck('config-permitir-retirada')) {
                alert('Ative pelo menos uma opção de recebimento (Receber em Casa ou Retirar na Loja).');
                return;
            }
            if (!lerCheck('config-pag-pix') && !lerCheck('config-pag-credito') && !lerCheck('config-pag-debito')) {
                alert('Ative pelo menos uma forma de pagamento (Pix, Crédito ou Débito).');
                return;
            }
            if (chavePublica && PADROES_CHAVE_SECRETA.test(chavePublica)) {
                alert('⚠️ Isso parece uma chave SECRETA. Ela nunca deve ser colada aqui, porque estas configurações são públicas. Coloque a chave secreta só na Vercel (GATEWAY_ACCESS_TOKEN).');
                return;
            }

            // Só salva campos que EXISTEM na tela (não apaga configurações ocultas)
            const chaves = [];
            const valores = [];
            const consolidada = vrLerJson(localStorage, 'vr_modas_config', {}) || {};

            CAMPOS_TEXTO_CONFIG.forEach(({ id, chave, prop }) => {
                if (!document.getElementById(id)) return;
                let valor = lerTexto(id).slice(0, 300);
                if (chave === 'whatsapp') valor = whatsappLimpo;
                chaves.push(chave);
                valores.push(valor);
                consolidada[prop] = valor;
            });

            CAMPOS_CHECK_CONFIG.forEach(({ id, chave, prop }) => {
                if (!document.getElementById(id)) return;
                const valor = lerCheck(id);
                chaves.push(chave);
                valores.push(String(valor));
                consolidada[prop] = valor;
            });

            const btnSalvar = document.getElementById('btn-salvar-config-loja');
            if (btnSalvar) {
                btnSalvar.disabled = true;
                btnSalvar.innerText = 'Salvando...';
            }

            try {
                const sql = await getSql();
                try {
                    // Tudo numa única ida ao banco
                    await sql`
                        INSERT INTO configuracoes (chave, valor)
                        SELECT * FROM UNNEST(${chaves}::text[], ${valores}::text[])
                        ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor;
                    `;
                } catch (erroLote) {
                    console.warn('Gravação em lote indisponível, gravando uma a uma:', erroLote.message);
                    for (let i = 0; i < chaves.length; i++) {
                        await sql`
                            INSERT INTO configuracoes (chave, valor)
                            VALUES (${chaves[i]}, ${valores[i]})
                            ON CONFLICT (chave) DO UPDATE SET valor = ${valores[i]};
                        `;
                    }
                }

                localStorage.setItem('vr_modas_config', JSON.stringify(consolidada));
                alert('✅ Configurações de atendimento, entrega e pagamento salvas com sucesso!');
            } catch (err) {
                console.error('Erro ao salvar configurações:', err);
                alert('Erro ao salvar configurações: ' + err.message);
            } finally {
                if (btnSalvar) {
                    btnSalvar.disabled = false;
                    btnSalvar.innerText = '💾 Salvar Todas as Configurações';
                }
            }
        };
    }

    // ---------- Backup ----------
    const btnExportarBackup = document.getElementById('btn-exportar-backup');
    if (btnExportarBackup) {
        btnExportarBackup.onclick = () => baixarBackupCompleto(btnExportarBackup);
    }

    const inputRestaurar = document.getElementById('input-restaurar-backup');
    if (inputRestaurar) {
        inputRestaurar.onchange = () => {
            inputRestaurar.value = '';
            alert('Por segurança, a restauração de backup não é feita pelo painel: um arquivo errado poderia sobrescrever toda a loja. Guarde o arquivo e peça ajuda técnica quando precisar restaurar.');
        };
    }

    // Configurações e cupons carregam quando a aba é aberta (core.js)
});