// api/db.js - Proxy SQL protegido: LISTA DE PERMISSÕES + JWT + permissão por módulo
import { neon } from '@neondatabase/serverless';
import { verificarTokenJwt } from './_seguranca.js';

const TAMANHO_MAX_SQL = 8000;
const MAX_PARAMS = 200;

// Tabelas que visitantes e clientes podem apenas LER
const TABELAS_LEITURA_PUBLICA = new Set([
    'PRODUTOS', 'BANNERS', 'CONFIGURACOES', 'AVALIACOES', 'CUPONS', 'PEDIDOS'
]);

// Módulo do painel necessário para ALTERAR cada tabela
const MODULO_POR_TABELA = {
    PRODUTOS: 'produtos',
    BANNERS: 'banners',
    CONFIGURACOES: 'configuracoes',
    CUPONS: 'configuracoes',
    PEDIDOS: 'pedidos'
};

// Funções SQL permitidas em consultas públicas
const FUNCOES_PUBLICAS = new Set([
    'LOWER', 'UPPER', 'TRIM', 'COALESCE', 'NULLIF', 'COUNT', 'SUM', 'MIN', 'MAX',
    'AVG', 'ROUND', 'CAST', 'NOW', 'IN', 'ANY', 'AND', 'OR', 'NOT', 'WHERE', 'ON'
]);

// Proibido para TODOS (inclusive o dono)
const PROIBIDO_SEMPRE = [
    /\b(DROP|TRUNCATE|GRANT|REVOKE|COPY|EXECUTE|CALL|LISTEN|NOTIFY|VACUUM|REINDEX|CLUSTER|IMPORT)\b/,
    /\bSECURITY\s+DEFINER\b/,
    /^DO\b/,
    /\bU&/,
    /\$[A-Z_]*\$/,
    /\b(PG_READ_FILE|PG_READ_BINARY_FILE|PG_LS_DIR|PG_STAT_FILE|LO_IMPORT|LO_EXPORT|LO_FROM_BYTEA|DBLINK\w*|QUERY_TO_XML\w*|TABLE_TO_XML\w*|CURSOR_TO_XML|SET_CONFIG|PG_SLEEP\w*|PG_TERMINATE_BACKEND|PG_CANCEL_BACKEND|PG_RELOAD_CONF)\b/,
    /\b(ALTER|CREATE)\s+(ROLE|USER|GROUP|SYSTEM|DATABASE|SCHEMA|FUNCTION|PROCEDURE|EXTENSION|TRIGGER|RULE|SERVER|EVENT|POLICY|PUBLICATION|SUBSCRIPTION|LANGUAGE|OR\s+REPLACE)\b/,
    /\bSET\s+(ROLE|SESSION)\b/
];

// ---------- Análise da consulta ----------
function analisarSql(sqlOriginal) {
    if (/\bE'/i.test(sqlOriginal)) return { erro: 'texto_escapado' };

    const semTextos = sqlOriginal.replace(/'(?:[^']|'')*'/g, "''");
    if (/'(?!')/.test(semTextos.replace(/''/g, ''))) return { erro: 'aspas_desbalanceadas' };

    const upper = semTextos.toUpperCase().replace(/\s+/g, ' ').trim();

    if (upper.includes(';')) return { erro: 'multiplas_instrucoes' };
    if (/--|\/\*/.test(upper)) return { erro: 'comentario_nao_permitido' };
    for (const regra of PROIBIDO_SEMPRE) {
        if (regra.test(upper)) return { erro: 'operacao_proibida' };
    }

    return {
        upper,
        comando: (upper.match(/^(\w+)/) || [, ''])[1],
        tocaUsuarios: /\bUSUARIOS\b/.test(upper),
        modificaDados: /\b(INSERT|UPDATE|DELETE|MERGE)\b/.test(upper)
    };
}

