import express from 'express'
import prisma from '../lib/prisma.js'
import { exigirAdmin } from '../middleware/auth.js'
import { lerConfig, CAMPOS_CONFIG } from '../lib/config.js'
import { mercadoPagoAtivo } from '../lib/mercadopago.js'
import { emailAtivo } from '../lib/email.js'

const router = express.Router()

// Público: dados que aparecem no site (rodapé, contato, páginas legais)
router.get('/', async (req, res) => {
    const config = await lerConfig()
    delete config.emailNotificacoes
    res.json({ ...config, recursos: { mercadoPago: mercadoPagoAtivo(), verificacaoEmail: emailAtivo() } })
})

router.get('/admin', exigirAdmin, async (req, res) => {
    res.json(await lerConfig())
})

router.put('/', exigirAdmin, async (req, res) => {
    const data = {}
    for (const campo of CAMPOS_CONFIG) {
        if (req.body[campo] === undefined) continue
        data[campo] = String(req.body[campo] ?? '').trim().slice(0, 300)
    }
    if (data.whatsapp !== undefined) {
        let d = data.whatsapp.replace(/\D/g, '')
        if (d && d.length <= 11) d = '55' + d
        if (d && (d.length < 12 || d.length > 13)) return res.status(400).json({ error: 'WhatsApp inválido. Use DDD + número.' })
        data.whatsapp = d
    }
    if (data.instagram !== undefined) data.instagram = data.instagram.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/$/, '')
    for (const campo of ['email', 'emailNotificacoes']) {
        if (data[campo] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data[campo])) return res.status(400).json({ error: 'E-mail inválido.' })
    }
    if (data.uf !== undefined) data.uf = data.uf.toUpperCase().slice(0, 2)

    await prisma.configLoja.upsert({ where: { chave: 'loja' }, update: data, create: { chave: 'loja', ...data } })
    res.json(await lerConfig())
})

export default router
