import express from 'express'
import prisma from '../lib/prisma.js'
import { exigirAdmin } from '../middleware/auth.js'
import { gerarSlug, idValido } from '../lib/util.js'

const router = express.Router()

router.get('/', async (req, res) => {
    const n = Number(req.query.limit)
    const categorias = await prisma.categoria.findMany({
        take: Number.isInteger(n) && n > 0 ? n : undefined,
        orderBy: { creationAt: 'asc' },
    })
    res.json(categorias)
})

router.get('/:slug', async (req, res) => {
    const categoria = await prisma.categoria.findUnique({ where: { slug: req.params.slug } })
    if (!categoria) return res.status(404).json({ error: 'Categoria não encontrada.' })
    res.json(categoria)
})

function lerDados(body) {
    const name = String(body.name ?? '').trim()
    const image = String(body.image ?? '').trim()
    const erros = []
    if (!name) erros.push('Informe o nome da categoria.')
    if (!image) erros.push('Informe a imagem da categoria.')
    return { dados: { name, image, slug: gerarSlug(name) }, erros }
}

function tratarErro(error, res, acao) {
    if (error.code === 'P2002') return res.status(409).json({ error: 'Já existe uma categoria com esse nome.' })
    if (error.code === 'P2025') return res.status(404).json({ error: 'Categoria não encontrada.' })
    if (error.code === 'P2014') return res.status(409).json({ error: 'Essa categoria ainda tem produtos. Mova ou exclua os produtos antes.' })
    console.error(error)
    res.status(400).json({ error: `Erro ao ${acao} categoria.` })
}

router.post('/', exigirAdmin, async (req, res) => {
    const { dados, erros } = lerDados(req.body)
    if (erros.length) return res.status(400).json({ error: erros.join(' ') })
    try {
        res.status(201).json(await prisma.categoria.create({ data: dados }))
    } catch (error) {
        tratarErro(error, res, 'criar')
    }
})

router.put('/:id', exigirAdmin, async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Categoria não encontrada.' })
    const { dados, erros } = lerDados(req.body)
    if (erros.length) return res.status(400).json({ error: erros.join(' ') })
    try {
        res.json(await prisma.categoria.update({ where: { id: req.params.id }, data: dados }))
    } catch (error) {
        tratarErro(error, res, 'atualizar')
    }
})

router.delete('/:id', exigirAdmin, async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Categoria não encontrada.' })
    const qtd = await prisma.produto.count({ where: { categoryId: req.params.id } })
    if (qtd > 0) {
        return res.status(409).json({ error: `Essa categoria tem ${qtd} produto(s). Mova ou exclua os produtos antes.` })
    }
    try {
        res.json(await prisma.categoria.delete({ where: { id: req.params.id } }))
    } catch (error) {
        tratarErro(error, res, 'excluir')
    }
})

export default router
