// api/avaliacoes.js - Avaliações (leitura rápida + publicação com anti-spam e compra verificada)
import { neon } from '@neondatabase/serverless';
import { verificarTokenJwt, obterIp, limparTexto } from './_seguranca.js';

const MAX_AVALIACOES_POR_HORA = 5;   // por conexão
const LIMITE_LISTA_GERAL = 500;
const LIMITE_LISTA_PRODUTO = 200;

let estruturaPronta = false;

// Roda só uma vez por inicialização do servidor (antes rodava em TODA requisição)
async function prepararEstrutura(sql) {
    if (estruturaPronta) return;

    await sql`
        CREATE TABLE IF NOT EXISTS avaliacoes (
            id SERIAL PRIMARY KEY,
            produto_id TEXT,
            produto_nome TEXT,
            autor TEXT,
            texto TEXT,
            comentario TEXT,
            nota INTEGER DEFAULT 5,
            criado_em TIMESTAMP DEFAULT NOW()
        );
    `;
    await sql`ALTER TABLE avaliacoes ADD COLUMN IF NOT EXISTS produto_id TEXT;`;
    await sql`ALTER TABLE avaliacoes ADD COLUMN IF NOT EXISTS produto_nome TEXT;`;
    await sql`ALTER TABLE avaliacoes ADD COLUMN IF NOT EXISTS autor TEXT;`;
    await sql`ALTER TABLE avaliacoes ADD COLUMN IF NOT EXISTS texto TEXT;`;
    await sql`ALTER TABLE avaliacoes ADD COLUMN IF NOT EXISTS comentario TEXT;`;
    await sql`ALTER TABLE avaliacoes ADD COLUMN IF NOT EXISTS nota INTEGER DEFAULT 5;`;
    await sql`ALTER TABLE avaliacoes ADD COLUMN IF NOT EXISTS ip TEXT;`;
    await sql`ALTER TABLE avaliacoes ADD COLUMN IF NOT EXISTS cliente_email TEXT;`;
    await sql`ALTER TABLE avaliacoes ADD COLUMN IF NOT EXISTS verificado BOOLEAN DEFAULT false;`;
    await sql`CREATE INDEX IF NOT EXISTS idx_avaliacoes_produto ON avaliacoes (produto_id);`;

    try {
        await sql`ALTER TABLE avaliacoes ALTER COLUMN comentario DROP NOT NULL;`;
    } catch (_) {
        // Coluna já aceita nulos
    }

    estruturaPronta = true;
}

