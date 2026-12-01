import prisma from './prisma.js'
import { baixarPedido, devolverPedido } from './estoque.js'
import { notificarStatus } from './notificacoes.js'
import { codigoPedido } from './util.js'
import { ajustarUrl } from './imagens.js'

export const STATUS_PEDIDO = ['AGUARDANDO_PAGAMENTO', 'PAGO', 'EM_PREPARO', 'ENVIADO', 'ENTREGUE', 'CANCELADO']

export function formatarPedido(p) {
    return { ...p, codigo: codigoPedido(p.id), origem: p.origem || 'SITE', itens: p.itens.map((i) => ({ ...i, image: ajustarUrl(i.image) })) }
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

// Pagamentos online abandonados seguram estoque e são cancelados depois do prazo:
// Mercado Pago (pode ser boleto): 4 dias · InfinitePay e Pix do Mercado Pago (expiram em 24h): 2 dias.
// O Pix pela chave da loja não é cancelado sozinho: a loja confere o comprovante.
const DIA = 24 * 60 * 60 * 1000
export async function cancelarPedidosAbandonados() {
    const aguardando = await prisma.pedido.findMany({ where: { status: 'AGUARDANDO_PAGAMENTO' } })
    const agora = Date.now()
    const parados = aguardando.filter((p) => {
        const idade = agora - new Date(p.creationAt).getTime()
        if (p.metodo === 'MERCADO_PAGO') return idade > 4 * DIA
        if (p.metodo === 'INFINITEPAY') return idade > 2 * DIA
        if (p.metodo === 'PIX' && p.provedor === 'MERCADO_PAGO') return idade > 2 * DIA
        return false
    })
    for (const p of parados) {
        await mudarStatus(p, 'CANCELADO', { usuarioNome: 'Automático (pagamento não concluído)' }).catch((e) =>
            console.error('Cancelar pedido abandonado:', e.message))
    }
    return parados.length
}
