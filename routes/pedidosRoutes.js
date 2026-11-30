import express from 'express'
import prisma from '../lib/prisma.js'
import { autenticacaoOpcional, exigirLogin, exigirAdmin } from '../middleware/auth.js'
import { idValido, codigoPedido } from '../lib/util.js'
import { formatarProduto } from './produtosRoutes.js'
import { criarPreferencia, mercadoPagoAtivo } from '../lib/mercadopago.js'

const router = express.Router()

const STATUS = ['AGUARDANDO_PAGAMENTO', 'PAGO', 'EM_PREPARO', 'ENVIADO', 'ENTREGUE', 'CANCELADO']

function formatarPedido(p) {
    return { ...p, codigo: codigoPedido(p.id) }
}

function texto(v, max = 200) {
    return String(v ?? '').trim().slice(0, max)
}

// Informa ao site quais formas de pagamento estão disponíveis.
router.get('/config', (req, res) => {
    res.json({ mercadoPago: mercadoPagoAtivo() })
})

router.post('/', autenticacaoOpcional, async (req, res) => {
    const body = req.body || {}
    const metodo = body.metodo === 'MERCADO_PAGO' ? 'MERCADO_PAGO' : 'WHATSAPP'
    const entrega = body.entrega === 'ENTREGA' ? 'ENTREGA' : 'RETIRADA'

    const nome = texto(body.nome, 120)
    const telefone = texto(body.telefone, 30)
    const email = texto(body.email, 120).toLowerCase() || null
    const observacao = texto(body.observacao, 500) || null

    if (!nome) return res.status(400).json({ error: 'Informe seu nome.' })
    if (telefone.replace(/\D/g, '').length < 10) return res.status(400).json({ error: 'Informe um telefone com DDD.' })
    if (metodo === 'MERCADO_PAGO') {
        if (!mercadoPagoAtivo()) return res.status(400).json({ error: 'Pagamento online indisponível no momento.' })
        if (!email) return res.status(400).json({ error: 'Informe seu e-mail para pagar online.' })
    }

    let endereco = null
    if (entrega === 'ENTREGA') {
        const e = body.endereco || {}
        endereco = {
            cep: texto(e.cep, 9), rua: texto(e.rua), numero: texto(e.numero, 20),
            complemento: texto(e.complemento) || null, bairro: texto(e.bairro, 100),
            cidade: texto(e.cidade, 100), uf: texto(e.uf, 2).toUpperCase(),
        }
        const faltando = ['cep', 'rua', 'numero', 'bairro', 'cidade', 'uf'].filter(k => !endereco[k])
        if (faltando.length) return res.status(400).json({ error: 'Preencha o endereço completo para entrega.' })
    }

    // Os preços são sempre recalculados no servidor; o carrinho do navegador só informa ids e quantidades.
    const itensRecebidos = Array.isArray(body.itens) ? body.itens : []
    if (itensRecebidos.length === 0) return res.status(400).json({ error: 'Sua sacola está vazia.' })
    if (itensRecebidos.length > 50) return res.status(400).json({ error: 'Pedido com itens demais.' })

    const ids = [...new Set(itensRecebidos.map(i => i.produtoId).filter(idValido))]
    const produtos = (await prisma.produto.findMany({ where: { id: { in: ids } } })).map(formatarProduto)
    const porId = new Map(produtos.map(p => [p.id, p]))

    const itens = []
    for (const item of itensRecebidos) {
        const produto = porId.get(item.produtoId)
        if (!produto) return res.status(400).json({ error: 'Um dos produtos da sacola não está mais disponível.' })
        const quantidade = Number(item.quantidade)
        if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 99) {
            return res.status(400).json({ error: 'Quantidade inválida.' })
        }
        let size = item.size ? String(item.size).toUpperCase() : null
        if (produto.sizes.length > 0) {
            if (!size || !produto.sizes.includes(size)) {
                return res.status(400).json({ error: `Escolha um tamanho disponível para "${produto.title}".` })
            }
        } else {
            size = null
        }
        itens.push({
            produtoId: produto.id, title: produto.title, slug: produto.slug,
            image: produto.image, price: produto.price, size, quantidade,
        })
    }
    const total = Math.round(itens.reduce((s, i) => s + i.price * i.quantidade, 0) * 100) / 100

    let pedido = await prisma.pedido.create({
        data: {
            usuarioId: req.usuario?.id ?? null,
            nome, telefone, email, entrega, endereco, observacao, itens, total, metodo,
        },
    })

    let checkoutUrl = null
    if (metodo === 'MERCADO_PAGO') {
        try {
            const pref = await criarPreferencia(pedido)
            pedido = await prisma.pedido.update({ where: { id: pedido.id }, data: { mpPreferenceId: pref.id } })
            checkoutUrl = pref.init_point
        } catch (error) {
            console.error('Erro Mercado Pago:', error.message, error.detalhes)
            await prisma.pedido.update({ where: { id: pedido.id }, data: { status: 'CANCELADO' } })
            return res.status(502).json({ error: 'Não foi possível iniciar o pagamento. Tente novamente ou finalize pelo WhatsApp.' })
        }
    }

    res.status(201).json({ pedido: formatarPedido(pedido), checkoutUrl })
})

// Pedidos do cliente logado.
router.get('/meus', exigirLogin, async (req, res) => {
    const pedidos = await prisma.pedido.findMany({
        where: { usuarioId: req.usuario.id },
        orderBy: { creationAt: 'desc' },
    })
    res.json(pedidos.map(formatarPedido))
})

// Resumo público (sem dados pessoais) usado na página de retorno do pagamento.
router.get('/:id/resumo', async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Pedido não encontrado.' })
    const p = await prisma.pedido.findUnique({ where: { id: req.params.id } })
    if (!p) return res.status(404).json({ error: 'Pedido não encontrado.' })
    res.json({ id: p.id, codigo: codigoPedido(p.id), status: p.status, total: p.total, metodo: p.metodo })
})

// ---- Administração ----

router.get('/', exigirAdmin, async (req, res) => {
    const where = {}
    if (STATUS.includes(req.query.status)) where.status = req.query.status
    const pedidos = await prisma.pedido.findMany({ where, orderBy: { creationAt: 'desc' } })
    res.json(pedidos.map(formatarPedido))
})

router.patch('/:id/status', exigirAdmin, async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Pedido não encontrado.' })
    if (!STATUS.includes(req.body.status)) return res.status(400).json({ error: 'Status inválido.' })
    try {
        const pedido = await prisma.pedido.update({ where: { id: req.params.id }, data: { status: req.body.status } })
        res.json(formatarPedido(pedido))
    } catch (error) {
        if (error.code === 'P2025') return res.status(404).json({ error: 'Pedido não encontrado.' })
        throw error
    }
})

export default router