// Confere se o cliente logado comprou esta peça (pedido não cancelado)
async function clienteComprouPeca(sql, email, idProduto) {
    if (!email || !idProduto) return false;
    try {
        const filtro = JSON.stringify([{ idProduto: Number(idProduto) }]);
        const linhas = await sql`
            SELECT 1 FROM pedidos
            WHERE LOWER(TRIM(cliente_email)) = ${email}
              AND LOWER(COALESCE(status, '')) NOT LIKE 'cancel%'
              AND (
                    (itens::jsonb -> 'itens') @> ${filtro}::jsonb
                 OR itens::jsonb @> ${filtro}::jsonb
              )
            LIMIT 1;
        `;
        return linhas.length > 0;
    } catch (e) {
        console.warn('Não foi possível verificar a compra:', e.message);
        return false;
    }
}

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (!process.env.DATABASE_URL) {
        return res.status(500).json({ erro: 'Banco de dados não configurado no servidor.' });
    }

    const sql = neon(process.env.DATABASE_URL);

    try {
        await prepararEstrutura(sql);

        // ================= LEITURA =================
        if (req.method === 'GET') {
            const filtroProduto = limparTexto(req.query && req.query.produto_id, 80);

            const rows = filtroProduto
                ? await sql`
                    SELECT id, produto_id, produto_nome, autor,
                           COALESCE(NULLIF(texto, ''), NULLIF(comentario, ''), '') AS texto,
                           COALESCE(nota, 5) AS nota,
                           COALESCE(verificado, false) AS verificado,
                           criado_em
                    FROM avaliacoes
                    WHERE produto_id = ${filtroProduto}
                    ORDER BY id DESC
                    LIMIT ${LIMITE_LISTA_PRODUTO};
                `
                : await sql`
                    SELECT id, produto_id, produto_nome, autor,
                           COALESCE(NULLIF(texto, ''), NULLIF(comentario, ''), '') AS texto,
                           COALESCE(nota, 5) AS nota,
                           COALESCE(verificado, false) AS verificado,
                           criado_em
                    FROM avaliacoes
                    ORDER BY id DESC
                    LIMIT ${LIMITE_LISTA_GERAL};
                `;

            return res.status(200).json({ sucesso: true, avaliacoes: rows });
        }

        // ================= PUBLICAÇÃO =================
        if (req.method === 'POST') {
            const { produto_id, produto_nome, autor, texto, nota } = req.body || {};
            const ip = obterIp(req);

            const autorLimpo = limparTexto(autor, 80);
            const textoLimpo = limparTexto(texto, 1000);
            const notaNum = Math.min(5, Math.max(1, parseInt(nota, 10) || 5));

            if (autorLimpo.length < 2 || textoLimpo.length < 3) {
                return res.status(400).json({ erro: 'Informe o seu nome e o comentário da avaliação.' });
            }

            // 1. Identifica a peça REAL no banco
            let produtoDb = null;
            const idNumerico = parseInt(String(produto_id || '').trim(), 10);

            if (!isNaN(idNumerico) && idNumerico > 0) {
                [produtoDb] = await sql`SELECT id, nome FROM produtos WHERE id = ${idNumerico} LIMIT 1;`;
            } else if (produto_nome) {
                const nomeBusca = limparTexto(produto_nome, 180).toLowerCase();
                [produtoDb] = await sql`SELECT id, nome FROM produtos WHERE LOWER(nome) = ${nomeBusca} LIMIT 1;`;
            }

            if (!produtoDb) {
                return res.status(404).json({ erro: 'Produto não encontrado para avaliação.' });
            }

            const prodIdTexto = String(produtoDb.id);

            // 2. Anti-spam por conexão
            const [limites] = await sql`
                SELECT
                    COUNT(*) FILTER (WHERE criado_em > NOW() - INTERVAL '1 hour')::int AS na_hora,
                    COUNT(*) FILTER (WHERE produto_id = ${prodIdTexto} AND criado_em > NOW() - INTERVAL '24 hours')::int AS nesta_peca
                FROM avaliacoes
                WHERE ip = ${ip};
            `;
            if ((limites?.nesta_peca || 0) >= 1) {
                return res.status(429).json({ erro: 'Você já avaliou esta peça recentemente. Obrigado!' });
            }
            if ((limites?.na_hora || 0) >= MAX_AVALIACOES_POR_HORA) {
                return res.status(429).json({ erro: 'Muitas avaliações seguidas. Tente novamente mais tarde.' });
            }

            // 3. Compra verificada (se estiver logado)
            const { payload } = verificarTokenJwt(req.headers.authorization);
            const emailCliente = payload && payload.email ? String(payload.email).toLowerCase().trim() : '';
            const verificado = await clienteComprouPeca(sql, emailCliente, produtoDb.id);

            // 4. Grava
            const [inserida] = await sql`
                INSERT INTO avaliacoes (produto_id, produto_nome, autor, texto, comentario, nota, ip, cliente_email, verificado)
                VALUES (
                    ${prodIdTexto},
                    ${limparTexto(produtoDb.nome, 180)},
                    ${autorLimpo},
                    ${textoLimpo},
                    ${textoLimpo},
                    ${notaNum},
                    ${ip},
                    ${emailCliente || null},
                    ${verificado}
                )
                RETURNING id, produto_id, produto_nome, autor, texto, comentario, nota, verificado, criado_em;
            `;

            return res.status(201).json({ sucesso: true, avaliacao: inserida });
        }

        return res.status(405).json({ erro: 'Método não permitido.' });
    } catch (erro) {
        console.error('Erro na API de avaliações:', erro);
        return res.status(500).json({ erro: 'Erro interno ao processar avaliação. Tente novamente.' });
    }
}