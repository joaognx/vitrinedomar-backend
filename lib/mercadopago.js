// Integração mínima com o Checkout Pro do Mercado Pago via API REST.
// Documentação: https://www.mercadopago.com.br/developers/pt/docs/checkout-pro

const API = 'https://api.mercadopago.com'

export function mercadoPagoAtivo() {
    return Boolean(process.env.MP_ACCESS_TOKEN)
}

async function chamar(caminho, opcoes = {}) {
    const resposta = await fetch(API + caminho, {
        ...opcoes,
        headers: {
            Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN}`,
            'Content-Type': 'application/json',
            ...(opcoes.headers || {}),
        },
    })
    const corpo = await resposta.json().catch(() => ({}))
    if (!resposta.ok) {
        const erro = new Error(corpo.message || `Mercado Pago respondeu ${resposta.status}`)
        erro.detalhes = corpo
        throw erro
    }
    return corpo
}

export async function criarPreferencia(pedido) {
    const frontend = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '')
    const backend = (process.env.BACKEND_URL || '').replace(/\/$/, '')
    const retorno = `${frontend}/pedido/retorno`

    const corpo = {
        items: pedido.itens.map(i => ({
            id: i.produtoId,
            title: i.size ? `${i.title} (${i.size})` : i.title,
            picture_url: i.image,
            quantity: i.quantidade,
            unit_price: i.price,
            currency_id: 'BRL',
        })),
        payer: { name: pedido.nome, email: pedido.email || undefined },
        external_reference: pedido.id,
        back_urls: { success: retorno, failure: retorno, pending: retorno },
        statement_descriptor: 'VITRINEDOMAR',
    }
    // O Mercado Pago só aceita auto_return e notification_url com URLs públicas (https).
    if (frontend.startsWith('https://')) corpo.auto_return = 'approved'
    if (backend.startsWith('https://')) corpo.notification_url = `${backend}/pagamentos/webhook`

    return chamar('/checkout/preferences', { method: 'POST', body: JSON.stringify(corpo) })
}

export async function buscarPagamento(id) {
    return chamar(`/v1/payments/${encodeURIComponent(id)}`)
}

export function statusDoPagamento(statusMP) {
    if (statusMP === 'approved') return 'PAGO'
    if (['rejected', 'cancelled', 'refunded', 'charged_back'].includes(statusMP)) return 'CANCELADO'
    return 'AGUARDANDO_PAGAMENTO'
}
