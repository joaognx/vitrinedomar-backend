// Link de pagamento da InfinitePay (Checkout Integrado): o cliente paga com cartão ou Pix no site deles.
// Criar link: POST /links · Confirmar: POST /payment_check (o webhook não é assinado, então sempre confirmamos aqui).
// INFINITEPAY_API_URL só existe para testes; em produção fica o endereço oficial
const API = process.env.INFINITEPAY_API_URL || 'https://api.checkout.infinitepay.io'

async function chamar(caminho, corpo) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' }
    if (process.env.INFINITEPAY_API_KEY) headers['X-Api-Key'] = process.env.INFINITEPAY_API_KEY
    const resposta = await fetch(API + caminho, {
        method: 'POST', headers, body: JSON.stringify(corpo), signal: AbortSignal.timeout(15000),
    })
    const dados = await resposta.json().catch(() => ({}))
    if (!resposta.ok) {
        const erro = new Error(`InfinitePay respondeu ${resposta.status}`)
        erro.status = resposta.status
        erro.detalhes = dados
        throw erro
    }
    return dados
}

export const centavos = (v) => Math.round(Number(v) * 100)

// Só aceita links https do próprio domínio da InfinitePay
function urlConfiavel(url) {
    try {
        const u = new URL(url)
        return u.protocol === 'https:' && !u.username && (u.hostname === 'infinitepay.io' || u.hostname.endsWith('.infinitepay.io'))
    } catch {
        return false
    }
}

export async function criarLinkInfinitePay(pedido, handle) {
    const frontend = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '')
    const backend = (process.env.BACKEND_URL || '').replace(/\/$/, '')
    const corpo = {
        handle,
        order_nsu: pedido.id,
        items: pedido.itens.map((i) => ({
            quantity: i.quantidade,
            price: centavos(i.price),
            description: (i.size ? `${i.title} (${i.size})` : i.title).slice(0, 100),
        })),
        // Sem parâmetros extras: a InfinitePay acrescenta order_nsu, transaction_nsu e slug no retorno
        redirect_url: `${frontend}/pedido/retorno`,
        customer: { name: pedido.nome, ...(pedido.email ? { email: pedido.email } : {}) },
    }
    if (backend.startsWith('https://')) corpo.webhook_url = `${backend}/pagamentos/infinitepay/webhook`
    const r = await chamar('/links', corpo)
    if (!urlConfiavel(r.url)) throw new Error('Resposta inesperada da InfinitePay ao criar o link.')
    return r.url
}

export async function consultarPagamentoInfinitePay({ handle, orderNsu, transactionNsu, slug }) {
    const r = await chamar('/payment_check', { handle, order_nsu: orderNsu, transaction_nsu: transactionNsu, slug })
    const pago = r.success === true && r.paid === true
    return { pago, valor: Number.isInteger(r.amount) ? r.amount : null, metodo: typeof r.capture_method === 'string' ? r.capture_method : null }
}

// Diagnóstico para o painel: tenta criar um link de R$ 1,00 e devolve a resposta da InfinitePay
export async function testarInfinitePay(handle) {
    const pedidoTeste = {
        id: `teste${Date.now()}`,
        nome: 'Teste do painel',
        email: null,
        itens: [{ title: 'Teste de integração', size: null, quantidade: 1, price: 1 }],
    }
    try {
        const url = await criarLinkInfinitePay(pedidoTeste, handle)
        return { ok: true, mensagem: 'Link de teste criado com sucesso. A InfinitePay está funcionando.', url }
    } catch (error) {
        return {
            ok: false,
            status: error.status || null,
            mensagem: error.message,
            resposta: error.detalhes ?? null,
            chaveConfigurada: Boolean(process.env.INFINITEPAY_API_KEY),
        }
    }
}
