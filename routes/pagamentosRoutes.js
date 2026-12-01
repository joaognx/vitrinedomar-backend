import express from 'express'
import prisma from '../lib/prisma.js'
import { buscarPagamento, statusDoPagamento, mercadoPagoAtivo } from '../lib/mercadopago.js'
import { idValido, codigoPedido } from '../lib/util.js'
import { mudarStatus } from '../lib/pedidos.js'
import { lerConfig } from '../lib/config.js'
import { consultarPagamentoInfinitePay, centavos } from '../lib/infinitepay.js'
import { limiteConsultas } from '../lib/protecoes.js'

const router = express.Router()

// Consulta o pagamento direto na API do Mercado Pago (fonte confiável) e atualiza o pedido.
export async function sincronizarPagamento(paymentId) {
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
router.get('/confirmar', limiteConsultas, async (req, res) => {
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

// ---- InfinitePay ----
// Confirma consultando a InfinitePay (nunca confia só nos parâmetros recebidos).
async function confirmarInfinitePay({ orderNsu, transactionNsu, slug }) {
    if (!idValido(orderNsu) || !/^[A-Za-z0-9._-]{1,100}$/.test(transactionNsu || '') || !/^[A-Za-z0-9._-]{1,100}$/.test(slug || '')) {
        return { erro: 400 }
    }
    const pedido = await prisma.pedido.findUnique({ where: { id: orderNsu } })
    if (!pedido || pedido.metodo !== 'INFINITEPAY') return { erro: 404 }
    const config = await lerConfig()
    if (!config.infinitePayHandle) return { erro: 400 }

    const r = await consultarPagamentoInfinitePay({ handle: config.infinitePayHandle, orderNsu, transactionNsu, slug })
    let atual = pedido
    // Só marca como pago se a InfinitePay confirmar E o valor bater com o total do pedido
    if (r.pago && r.valor === centavos(pedido.total) && ['AGUARDANDO_PAGAMENTO', 'CANCELADO'].includes(pedido.status)) {
        atual = await mudarStatus(pedido, 'PAGO', { usuarioNome: 'InfinitePay', extra: { pagamentoId: transactionNsu } })
    } else if (r.pago && r.valor !== centavos(pedido.total)) {
        console.error(`InfinitePay: valor pago (${r.valor}) diferente do pedido ${pedido.id} (${centavos(pedido.total)}).`)
    }
    return { pedido: atual }
}

// Página de retorno do site: /pedido/retorno?provedor=infinitepay&order_nsu=…&transaction_nsu=…&slug=…
router.get('/infinitepay/confirmar', limiteConsultas, async (req, res) => {
    try {
        const r = await confirmarInfinitePay({
            orderNsu: String(req.query.order_nsu || ''), transactionNsu: String(req.query.transaction_nsu || ''), slug: String(req.query.slug || ''),
        })
        if (r.erro) return res.status(r.erro).json({ error: 'Pagamento não encontrado.' })
        res.json({ id: r.pedido.id, codigo: codigoPedido(r.pedido.id), status: r.pedido.status, total: r.pedido.total })
    } catch (error) {
        console.error('Confirmar InfinitePay:', error.message)
        res.status(502).json({ error: 'Não foi possível confirmar o pagamento agora.' })
    }
})

router.post('/infinitepay/webhook', async (req, res) => {
    const b = req.body || {}
    try {
        const r = await confirmarInfinitePay({
            orderNsu: String(b.order_nsu || ''), transactionNsu: String(b.transaction_nsu || ''), slug: String(b.invoice_slug || b.slug || ''),
        })
        if (r.erro === 400) return res.status(400).json({ error: 'Notificação inválida.' })
        res.sendStatus(200)
    } catch (error) {
        // Fora do ar: responder erro faz a InfinitePay tentar de novo mais tarde
        console.error('Webhook InfinitePay:', error.message)
        res.sendStatus(503)
    }
})

export default router
