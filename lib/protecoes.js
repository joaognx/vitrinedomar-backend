import crypto from 'crypto'
import rateLimit from 'express-rate-limit'

// ---- Força bruta por conta (além do limite por IP) ----
// Depois de 8 senhas erradas para o mesmo e-mail em 15 minutos, a conta fica 15 minutos travada.
const JANELA_MS = 15 * 60 * 1000
const MAX_FALHAS = 8
const falhas = new Map() // email -> { n, desde, travadoAte }

export function contaTravada(email) {
    const f = falhas.get(email)
    return Boolean(f?.travadoAte && f.travadoAte > Date.now())
}

export function registrarFalhaLogin(email) {
    const agora = Date.now()
    let f = falhas.get(email)
    if (!f || agora - f.desde > JANELA_MS) f = { n: 0, desde: agora, travadoAte: 0 }
    f.n++
    if (f.n >= MAX_FALHAS) f.travadoAte = agora + JANELA_MS
    falhas.set(email, f)
    return f.travadoAte > agora
}

export function limparFalhasLogin(email) {
    falhas.delete(email)
}

// Limpa registros antigos de tempos em tempos
setInterval(() => {
    const agora = Date.now()
    for (const [email, f] of falhas) if (agora - f.desde > 2 * JANELA_MS && f.travadoAte < agora) falhas.delete(email)
}, JANELA_MS).unref()

// ---- Limites por IP ----
const mensagem = (texto) => ({ error: texto })
export const limitePedidos = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: Number(process.env.LIMITE_PEDIDOS_HORA) || 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: mensagem('Muitos pedidos em pouco tempo. Aguarde um pouco ou fale com a loja pelo WhatsApp.'),
})
// A página do Pix confere o pagamento a cada 5 segundos (180 consultas em 15 minutos)
export const limiteConsultas = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: mensagem('Muitas consultas em pouco tempo. Aguarde alguns minutos.'),
})

// ---- Código secreto do pedido ----
export const novoAcesso = () => crypto.randomBytes(16).toString('hex')

export function acessoConfere(pedido, recebido) {
    if (!pedido.acesso) return true // pedidos antigos, criados antes deste código existir
    const a = Buffer.from(String(pedido.acesso))
    const b = Buffer.from(String(recebido ?? ''))
    return a.length === b.length && crypto.timingSafeEqual(a, b)
}
