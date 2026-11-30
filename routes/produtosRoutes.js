import express from 'express'
import prisma from '../lib/prisma.js'
import { exigirAdmin } from '../middleware/auth.js'
import { gerarSlug, idValido, removerAcentos, TAMANHOS_VALIDOS } from '../lib/util.js'

const router = express.Router()

// Garante que produtos antigos (sem images/sizes) tenham sempre os campos preenchidos.
export function formatarProduto(p) {
    if (!p) return p
    const images = Array.isArray(p.images) && p.images.length > 0 ? p.images : (p.image ? [p.image] : [])
    return { ...p, image: images[0] || p.image || '', images, sizes: Array.isArray(p.sizes) ? p.sizes : [] }
}

function lerDadosProduto(body, parcial = false) {
    const erros = []
    const dados = {}
    const title = body.title ?? body.name

    if (title !== undefined || !parcial) {
        if (!title || !String(title).trim()) erros.push('Informe o nome do produto.')
        else dados.title = String(title).trim()
    }
    if (body.price !== undefined || !parcial) {
        const price = Number(body.price)
        if (!Number.isFinite(price) || price <= 0) erros.push('Preço inválido.')
        else dados.price = Math.round(price * 100) / 100
    }
    if (body.description !== undefined || !parcial) {
        dados.description = String(body.description ?? '').trim()
    }
    if (body.categoryId !== undefined || !parcial) {
        if (!idValido(body.categoryId)) erros.push('Selecione uma categoria.')
        else dados.categoryId = body.categoryId
    }
    if (body.images !== undefined || body.image !== undefined || !parcial) {
        let images = Array.isArray(body.images) ? body.images : []
        if (images.length === 0 && body.image) images = [body.image]
        images = images.map(i => String(i).trim()).filter(Boolean)
        if (images.length === 0) erros.push('Adicione pelo menos uma foto.')
        else {
            dados.images = images
            dados.image = images[0]
        }
    }
    if (body.sizes !== undefined || !parcial) {
        const sizes = Array.isArray(body.sizes) ? body.sizes.map(s => String(s).trim().toUpperCase()) : []
        const invalidos = sizes.filter(s => !TAMANHOS_VALIDOS.includes(s))
        if (invalidos.length) erros.push(`Tamanhos inválidos: ${invalidos.join(', ')}`)
        else dados.sizes = [...new Set(sizes)]
    }
    if (dados.title) dados.slug = gerarSlug(dados.title)
    return { dados, erros }
}

// GET /produtos?categoria=slug&q=busca&tamanho=M&limit=10
router.get('/', async (req, res) => {
    const { limit, categoria, q, tamanho } = req.query
    const where = {}
    if (categoria) where.category = { slug: String(categoria) }
    if (tamanho) where.sizes = { has: String(tamanho).toUpperCase() }

    let produtos = await prisma.produto.findMany({
        where,
        include: { category: true },
        orderBy: { creationAt: 'desc' },
    })

    if (q) {
        const termo = removerAcentos(q)
        produtos = produtos.filter(p =>
            removerAcentos(p.title).includes(termo) ||
            removerAcentos(p.category?.name ?? '').includes(termo) ||
            removerAcentos(p.description ?? '').includes(termo)
        )
    }
    const n = Number(limit)
    if (Number.isInteger(n) && n > 0) produtos = produtos.slice(0, n)

    res.json(produtos.map(formatarProduto))
})

router.get('/slug/:slug', async (req, res) => {
    const produto = await prisma.produto.findUnique({
        where: { slug: req.params.slug },
        include: { category: true },
    })
    if (!produto) return res.status(404).json({ error: 'Produto não encontrado.' })
    res.json(formatarProduto(produto))
})

router.get('/:id', async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Produto não encontrado.' })
    const produto = await prisma.produto.findUnique({
        where: { id: req.params.id },
        include: { category: true },
    })
    if (!produto) return res.status(404).json({ error: 'Produto não encontrado.' })
    res.json(formatarProduto(produto))
})

async function tratarErroEscrita(error, res, acao) {
    if (error.code === 'P2002') return res.status(409).json({ error: 'Já existe um produto com esse nome.' })
    if (error.code === 'P2025') return res.status(404).json({ error: 'Produto não encontrado.' })
    console.error(error)
    res.status(400).json({ error: `Erro ao ${acao} produto.` })
}

router.post('/', exigirAdmin, async (req, res) => {
    const { dados, erros } = lerDadosProduto(req.body)
    if (erros.length) return res.status(400).json({ error: erros.join(' ') })
    try {
        const novo = await prisma.produto.create({ data: dados, include: { category: true } })
        res.status(201).json(formatarProduto(novo))
    } catch (error) {
        tratarErroEscrita(error, res, 'criar')
    }
})

router.put('/:id', exigirAdmin, async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Produto não encontrado.' })
    const { dados, erros } = lerDadosProduto(req.body, true)
    if (erros.length) return res.status(400).json({ error: erros.join(' ') })
    try {
        const atualizado = await prisma.produto.update({
            where: { id: req.params.id },
            data: dados,
            include: { category: true },
        })
        res.json(formatarProduto(atualizado))
    } catch (error) {
        tratarErroEscrita(error, res, 'atualizar')
    }
})

router.delete('/:id', exigirAdmin, async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Produto não encontrado.' })
    try {
        const deletado = await prisma.produto.delete({ where: { id: req.params.id } })
        res.json(deletado)
    } catch (error) {
        tratarErroEscrita(error, res, 'excluir')
    }
})

export default router
