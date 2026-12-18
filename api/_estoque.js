// api/_estoque.js - ÚNICO lugar que movimenta o estoque (total + por cor)
// (o "_" no início do nome impede a Vercel de expor este arquivo como rota)

const MAX_TENTATIVAS = 4;

function normalizarCor(nome) {
    return String(nome || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
}

function lerCores(raw) {
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string' && raw.trim().startsWith('[')) {
        try {
            const lista = JSON.parse(raw);
            return Array.isArray(lista) ? lista : [];
        } catch {
            return [];
        }
    }
    return [];
}

// A peça controla estoque por cor? (formato [{ nome, qtd }])
function temQuantidadePorCor(cores) {
    return cores.some(c => c && typeof c === 'object' && c.qtd !== undefined && c.qtd !== null);
}

// Junta as linhas por produto: { idProduto -> { total, porCor: Map(cor -> { nome, qtd }) } }
export function agruparItens(itens) {
    const mapa = new Map();

    for (const item of (Array.isArray(itens) ? itens : [])) {
        const id = parseInt(item && item.idProduto, 10);
        const qtd = parseInt(item && item.quantidade, 10);
        if (!(id > 0) || !(qtd > 0)) continue;

        if (!mapa.has(id)) mapa.set(id, { total: 0, porCor: new Map() });
        const grupo = mapa.get(id);
        grupo.total += qtd;

        const corBruta = typeof item.cor === 'object' && item.cor !== null ? (item.cor.nome || item.cor.cor) : item.cor;
        const chave = normalizarCor(corBruta);
        if (chave && chave !== 'padrao') {
            const atual = grupo.porCor.get(chave) || { nome: String(corBruta).trim(), qtd: 0 };
            atual.qtd += qtd;
            grupo.porCor.set(chave, atual);
        }
    }
    return mapa;
}

// Aplica a mudança nas cores (sinal -1 = baixar, +1 = devolver)
function aplicarNasCores(cores, porCor, sinal, nomeProduto) {
    if (!temQuantidadePorCor(cores) || porCor.size === 0) {
        return { alterou: false, cores };
    }

    const novas = cores.map(c => (c && typeof c === 'object')
        ? { ...c, qtd: Math.max(0, parseInt(c.qtd, 10) || 0) }
        : { nome: String(c), qtd: 0 });

    for (const [chave, pedido] of porCor) {
        const idx = novas.findIndex(c => normalizarCor(c.nome || c.cor) === chave);
        if (idx === -1) continue; // cor não cadastrada: mexe só no total

        if (sinal < 0 && novas[idx].qtd < pedido.qtd) {
            return {
                erro: novas[idx].qtd > 0
                    ? `A cor "${novas[idx].nome}" de "${nomeProduto}" tem só ${novas[idx].qtd} un. disponível(is).`
                    : `A cor "${novas[idx].nome}" de "${nomeProduto}" está esgotada.`
            };
        }
        novas[idx].qtd = Math.max(0, novas[idx].qtd + sinal * pedido.qtd);
    }

    return { alterou: true, cores: novas };
}

// Movimenta UM produto com trava otimista (tenta de novo se outra venda mexeu ao mesmo tempo)
async function movimentarProduto(sql, idProduto, grupo, sinal) {
    for (let tentativa = 0; tentativa < MAX_TENTATIVAS; tentativa++) {
        const [prod] = await sql`
            SELECT id, nome, COALESCE(estoque, 0) AS estoque,
                   cores, COALESCE(cores::text, '') AS cores_txt
            FROM produtos
            WHERE id = ${idProduto}
            LIMIT 1;
        `;

        if (!prod) {
            return sinal < 0
                ? { ok: false, status: 404, erro: `Produto #${idProduto} não encontrado no catálogo.` }
                : { ok: true }; // devolução de peça apagada: nada a fazer
        }

        const estoqueAtual = parseInt(prod.estoque, 10) || 0;
        if (sinal < 0 && estoqueAtual < grupo.total) {
            return {
                ok: false,
                status: 409,
                erro: estoqueAtual > 0
                    ? `Estoque insuficiente para "${prod.nome}". Disponível: ${estoqueAtual} un.`
                    : `A peça "${prod.nome}" está esgotada.`
            };
        }

        const resultadoCores = aplicarNasCores(lerCores(prod.cores), grupo.porCor, sinal, prod.nome);
        if (resultadoCores.erro) return { ok: false, status: 409, erro: resultadoCores.erro };

        const delta = sinal * grupo.total;
        let atualizado;

        if (resultadoCores.alterou) {
            atualizado = await sql`
                UPDATE produtos
                SET estoque = GREATEST(0, COALESCE(estoque, 0) + ${delta}),
                    cores = ${JSON.stringify(resultadoCores.cores)}
                WHERE id = ${idProduto}
                  AND COALESCE(estoque, 0) + ${delta} >= ${sinal < 0 ? 0 : -1000000}
                  AND COALESCE(cores::text, '') = ${prod.cores_txt}
                RETURNING id;
            `;
        } else {
            atualizado = await sql`
                UPDATE produtos
                SET estoque = GREATEST(0, COALESCE(estoque, 0) + ${delta})
                WHERE id = ${idProduto}
                  AND COALESCE(estoque, 0) + ${delta} >= ${sinal < 0 ? 0 : -1000000}
                RETURNING id;
            `;
        }

        if (atualizado.length > 0) return { ok: true, nome: prod.nome };
        // Outra venda mexeu nesta peça no mesmo instante: lê de novo e tenta outra vez
    }

    return { ok: false, status: 409, erro: 'Muitas vendas ao mesmo tempo nesta peça. Tente novamente.' };
}

// BAIXA o estoque de vários produtos. Se um falhar, devolve os que já tinham baixado.
export async function baixarEstoque(sql, itens) {
    const grupos = agruparItens(itens);
    const baixados = [];

    for (const [idProduto, grupo] of grupos) {
        const r = await movimentarProduto(sql, idProduto, grupo, -1);
        if (!r.ok) {
            for (const [idFeito, grupoFeito] of baixados) {
                try {
                    await movimentarProduto(sql, idFeito, grupoFeito, +1);
                } catch (e) {
                    console.error(`[estoque] Falha ao desfazer baixa do produto #${idFeito}:`, e.message);
                }
            }
            return { ok: false, status: r.status || 409, erro: r.erro };
        }
        baixados.push([idProduto, grupo]);
    }

    return { ok: true };
}

// DEVOLVE o estoque (cancelamento, exclusão ou falha ao registrar o pedido)
export async function devolverEstoque(sql, itens) {
    const grupos = agruparItens(itens);
    const falhas = [];

    for (const [idProduto, grupo] of grupos) {
        try {
            const r = await movimentarProduto(sql, idProduto, grupo, +1);
            if (!r.ok) falhas.push(idProduto);
        } catch (e) {
            console.error(`[estoque] Falha ao devolver produto #${idProduto}:`, e.message);
            falhas.push(idProduto);
        }
    }

    return { ok: falhas.length === 0, falhas };
}

// Lê os itens gravados num pedido (formato novo { itens: [...] } ou antigo [...])
export function itensDoPedido(pedido) {
    try {
        const raw = typeof pedido.itens === 'string' ? JSON.parse(pedido.itens) : (pedido.itens || {});
        if (Array.isArray(raw)) return { itens: raw, extra: {} };
        return { itens: Array.isArray(raw.itens) ? raw.itens : [], extra: raw };
    } catch {
        return { itens: [], extra: {} };
    }
}