// Integração mínima com o Checkout Pro do Mercado Pago via API REST.
// Documentação: https://www.mercadopago.com.br/developers/pt/docs/checkout-pro

// MP_API_URL só existe para testes; em produção fica o endereço oficial
const API = process.env.MP_API_URL || 'https://api.mercadopago.com'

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
    // O código secreto do pedido volta junto, para a página de retorno poder mostrar o resumo
    const retorno = `${frontend}/pedido/retorno${pedido.acesso ? `?t=${pedido.acesso}` : ''}`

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

// Data no formato que o Mercado Pago aceita: 2026-12-01T15:30:00.000-03:00
function dataBrasilia(ms) {
    return new Date(ms - 3 * 3600 * 1000).toISOString().replace('Z', '-03:00')
}

// Cobrança Pix com confirmação automática (o webhook avisa quando é paga).
export async function criarPagamentoPix(pedido, { codigo, loja }) {
    const backend = (process.env.BACKEND_URL || '').replace(/\/$/, '')
    const expira = Date.now() + 24 * 3600 * 1000
    const [primeiroNome, ...resto] = String(pedido.nome).trim().split(/\s+/)
    const corpo = {
        transaction_amount: Math.round(pedido.total * 100) / 100,
        description: `Pedido #${codigo} - ${loja}`.slice(0, 250),
        payment_method_id: 'pix',
        external_reference: pedido.id,
        date_of_expiration: dataBrasilia(expira),
        payer: { email: pedido.email, first_name: primeiroNome, last_name: resto.join(' ') || undefined },
    }
    if (backend.startsWith('https://')) corpo.notification_url = `${backend}/pagamentos/webhook`
    const r = await chamar('/v1/payments', {
        method: 'POST',
        headers: { 'X-Idempotency-Key': `pix-${pedido.id}` },
        body: JSON.stringify(corpo),
    })
    const dados = r.point_of_interaction?.transaction_data || {}
    if (!dados.qr_code) throw new Error('Mercado Pago não devolveu o código Pix.')
    return { id: String(r.id), copiaECola: dados.qr_code, expiraEm: new Date(expira) }
}
