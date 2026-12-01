import express from 'express'
import prisma from '../lib/prisma.js'
import { exigirAdmin } from '../middleware/auth.js'
import { idValido } from '../lib/util.js'
import { controlaEstoque, movimentar, tamanhosDoEstoque, chaveTamanho } from '../lib/estoque.js'
import { formatarProduto } from './produtosRoutes.js'

const router = express.Router()
router.use(exigirAdmin)

const ORIGENS = ['ESTOQUE_INICIAL', 'COMPRA', 'VENDA_SITE', 'VENDA_LOJA', 'CANCELAMENTO', 'AJUSTE_MANUAL']

// Mínimo padrão para o aviso de "estoque baixo"
export const MINIMO_PADRAO = 1

export function resumoEstoque(produto) {
    const p = formatarProduto(produto, { admin: true })
    const total = p.estoque.reduce((s, e) => s + e.quantidade, 0)
    const minimo = p.estoqueMinimo ?? MINIMO_PADRAO
    const baixos = p.controlaEstoque ? p.estoque.filter(e => e.quantidade <= minimo && (p.sizes.length ? p.sizes.includes(e.size) : e.size === '')) : []
    return {
        ...p,
        total,
        minimo,
        baixos,
        valorCusto: p.custo != null ? Math.round(total * p.custo * 100) / 100 : null,
        valorVenda: Math.round(total * p.price * 100) / 100,
    }
}

router.get('/', async (req, res) => {
    const produtos = await prisma.produto.findMany({ include: { category: true }, orderBy: { title: 'asc' } })
    res.json(produtos.map(resumoEstoque))
})

// Define as quantidades atuais (inventário/ajuste), o custo e o mínimo de um produto.
// Body: { quantidades: { P: 3, M: 0 }, motivo, custo, estoqueMinimo, controlar }
router.put('/:produtoId', async (req, res) => {
    if (!idValido(req.params.produtoId)) return res.status(404).json({ error: 'Produto não encontrado.' })
    const produto = await prisma.produto.findUnique({ where: { id: req.params.produtoId } })
    if (!produto) return res.status(404).json({ error: 'Produto não encontrado.' })
    const body = req.body || {}
    const data = {}

    if (body.custo !== undefined) {
        if (body.custo === null || body.custo === '') data.custo = null
        else {
            const custo = Number(String(body.custo).replace(',', '.'))
            if (!Number.isFinite(custo) || custo < 0) return res.status(400).json({ error: 'Custo inválido.' })
            data.custo = Math.round(custo * 100) / 100
        }
    }
    if (body.estoqueMinimo !== undefined) {
        if (body.estoqueMinimo === null || body.estoqueMinimo === '') data.estoqueMinimo = null
        else {
            const min = Number(body.estoqueMinimo)
            if (!Number.isInteger(min) || min < 0) return res.status(400).json({ error: 'Estoque mínimo inválido.' })
            data.estoqueMinimo = min
        }
    }

    // Parar de controlar o estoque (o produto volta a aparecer sempre disponível)
    if (body.controlar === false) {
        data.estoque = []
        await prisma.produto.update({ where: { id: produto.id }, data })
    } else {
        if (Object.keys(data).length) await prisma.produto.update({ where: { id: produto.id }, data })

        if (body.quantidades && typeof body.quantidades === 'object') {
            const motivo = String(body.motivo ?? '').trim().slice(0, 200)
            const comecando = !controlaEstoque(produto)
            for (const size of tamanhosDoEstoque(produto)) {
                if (body.quantidades[size] === undefined || body.quantidades[size] === '') continue
                const nova = Number(body.quantidades[size])
                if (!Number.isInteger(nova) || nova < 0) {
                    return res.status(400).json({ error: `Quantidade inválida para ${size || 'tamanho único'}.` })
                }
                const atualProduto = await prisma.produto.findUnique({ where: { id: produto.id } })
                const atual = controlaEstoque(atualProduto)
                    ? atualProduto.estoque.find(e => e.size === chaveTamanho(size))?.quantidade ?? 0
                    : 0
                await movimentar({
                    produtoId: produto.id, size, delta: nova - atual,
                    tipo: comecando ? 'ENTRADA' : 'AJUSTE',
                    origem: comecando ? 'ESTOQUE_INICIAL' : 'AJUSTE_MANUAL',
                    motivo: motivo || (comecando ? 'Estoque inicial' : 'Ajuste de inventário'),
                    usuarioNome: req.usuario.nome, permitirNegativo: true,
                })
            }
            // Ao começar a controlar, cria as linhas que ficaram em zero
            const depois = await prisma.produto.findUnique({ where: { id: produto.id } })
            const linhas = controlaEstoque(depois) ? [...depois.estoque] : []
            let mudou = false
            for (const size of tamanhosDoEstoque(depois)) {
                if (!linhas.some(e => e.size === size)) { linhas.push({ size, quantidade: 0 }); mudou = true }
            }
            if (mudou) await prisma.produto.update({ where: { id: produto.id }, data: { estoque: linhas } })
        }
    }

    const final = await prisma.produto.findUnique({ where: { id: produto.id }, include: { category: true } })
    res.json(resumoEstoque(final))
})

// Histórico. Filtros: produtoId, origem, de, ate (AAAA-MM-DD), limit
router.get('/movimentos', async (req, res) => {
    const where = {}
    if (idValido(req.query.produtoId)) where.produtoId = req.query.produtoId
    if (ORIGENS.includes(req.query.origem)) where.origem = req.query.origem
    const periodo = intervaloDatas(req.query.de, req.query.ate)
    if (periodo) where.creationAt = periodo
    const limite = Math.min(1000, Math.max(1, Number(req.query.limit) || 300))
    const movimentos = await prisma.movimento.findMany({ where, orderBy: { creationAt: 'desc' }, take: limite })
    res.json(movimentos)
})

// Datas no fuso de Brasília (UTC-3)
// Data AAAA-MM-DD que existe de verdade (recusa 2026-13-45, 2026-02-30…)
export function dataValida(d) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d))) return false
    const t = new Date(`${d}T12:00:00Z`)
    return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d
}

export function intervaloDatas(de, ate) {
    const valida = (d) => Boolean(d) && dataValida(d)
    // Data preenchida mas inválida: avisa em vez de ignorar
    for (const d of [de, ate]) {
        if (d !== undefined && d !== null && d !== '' && !valida(d)) {
            throw Object.assign(new Error('Data inválida. Use o formato dia/mês/ano.'), { status: 400, expose: true })
        }
    }
    if (!valida(de) && !valida(ate)) return null
    const filtro = {}
    if (valida(de)) filtro.gte = new Date(`${de}T00:00:00-03:00`)
    if (valida(ate)) filtro.lte = new Date(`${ate}T23:59:59.999-03:00`)
    return filtro
}

export default router
