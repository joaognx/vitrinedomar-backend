import express from 'express'
import prisma from '../lib/prisma.js'
import { exigirAdmin } from '../middleware/auth.js'
import { idValido } from '../lib/util.js'
import { ajustarUrl } from '../lib/imagens.js'

const ajustarSlide = (s) => (s ? { ...s, image: ajustarUrl(s.image), imageMobile: s.imageMobile ? ajustarUrl(s.imageMobile) : s.imageMobile } : s)

const router = express.Router()
const TIPOS = ['NENHUM', 'PRODUTO', 'CATEGORIA', 'EXTERNO']

function urlValida(valor) {
    try {
        const u = new URL(valor)
        return u.protocol === 'https:' || u.protocol === 'http:'
    } catch {
        return false
    }
}

async function lerDados(body) {
    const image = String(body.image ?? '').trim()
    const imageMobile = String(body.imageMobile ?? '').trim() || null
    const titulo = String(body.titulo ?? '').trim().slice(0, 120) || null
    const tipoLink = TIPOS.includes(body.tipoLink) ? body.tipoLink : 'NENHUM'
    let alvo = String(body.alvo ?? '').trim() || null
    const ativo = body.ativo === undefined ? true : Boolean(body.ativo)

    if (!urlValida(image)) return { erro: 'Informe o link da imagem (começando com https://).' }
    if (imageMobile && !urlValida(imageMobile)) return { erro: 'O link da imagem para celular é inválido.' }

    if (tipoLink === 'NENHUM') alvo = null
    if (tipoLink === 'PRODUTO') {
        if (!alvo || !(await prisma.produto.findUnique({ where: { slug: alvo } }))) return { erro: 'Escolha um produto.' }
    }
    if (tipoLink === 'CATEGORIA') {
        if (!alvo || !(await prisma.categoria.findUnique({ where: { slug: alvo } }))) return { erro: 'Escolha uma categoria.' }
    }
    // Só aceita http(s) para impedir links maliciosos (ex.: javascript:).
    if (tipoLink === 'EXTERNO' && !urlValida(alvo || '')) {
        return { erro: 'Informe um link válido, começando com https://.' }
    }
    return { dados: { image, imageMobile, titulo, tipoLink, alvo, ativo } }
}

// Público: só os slides ativos, na ordem.
router.get('/', async (req, res) => {
    const slides = await prisma.slide.findMany({ where: { ativo: true }, orderBy: { ordem: 'asc' } })
    res.json(slides.map(ajustarSlide))
})

router.get('/todos', exigirAdmin, async (req, res) => {
    res.json((await prisma.slide.findMany({ orderBy: { ordem: 'asc' } })).map(ajustarSlide))
})

router.post('/', exigirAdmin, async (req, res) => {
    const { dados, erro } = await lerDados(req.body)
    if (erro) return res.status(400).json({ error: erro })
    const ultimo = await prisma.slide.findMany({ orderBy: { ordem: 'desc' }, take: 1 })
    const ordem = ultimo.length ? ultimo[0].ordem + 1 : 0
    res.status(201).json(ajustarSlide(await prisma.slide.create({ data: { ...dados, ordem } })))
})

// Recebe os ids na nova ordem.
router.put('/ordem', exigirAdmin, async (req, res) => {
    const ids = Array.isArray(req.body.ids) ? req.body.ids.filter(idValido) : []
    await Promise.all(ids.map((id, ordem) => prisma.slide.update({ where: { id }, data: { ordem } }).catch(() => null)))
    res.json((await prisma.slide.findMany({ orderBy: { ordem: 'asc' } })).map(ajustarSlide))
})

router.put('/:id', exigirAdmin, async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Slide não encontrado.' })
    const { dados, erro } = await lerDados(req.body)
    if (erro) return res.status(400).json({ error: erro })
    try {
        res.json(ajustarSlide(await prisma.slide.update({ where: { id: req.params.id }, data: dados })))
    } catch (error) {
        if (error.code === 'P2025') return res.status(404).json({ error: 'Slide não encontrado.' })
        throw error
    }
})

router.delete('/:id', exigirAdmin, async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Slide não encontrado.' })
    try {
        res.json(await prisma.slide.delete({ where: { id: req.params.id } }))
    } catch (error) {
        if (error.code === 'P2025') return res.status(404).json({ error: 'Slide não encontrado.' })
        throw error
    }
})

export default router
