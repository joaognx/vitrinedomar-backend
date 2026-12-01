import { mercadoPagoAtivo } from './mercadopago.js'

// Quais formas de pagamento online o site oferece agora, conforme os Dados da loja.
// pix: 'CHAVE' | 'MERCADO_PAGO' | null   ·   cartao: 'MERCADO_PAGO' | 'INFINITEPAY' | null
export function recursosPagamento(config) {
    const mp = mercadoPagoAtivo()
    let pix = null
    if (config.pixProvedor === 'MERCADO_PAGO' && mp) pix = 'MERCADO_PAGO'
    else if (config.pixProvedor !== 'DESLIGADO' && config.pixChave) pix = 'CHAVE'

    let cartao = null
    if (config.cartaoProvedor === 'INFINITEPAY' && config.infinitePayHandle) cartao = 'INFINITEPAY'
    else if (config.cartaoProvedor === 'MERCADO_PAGO' && mp) cartao = 'MERCADO_PAGO'

    return { pix, cartao, mercadoPago: mp }
}
