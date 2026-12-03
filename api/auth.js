// api/auth.js - Autenticação Segura (PBKDF2 forte + JWT + limite de tentativas)
import { neon } from '@neondatabase/serverless';
import crypto from 'crypto';
import { promisify } from 'util';
import { obterIp, emailValido, cpfValido, limparTexto } from './_seguranca.js';

const pbkdf2 = promisify(crypto.pbkdf2);

// Senhas novas usam 210.000 iterações; as antigas (10.000) são reforçadas no próximo login
const ITERACOES_ATUAIS = 210000;
const ITERACOES_LEGADO = 10000;
const PREFIXO_V2 = 'v2:';
const SALT_FICTICIO = PREFIXO_V2 + '0'.repeat(32);

// Limites contra robôs
const MAX_ERROS_POR_EMAIL = 8;     // em 15 minutos
const MAX_ERROS_POR_IP = 30;       // em 15 minutos
const MAX_CADASTROS_POR_IP = 10;   // em 1 hora

let estruturaPronta = false;

async function prepararEstrutura(sql) {
    if (estruturaPronta) return;
    await sql`
        CREATE TABLE IF NOT EXISTS tentativas_login (
            id SERIAL PRIMARY KEY,
            tipo TEXT NOT NULL,
            email TEXT,
            ip TEXT,
            criado_em TIMESTAMP DEFAULT NOW()
        );
    `;
    await sql`CREATE INDEX IF NOT EXISTS idx_tentativas_login_tempo ON tentativas_login (criado_em);`;
    // Garante espaço para o novo formato de salt ("v2:...")
    await sql`ALTER TABLE usuarios ALTER COLUMN senha_salt TYPE TEXT;`;
    estruturaPronta = true;
}

async function gerarHashSenha(senha, salt = null) {
    const saltFinal = salt || PREFIXO_V2 + crypto.randomBytes(16).toString('hex');
    const iteracoes = saltFinal.startsWith(PREFIXO_V2) ? ITERACOES_ATUAIS : ITERACOES_LEGADO;
    const buf = await pbkdf2(String(senha), saltFinal, iteracoes, 64, 'sha512');
    return { salt: saltFinal, hash: buf.toString('hex') };
}

async function verificarSenha(senhaDigitada, saltSalvo, hashSalvo) {
    if (!saltSalvo || !hashSalvo) {
        // Gasta o mesmo tempo mesmo sem usuário (não revela quais e-mails existem)
        await gerarHashSenha(senhaDigitada, SALT_FICTICIO);
        return false;
    }
    const { hash } = await gerarHashSenha(senhaDigitada, String(saltSalvo));
    const bufA = Buffer.from(hash, 'hex');
    const bufB = Buffer.from(String(hashSalvo), 'hex');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

function gerarToken(payload) {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
        throw new Error('Variável de ambiente JWT_SECRET não configurada no servidor.');
    }
    const agora = Math.floor(Date.now() / 1000);
    const dadosToken = { ...payload, iat: agora, exp: agora + (12 * 60 * 60) };
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const corpo = Buffer.from(JSON.stringify(dadosToken)).toString('base64url');
    const assinatura = crypto.createHmac('sha256', secret).update(`${header}.${corpo}`).digest('base64url');
    return `${header}.${corpo}.${assinatura}`;
}

async function registrarTentativa(sql, tipo, email, ip) {
    await sql`INSERT INTO tentativas_login (tipo, email, ip) VALUES (${tipo}, ${email}, ${ip});`;
    // Limpeza ocasional de registros antigos
    if (Math.random() < 0.05) {
        await sql`DELETE FROM tentativas_login WHERE criado_em < NOW() - INTERVAL '1 day';`;
    }
}

