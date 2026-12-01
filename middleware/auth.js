import jwt from 'jsonwebtoken'
import prisma from '../lib/prisma.js'

const SECRET = process.env.JWT_SECRET

if (!SECRET) {
    console.warn('[aviso] JWT_SECRET não definido no .env — login não funcionará.')
}

// "Manter conectado": 30 dias (admin, 7). Sem marcar: 12 horas (e o site esquece ao fechar o navegador).
export function gerarToken(usuario, { lembrar = false } = {}) {
    const validade = lembrar ? (usuario.role === 'ADMIN' ? '7d' : '30d') : '12h'
    return jwt.sign({ sub: usuario.id, role: usuario.role }, SECRET, { expiresIn: validade })
}

function lerToken(req) {
    const header = req.headers.authorization || ''
    const [tipo, token] = header.split(' ')
    if (tipo !== 'Bearer' || !token) return null
    try {
        return jwt.verify(token, SECRET)
    } catch {
        return null
    }
}

// Preenche req.usuario se houver token válido, mas não bloqueia.
export function autenticacaoOpcional(req, res, next) {
    const payload = lerToken(req)
    if (payload) req.usuario = { id: payload.sub, role: payload.role }
    next()
}

export function exigirLogin(req, res, next) {
    const payload = lerToken(req)
    if (!payload) return res.status(401).json({ error: 'Faça login para continuar.' })
    req.usuario = { id: payload.sub, role: payload.role }
    next()
}

// Confere o papel no banco (e não só no token), para que um admin removido
// perca o acesso na hora, mesmo com um token ainda válido.
export function exigirAdmin(req, res, next) {
    exigirLogin(req, res, async () => {
        try {
            const usuario = await prisma.usuario.findUnique({ where: { id: req.usuario.id } })
            if (!usuario || usuario.role !== 'ADMIN') {
                return res.status(403).json({ error: 'Acesso restrito à administração.' })
            }
            req.usuario.role = 'ADMIN'
            req.usuario.nome = usuario.name
            next()
        } catch (error) {
            next(error)
        }
    })
}
