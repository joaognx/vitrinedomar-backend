import prisma from './prisma.js'
import { baixarPedido, devolverPedido } from './estoque.js'
import { notificarStatus } from './notificacoes.js'
import { codigoPedido } from './util.js'

export const STATUS_PEDIDO = ['AGUARDANDO_PAGAMENTO', 'PAGO', 'EM_PREPARO', 'ENVIADO', 'ENTREGUE', 'CANCELADO']

export function formatarPedido(p) {
    return { ...p, codigo: codigoPedido(p.id), origem: p.origem || 'SITE' }
}

// Muda o status e mantém o estoque coerente:
// cancelar devolve as peças; "descancelar" tira de novo (se houver saldo).
export async function mudarStatus(pedido, novoStatus, { usuarioNome, extra = {} } = {}) {
    if (pedido.status === novoStatus && !Object.keys(extra).length) return pedido
    const data = { status: novoStatus, ...extra }

    if (novoStatus === 'CANCELADO' && pedido.status !== 'CANCELADO' && pedido.estoqueBaixado) {
        await devolverPedido(pedido, usuarioNome)
        data.estoqueBaixado = false
    }
    if (pedido.status === 'CANCELADO' && novoStatus !== 'CANCELADO' && !pedido.estoqueBaixado) {
        const origem = pedido.origem === 'LOJA' ? 'VENDA_LOJA' : 'VENDA_SITE'
        if (await baixarPedido(pedido, origem, usuarioNome)) data.estoqueBaixado = true
    }

    const atualizado = await prisma.pedido.update({ where: { id: pedido.id }, data })
    if (pedido.status !== novoStatus) notificarStatus(atualizado)
    return atualizado
}

// Pedidos do Mercado Pago abandonados seguram estoque; depois de 4 dias, cancela.
const PRAZO_MP_MS = 4 * 24 * 60 * 60 * 1000
export async function cancelarPedidosAbandonados() {
    const limite = new Date(Date.now() - PRAZO_MP_MS)
    const parados = await prisma.pedido.findMany({
        where: { metodo: 'MERCADO_PAGO', status: 'AGUARDANDO_PAGAMENTO', creationAt: { lt: limite } },
    })
    for (const p of parados) {
        await mudarStatus(p, 'CANCELADO', { usuarioNome: 'Automático (pagamento não concluído)' }).catch((e) =>
            console.error('Cancelar pedido abandonado:', e.message))
    }
    return parados.length
}