function formatarCpf(cpf) {
    const d = String(cpf).replace(/\D/g, '');
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9, 11)}`;
}

function dataNascimentoValida(valor) {
    if (!valor || !/^\d{4}-\d{2}-\d{2}$/.test(String(valor))) return null;
    const d = new Date(`${valor}T00:00:00Z`);
    if (isNaN(d.getTime())) return null;
    const ano = d.getUTCFullYear();
    if (ano < 1900 || d > new Date()) return null;
    return String(valor);
}

function limparEndereco(end) {
    const e = (end && typeof end === 'object') ? end : {};
    return {
        cep: limparTexto(e.cep, 9),
        rua: limparTexto(e.rua, 120),
        numero: limparTexto(e.numero, 10),
        bairro: limparTexto(e.bairro, 80),
        cidade: limparTexto(e.cidade, 80),
        enderecoFormatado: limparTexto(e.enderecoFormatado, 300)
    };
}

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido' });

    if (!process.env.DATABASE_URL || !process.env.JWT_SECRET) {
        const faltando = [
            !process.env.DATABASE_URL ? 'DATABASE_URL' : null,
            !process.env.JWT_SECRET ? 'JWT_SECRET' : null
        ].filter(Boolean).join(', ');
        return res.status(500).json({ erro: `Configuração de segurança incompleta no servidor (${faltando}).` });
    }

    const sql = neon(process.env.DATABASE_URL);
    const { acao, email, senha, nome, telefone, cpf, endereco, dataNascimento } = req.body || {};
    const ip = obterIp(req);

    try {
        await prepararEstrutura(sql);

        // ================= CADASTRO =================
        if (acao === 'cadastro') {
            const nomeLimpo = limparTexto(nome, 100);
            const emailNorm = String(email || '').toLowerCase().trim();
            const senhaTxt = typeof senha === 'string' ? senha : '';
            const telDigitos = String(telefone || '').replace(/\D/g, '');

            if (nomeLimpo.length < 3) {
                return res.status(400).json({ erro: 'Informe seu nome completo.' });
            }
            if (!emailValido(emailNorm)) {
                return res.status(400).json({ erro: 'Informe um e-mail válido.' });
            }
            if (senhaTxt.length < 6 || senhaTxt.length > 128) {
                return res.status(400).json({ erro: 'A senha deve ter entre 6 e 128 caracteres.' });
            }
            if (!cpfValido(cpf)) {
                return res.status(400).json({ erro: 'CPF inválido. Confira os números digitados.' });
            }
            if (telDigitos.length < 10 || telDigitos.length > 11) {
                return res.status(400).json({ erro: 'Informe o WhatsApp com DDD.' });
            }

            const [limite] = await sql`
                SELECT COUNT(*)::int AS total FROM tentativas_login
                WHERE tipo = 'cadastro' AND ip = ${ip}
                  AND criado_em > NOW() - INTERVAL '1 hour';
            `;
            if ((limite?.total || 0) >= MAX_CADASTROS_POR_IP) {
                return res.status(429).json({ erro: 'Muitos cadastros a partir desta conexão. Tente novamente mais tarde.' });
            }

            const existentes = await sql`SELECT id FROM usuarios WHERE LOWER(email) = ${emailNorm} LIMIT 1;`;
            if (existentes.length > 0) {
                return res.status(400).json({ erro: 'Este e-mail já está cadastrado.' });
            }

            const { salt, hash } = await gerarHashSenha(senhaTxt);
            let novoUsuario;
            try {
                [novoUsuario] = await sql`
                    INSERT INTO usuarios (nome, email, senha_hash, senha_salt, telefone, cpf, endereco, data_nascimento, role)
                    VALUES (
                        ${nomeLimpo},
                        ${emailNorm},
                        ${hash},
                        ${salt},
                        ${limparTexto(telefone, 20)},
                        ${formatarCpf(cpf)},
                        ${JSON.stringify(limparEndereco(endereco))}::jsonb,
                        ${dataNascimentoValida(dataNascimento)},
                        'cliente'
                    )
                    RETURNING id, nome, email, telefone, role;
                `;
            } catch (erroInsert) {
                if (erroInsert && erroInsert.code === '23505') {
                    return res.status(400).json({ erro: 'Este e-mail já está cadastrado.' });
                }
                throw erroInsert;
            }

            await registrarTentativa(sql, 'cadastro', emailNorm, ip);

            const token = gerarToken({ id: novoUsuario.id, email: novoUsuario.email, role: novoUsuario.role });
            return res.status(201).json({ sucesso: true, token, usuario: novoUsuario });
        }

        // ================= LOGIN =================
        if (acao === 'login') {
            const emailNorm = String(email || '').toLowerCase().trim();
            const senhaTxt = typeof senha === 'string' ? senha : '';

            if (!emailValido(emailNorm) || !senhaTxt || senhaTxt.length > 128) {
                return res.status(400).json({ erro: 'Informe e-mail e senha válidos.' });
            }

            const [contagem] = await sql`
                SELECT
                    COUNT(*) FILTER (WHERE email = ${emailNorm})::int AS por_email,
                    COUNT(*) FILTER (WHERE ip = ${ip})::int AS por_ip
                FROM tentativas_login
                WHERE tipo = 'login_falha'
                  AND criado_em > NOW() - INTERVAL '15 minutes';
            `;
            if ((contagem?.por_email || 0) >= MAX_ERROS_POR_EMAIL || (contagem?.por_ip || 0) >= MAX_ERROS_POR_IP) {
                return res.status(429).json({ erro: 'Muitas tentativas de login. Aguarde 15 minutos e tente novamente.' });
            }

            const usuarios = await sql`
                SELECT * FROM usuarios WHERE LOWER(email) = ${emailNorm} LIMIT 1;
            `;
            const u = usuarios[0] || null;

            const credencialValida = await verificarSenha(
                senhaTxt,
                u ? u.senha_salt : null,
                u ? u.senha_hash : null
            );

            if (!u || !credencialValida) {
                await registrarTentativa(sql, 'login_falha', emailNorm, ip);
                return res.status(401).json({ erro: 'E-mail ou senha incorretos.' });
            }

            // Login certo: zera os erros desse e-mail
            await sql`DELETE FROM tentativas_login WHERE tipo = 'login_falha' AND email = ${emailNorm};`;

            // Reforça automaticamente senhas no formato antigo
            if (!String(u.senha_salt || '').startsWith(PREFIXO_V2)) {
                try {
                    const novo = await gerarHashSenha(senhaTxt);
                    await sql`
                        UPDATE usuarios SET senha_hash = ${novo.hash}, senha_salt = ${novo.salt}
                        WHERE id = ${u.id};
                    `;
                } catch (erroUpgrade) {
                    console.warn('Não foi possível reforçar a senha agora:', erroUpgrade.message);
                }
            }

            const roleFinal = (u.role || 'cliente').toString().trim().toLowerCase();
            const token = gerarToken({ id: u.id, email: u.email, role: roleFinal });

            let permissoesObj = {};
            if (u.permissoes) {
                try {
                    permissoesObj = typeof u.permissoes === 'string' ? JSON.parse(u.permissoes) : u.permissoes;
                } catch {
                    permissoesObj = {};
                }
            }

            return res.status(200).json({
                sucesso: true,
                token,
                usuario: {
                    id: u.id,
                    nome: u.nome,
                    email: u.email,
                    telefone: u.telefone,
                    endereco: u.endereco,
                    role: roleFinal,
                    permissoes: permissoesObj
                }
            });
        }

        return res.status(400).json({ erro: 'Ação inválida.' });
    } catch (erro) {
        console.error('Erro na autenticação:', erro);
        return res.status(500).json({ erro: 'Erro interno ao processar autenticação.' });
    }
}