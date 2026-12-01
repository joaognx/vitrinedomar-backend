import express from 'express'
import prisma from '../lib/prisma.js'
import { exigirAdmin } from '../middleware/auth.js'
import { gerarSlug, idValido, removerAcentos, TAMANHOS_VALIDOS } from '../lib/util.js'
import { controlaEstoque, movimentar, tamanhosDoEstoque, saldoDe } from '../lib/estoque.js'
import { ajustarUrl, ajustarLista } from '../lib/imagens.js'
import { ajustarCategoria } from './categoriaRoutes.js'

const router = express.Router()

// Garante que produtos antigos (sem images/sizes/estoque) tenham sempre os campos preenchidos.
// O custo só aparece para a administração.
export function formatarProduto(p, { admin = false } = {}) {
    if (!p) return p
    const images = ajustarLista(Array.isArray(p.images) && p.images.length > 0 ? p.images : (p.image ? [p.image] : []))
    const estoque = Array.isArray(p.estoque) ? p.estoque : []
    const saida = {
        ...p,
        image: images[0] || ajustarUrl(p.image) || '',
        ...(p.category ? { category: ajustarCategoria(p.category) } : {}),
        images,
        sizes: Array.isArray(p.sizes) ? p.sizes : [],
        estoque,
        controlaEstoque: estoque.length > 0,
        ativo: p.ativo !== false,
    }
    if (!admin) {
        delete saida.custo
        delete saida.estoqueMinimo
    }
    return saida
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
    if (body.ativo !== undefined) dados.ativo = Boolean(body.ativo)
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
    produtos = produtos.filter(p => p.ativo !== false)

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

    res.json(produtos.map(p => formatarProduto(p)))
})

// Produto com estoque controlado e nenhum tamanho disponível
function estaEsgotado(p) {
    if (!controlaEstoque(p)) return false
    return tamanhosDoEstoque(p).every(s => saldoDe(p, s) <= 0)
}

// Novidades da página inicial: as escolhidas no painel (na ordem escolhida)
// ou, se nenhuma foi escolhida, as 10 mais recentes. Nunca mostra esgotados ou ocultos.
router.get('/novidades', async (req, res) => {
    const todos = (await prisma.produto.findMany({ include: { category: true }, orderBy: { creationAt: 'desc' } }))
        .filter(p => p.ativo !== false && !estaEsgotado(p))
    const escolhidos = todos.filter(p => p.novidadeOrdem != null).sort((a, b) => a.novidadeOrdem - b.novidadeOrdem)
    const lista = escolhidos.length ? escolhidos : todos.slice(0, 10)
    res.json(lista.map(p => formatarProduto(p)))
})

// Define a lista de Novidades (ids na ordem). Lista vazia = volta ao automático.
router.put('/novidades', exigirAdmin, async (req, res) => {
    const ids = [...new Set((Array.isArray(req.body.ids) ? req.body.ids : []).filter(idValido))].slice(0, 20)
    await prisma.produto.updateMany({ where: {}, data: { novidadeOrdem: null } })
    await Promise.all(ids.map((id, i) => prisma.produto.update({ where: { id }, data: { novidadeOrdem: i } }).catch(() => null)))
    res.json({ ids })
})

// Preço e disponibilidade atuais dos itens da sacola: ?ids=a,b,c
router.get('/disponibilidade', async (req, res) => {
    const ids = [...new Set(String(req.query.ids ?? '').split(',').filter(idValido))].slice(0, 50)
    if (!ids.length) return res.json([])
    const produtos = await prisma.produto.findMany({ where: { id: { in: ids } }, include: { category: true } })
    res.json(produtos.map(p => {
        const f = formatarProduto(p)
        return {
            id: f.id, title: f.title, slug: f.slug, price: f.price, image: f.image, sizes: f.sizes,
            categoriaSlug: f.category?.slug, ativo: f.ativo, controlaEstoque: f.controlaEstoque, estoque: f.estoque,
        }
    }))
})

// Lista completa para o painel (inclui ocultos, custo e estoque mínimo).
router.get('/admin/todos', exigirAdmin, async (req, res) => {
    const produtos = await prisma.produto.findMany({ include: { category: true }, orderBy: { creationAt: 'desc' } })
    res.json(produtos.map(p => formatarProduto(p, { admin: true })))
})

router.get('/slug/:slug', async (req, res) => {
    const produto = await prisma.produto.findUnique({
        where: { slug: req.params.slug },
        include: { category: true },
    })
    if (!produto || produto.ativo === false) return res.status(404).json({ error: 'Produto não encontrado.' })
    res.json(formatarProduto(produto))
})

router.get('/:id', async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Produto não encontrado.' })
    const produto = await prisma.produto.findUnique({
        where: { id: req.params.id },
        include: { category: true },
    })
    if (!produto || produto.ativo === false) return res.status(404).json({ error: 'Produto não encontrado.' })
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
    let novo
    try {
        novo = await prisma.produto.create({ data: dados, include: { category: true } })
    } catch (error) {
        return tratarErroEscrita(error, res, 'criar')
    }
    // Estoque inicial opcional: { "P": 3, "M": 5 } ou { "": 10 } para tamanho único
    const inicial = req.body.estoqueInicial
    if (inicial && typeof inicial === 'object') {
        for (const size of tamanhosDoEstoque(novo)) {
            const qtd = Math.max(0, Math.floor(Number(inicial[size]) || 0))
            await movimentar({
                produtoId: novo.id, size, delta: qtd, tipo: 'ENTRADA', origem: 'ESTOQUE_INICIAL',
                motivo: 'Estoque inicial no cadastro', usuarioNome: req.usuario.nome,
            })
        }
        // Garante as linhas zeradas também (produto passa a ter estoque controlado)
        const atual = await prisma.produto.findUnique({ where: { id: novo.id } })
        if (!controlaEstoque(atual)) {
            await prisma.produto.update({ where: { id: novo.id }, data: { estoque: tamanhosDoEstoque(novo).map(size => ({ size, quantidade: 0 })) } })
        }
        novo = await prisma.produto.findUnique({ where: { id: novo.id }, include: { category: true } })
    }
    res.status(201).json(formatarProduto(novo, { admin: true }))
})

router.put('/:id', exigirAdmin, async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Produto não encontrado.' })
    const { dados, erros } = lerDadosProduto(req.body, true)
    if (erros.length) return res.status(400).json({ error: erros.join(' ') })
    // Tamanho novo num produto com estoque controlado entra com quantidade 0
    if (dados.sizes) {
        const atual = await prisma.produto.findUnique({ where: { id: req.params.id } })
        if (atual && controlaEstoque(atual)) {
            const chaves = dados.sizes.length ? dados.sizes : ['']
            const estoque = [...atual.estoque]
            for (const size of chaves) if (!estoque.some(e => e.size === size)) estoque.push({ size, quantidade: 0 })
            dados.estoque = estoque
        }
    }
    try {
        const atualizado = await prisma.produto.update({
            where: { id: req.params.id },
            data: dados,
            include: { category: true },
        })
        res.json(formatarProduto(atualizado, { admin: true }))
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
