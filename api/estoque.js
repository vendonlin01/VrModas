// api/estoque.js - Operações de estoque do PAINEL: venda no balcão, status e exclusão de pedidos
import { neon } from '@neondatabase/serverless';
import { exigirModulo, obterIp, emailValido, limparTexto } from './_seguranca.js';
import { baixarEstoque, devolverEstoque, itensDoPedido } from './_estoque.js';

const MAX_LINHAS_VENDA = 50;
const MAX_QTD_POR_LINHA = 100;

const FORMAS_BALCAO = ['DINHEIRO', 'PIX', 'CREDITO', 'DEBITO'];
const STATUS_VALIDOS = ['Pendente', 'Em Separação', 'Enviado', 'Concluído', 'Cancelado'];

let estruturaPronta = false;

async function prepararEstrutura(sql) {
    if (estruturaPronta) return;
    await sql`ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS cliente_email VARCHAR(150);`;
    await sql`ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS cliente_ip VARCHAR(64);`;
    estruturaPronta = true;
}

function normalizarStatus(statusRaw) {
    const s = String(statusRaw || 'pendente').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    if (s.includes('cancel')) return 'cancelado';
    if (s.includes('separ')) return 'separacao';
    if (s.includes('envi')) return 'enviado';
    if (s.includes('pago') || s.includes('conclu')) return 'concluido';
    return 'pendente';
}

// ==========================================================================
// VENDA NO BALCÃO
// ==========================================================================
async function vendaBalcao(sql, req, perfil, corpo) {
    const { itens, formaPagamento, clienteNome, clienteWhats, clienteEmail, desconto, observacao } = corpo;

    if (!Array.isArray(itens) || itens.length === 0) {
        return { status: 400, json: { erro: 'Adicione pelo menos uma peça à venda.' } };
    }
    if (itens.length > MAX_LINHAS_VENDA) {
        return { status: 400, json: { erro: `Uma venda pode ter no máximo ${MAX_LINHAS_VENDA} linhas.` } };
    }

    const forma = String(formaPagamento || '').trim().toUpperCase();
    if (!FORMAS_BALCAO.includes(forma)) {
        return { status: 400, json: { erro: 'Escolha a forma de pagamento (Dinheiro, Pix, Crédito ou Débito).' } };
    }

    const email = String(clienteEmail || '').toLowerCase().trim();
    if (email && !emailValido(email)) {
        return { status: 400, json: { erro: 'E-mail do cliente inválido.' } };
    }

    // Linhas da venda
    const linhas = [];
    for (const item of itens) {
        const idProd = parseInt(item && item.idProduto, 10);
        const qtd = parseInt(item && item.quantidade, 10);
        if (!(idProd > 0) || !(qtd > 0) || qtd > MAX_QTD_POR_LINHA) {
            return { status: 400, json: { erro: 'Peça ou quantidade inválida na venda.' } };
        }
        linhas.push({
            idProd,
            qtd,
            tamanho: limparTexto(item.tamanho || 'Único', 30) || 'Único',
            cor: limparTexto(item.cor || 'Padrão', 40) || 'Padrão'
        });
    }

    // Preços SEMPRE do banco
    const ids = [...new Set(linhas.map(l => l.idProd))];
    const produtosDb = await sql`
        SELECT id, nome, preco, preco_promocional, imagem
        FROM produtos
        WHERE id = ANY(${ids}::int[]);
    `;
    const mapa = new Map(produtosDb.map(p => [Number(p.id), p]));
    for (const id of ids) {
        if (!mapa.has(id)) return { status: 404, json: { erro: `Produto #${id} não encontrado no catálogo.` } };
    }

    let subtotal = 0;
    const itensValidados = linhas.map(l => {
        const p = mapa.get(l.idProd);
        const normal = parseFloat(p.preco) || 0;
        const promo = p.preco_promocional ? parseFloat(p.preco_promocional) : null;
        const preco = (promo !== null && promo > 0 && promo < normal) ? promo : normal;
        subtotal += preco * l.qtd;
        return {
            idProduto: p.id,
            nome: p.nome,
            preco,
            quantidade: l.qtd,
            tamanho: l.tamanho,
            cor: l.cor,
            imagem: p.imagem || 'img/produto1.jpg'
        };
    });

    const descontoValor = Math.min(Math.max(0, parseFloat(desconto) || 0), subtotal);
    const total = Math.max(0, Number((subtotal - descontoValor).toFixed(2)));

    // Baixa o estoque (total + cor)
    const baixa = await baixarEstoque(sql, itensValidados);
    if (!baixa.ok) return { status: baixa.status || 409, json: { erro: baixa.erro } };

    const dados = {
        itens: itensValidados,
        cliente_email: email,
        endereco_entrega: 'Venda no Balcão',
        forma_pagamento: forma,
        tipo_envio: 'balcao',
        origem: 'balcao',
        desconto_aplicado: Number(descontoValor.toFixed(2)),
        vendedor: perfil.email || `admin #${perfil.id}`,
        observacao: limparTexto(observacao, 300)
    };

    let pedido;
    try {
        [pedido] = await sql`
            INSERT INTO pedidos (cliente_nome, cliente_email, cliente_telefone, cliente_ip, total, itens, status)
            VALUES (
                ${limparTexto(clienteNome, 150) || 'Cliente Balcão'},
                ${email},
                ${limparTexto(clienteWhats, 50) || 'Não informado'},
                ${obterIp(req)},
                ${total},
                ${JSON.stringify(dados)}::jsonb,
                'Concluído'
            )
            RETURNING id, criado_em;
        `;
    } catch (erroInsert) {
        await devolverEstoque(sql, itensValidados);
        throw erroInsert;
    }

    return {
        status: 201,
        json: {
            sucesso: true,
            idPedido: pedido.id,
            criadoEm: pedido.criado_em,
            subtotal: Number(subtotal.toFixed(2)),
            desconto: Number(descontoValor.toFixed(2)),
            total,
            formaPagamento: forma,
            itens: itensValidados
        }
    };
}

