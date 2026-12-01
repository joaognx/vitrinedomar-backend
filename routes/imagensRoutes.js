import express from 'express'
import prisma from '../lib/prisma.js'
import { exigirAdmin } from '../middleware/auth.js'
import { idValido } from '../lib/util.js'

const router = express.Router()
const LIMITE = 3 * 1024 * 1024

// Identifica o formato pelos primeiros bytes (não confia no nome do arquivo).
function detectarTipo(buf) {
    if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
    if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
    if (buf.length > 12 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'image/webp'
    return null
}

// O painel reduz a foto antes de enviar (cerca de 1600px, WebP).
router.post('/', exigirAdmin, express.raw({ type: () => true, limit: LIMITE }), async (req, res) => {
    const dados = Buffer.isBuffer(req.body) ? req.body : null
    if (!dados || dados.length === 0) return res.status(400).json({ error: 'Nenhuma imagem recebida.' })
    const tipo = detectarTipo(dados)
    if (!tipo) return res.status(400).json({ error: 'Formato não suportado. Use JPG, PNG ou WebP.' })

    const imagem = await prisma.imagem.create({ data: { dados, tipo, tamanho: dados.length } })
    const base = (process.env.BACKEND_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '')
    res.status(201).json({ id: imagem.id, url: `${base}/imagens/${imagem.id}` })
})

router.get('/:id', async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).end()
    const imagem = await prisma.imagem.findUnique({ where: { id: req.params.id } })
    if (!imagem) return res.status(404).end()
    // A imagem nunca muda (cada envio gera um id novo), então pode ficar em cache por um ano.
    res.setHeader('Content-Type', imagem.tipo)
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
    res.send(Buffer.from(imagem.dados))
})

export default router