// ---------- Perfil real do usuário (conferido no banco) ----------
async function perfilAtual(sql, payload) {
    const roleToken = String(payload?.role || '').trim().toLowerCase();
    if (roleToken !== 'admin' && roleToken !== 'owner') {
        return { role: roleToken, permissoes: {} };
    }

    const id = parseInt(payload.id, 10);
    if (!id) return { role: 'cliente', permissoes: {} };

    const [u] = await sql`SELECT role, permissoes FROM usuarios WHERE id = ${id} LIMIT 1;`;
    if (!u) return { role: 'cliente', permissoes: {} };

    let permissoes = u.permissoes;
    if (typeof permissoes === 'string') {
        try { permissoes = JSON.parse(permissoes); } catch { permissoes = {}; }
    }
    if (!permissoes || typeof permissoes !== 'object' || Array.isArray(permissoes)) permissoes = {};

    return { role: String(u.role || 'cliente').trim().toLowerCase(), permissoes };
}

function temModulo(perfil, modulo) {
    if (perfil.role === 'owner') return true;
    const p = perfil.permissoes || {};
    // Admin antigo sem nenhuma permissão definida = acesso total (mesma regra do painel)
    if (Object.keys(p).length === 0) return true;
    if (modulo === 'configuracoes') return p.configuracoes === true || p.config === true;
    return p[modulo] === true;
}

// ---------- Regras para ADMIN / DONO ----------
function regrasGestor(a, perfil) {
    if (perfil.role === 'owner') return null;

    if (a.tocaUsuarios) return 'apenas_dono_acessa_usuarios';
    if (a.comando === 'WITH' && a.modificaDados) return 'cte_com_escrita_nao_permitida';
    if (a.comando === 'SELECT' && /\bINTO\b/.test(a.upper)) return 'select_into_nao_permitido';

    const ehLeitura = a.comando === 'SELECT';

    for (const [tabela, modulo] of Object.entries(MODULO_POR_TABELA)) {
        if (!new RegExp(`\\b${tabela}\\b`).test(a.upper)) continue;

        if (ehLeitura) {
            if (tabela === 'PEDIDOS' && !temModulo(perfil, 'pedidos') && !temModulo(perfil, 'dashboard')) {
                return 'sem_permissao_modulo';
            }
        } else if (!temModulo(perfil, modulo)) {
            return 'sem_permissao_modulo';
        }
    }
    return null;
}

