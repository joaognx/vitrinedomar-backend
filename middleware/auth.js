import jwt from 'jsonwebtoken'

const SECRET = process.env.JWT_SECRET

if (!SECRET) {
    console.warn('[aviso] JWT_SECRET não definido no .env — login não funcionará.')
}

export function gerarToken(usuario) {
    return jwt.sign({ sub: usuario.id, role: usuario.role }, SECRET, { expiresIn: '7d' })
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

export function exigirAdmin(req, res, next) {
    exigirLogin(req, res, () => {
        if (req.usuario.role !== 'ADMIN') {
            return res.status(403).json({ error: 'Acesso restrito à administração.' })
        }
        next()
    })
}
