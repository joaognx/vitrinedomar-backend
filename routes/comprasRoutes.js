import express from 'express'
import prisma from '../lib/prisma.js'
import { exigirAdmin } from '../middleware/auth.js'
import { idValido } from '../lib/util.js'
import { movimentar, chaveTamanho, tamanhosDoEstoque, controlaEstoque } from '../lib/estoque.js'
import { erroHttp } from '../lib/http.js'
import { intervaloDatas } from './estoqueRoutes.js'

const router = express.Router()
router.use(exigirAdmin)

router.get('/', async (req, res) => {
    const where = {}
    const periodo = intervaloDatas(req.query.de, req.query.ate)
    if (periodo) where.data = periodo
    res.json(await prisma.compra.findMany({ where, orderBy: { data: 'desc' } }))
})

// Registra uma compra de mercadoria: dá entrada no estoque e atualiza o custo médio.
router.post('/', async (req, res) => {
    const body = req.body || {}
    const fornecedor = String(body.fornecedor ?? '').trim().slice(0, 120)
    if (!fornecedor) return res.status(400).json({ error: 'Informe o fornecedor.' })

    let data = new Date()
    if (body.data) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(body.data)) return res.status(400).json({ error: 'Data inválida.' })
        data = new Date(`${body.data}T12:00:00-03:00`)
    }

    const recebidos = Array.isArray(body.itens) ? body.itens : []
    if (recebidos.length === 0) return res.status(400).json({ error: 'Adicione pelo menos um produto.' })
    if (recebidos.length > 100) return res.status(400).json({ error: 'Itens demais numa compra.' })

    const ids = [...new Set(recebidos.map(i => i.produtoId).filter(idValido))]
    const produtos = await prisma.produto.findMany({ where: { id: { in: ids } } })
    const porId = new Map(produtos.map(p => [p.id, p]))

    const itens = []
    for (const r of recebidos) {
        const produto = porId.get(r.produtoId)
        if (!produto) return res.status(400).json({ error: 'Produto não encontrado na compra.' })
        const size = chaveTamanho(r.size)
        if (!tamanhosDoEstoque(produto).includes(size)) {
            return res.status(400).json({ error: `Escolha um tamanho válido para "${produto.title}".` })
        }
        const quantidade = Number(r.quantidade)
        if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 10000) {
            return res.status(400).json({ error: `Quantidade inválida para "${produto.title}".` })
        }
        const custoUnitario = Number(String(r.custoUnitario ?? '').replace(',', '.'))
        if (!Number.isFinite(custoUnitario) || custoUnitario < 0) {
            return res.status(400).json({ error: `Informe o custo unitário de "${produto.title}".` })
        }
        itens.push({ produtoId: produto.id, title: produto.title, size, quantidade, custoUnitario: Math.round(custoUnitario * 100) / 100 })
    }
    const total = Math.round(itens.reduce((s, i) => s + i.quantidade * i.custoUnitario, 0) * 100) / 100

    const compra = await prisma.compra.create({
        data: {
            fornecedor, data, itens, total,
            observacao: String(body.observacao ?? '').trim().slice(0, 500) || null,
            usuarioNome: req.usuario.nome,
        },
    })

    for (const item of itens) {
        // Produto que ainda não controlava estoque passa a controlar a partir desta compra
        const antes = await prisma.produto.findUnique({ where: { id: item.produtoId } })
        if (!controlaEstoque(antes)) {
            await prisma.produto.update({
                where: { id: antes.id },
                data: { estoque: tamanhosDoEstoque(antes).map(size => ({ size, quantidade: 0 })) },
            })
        }
        await movimentar({
            produtoId: item.produtoId, size: item.size, delta: item.quantidade, tipo: 'ENTRADA', origem: 'COMPRA',
            custoUnitario: item.custoUnitario, compraId: compra.id, motivo: `Compra de ${fornecedor}`,
            usuarioNome: req.usuario.nome,
        })
    }
    res.status(201).json(compra)
})

// Desfaz uma compra lançada por engano (tira as peças do estoque de novo).
router.delete('/:id', async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Compra não encontrada.' })
    const compra = await prisma.compra.findUnique({ where: { id: req.params.id } })
    if (!compra) return res.status(404).json({ error: 'Compra não encontrada.' })

    // Confere se ainda há peças suficientes para estornar
    for (const item of compra.itens) {
        const p = await prisma.produto.findUnique({ where: { id: item.produtoId } })
        if (!p) continue
        const saldo = p.estoque?.find(e => e.size === item.size)?.quantidade ?? 0
        if (saldo < item.quantidade) {
            throw erroHttp(409, `Não dá para desfazer: ${item.title}${item.size ? ` (${item.size})` : ''} já tem só ${saldo} no estoque (algumas peças já foram vendidas). Faça um ajuste de estoque.`)
        }
    }
    for (const item of compra.itens) {
        const p = await prisma.produto.findUnique({ where: { id: item.produtoId } })
        if (!p) continue
        await movimentar({
            produtoId: item.produtoId, size: item.size, delta: -item.quantidade, tipo: 'AJUSTE', origem: 'AJUSTE_MANUAL',
            compraId: compra.id, motivo: `Compra de ${compra.fornecedor} desfeita`, usuarioNome: req.usuario.nome,
        })
    }
    await prisma.compra.delete({ where: { id: compra.id } })
    res.json({ ok: true })
})

export default router
