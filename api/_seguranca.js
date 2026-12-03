// api/_seguranca.js - Funções de segurança compartilhadas
// (o "_" no início do nome impede a Vercel de expor este arquivo como rota)
import crypto from 'crypto';

// Verifica o token JWT (assinatura, algoritmo e validade)
export function verificarTokenJwt(authHeader) {
    if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
        return { payload: null, motivo: 'ausente' };
    }

    const token = authHeader.slice(7).trim();
    const partes = token.split('.');
    if (partes.length !== 3) return { payload: null, motivo: 'malformado' };

    const secret = process.env.JWT_SECRET;
    if (!secret) return { payload: null, motivo: 'sem_secret' };

    const [header, corpo, assinatura] = partes;

    try {
        const cabecalho = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
        if (!cabecalho || cabecalho.alg !== 'HS256') {
            return { payload: null, motivo: 'algoritmo_invalido' };
        }
    } catch {
        return { payload: null, motivo: 'malformado' };
    }

    const esperada = crypto.createHmac('sha256', secret).update(`${header}.${corpo}`).digest();
    const recebida = Buffer.from(String(assinatura), 'base64url');

    // Comparação em tempo constante (evita ataque de tempo)
    if (recebida.length !== esperada.length || !crypto.timingSafeEqual(recebida, esperada)) {
        return { payload: null, motivo: 'assinatura_invalida' };
    }

    try {
        const payload = JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8'));
        const agora = Math.floor(Date.now() / 1000);
        if (!payload || !payload.exp || payload.exp < agora) {
            return { payload: null, motivo: 'expirado' };
        }
        return { payload, motivo: null };
    } catch {
        return { payload: null, motivo: 'payload_invalido' };
    }
}

// IP real do visitante (a Vercel preenche estes cabeçalhos)
export function obterIp(req) {
    const ipReal = req.headers['x-real-ip'];
    const encaminhado = String(req.headers['x-forwarded-for'] || '').split(',')[0];
    return String(ipReal || encaminhado || req.socket?.remoteAddress || 'desconhecido')
        .trim()
        .slice(0, 64);
}

export function emailValido(email) {
    const e = String(email || '').trim();
    return e.length <= 150 && /^[^\s@]{1,64}@[^\s@]{1,180}\.[^\s@]{2,}$/.test(e);
}

export function cpfValido(cpf) {
    const c = String(cpf || '').replace(/\D/g, '');
    if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;

    let soma = 0;
    for (let i = 0; i < 9; i++) soma += Number(c[i]) * (10 - i);
    let digito = (soma * 10) % 11;
    if (digito === 10) digito = 0;
    if (digito !== Number(c[9])) return false;

    soma = 0;
    for (let i = 0; i < 10; i++) soma += Number(c[i]) * (11 - i);
    digito = (soma * 10) % 11;
    if (digito === 10) digito = 0;
    return digito === Number(c[10]);
}

// Remove < e > (bloqueia HTML/script) e limita o tamanho
export function limparTexto(valor, max) {
    return String(valor ?? '').replace(/[<>]/g, '').trim().slice(0, max);
}