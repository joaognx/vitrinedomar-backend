import express from 'express'
import bcrypt from 'bcryptjs'
import rateLimit from 'express-rate-limit'
import prisma from '../lib/prisma.js'
import { gerarToken, exigirLogin } from '../middleware/auth.js'

const router = express.Router()

// Evita tentativas de senha em massa.
const limitador = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' },
})

function usuarioPublico(u) {
    return { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role }
}

const emailValido = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)

router.post('/cadastro', limitador, async (req, res) => {
    const name = String(req.body.name ?? '').trim()
    const email = String(req.body.email ?? '').trim().toLowerCase()
    const phone = String(req.body.phone ?? '').trim() || null
    const password = String(req.body.password ?? '')

    if (!name) return res.status(400).json({ error: 'Informe seu nome.' })
    if (!emailValido(email)) return res.status(400).json({ error: 'E-mail inválido.' })
    if (password.length < 6) return res.status(400).json({ error: 'A senha deve ter pelo menos 6 caracteres.' })

    const existente = await prisma.usuario.findUnique({ where: { email } })
    if (existente) return res.status(409).json({ error: 'Já existe uma conta com esse e-mail.' })

    const usuario = await prisma.usuario.create({
        data: { name, email, phone, passwordHash: await bcrypt.hash(password, 10) },
    })
    res.status(201).json({ token: gerarToken(usuario), usuario: usuarioPublico(usuario) })
})

router.post('/login', limitador, async (req, res) => {
    const email = String(req.body.email ?? '').trim().toLowerCase()
    const password = String(req.body.password ?? '')
    const usuario = await prisma.usuario.findUnique({ where: { email } })

    if (!usuario || !(await bcrypt.compare(password, usuario.passwordHash))) {
        return res.status(401).json({ error: 'E-mail ou senha incorretos.' })
    }
    res.json({ token: gerarToken(usuario), usuario: usuarioPublico(usuario) })
})

router.get('/eu', exigirLogin, async (req, res) => {
    const usuario = await prisma.usuario.findUnique({ where: { id: req.usuario.id } })
    if (!usuario) return res.status(401).json({ error: 'Sessão expirada.' })
    res.json(usuarioPublico(usuario))
})

router.put('/eu', exigirLogin, async (req, res) => {
    const data = {}
    if (req.body.name !== undefined) {
        const name = String(req.body.name).trim()
        if (!name) return res.status(400).json({ error: 'Informe seu nome.' })
        data.name = name
    }
    if (req.body.phone !== undefined) data.phone = String(req.body.phone).trim() || null
    if (req.body.password) {
        if (String(req.body.password).length < 6) {
            return res.status(400).json({ error: 'A senha deve ter pelo menos 6 caracteres.' })
        }
        const atual = await prisma.usuario.findUnique({ where: { id: req.usuario.id } })
        if (!(await bcrypt.compare(String(req.body.senhaAtual ?? ''), atual.passwordHash))) {
            return res.status(400).json({ error: 'Senha atual incorreta.' })
        }
        data.passwordHash = await bcrypt.hash(String(req.body.password), 10)
    }
    const usuario = await prisma.usuario.update({ where: { id: req.usuario.id }, data })
    res.json(usuarioPublico(usuario))
})

export default router
