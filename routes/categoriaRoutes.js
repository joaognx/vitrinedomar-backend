import express from 'express'
import prisma from '../lib/prisma.js'
import { exigirAdmin } from '../middleware/auth.js'
import { gerarSlug, idValido } from '../lib/util.js'
import { ajustarUrl } from '../lib/imagens.js'

export const ajustarCategoria = (c) => (c ? { ...c, image: ajustarUrl(c.image) } : c)

const router = express.Router()

// Ordem escolhida no painel; categorias antigas (sem ordem) vão para o fim, pela data.
export function ordenarCategorias(lista) {
    return [...lista].sort((a, b) =>
        (a.ordem ?? 1e9) - (b.ordem ?? 1e9) || new Date(a.creationAt) - new Date(b.creationAt))
}

// GET /categorias?comProdutos=1&limit=4
// Cada categoria vem com a quantidade de produtos visíveis no site.
router.get('/', async (req, res) => {
    const [categorias, produtos] = await Promise.all([
        prisma.categoria.findMany(),
        prisma.produto.findMany({ select: { categoryId: true, ativo: true } }),
    ])
    const contagem = new Map()
    for (const p of produtos) {
        if (p.ativo === false) continue
        contagem.set(p.categoryId, (contagem.get(p.categoryId) || 0) + 1)
    }
    let lista = ordenarCategorias(categorias).map(c => ({ ...ajustarCategoria(c), quantidadeProdutos: contagem.get(c.id) || 0 }))
    if (req.query.comProdutos) lista = lista.filter(c => c.quantidadeProdutos > 0)
    const n = Number(req.query.limit)
    if (Number.isInteger(n) && n > 0) lista = lista.slice(0, n)
    res.json(lista)
})

// Recebe os ids na nova ordem.
router.put('/ordem', exigirAdmin, async (req, res) => {
    const ids = Array.isArray(req.body.ids) ? req.body.ids.filter(idValido) : []
    await Promise.all(ids.map((id, ordem) => prisma.categoria.update({ where: { id }, data: { ordem } }).catch(() => null)))
    res.json(ordenarCategorias(await prisma.categoria.findMany()).map(ajustarCategoria))
})

router.get('/:slug', async (req, res) => {
    const categoria = await prisma.categoria.findUnique({ where: { slug: req.params.slug } })
    if (!categoria) return res.status(404).json({ error: 'Categoria não encontrada.' })
    res.json(ajustarCategoria(categoria))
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
    // Categoria nova entra no fim da lista
    const todas = await prisma.categoria.findMany()
    const ordem = todas.reduce((m, c) => Math.max(m, c.ordem ?? -1), -1) + 1
    try {
        res.status(201).json(ajustarCategoria(await prisma.categoria.create({ data: { ...dados, ordem } })))
    } catch (error) {
        tratarErro(error, res, 'criar')
    }
})

router.put('/:id', exigirAdmin, async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Categoria não encontrada.' })
    const { dados, erros } = lerDados(req.body)
    if (erros.length) return res.status(400).json({ error: erros.join(' ') })
    try {
        res.json(ajustarCategoria(await prisma.categoria.update({ where: { id: req.params.id }, data: dados })))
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
