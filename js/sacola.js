/* =====================================================
   SACOLA, CHECKOUT VIA GATEWAY & CONFIRMAÇÃO AUTOMÁTICA - VR MODAS
   ===================================================== */

const CHAVE_SACOLA_STORAGE = 'vr_modas_sacola_itens';

// Funções de proteção compartilhadas (definidas no js/db.js)
const escaparHtmlSacola = vrEscaparHtml;
const urlImagemSeguraSacola = vrUrlImagemSegura;

function avisarSacola(mensagem) {
    if (typeof window.mostrarToast === 'function') window.mostrarToast(mensagem);
}

function carregarItensSacolaStorage() {
    const arr = vrLerJson(localStorage, CHAVE_SACOLA_STORAGE, []);
    return Array.isArray(arr) ? arr : [];
}

function salvarItensSacolaStorage(itens) {
    try {
        localStorage.setItem(CHAVE_SACOLA_STORAGE, JSON.stringify(itens || []));
    } catch (e) {
        console.warn('Não foi possível salvar sacola localmente:', e.message);
    }
}

function obterConfigCheckoutLoja() {
    const salvo = vrLerJson(localStorage, 'vr_modas_config', {}) || {};

    const permitirEntrega = salvo.permitirEntrega !== undefined ? Boolean(salvo.permitirEntrega) : true;
    const permitirRetirada = salvo.permitirRetirada !== undefined ? Boolean(salvo.permitirRetirada) : true;

    const pagPix = salvo.pagPix !== undefined ? Boolean(salvo.pagPix) : true;
    const pagCredito = salvo.pagCredito !== undefined ? Boolean(salvo.pagCredito) : true;
    const pagDebito = salvo.pagDebito !== undefined ? Boolean(salvo.pagDebito) : true;

    return {
        whatsapp: String(salvo.whatsapp || '').replace(/\D/g, ''),
        email: String(salvo.email || ''),
        permitirEntrega: (!permitirEntrega && !permitirRetirada) ? true : permitirEntrega,
        permitirRetirada,
        enderecoLoja: String(salvo.enderecoLoja || '').trim(),
        pagPix: (!pagPix && !pagCredito && !pagDebito) ? true : pagPix,
        pagCredito,
        pagDebito
    };
}

