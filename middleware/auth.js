import jwt from 'jsonwebtoken'
import prisma from '../lib/prisma.js'
import { registrar } from '../lib/log.js'

const SECRET = process.env.JWT_SECRET

if (!SECRET) {
    console.warn('[aviso] JWT_SECRET não definido no .env — login não funcionará.')
}

// "Manter conectado": 30 dias (admin, 7). Sem marcar: 12 horas (e o site esquece ao fechar o navegador).
// "v" é a versão da sessão: muda quando a senha ou o papel mudam, derrubando os logins antigos.
export function gerarToken(usuario, { lembrar = false } = {}) {
    const validade = lembrar ? (usuario.role === 'ADMIN' ? '7d' : '30d') : '12h'
    return jwt.sign({ sub: usuario.id, role: usuario.role, v: usuario.sessaoVersao ?? 0 }, SECRET, {
        expiresIn: validade,
        algorithm: 'HS256',
    })
}

function lerToken(req) {
    const header = req.headers.authorization || ''
    const [tipo, token] = header.split(' ')
    if (tipo !== 'Bearer' || !token) return null
    try {
        return jwt.verify(token, SECRET, { algorithms: ['HS256'] })
    } catch {
        return null
    }
}

// Confere o token e o usuário no banco (papel atual e versão da sessão)
async function usuarioDoToken(req) {
    const payload = lerToken(req)
    if (!payload?.sub) return null
    const usuario = await prisma.usuario.findUnique({ where: { id: payload.sub } }).catch(() => null)
    if (!usuario) return null
    if ((usuario.sessaoVersao ?? 0) !== (payload.v ?? 0)) return null
    return { id: usuario.id, role: usuario.role, nome: usuario.name }
}

// Preenche req.usuario se houver login válido, mas não bloqueia.
export async function autenticacaoOpcional(req, res, next) {
    const usuario = await usuarioDoToken(req)
    if (usuario) req.usuario = usuario
    next()
}

export async function exigirLogin(req, res, next) {
    const usuario = await usuarioDoToken(req)
    if (!usuario) return res.status(401).json({ error: 'Faça login para continuar.' })
    req.usuario = usuario
    next()
}

// O papel vem do banco (e não do token): um admin removido perde o acesso na hora.
export async function exigirAdmin(req, res, next) {
    const usuario = await usuarioDoToken(req)
    if (!usuario) return res.status(401).json({ error: 'Faça login para continuar.' })
    req.usuario = usuario
    if (usuario.role !== 'ADMIN') {
        registrar('acesso_negado_admin', { rota: `${req.method} ${req.baseUrl}${req.path}` }, req)
        return res.status(403).json({ error: 'Acesso restrito à administração.' })
    }
    next()
}
