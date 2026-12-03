// api/finalizar-pedido.js - Checkout Antifraude (preço, cupom e estoque 100% no servidor)
import { neon } from '@neondatabase/serverless';
import { verificarTokenJwt, obterIp, emailValido, limparTexto } from './_seguranca.js';

const MAX_LINHAS_SACOLA = 30;
const MAX_QTD_POR_LINHA = 50;
const MAX_PEDIDOS_PENDENTES_POR_IP = 8; // por hora

let estruturaPronta = false;

async function prepararEstrutura(sql) {
    if (estruturaPronta) return;
    await sql`ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS cliente_email VARCHAR(150);`;
    await sql`ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS cliente_ip VARCHAR(64);`;
    estruturaPronta = true;
}

// Devolve ao estoque o que já tinha sido reservado (quando algo falha no meio)
async function devolverEstoque(sql, reservados) {
    for (const r of reservados) {
        try {
            await sql`
                UPDATE produtos SET estoque = COALESCE(estoque, 0) + ${r.quantidade}
                WHERE id = ${r.idProduto};
            `;
        } catch (e) {
            console.error(`Falha ao devolver estoque do produto #${r.idProduto}:`, e.message);
        }
    }
}

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');

    if (req.method !== 'POST') {
        return res.status(405).json({ erro: 'Método não permitido.' });
    }

    if (!process.env.DATABASE_URL) {
        return res.status(500).json({ erro: 'Banco de dados não configurado no servidor.' });
    }

    const sql = neon(process.env.DATABASE_URL);
    const ip = obterIp(req);

    try {
        const {
            itens,
            cupomCodigo,
            clienteNome,
            clienteEmail,
            clienteWhats,
            clienteEndereco,
            formaPagamento,
            tipoEnvio
        } = req.body || {};

        if (!Array.isArray(itens) || itens.length === 0) {
            return res.status(400).json({ erro: 'A sacola está vazia.' });
        }
        if (itens.length > MAX_LINHAS_SACOLA) {
            return res.status(400).json({ erro: `A sacola pode ter no máximo ${MAX_LINHAS_SACOLA} itens.` });
        }

        await prepararEstrutura(sql);

        // 0. Limite anti-robô: pedidos pendentes recentes da mesma conexão
        const [contagem] = await sql`
            SELECT COUNT(*)::int AS total FROM pedidos
            WHERE cliente_ip = ${ip}
              AND LOWER(COALESCE(status, '')) LIKE 'pendente%'
              AND criado_em > NOW() - INTERVAL '1 hour';
        `;
        if ((contagem?.total || 0) >= MAX_PEDIDOS_PENDENTES_POR_IP) {
            return res.status(429).json({
                erro: 'Muitos pedidos pendentes a partir desta conexão. Finalize os pagamentos ou fale com a loja.'
            });
        }

        // 1. Identidade: se estiver logado, o e-mail vem do token (não do navegador)
        const { payload } = verificarTokenJwt(req.headers.authorization);
        const emailToken = payload && payload.email ? String(payload.email).toLowerCase().trim() : '';
        const emailInformado = String(clienteEmail || '').toLowerCase().trim();
        const emailFinal = emailToken || emailInformado;

        if (emailFinal && !emailValido(emailFinal)) {
            return res.status(400).json({ erro: 'E-mail do cliente inválido.' });
        }

        const whatsDigitos = String(clienteWhats || '').replace(/\D/g, '');
        const whatsFinal = (whatsDigitos.length >= 10 && whatsDigitos.length <= 13)
            ? limparTexto(clienteWhats, 50)
            : 'Não informado';

        // 2. Regras da loja (com padrão seguro se a tabela não existir)
        const cfgMapa = {};
        try {
            const configsRows = await sql`SELECT chave, valor FROM configuracoes;`;
            if (Array.isArray(configsRows)) {
                configsRows.forEach(r => { cfgMapa[r.chave] = r.valor; });
            }
        } catch (errCfg) {
            console.warn('Tabela configuracoes indisponível no checkout, aplicando padrão:', errCfg.message);
        }

        const lerBool = (chave) => cfgMapa[chave] !== undefined ? String(cfgMapa[chave]) === 'true' : true;
        const permitirEntrega = lerBool('permitir_entrega');
        const permitirRetirada = lerBool('permitir_retirada');
        const pagPix = lerBool('pag_pix');
        const pagCredito = lerBool('pag_credito');
        const pagDebito = lerBool('pag_debito');
        const enderecoLoja = limparTexto(cfgMapa['endereco_loja'], 200);

        const envioSolicitado = tipoEnvio === 'retirada' ? 'retirada' : 'entrega';
        if (envioSolicitado === 'entrega' && !permitirEntrega) {
            return res.status(400).json({ erro: 'A entrega em domicílio está desativada no momento. Selecione Retirar na Loja.' });
        }
        if (envioSolicitado === 'retirada' && !permitirRetirada) {
            return res.status(400).json({ erro: 'A retirada na loja está desativada no momento. Selecione Receber em Casa.' });
        }

        const metodoSolicitado = String(formaPagamento || '').trim().toUpperCase();
        if (!['PIX', 'CREDITO', 'DEBITO'].includes(metodoSolicitado)) {
            return res.status(400).json({ erro: 'Forma de pagamento inválida.' });
        }
        if (metodoSolicitado === 'PIX' && !pagPix) {
            return res.status(400).json({ erro: 'O pagamento via Pix está desativado no momento.' });
        }
        if (metodoSolicitado === 'CREDITO' && !pagCredito) {
            return res.status(400).json({ erro: 'O pagamento via Cartão de Crédito está desativado no momento.' });
        }
        if (metodoSolicitado === 'DEBITO' && !pagDebito) {
            return res.status(400).json({ erro: 'O pagamento via Cartão de Débito está desativado no momento.' });
        }

        // 3. Valida os itens e SOMA a quantidade de cada produto
        const linhas = [];
        const qtdPorProduto = new Map();

        for (const item of itens) {
            const idProd = parseInt(item && item.idProduto, 10);
            const qtd = parseInt(item && item.quantidade, 10);

            if (isNaN(idProd) || idProd <= 0 || isNaN(qtd) || qtd <= 0 || qtd > MAX_QTD_POR_LINHA) {
                return res.status(400).json({ erro: 'Item ou quantidade inválida na sacola.' });
            }

            linhas.push({
                idProd,
                qtd,
                tamanho: limparTexto(item.tamanho || 'Padrão', 30) || 'Padrão',
                cor: limparTexto(typeof item.cor === 'object' ? (item.cor?.nome || 'Padrão') : (item.cor || 'Padrão'), 40) || 'Padrão'
            });
            qtdPorProduto.set(idProd, (qtdPorProduto.get(idProd) || 0) + qtd);
        }

        // 4. Busca todos os produtos numa consulta só
        const ids = [...qtdPorProduto.keys()];
        const produtosDb = await sql`
            SELECT id, nome, preco, preco_promocional, estoque, imagem
            FROM produtos
            WHERE id = ANY(${ids}::int[]);
        `;
        const mapaProdutos = new Map(produtosDb.map(p => [Number(p.id), p]));

        for (const [idProd, qtdTotal] of qtdPorProduto) {
            const prod = mapaProdutos.get(idProd);
            if (!prod) {
                return res.status(404).json({ erro: `Produto #${idProd} não encontrado no catálogo.` });
            }
            const estoqueAtual = parseInt(prod.estoque || 0, 10);
            if (estoqueAtual < qtdTotal) {
                return res.status(400).json({
                    erro: `Estoque insuficiente para "${prod.nome}". Disponível: ${estoqueAtual} un.`
                });
            }
        }

        // 5. Calcula preços reais
        let subtotalReal = 0;
        const itensValidados = linhas.map(l => {
            const prod = mapaProdutos.get(l.idProd);
            const precoNormal = parseFloat(prod.preco);
            const precoPromo = prod.preco_promocional ? parseFloat(prod.preco_promocional) : null;
            const precoUnitarioReal = (precoPromo !== null && precoPromo > 0 && precoPromo < precoNormal)
                ? precoPromo
                : precoNormal;

            subtotalReal += precoUnitarioReal * l.qtd;

            return {
                idProduto: prod.id,
                nome: prod.nome,
                preco: precoUnitarioReal,
                quantidade: l.qtd,
                tamanho: l.tamanho,
                cor: l.cor,
                imagem: prod.imagem || 'img/produto1.jpg'
            };
        });

        // 6. Cupom validado no banco
        let descontoReal = 0;
        let cupomConfirmado = null;

        if (cupomCodigo && typeof cupomCodigo === 'string') {
            const codNorm = cupomCodigo.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 30);
            if (codNorm) {
                try {
                    const [cupomDb] = await sql`
                        SELECT codigo, tipo, valor
                        FROM cupons
                        WHERE UPPER(codigo) = ${codNorm} AND ativo = true
                        LIMIT 1;
                    `;

                    if (cupomDb) {
                        const valCupom = Math.max(0, parseFloat(cupomDb.valor) || 0);
                        descontoReal = cupomDb.tipo === 'porcentagem'
                            ? (subtotalReal * Math.min(100, valCupom)) / 100
                            : valCupom;
                        descontoReal = Math.min(descontoReal, subtotalReal);
                        cupomConfirmado = cupomDb.codigo;
                    }
                } catch (errCupom) {
                    console.warn('Erro ao consultar cupom no checkout:', errCupom.message);
                }
            }
        }

        const totalFinalReal = Math.max(0, Number((subtotalReal - descontoReal).toFixed(2)));
        const enderecoFinal = envioSolicitado === 'retirada'
            ? (enderecoLoja ? `Retirada na Loja: ${enderecoLoja}` : 'Retirada na Loja Física')
            : (limparTexto(clienteEndereco, 300) || 'A combinar na entrega');

        const dadosItensCompletos = {
            itens: itensValidados,
            cliente_email: emailFinal,
            endereco_entrega: enderecoFinal,
            forma_pagamento: metodoSolicitado,
            tipo_envio: envioSolicitado,
            cupom: cupomConfirmado,
            desconto_aplicado: Number(descontoReal.toFixed(2))
        };

        // 7. Reserva o estoque de forma ATÔMICA (só baixa se ainda houver quantidade)
        const reservados = [];
        for (const [idProd, qtdTotal] of qtdPorProduto) {
            const atualizado = await sql`
                UPDATE produtos
                SET estoque = COALESCE(estoque, 0) - ${qtdTotal}
                WHERE id = ${idProd} AND COALESCE(estoque, 0) >= ${qtdTotal}
                RETURNING id;
            `;
            if (!atualizado.length) {
                await devolverEstoque(sql, reservados);
                const nome = mapaProdutos.get(idProd)?.nome || `#${idProd}`;
                return res.status(409).json({
                    erro: `A peça "${nome}" acabou de esgotar. Atualize a sacola e tente novamente.`
                });
            }
            reservados.push({ idProduto: idProd, quantidade: qtdTotal });
        }

        // 8. Registra o pedido (se falhar, devolve o estoque)
        let pedidoCriado;
        try {
            [pedidoCriado] = await sql`
                INSERT INTO pedidos (
                    cliente_nome,
                    cliente_email,
                    cliente_telefone,
                    cliente_ip,
                    total,
                    itens,
                    status
                ) VALUES (
                    ${limparTexto(clienteNome, 150) || 'Cliente Visitante'},
                    ${emailFinal},
                    ${whatsFinal},
                    ${ip},
                    ${totalFinalReal},
                    ${JSON.stringify(dadosItensCompletos)}::jsonb,
                    'Pendente'
                )
                RETURNING id;
            `;
        } catch (erroInsert) {
            await devolverEstoque(sql, reservados);
            throw erroInsert;
        }

        return res.status(201).json({
            sucesso: true,
            idPedido: pedidoCriado.id,
            totalReal: totalFinalReal,
            itensValidados,
            cupomConfirmado
        });
    } catch (erro) {
        console.error('Erro no checkout antifraude:', erro);
        return res.status(500).json({ erro: 'Erro interno ao processar o pedido. Tente novamente.' });
    }
}