// ==========================================================================
// MUDAR STATUS (devolve/retira estoque no cancelamento)
// ==========================================================================
async function alterarStatus(sql, corpo) {
    const pedidoId = parseInt(corpo.pedidoId, 10);
    const novoStatus = STATUS_VALIDOS.find(s => s === corpo.status);

    if (!(pedidoId > 0)) return { status: 400, json: { erro: 'Pedido inválido.' } };
    if (!novoStatus) return { status: 400, json: { erro: 'Status inválido.' } };

    const [pedido] = await sql`SELECT id, status, itens FROM pedidos WHERE id = ${pedidoId} LIMIT 1;`;
    if (!pedido) return { status: 404, json: { erro: 'Pedido não encontrado.' } };

    const antes = normalizarStatus(pedido.status);
    const depois = normalizarStatus(novoStatus);
    const { itens } = itensDoPedido(pedido);

    // Desfazer cancelamento: precisa haver estoque de novo
    if (antes === 'cancelado' && depois !== 'cancelado') {
        const baixa = await baixarEstoque(sql, itens);
        if (!baixa.ok) {
            return { status: 409, json: { erro: `Não foi possível reativar o pedido: ${baixa.erro}` } };
        }
    }

    await sql`UPDATE pedidos SET status = ${novoStatus} WHERE id = ${pedidoId};`;

    let avisoEstoque = null;
    if (depois === 'cancelado' && antes !== 'cancelado') {
        const devolucao = await devolverEstoque(sql, itens);
        if (!devolucao.ok) avisoEstoque = 'Algumas peças não puderam voltar ao estoque (podem ter sido apagadas do catálogo).';
    }

    return {
        status: 200,
        json: { sucesso: true, pedidoId, status: novoStatus, estoqueAjustado: antes !== depois && (antes === 'cancelado' || depois === 'cancelado'), aviso: avisoEstoque }
    };
}

// ==========================================================================
// EXCLUIR PEDIDO (devolve estoque se ainda não saiu da loja)
// ==========================================================================
async function excluirPedido(sql, corpo) {
    const pedidoId = parseInt(corpo.pedidoId, 10);
    if (!(pedidoId > 0)) return { status: 400, json: { erro: 'Pedido inválido.' } };

    const [pedido] = await sql`SELECT id, status, itens FROM pedidos WHERE id = ${pedidoId} LIMIT 1;`;
    if (!pedido) return { status: 404, json: { erro: 'Pedido não encontrado.' } };

    const status = normalizarStatus(pedido.status);
    const devolve = status === 'pendente' || status === 'separacao';

    await sql`DELETE FROM pedidos WHERE id = ${pedidoId};`;

    let aviso = null;
    if (devolve) {
        const devolucao = await devolverEstoque(sql, itensDoPedido(pedido).itens);
        if (!devolucao.ok) aviso = 'Algumas peças não puderam voltar ao estoque.';
    }

    return { status: 200, json: { sucesso: true, pedidoId, estoqueDevolvido: devolve, aviso } };
}

// ==========================================================================
// ROTA
// ==========================================================================
export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');

    if (req.method !== 'POST') {
        return res.status(405).json({ erro: 'Método não permitido.' });
    }
    if (!process.env.DATABASE_URL) {
        return res.status(500).json({ erro: 'Banco de dados não configurado no servidor.' });
    }

    const sql = neon(process.env.DATABASE_URL);

    try {
        const acesso = await exigirModulo(req, sql, ['pedidos']);
        if (!acesso.ok) return res.status(acesso.status).json({ erro: acesso.erro });

        await prepararEstrutura(sql);

        const corpo = req.body || {};
        let resultado;

        if (corpo.acao === 'venda_balcao') {
            resultado = await vendaBalcao(sql, req, acesso.perfil, corpo);
        } else if (corpo.acao === 'alterar_status') {
            resultado = await alterarStatus(sql, corpo);
        } else if (corpo.acao === 'excluir_pedido') {
            resultado = await excluirPedido(sql, corpo);
        } else {
            resultado = { status: 400, json: { erro: 'Ação inválida.' } };
        }

        return res.status(resultado.status).json(resultado.json);
    } catch (erro) {
        console.error('[api/estoque] Erro:', erro);
        return res.status(500).json({ erro: 'Erro interno ao processar a operação. Tente novamente.' });
    }
}