// ---------- Regras para VISITANTE / CLIENTE ----------
function regrasPublicas(a, payload, valores) {
    const u = a.upper;

    if (a.comando !== 'SELECT') return 'somente_leitura';
    if ((u.match(/\bSELECT\b/g) || []).length !== 1) return 'subconsulta_nao_permitida';
    if (/\b(WITH|UNION|INTERSECT|EXCEPT|INTO|JOIN|LATERAL)\b/.test(u)) return 'estrutura_nao_permitida';
    if (/\bFOR (UPDATE|SHARE|NO KEY|KEY)\b/.test(u)) return 'bloqueio_nao_permitido';
    if (u.includes('"')) return 'identificador_entre_aspas';
    if (a.tocaUsuarios || a.modificaDados) return 'tabela_restrita';

    for (const m of u.matchAll(/\b([A-Z_][A-Z0-9_]*)\s*\(/g)) {
        if (!FUNCOES_PUBLICAS.has(m[1])) return `funcao_nao_permitida_${m[1]}`;
    }

    const mFrom = u.match(/\bFROM\s+(.+?)(?=\s\bWHERE\b|\s\bORDER\b|\s\bGROUP\b|\s\bLIMIT\b|\s\bOFFSET\b|\s\bHAVING\b|$)/);
    if (!mFrom) return 'sem_tabela';
    const mTabela = mFrom[1].trim().match(/^(?:PUBLIC\.)?([A-Z_][A-Z0-9_]*)(?:\s+(?:AS\s+)?[A-Z_][A-Z0-9_]*)?$/);
    if (!mTabela) return 'tabela_invalida';
    const tabela = mTabela[1];
    if (!TABELAS_LEITURA_PUBLICA.has(tabela)) return 'tabela_nao_publica';

    if (tabela === 'PEDIDOS') {
        const emailToken = String(payload?.email || '').toLowerCase().trim();
        if (!emailToken) return 'login_obrigatorio';
        const formatoSeguro = /\bWHERE (?:LOWER\()?(?:TRIM\()?CLIENTE_EMAIL\)*\s*=\s*\$1(?: ORDER BY [A-Z0-9_ ,.]+)?(?: LIMIT \d+)?$/;
        if (!formatoSeguro.test(u)) return 'filtro_de_pedidos_invalido';
        if (valores.length !== 1 || String(valores[0]).toLowerCase().trim() !== emailToken) {
            return 'pedidos_de_outro_cliente';
        }
    }

    if (tabela === 'CUPONS') {
        const formatoCupom = /\bWHERE (?:ATIVO\s*=\s*TRUE AND )?(?:UPPER\(|LOWER\()?(?:TRIM\()?CODIGO\)*\s*=\s*\$1(?: AND ATIVO\s*=\s*TRUE)?(?: LIMIT \d+)?$/;
        if (!formatoCupom.test(u) || valores.length !== 1) return 'consulta_de_cupom_invalida';
    }

    return null;
}

function removerCamposSensiveis(linha) {
    if (!linha || typeof linha !== 'object') return linha;
    const { senha_hash, senha_salt, ...resto } = linha;
    return resto;
}

function bloquear(res, motivo, query, ehEscritaSemLogin) {
    console.warn('[api/db] Consulta bloqueada:', motivo, '|', String(query).slice(0, 300));

    let mensagem = 'Operação não autorizada.';
    if (ehEscritaSemLogin) mensagem = 'Sessão administrativa expirada ou inválida. Faça login novamente.';
    if (motivo === 'sem_permissao_modulo') mensagem = 'Você não tem permissão para esta área do painel.';
    if (motivo === 'apenas_dono_acessa_usuarios') mensagem = 'Apenas o proprietário pode acessar os dados de usuários.';

    return res.status(403).json({ error: mensagem, detalhe: motivo });
}

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Método não permitido' });
    }

    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
        return res.status(500).json({ error: 'Banco de dados não configurado no servidor.' });
    }

    const { query, params } = req.body || {};
    if (!query || typeof query !== 'string' || query.length > TAMANHO_MAX_SQL) {
        return res.status(400).json({ error: 'Consulta SQL inválida.' });
    }

    const valores = Array.isArray(params) ? params : [];
    if (valores.length > MAX_PARAMS) {
        return res.status(400).json({ error: 'Parâmetros demais na consulta.' });
    }

    const sqlFinal = query.trim().replace(/;\s*$/, '');
    const analise = analisarSql(sqlFinal);
    if (analise.erro) return bloquear(res, analise.erro, query, false);

    const sql = neon(databaseUrl);
    let ehGestor = false;

    try {
        const { payload } = verificarTokenJwt(req.headers.authorization);
        const perfil = payload ? await perfilAtual(sql, payload) : { role: '', permissoes: {} };
        ehGestor = perfil.role === 'owner' || perfil.role === 'admin';

        let motivoBloqueio = ehGestor
            ? regrasGestor(analise, perfil)
            : regrasPublicas(analise, payload, valores);

        // Admin sem o módulo ainda pode fazer leituras públicas (ex.: "Minhas Compras")
        if (ehGestor && motivoBloqueio === 'sem_permissao_modulo' && analise.comando === 'SELECT') {
            motivoBloqueio = regrasPublicas(analise, payload, valores) ? 'sem_permissao_modulo' : null;
        }

        if (motivoBloqueio) {
            const ehEscrita = analise.comando !== 'SELECT';
            return bloquear(res, motivoBloqueio, query, ehEscrita && !ehGestor);
        }

        const resultado = typeof sql.query === 'function'
            ? await sql.query(sqlFinal, valores)
            : await sql(sqlFinal, valores);

        const linhas = Array.isArray(resultado) ? resultado : (resultado?.rows || []);
        return res.status(200).json({ rows: linhas.map(removerCamposSensiveis) });
    } catch (erro) {
        console.error('[api/db] Erro na execução SQL:', erro);
        return res.status(500).json({
            error: 'Erro interno ao processar operação no banco.',
            ...(ehGestor ? { detalhe: erro.message || String(erro) } : {})
        });
    }
}