async function sincronizarConfigCheckoutNeon() {
    try {
        const sql = (typeof window.getSql === 'function') ? await window.getSql() : window.sql;
        if (!sql) return;

        const configs = await sql`SELECT chave, valor FROM configuracoes;`;
        if (Array.isArray(configs) && configs.length > 0) {
            const mapa = {};
            configs.forEach(c => { mapa[c.chave] = c.valor; });

            const anterior = vrLerJson(localStorage, 'vr_modas_config', {}) || {};
            const atualizada = {
                whatsapp: String(mapa['whatsapp'] || anterior.whatsapp || '').replace(/\D/g, ''),
                email: mapa['email'] || anterior.email || '',
                permitirEntrega: mapa['permitir_entrega'] !== undefined ? mapa['permitir_entrega'] === 'true' : (anterior.permitirEntrega ?? true),
                permitirRetirada: mapa['permitir_retirada'] !== undefined ? mapa['permitir_retirada'] === 'true' : (anterior.permitirRetirada ?? true),
                enderecoLoja: mapa['endereco_loja'] ?? anterior.enderecoLoja ?? '',
                pagPix: mapa['pag_pix'] !== undefined ? mapa['pag_pix'] === 'true' : (anterior.pagPix ?? true),
                pagCredito: mapa['pag_credito'] !== undefined ? mapa['pag_credito'] === 'true' : (anterior.pagCredito ?? true),
                pagDebito: mapa['pag_debito'] !== undefined ? mapa['pag_debito'] === 'true' : (anterior.pagDebito ?? true)
            };
            localStorage.setItem('vr_modas_config', JSON.stringify(atualizada));
        }
    } catch (e) {
        console.warn('Usando configurações locais de checkout:', e.message);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const carrinhoLateral = document.getElementById('carrinho-lateral');
    const btnAbrirCarrinho = document.getElementById('abrir-carrinho');
    const btnFecharCarrinho = document.getElementById('fechar-carrinho');
    const listaItens = document.getElementById('lista-itens');

    let totalCarrinho = 0;
    let qtdItensCarrinho = 0;
    let itensNoCarrinhoData = carregarItensSacolaStorage();

    let metodoPagamentoSelecionado = 'pix';
    let cupomAtivo = null;
    let tipoEnvioSelecionado = 'entrega';
    let intervaloVerificacaoPagamento = null;

    if (btnAbrirCarrinho) {
        btnAbrirCarrinho.onclick = async () => {
            itensNoCarrinhoData = carregarItensSacolaStorage();
            renderizarSacola();
            if (carrinhoLateral) carrinhoLateral.classList.add('aberto');
            await sincronizarConfigCheckoutNeon();
            renderizarSacola();
        };
    }
    if (btnFecharCarrinho && carrinhoLateral) {
        btnFecharCarrinho.onclick = () => carrinhoLateral.classList.remove('aberto');
    }

    // Esc fecha a sacola e a gaveta de favoritos
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (carrinhoLateral) carrinhoLateral.classList.remove('aberto');
        const gavetaFav = document.getElementById('favoritos-lateral');
        if (gavetaFav) gavetaFav.classList.remove('aberto');
    });

    sincronizarConfigCheckoutNeon();

    function obterClienteAtual() {
        return vrLerJson(sessionStorage, 'vr_usuario_ativo') ||
            vrLerJson(localStorage, 'vr_usuario_ativo') ||
            vrLerJson(sessionStorage, 'vr_cliente_dados') ||
            vrLerJson(localStorage, 'vr_cliente_dados') ||
            null;
    }

    function limparTextoCor(corRaw) {
        if (!corRaw) return 'Padrão';
        if (typeof corRaw === 'object' && corRaw !== null) {
            return String(corRaw.nome || corRaw.cor || 'Padrão').trim();
        }
        if (typeof corRaw === 'string') {
            const trimmed = corRaw.trim();
            if (trimmed === '[object Object]') return 'Padrão';
            if (trimmed.startsWith('{')) {
                try {
                    const parsed = JSON.parse(trimmed);
                    return String(parsed.nome || parsed.cor || 'Padrão').trim();
                } catch {
                    return 'Padrão';
                }
            }
            return trimmed;
        }
        return String(corRaw);
    }

    function formatarEnderecoParaTexto(end) {
        if (!end) return '';
        let obj = end;

        if (typeof end === 'string') {
            const trimmed = end.trim();
            if (trimmed.startsWith('{')) {
                try {
                    obj = JSON.parse(trimmed);
                } catch {
                    return trimmed;
                }
            } else {
                return trimmed;
            }
        }

        if (typeof obj === 'object' && obj !== null) {
            if (obj.enderecoFormatado) return String(obj.enderecoFormatado);
            const rua = obj.rua || obj.logradouro || '';
            const num = obj.numero || 'S/N';
            const bairro = obj.bairro || '';
            const cidade = obj.cidade || '';
            const cep = obj.cep ? `(CEP: ${obj.cep})` : '';
            const partes = [rua ? `${rua}, Nº ${num}` : '', bairro, cidade, cep].filter(p => String(p).trim() !== '');
            return partes.length > 0 ? partes.join(' - ') : '';
        }

        return '';
    }

    let clienteAtual = obterClienteAtual();
    let enderecoEntregaCustom = clienteAtual && clienteAtual.endereco ? formatarEnderecoParaTexto(clienteAtual.endereco) : '';

    function calcularDesconto(subtotal) {
        if (!cupomAtivo) return 0;
        const valCupom = Math.max(0, Number(cupomAtivo.valor) || 0);
        const desconto = cupomAtivo.tipo === 'porcentagem'
            ? (subtotal * Math.min(100, valCupom)) / 100
            : valCupom;
        return Math.min(desconto, subtotal);
    }

    function renderizarSacola() {
        salvarItensSacolaStorage(itensNoCarrinhoData);

        if (!listaItens) {
            const qtdTotal = itensNoCarrinhoData.reduce((acc, it) => acc + (parseInt(it.quantidade, 10) || 1), 0);
            const valTotal = itensNoCarrinhoData.reduce((acc, it) => acc + ((Number(it.preco) || 0) * (parseInt(it.quantidade, 10) || 1)), 0);
            atualizarContadores(qtdTotal, valTotal);
            return;
        }

        totalCarrinho = 0;
        qtdItensCarrinho = 0;

        if (itensNoCarrinhoData.length === 0) {
            listaItens.innerHTML = '<p style="color: var(--cinza-texto, #aaa); text-align: center; padding: 40px 10px;">Sua sacola está vazia.</p>';
            const blocoExistente = document.getElementById('bloco-pagamento-sacola');
            if (blocoExistente) blocoExistente.remove();
            cupomAtivo = null;
            atualizarContadores(0, 0);
            return;
        }

        listaItens.innerHTML = itensNoCarrinhoData.map(item => {
            item.cor = limparTextoCor(item.cor);
            const qtdNum = Math.max(1, parseInt(item.quantidade, 10) || 1);
            const precoNum = Math.max(0, Number(item.preco) || 0);
            const subtotal = precoNum * qtdNum;
            totalCarrinho += subtotal;
            qtdItensCarrinho += qtdNum;

            const idRefSeguro = escaparHtmlSacola(item.idRef);
            const nomeSeguro = escaparHtmlSacola(item.nome);
            const tamSeguro = escaparHtmlSacola(item.tamanho);
            const corSegura = escaparHtmlSacola(item.cor);
            const imgSegura = urlImagemSeguraSacola(item.imagem);

            return `
                <div class="item-na-sacola" data-idref="${idRefSeguro}" style="display: flex; gap: 12px; align-items: center; justify-content: space-between; padding: 12px 0; border-bottom: 1px solid #222;">
                    <img src="${imgSegura}" alt="${nomeSeguro}" loading="lazy" decoding="async" style="width: 55px; height: 55px; object-fit: cover; border-radius: 6px; border: 1px solid #333; flex-shrink: 0;" onerror="this.onerror=null;this.src='img/produto1.jpg'">

                    <div class="item-info" style="flex: 1; min-width: 0;">
                        <h4 style="font-size: 13px; margin: 0 0 3px 0; color: var(--branco, #fff); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${nomeSeguro}</h4>
                        <small style="color: var(--cinza-texto, #aaa); display: block; margin-bottom: 4px; font-size: 11px;">Tam: ${tamSeguro} | Cor: ${corSegura}</small>
                        <p style="color: var(--dourado, #d4af37); font-weight: bold; margin: 0; font-size: 13px;">${subtotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</p>
                    </div>

                    <div style="display: flex; align-items: center; gap: 6px; background: #141414; padding: 3px 6px; border-radius: 4px; border: 1px solid #333; flex-shrink: 0;">
                        <button type="button" class="btn-sacola-qtd btn-sacola-menos" data-idref="${idRefSeguro}" aria-label="Diminuir quantidade" style="background: none; border: none; color: #fff; font-size: 13px; cursor: pointer; padding: 0 3px; font-weight: bold;">-</button>
                        <span style="font-size: 12px; font-weight: bold; min-width: 12px; text-align: center;">${qtdNum}</span>
                        <button type="button" class="btn-sacola-qtd btn-sacola-mais" data-idref="${idRefSeguro}" aria-label="Aumentar quantidade" style="background: none; border: none; color: #fff; font-size: 13px; cursor: pointer; padding: 0 3px; font-weight: bold;">+</button>
                    </div>

                    <button type="button" class="btn-remover" data-idref="${idRefSeguro}" aria-label="Remover item" style="background: none; color: #ff4444; border: none; cursor: pointer; font-size: 15px; padding: 4px; flex-shrink: 0;" title="Remover item">✕</button>
                </div>
            `;
        }).join('');

        atualizarContadores(qtdItensCarrinho, totalCarrinho);
        renderizarOpcoesPagamento();
    }

    function renderizarOpcoesPagamento() {
        const containerTotal = document.querySelector('.carrinho-footer');
        if (!containerTotal || itensNoCarrinhoData.length === 0) return;

        const blocoExistente = document.getElementById('bloco-pagamento-sacola');
        if (blocoExistente) blocoExistente.remove();

        const cfg = obterConfigCheckoutLoja();

        if (tipoEnvioSelecionado === 'entrega' && !cfg.permitirEntrega && cfg.permitirRetirada) {
            tipoEnvioSelecionado = 'retirada';
        } else if (tipoEnvioSelecionado === 'retirada' && !cfg.permitirRetirada && cfg.permitirEntrega) {
            tipoEnvioSelecionado = 'entrega';
        }

        const metodosPermitidos = [];
        if (cfg.pagPix) metodosPermitidos.push({ id: 'pix', label: '💠 Pix' });
        if (cfg.pagCredito) metodosPermitidos.push({ id: 'credito', label: '💳 Crédito' });
        if (cfg.pagDebito) metodosPermitidos.push({ id: 'debito', label: '💳 Débito' });

        if (!metodosPermitidos.some(m => m.id === metodoPagamentoSelecionado)) {
            metodoPagamentoSelecionado = metodosPermitidos[0].id;
        }

        const valorDesconto = calcularDesconto(totalCarrinho);
        const totalFinalCalculado = Math.max(0, totalCarrinho - valorDesconto);

        clienteAtual = obterClienteAtual();
        if (!enderecoEntregaCustom && clienteAtual && clienteAtual.endereco) {
            enderecoEntregaCustom = formatarEnderecoParaTexto(clienteAtual.endereco);
        }

        const enderecoExibicao = escaparHtmlSacola(enderecoEntregaCustom || 'Nenhum endereço cadastrado');
        const nomeClienteExibicao = escaparHtmlSacola(clienteAtual ? clienteAtual.nome : 'Visitante');
        const cupomCodigoSeguro = cupomAtivo ? escaparHtmlSacola(cupomAtivo.codigo) : '';
        const enderecoLojaSeguro = escaparHtmlSacola(cfg.enderecoLoja || 'Retirada diretamente no ponto físico da VR Modas.');

        const botoesEnvioHtml = [
            cfg.permitirEntrega
                ? `<button type="button" id="btn-opcao-entrega" style="flex: 1; padding: 8px 4px; font-size: 11px; font-weight: 700; border-radius: 4px; border: 1px solid #333; background: ${tipoEnvioSelecionado === 'entrega' ? 'var(--dourado, #d4af37)' : '#1a1a1a'}; color: ${tipoEnvioSelecionado === 'entrega' ? '#000' : '#fff'}; cursor: pointer;">🏠 Receber em Casa</button>`
                : '',
            cfg.permitirRetirada
                ? `<button type="button" id="btn-opcao-retirada" style="flex: 1; padding: 8px 4px; font-size: 11px; font-weight: 700; border-radius: 4px; border: 1px solid #333; background: ${tipoEnvioSelecionado === 'retirada' ? 'var(--dourado, #d4af37)' : '#1a1a1a'}; color: ${tipoEnvioSelecionado === 'retirada' ? '#000' : '#fff'}; cursor: pointer;">🏬 Retirar na Loja</button>`
                : ''
        ].filter(Boolean).join('');

        const botoesPagamentoHtml = metodosPermitidos.map(m => `
            <button type="button" class="btn-metodo-pag ${metodoPagamentoSelecionado === m.id ? 'ativo' : ''}" data-metodo="${m.id}" style="flex: 1; padding: 8px 4px; font-size: 11px; font-weight: 700; border-radius: 4px; border: 1px solid #333; background: ${metodoPagamentoSelecionado === m.id ? 'var(--dourado, #d4af37)' : '#1a1a1a'}; color: ${metodoPagamentoSelecionado === m.id ? '#000' : '#fff'}; cursor: pointer;">${m.label}</button>
        `).join('');

        let avisoCheckoutHtml = '';
        if (metodoPagamentoSelecionado === 'pix') {
            avisoCheckoutHtml = `
                <div style="background: rgba(212,175,55,0.08); border: 1px solid rgba(212,175,55,0.35); border-radius: 6px; padding: 8px 10px; margin-top: 6px; font-size: 11px; color: #ddd; line-height: 1.4;">
                    <strong style="color: var(--dourado, #d4af37);">💠 Pagamento Instantâneo via Pix:</strong><br>
                    Ao finalizar, o QR Code e o código Pix Copia e Cola são gerados e confirmados automaticamente pelo banco.
                </div>
            `;
        } else if (metodoPagamentoSelecionado === 'credito') {
            avisoCheckoutHtml = `
                <div style="background: rgba(79,195,247,0.08); border: 1px solid rgba(79,195,247,0.35); border-radius: 6px; padding: 8px 10px; margin-top: 6px; font-size: 11px; color: #ddd; line-height: 1.4;">
                    <strong style="color: #4fc3f7;">💳 Cartão de Crédito:</strong><br>
                    Checkout seguro com aprovação automática pelo gateway de pagamento da loja.
                </div>
            `;
        } else if (metodoPagamentoSelecionado === 'debito') {
            avisoCheckoutHtml = `
                <div style="background: rgba(76,175,80,0.08); border: 1px solid rgba(76,175,80,0.35); border-radius: 6px; padding: 8px 10px; margin-top: 6px; font-size: 11px; color: #ddd; line-height: 1.4;">
                    <strong style="color: #66bb6a;">💳 Cartão de Débito:</strong><br>
                    Pagamento processado com confirmação automática pelo sistema.
                </div>
            `;
        }

        const htmlPagamento = `
            <div id="bloco-pagamento-sacola" style="background: #111; padding: 12px; border-radius: 8px; border: 1px solid #2a2a2a; margin-bottom: 12px;">

                <label style="font-size: 11px; text-transform: uppercase; color: var(--dourado, #d4af37); font-weight: 700; display: block; margin-bottom: 8px;">Como deseja receber seu pedido?</label>
                <div style="display: flex; gap: 6px; margin-bottom: 10px;">
                    ${botoesEnvioHtml}
                </div>

                ${cfg.permitirEntrega ? `
                <div id="painel-endereco-casa" style="display: ${tipoEnvioSelecionado === 'entrega' ? 'block' : 'none'}; background: #161616; padding: 10px; border-radius: 6px; border: 1px solid #292929; margin-bottom: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                        <span style="font-size: 11px; font-weight: 700; color: var(--dourado, #d4af37); text-transform: uppercase;">📍 Endereço de Entrega</span>
                        <button type="button" id="btn-editar-endereco-sacola" style="background: none; border: none; color: #4fc3f7; font-size: 11px; cursor: pointer; text-decoration: underline;">Alterar</button>
                    </div>
                    <p id="texto-endereco-sacola" style="font-size: 11px; color: #ccc; margin: 0; line-height: 1.4;">${enderecoExibicao}</p>
                    <small style="font-size: 10px; color: #777;">Destinatário: ${nomeClienteExibicao}</small>

                    <div id="form-alterar-endereco" style="display: none; margin-top: 8px; border-top: 1px dashed #333; padding-top: 8px;">
                        <input type="text" id="input-novo-endereco" maxlength="300" placeholder="Rua, Nº, Bairro, Cidade (CEP)" value="${escaparHtmlSacola(enderecoEntregaCustom)}" style="width: 100%; box-sizing: border-box; background: #0a0a0a; border: 1px solid #333; color: #fff; padding: 7px; border-radius: 4px; font-size: 16px; margin-bottom: 6px;">
                        <div style="display: flex; gap: 6px;">
                            <button type="button" id="btn-salvar-novo-endereco" style="flex: 1; background: var(--dourado, #d4af37); color: #000; border: none; padding: 6px; border-radius: 4px; font-size: 11px; font-weight: 700; cursor: pointer;">Salvar</button>
                            <button type="button" id="btn-cancelar-novo-endereco" style="background: #333; color: #fff; border: none; padding: 6px 10px; border-radius: 4px; font-size: 11px; cursor: pointer;">Cancelar</button>
                        </div>
                    </div>
                </div>
                ` : ''}

                ${cfg.permitirRetirada ? `
                <div id="painel-aviso-retirada" style="display: ${tipoEnvioSelecionado === 'retirada' ? 'block' : 'none'}; background: #161616; padding: 10px; border-radius: 6px; border: 1px solid #292929; margin-bottom: 10px;">
                    <span style="font-size: 11px; font-weight: 700; color: var(--dourado, #d4af37);">🏬 Retirada Gratuita na Loja</span>
                    <p style="font-size: 11px; color: #bbb; margin: 4px 0 0 0; line-height: 1.4;">${enderecoLojaSeguro}</p>
                </div>
                ` : ''}

                <div style="display: flex; gap: 6px; margin-bottom: 8px;">
                    <input type="text" id="input-cupom-sacola" maxlength="30" placeholder="Cupom de desconto" value="${cupomCodigoSeguro}" style="flex: 1; background: #0a0a0a; border: 1px solid #333; color: #fff; padding: 7px 10px; border-radius: 4px; font-size: 16px; text-transform: uppercase;">
                    <button type="button" id="btn-aplicar-cupom-sacola" style="background: var(--dourado, #d4af37); color: #000; border: none; padding: 7px 12px; border-radius: 4px; font-weight: 700; font-size: 11px; cursor: pointer;">Aplicar</button>
                </div>
                ${cupomAtivo ? `<div style="color: #4caf50; font-size: 11px; margin-bottom: 8px; font-weight: 700;">✓ Cupom ${cupomCodigoSeguro} aplicado (-R$ ${valorDesconto.toFixed(2)})</div>` : ''}

                <label style="font-size: 11px; text-transform: uppercase; color: var(--dourado, #d4af37); font-weight: 700; display: block; margin-bottom: 8px;">Forma de Pagamento</label>
                <div style="display: flex; gap: 6px;">
                    ${botoesPagamentoHtml}
                </div>
                ${avisoCheckoutHtml}
            </div>
        `;

        const totalElement = containerTotal.querySelector('.carrinho-total');
        if (totalElement) totalElement.insertAdjacentHTML('beforebegin', htmlPagamento);

        const valorEl = document.getElementById('valor-total');
        if (valorEl) valorEl.innerText = totalFinalCalculado.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

        const btnOptEntrega = document.getElementById('btn-opcao-entrega');
        const btnOptRetirada = document.getElementById('btn-opcao-retirada');
        if (btnOptEntrega) {
            btnOptEntrega.onclick = () => { tipoEnvioSelecionado = 'entrega'; renderizarOpcoesPagamento(); };
        }
        if (btnOptRetirada) {
            btnOptRetirada.onclick = () => { tipoEnvioSelecionado = 'retirada'; renderizarOpcoesPagamento(); };
        }

        const btnEditarEnd = document.getElementById('btn-editar-endereco-sacola');
        const formAltEnd = document.getElementById('form-alterar-endereco');
        const inputNovoEnd = document.getElementById('input-novo-endereco');
        if (btnEditarEnd && formAltEnd) {
            btnEditarEnd.onclick = () => { formAltEnd.style.display = 'block'; inputNovoEnd?.focus(); };
        }
        const btnCancelarEnd = document.getElementById('btn-cancelar-novo-endereco');
        if (btnCancelarEnd && formAltEnd) {
            btnCancelarEnd.onclick = () => { formAltEnd.style.display = 'none'; };
        }
        const btnSalvarEnd = document.getElementById('btn-salvar-novo-endereco');
        if (btnSalvarEnd && inputNovoEnd && formAltEnd) {
            btnSalvarEnd.onclick = () => {
                const novo = inputNovoEnd.value.trim().slice(0, 300);
                if (novo.length < 8) {
                    avisarSacola('Informe o endereço completo (rua, número, bairro e cidade).');
                    inputNovoEnd.focus();
                    return;
                }
                enderecoEntregaCustom = novo;
                formAltEnd.style.display = 'none';
                const txtEnd = document.getElementById('texto-endereco-sacola');
                if (txtEnd) txtEnd.innerText = enderecoEntregaCustom;
                avisarSacola('Endereço atualizado!');
            };
        }

        const btnCupom = document.getElementById('btn-aplicar-cupom-sacola');
        if (btnCupom) {
            btnCupom.onclick = async function () {
                const codDigitado = document.getElementById('input-cupom-sacola').value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 30);
                if (!codDigitado) {
                    avisarSacola('Digite o código do cupom.');
                    return;
                }

                btnCupom.disabled = true;
                btnCupom.innerText = '...';

                try {
                    const sql = await getSql();
                    const resCupom = await sql`
                        SELECT * FROM cupons
                        WHERE UPPER(codigo) = ${codDigitado} AND ativo = true
                        LIMIT 1;
                    `;

                    if (Array.isArray(resCupom) && resCupom.length > 0) {
                        cupomAtivo = {
                            id: resCupom[0].id,
                            codigo: resCupom[0].codigo,
                            tipo: resCupom[0].tipo,
                            valor: parseFloat(resCupom[0].valor)
                        };
                        avisarSacola(`Cupom ${cupomAtivo.codigo} aplicado!`);
                        renderizarOpcoesPagamento();
                    } else {
                        alert('Cupom inválido ou expirado.');
                    }
                } catch (err) {
                    console.error('Erro ao validar cupom:', err);
                    alert('Erro ao verificar cupom. Tente novamente.');
                } finally {
                    btnCupom.disabled = false;
                    btnCupom.innerText = 'Aplicar';
                }
            };
        }

        document.querySelectorAll('.btn-metodo-pag').forEach(btn => {
            btn.onclick = function () {
                metodoPagamentoSelecionado = this.getAttribute('data-metodo');
                renderizarOpcoesPagamento();
            };
        });
    }

    function atualizarContadores(qtd, total) {
        document.querySelectorAll('.contador-carrinho').forEach(el => el.innerText = qtd);
        const valorEl = document.getElementById('valor-total');
        if (valorEl) valorEl.innerText = total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    }

    // ========== ADICIONAR À SACOLA (página de detalhes) ==========
    const btnAdicionarSacola = document.getElementById('btn-adicionar-sacola');
    if (btnAdicionarSacola) {
        btnAdicionarSacola.onclick = () => {
            const urlParams = new URLSearchParams(window.location.search);
            const produtoIdNaUrl = String(urlParams.get('id') || '').trim();

            // 1º a peça já carregada pelo detalhes.js; 2º o cache do catálogo
            let prodRef = null;
            if (window.produtoDetalheAtual && String(window.produtoDetalheAtual.id) === produtoIdNaUrl) {
                prodRef = window.produtoDetalheAtual;
            } else if (produtoIdNaUrl) {
                const produtosAtuais = vrLerJson(localStorage, 'vr_modas_db', []);
                prodRef = (Array.isArray(produtosAtuais) ? produtosAtuais : [])
                    .find(p => String(p.id).trim() === produtoIdNaUrl) || null;
            }

            if (!prodRef || prodRef.id === undefined || prodRef.id === null) {
                alert('Não foi possível identificar o produto. Atualize a página e tente novamente.');
                return;
            }

            const estoqueLido = parseInt(prodRef.estoque, 10);
            const estoqueMax = Number.isNaN(estoqueLido) ? 10 : Math.max(0, estoqueLido);
            if (estoqueMax <= 0) {
                alert('Este produto está esgotado no momento.');
                return;
            }

            const nomeStr = prodRef.nome || document.getElementById('detalhe-nome')?.innerText || 'Peça VR Modas';
            const tamSelecionado = document.querySelector('input[name="tamanho"]:checked')?.value || 'Padrão';
            const corSelecionada = limparTextoCor(document.querySelector('input[name="cor"]:checked')?.value || 'Padrão');
            const precoCobrado = vrPrecoEfetivo(prodRef);

            const fotosProd = parseListaSeguraDb(prodRef.imagens, []);
            const fotoAtual = fotosProd[0] || prodRef.imagem || 'img/produto1.jpg';

            const inputQtd = document.getElementById('qtd-produto');
            let qtd = parseInt(inputQtd?.value || '1', 10);
            if (isNaN(qtd) || qtd < 1) qtd = 1;
            if (qtd > estoqueMax) qtd = estoqueMax;

            const itemExistente = itensNoCarrinhoData.find(it =>
                String(it.idProduto) === String(prodRef.id) &&
                it.tamanho === tamSelecionado &&
                it.cor === corSelecionada
            );

            if (itemExistente) {
                itemExistente.estoqueMax = estoqueMax;
                if (itemExistente.quantidade + qtd <= estoqueMax) {
                    itemExistente.quantidade += qtd;
                } else {
                    itemExistente.quantidade = estoqueMax;
                    avisarSacola(`Quantidade ajustada ao estoque disponível (${estoqueMax} un).`);
                }
            } else {
                itensNoCarrinhoData.push({
                    idRef: `${Date.now()}${Math.floor(Math.random() * 1000)}`,
                    idProduto: prodRef.id,
                    nome: nomeStr,
                    preco: precoCobrado,
                    quantidade: qtd,
                    estoqueMax,
                    tamanho: tamSelecionado,
                    cor: corSelecionada,
                    imagem: fotoAtual
                });
            }

            renderizarSacola();
            if (carrinhoLateral) carrinhoLateral.classList.add('aberto');
            avisarSacola('Peça adicionada à sua sacola!');
        };
    }

    if (listaItens) {
        listaItens.onclick = (e) => {
            const btn = e.target.closest('button');
            if (!btn) return;
            const idRef = btn.getAttribute('data-idref');
            const item = itensNoCarrinhoData.find(it => String(it.idRef) === String(idRef));
            if (!item) return;

            if (btn.classList.contains('btn-sacola-mais')) {
                const limite = Math.max(1, parseInt(item.estoqueMax, 10) || 10);
                if (item.quantidade < limite) {
                    item.quantidade += 1;
                    renderizarSacola();
                } else {
                    avisarSacola(`Estoque disponível: ${limite} unidade(s).`);
                }
            } else if (btn.classList.contains('btn-sacola-menos')) {
                if (item.quantidade > 1) {
                    item.quantidade -= 1;
                } else {
                    itensNoCarrinhoData = itensNoCarrinhoData.filter(it => String(it.idRef) !== String(idRef));
                }
                renderizarSacola();
            } else if (btn.classList.contains('btn-remover')) {
                itensNoCarrinhoData = itensNoCarrinhoData.filter(it => String(it.idRef) !== String(idRef));
                renderizarSacola();
            }
        };
    }

    // ========== CONFERÊNCIA AUTOMÁTICA DO PAGAMENTO ==========
    function iniciarMonitoramentoConfirmacaoBanco(pedidoId) {
        if (intervaloVerificacaoPagamento) clearInterval(intervaloVerificacaoPagamento);
        let tentativas = 0;

        intervaloVerificacaoPagamento = setInterval(async () => {
            if (document.hidden) return; // não gasta internet com a aba escondida
            tentativas++;
            if (tentativas > 60) {
                clearInterval(intervaloVerificacaoPagamento);
                return;
            }
            try {
                const res = await fetch(`/api/webhook-pagamento?pedidoId=${encodeURIComponent(pedidoId)}`);
                if (!res.ok) return;
                const dados = await res.json();
                if (String(dados.status || '').toLowerCase() === 'pago') {
                    clearInterval(intervaloVerificacaoPagamento);
                    const badgeStatus = document.getElementById('status-pagamento-realtime');
                    if (badgeStatus) {
                        badgeStatus.style.background = 'rgba(76, 175, 80, 0.16)';
                        badgeStatus.style.borderColor = '#4caf50';
                        badgeStatus.style.color = '#66bb6a';
                        badgeStatus.innerHTML = '✅ <strong>Pagamento Confirmado Automaticamente pelo Banco!</strong>';
                    }
                }
            } catch {
                // Ignora falhas momentâneas de rede
            }
        }, 4000);
    }

    function exibirConfirmacaoNoSite(pedido, cobranca) {
        let modal = document.getElementById('modal-pedido-sucesso');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'modal-pedido-sucesso';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.style.cssText = `
                position: fixed; inset: 0; background: rgba(0,0,0,0.85);
                display: flex; align-items: center; justify-content: center;
                z-index: 10000; padding: 15px; backdrop-filter: blur(4px);
            `;
            document.body.appendChild(modal);
        }

        const itensHtml = (pedido.itens || []).map(i => {
            const qtdNum = Math.max(1, parseInt(i.quantidade, 10) || 1);
            const precoNum = Math.max(0, Number(i.preco) || 0);
            return `
                <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:4px; color:#ccc;">
                    <span>${qtdNum}x ${escaparHtmlSacola(i.nome)} (${escaparHtmlSacola(i.tamanho)} / ${escaparHtmlSacola(limparTextoCor(i.cor))})</span>
                    <span style="color:var(--dourado, #d4af37); font-weight:bold;">${(precoNum * qtdNum).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span>
                </div>
            `;
        }).join('');

        let blocoGatewayHtml = '';
        if (cobranca?.qrCodeBase64 || cobranca?.pixCopiaECola) {
            const qrValido = /^[A-Za-z0-9+/=]+$/.test(String(cobranca.qrCodeBase64 || ''));
            blocoGatewayHtml = `
                <div style="background:#0f1410; border:1px solid rgba(212,175,55,0.45); padding:12px; border-radius:6px; margin-bottom:14px; text-align:center;">
                    <div style="color:var(--dourado, #d4af37); font-weight:700; font-size:12px; margin-bottom:8px;">💠 Escaneie o QR Code ou copie o Pix</div>
                    ${qrValido ? `<img src="data:image/png;base64,${cobranca.qrCodeBase64}" alt="QR Code Pix" style="width:165px; height:165px; background:#fff; padding:6px; border-radius:6px; margin-bottom:8px;">` : ''}
                    ${cobranca.pixCopiaECola ? `
                        <input type="text" readonly value="${escaparHtmlSacola(cobranca.pixCopiaECola)}" aria-label="Código Pix Copia e Cola" style="width:100%; box-sizing:border-box; background:#090909; border:1px solid #333; color:#ccc; padding:7px; border-radius:4px; font-size:11px; margin-bottom:6px;">
                        <button type="button" id="btn-copiar-pix-gateway" style="width:100%; background:var(--dourado, #d4af37); color:#000; border:none; padding:8px; border-radius:4px; font-size:11px; font-weight:800; cursor:pointer;">📋 Copiar Código Pix</button>
                    ` : ''}
                </div>
            `;
        } else if (cobranca?.ticketUrl && /^https:\/\//i.test(cobranca.ticketUrl)) {
            blocoGatewayHtml = `
                <div style="background:#101620; border:1px solid rgba(79,195,247,0.45); padding:12px; border-radius:6px; margin-bottom:14px; text-align:center;">
                    <a href="${escaparHtmlSacola(cobranca.ticketUrl)}" target="_blank" rel="noopener noreferrer" style="display:block; background:#4fc3f7; color:#000; padding:9px; border-radius:4px; font-weight:800; font-size:12px; text-decoration:none;">💳 Concluir Pagamento no Gateway Seguro</a>
                </div>
            `;
        }

        modal.innerHTML = `
            <div style="background:#141414; border:1px solid #333; border-top:3px solid var(--dourado, #d4af37); border-radius:8px; max-width:440px; width:100%; padding:22px; color:#fff; text-align:center; box-shadow:0 15px 35px rgba(0,0,0,0.9); max-height:92vh; overflow-y:auto;">
                <div style="font-size:36px; margin-bottom:8px;">🛍️</div>
                <h2 style="margin:0 0 6px 0; color:var(--dourado, #d4af37); font-size:18px;">Pedido Registrado com Sucesso!</h2>
                <p style="font-size:12px; color:#aaa; margin:0 0 12px 0;">Assim que o banco aprovar a transação, o status abaixo será atualizado automaticamente.</p>

                <div id="status-pagamento-realtime" style="background: rgba(212, 175, 55, 0.12); border: 1px solid rgba(212, 175, 55, 0.45); color: var(--dourado, #d4af37); padding: 8px 10px; border-radius: 6px; font-size: 11.5px; margin-bottom: 14px;">
                    ⏳ <strong>Aguardando confirmação automática do banco...</strong>
                </div>

                ${blocoGatewayHtml}

                <div style="background:#0a0a0a; border:1px solid #222; border-radius:6px; padding:12px; text-align:left; margin-bottom:14px;">
                    <div style="display:flex; justify-content:space-between; margin-bottom:8px; border-bottom:1px solid #1f1f1f; padding-bottom:6px;">
                        <span style="font-size:12px; color:#777;">Código do Pedido:</span>
                        <strong style="font-size:13px; color:var(--dourado, #d4af37);">${escaparHtmlSacola(pedido.codigo)}</strong>
                    </div>
                    <div style="margin-bottom:8px;">${itensHtml}</div>
                    <div style="display:flex; justify-content:space-between; border-top:1px solid #1f1f1f; padding-top:6px;">
                        <strong style="font-size:13px;">Total:</strong>
                        <strong style="font-size:15px; color:var(--dourado, #d4af37);">${Number(pedido.total || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</strong>
                    </div>
                </div>

                <div style="background:#1a1a1a; padding:10px; border-radius:6px; font-size:11px; color:#aaa; margin-bottom:15px; text-align:left;">
                    <span style="color:var(--dourado, #d4af37); font-weight:bold;">📦 Forma de Recebimento:</span><br>
                    ${escaparHtmlSacola(pedido.cliente?.endereco || '')}<br><br>
                    <span style="color:var(--dourado, #d4af37); font-weight:bold;">💳 Método Escolhido:</span> ${escaparHtmlSacola(String(pedido.formaPagamento || '').toUpperCase())}
                </div>

                <button type="button" id="btn-fechar-modal-pedido" style="width:100%; background:var(--dourado, #d4af37); color:#000; border:none; padding:11px; border-radius:4px; font-weight:bold; font-size:13px; cursor:pointer;">Continuar Comprando</button>
            </div>
        `;

        modal.style.display = 'flex';

        const btnCopiarPixGateway = document.getElementById('btn-copiar-pix-gateway');
        if (btnCopiarPixGateway && cobranca?.pixCopiaECola) {
            btnCopiarPixGateway.onclick = async () => {
                try {
                    await navigator.clipboard.writeText(cobranca.pixCopiaECola);
                    btnCopiarPixGateway.innerText = '✓ Código Pix Copiado!';
                } catch {
                    alert('Código Pix: ' + cobranca.pixCopiaECola);
                }
            };
        }

        document.getElementById('btn-fechar-modal-pedido').onclick = () => {
            if (intervaloVerificacaoPagamento) clearInterval(intervaloVerificacaoPagamento);
            modal.style.display = 'none';
        };

        if (pedido.id) {
            iniciarMonitoramentoConfirmacaoBanco(pedido.id);
        }
    }

    // ========== FINALIZAR COMPRA ==========
    const btnFinalizarCompra = document.getElementById('btn-finalizar-compra') || document.querySelector('.btn-finalizar');
    if (btnFinalizarCompra) {
        btnFinalizarCompra.onclick = async () => {
            if (btnFinalizarCompra.disabled) return;

            if (itensNoCarrinhoData.length === 0) {
                avisarSacola('Adicione produtos na sacola antes de finalizar.');
                return;
            }

            const cfg = obterConfigCheckoutLoja();

            // Entrega em casa exige endereço
            if (tipoEnvioSelecionado === 'entrega' && !String(enderecoEntregaCustom || '').trim()) {
                const formAltEnd = document.getElementById('form-alterar-endereco');
                if (formAltEnd) {
                    formAltEnd.style.display = 'block';
                    document.getElementById('input-novo-endereco')?.focus();
                }
                avisarSacola('Informe o endereço de entrega para continuar.');
                return;
            }

            btnFinalizarCompra.disabled = true;
            btnFinalizarCompra.innerText = 'Validando Pedido...';

            const clienteSessao = obterClienteAtual();
            const clienteNome = clienteSessao ? clienteSessao.nome : 'Cliente Visitante';
            const clienteEmail = clienteSessao ? (clienteSessao.email || '') : '';
            const clienteWhats = (clienteSessao && (clienteSessao.whatsapp || clienteSessao.telefone))
                ? (clienteSessao.whatsapp || clienteSessao.telefone)
                : 'Não informado';

            const clienteEndereco = (tipoEnvioSelecionado === 'retirada')
                ? (cfg.enderecoLoja ? `Retirada na Loja: ${cfg.enderecoLoja}` : 'Retirada na Loja Física')
                : enderecoEntregaCustom;

            const itensEnvio = itensNoCarrinhoData.map(it => ({
                idProduto: it.idProduto,
                quantidade: it.quantidade,
                tamanho: it.tamanho,
                cor: limparTextoCor(it.cor)
            }));

            const headers = { 'Content-Type': 'application/json' };
            const token = typeof obterTokenSessao === 'function' ? obterTokenSessao() : '';
            if (token) headers['Authorization'] = `Bearer ${token}`;

            try {
                const resposta = await fetch('/api/finalizar-pedido', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                        itens: itensEnvio,
                        cupomCodigo: cupomAtivo ? cupomAtivo.codigo : null,
                        clienteNome,
                        clienteEmail,
                        clienteWhats,
                        clienteEndereco,
                        formaPagamento: metodoPagamentoSelecionado,
                        tipoEnvio: tipoEnvioSelecionado
                    })
                });

                const dadosServidor = await resposta.json().catch(() => ({}));

                if (!resposta.ok || !dadosServidor.sucesso) {
                    alert(dadosServidor.erro || 'Não foi possível finalizar o pedido.');
                    // Estoque pode ter mudado: atualiza o catálogo
                    if (resposta.status === 409 || resposta.status === 400) {
                        sincronizarProdutosNeon(true);
                    }
                    return;
                }

                const agora = new Date();
                const dataHora = `${agora.toLocaleDateString('pt-BR')} às ${agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;

                const novoPedido = {
                    id: dadosServidor.idPedido,
                    codigo: `#VR-${dadosServidor.idPedido}`,
                    data: dataHora,
                    cliente: { nome: clienteNome, whatsapp: clienteWhats, endereco: clienteEndereco },
                    itens: dadosServidor.itensValidados,
                    formaPagamento: metodoPagamentoSelecionado.toUpperCase(),
                    cupom: dadosServidor.cupomConfirmado,
                    total: dadosServidor.totalReal,
                    status: 'Pendente'
                };

                try {
                    const pedidosAtuais = vrLerJson(localStorage, 'vr_modas_pedidos', []);
                    const lista = Array.isArray(pedidosAtuais) ? pedidosAtuais : [];
                    lista.unshift(novoPedido);
                    localStorage.setItem('vr_modas_pedidos', JSON.stringify(lista.slice(0, 30)));
                } catch (e) { /* cache cheio: segue sem salvar */ }

                // Estoque mudou: atualiza o catálogo na hora (ignora o cache de 60 s)
                if (typeof sincronizarProdutosNeon === 'function') {
                    await sincronizarProdutosNeon(true);
                }

                itensNoCarrinhoData = [];
                cupomAtivo = null;
                salvarItensSacolaStorage([]);
                renderizarSacola();
                if (carrinhoLateral) carrinhoLateral.classList.remove('aberto');

                exibirConfirmacaoNoSite(novoPedido, dadosServidor.cobranca || {});
            } catch (erroRede) {
                console.error('Erro ao comunicar com checkout seguro:', erroRede);
                alert('Falha de conexão ao finalizar o pedido. Verifique sua internet e tente novamente.');
            } finally {
                btnFinalizarCompra.disabled = false;
                btnFinalizarCompra.innerText = 'Finalizar Compra';
            }
        };
    }

    renderizarSacola();
});