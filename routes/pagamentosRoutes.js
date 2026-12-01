import express from 'express'
import prisma from '../lib/prisma.js'
import { buscarPagamento, statusDoPagamento, mercadoPagoAtivo } from '../lib/mercadopago.js'
import { idValido, codigoPedido } from '../lib/util.js'
import { mudarStatus } from '../lib/pedidos.js'

const router = express.Router()

// Consulta o pagamento direto na API do Mercado Pago (fonte confiável) e atualiza o pedido.
async function sincronizarPagamento(paymentId) {
    const pagamento = await buscarPagamento(paymentId)
    const pedidoId = pagamento.external_reference
    if (!idValido(pedidoId)) return null

    const pedido = await prisma.pedido.findUnique({ where: { id: pedidoId } })
    if (!pedido) return null

    const novoStatus = statusDoPagamento(pagamento.status)
    // Não "volta" um pedido que a loja já avançou (em preparo, enviado...).
    const podeAtualizar = ['AGUARDANDO_PAGAMENTO', 'PAGO', 'CANCELADO'].includes(pedido.status)
    if (!podeAtualizar) return pedido

    // Passa pelo mesmo caminho do painel: cancelar devolve as peças ao estoque.
    return mudarStatus(pedido, novoStatus, {
        usuarioNome: 'Mercado Pago',
        extra: { mpPaymentId: String(pagamento.id) },
    })
}

// Notificações do Mercado Pago (configurado automaticamente na preferência).
router.post('/webhook', async (req, res) => {
    res.sendStatus(200) // responde rápido; o Mercado Pago reenvia se não receber 200
    if (!mercadoPagoAtivo()) return
    const tipo = req.body?.type || req.query.type || req.query.topic
    const id = req.body?.data?.id || req.query['data.id'] || req.query.id
    if (tipo !== 'payment' || !id) return
    try {
        await sincronizarPagamento(id)
    } catch (error) {
        console.error('Webhook Mercado Pago:', error.message)
    }
})

// Chamado pela página de retorno do site, para não depender só do webhook.
router.get('/confirmar', async (req, res) => {
    const paymentId = req.query.payment_id
    if (!mercadoPagoAtivo() || !paymentId || !/^\d+$/.test(String(paymentId))) {
        return res.status(400).json({ error: 'Pagamento inválido.' })
    }
    try {
        const pedido = await sincronizarPagamento(paymentId)
        if (!pedido) return res.status(404).json({ error: 'Pedido não encontrado.' })
        res.json({ id: pedido.id, codigo: codigoPedido(pedido.id), status: pedido.status, total: pedido.total })
    } catch (error) {
        console.error('Confirmar pagamento:', error.message)
        res.status(502).json({ error: 'Não foi possível confirmar o pagamento agora.' })
    }
})

export default router
