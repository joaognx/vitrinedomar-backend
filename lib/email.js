import nodemailer from 'nodemailer'

// Envio dos códigos por e-mail.
//
// Recomendado: Brevo (API pela web, funciona no plano gratuito do Render).
//   EMAIL_USER    = e-mail remetente, verificado no Brevo (ex.: o Gmail da loja)
//   BREVO_API_KEY = chave de API do Brevo
//
// Alternativa: Gmail por SMTP (EMAIL_USER + EMAIL_APP_PASSWORD). Só funciona em
// servidores que liberam SMTP. O plano gratuito do Render bloqueia esse envio.

const LIMITE_MS = 15000

export function emailAtivo() {
  return Boolean(process.env.EMAIL_USER && (process.env.BREVO_API_KEY || process.env.EMAIL_APP_PASSWORD))
}

const ASSUNTOS = {
  VERIFICAR: 'Seu código para confirmar o cadastro',
  REDEFINIR: 'Seu código para redefinir a senha',
}

function montarMensagem(codigo, finalidade) {
  const acao = finalidade === 'REDEFINIR' ? 'redefinir sua senha' : 'confirmar seu cadastro'
  return {
    assunto: `${ASSUNTOS[finalidade] || 'Seu código'}: ${codigo}`,
    texto: `Seu código para ${acao} na Vitrine do Mar: ${codigo}\nEle vale por 15 minutos.`,
    html: `
  <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#333">
    <h2 style="color:#1a365d;margin:0 0 16px">Vitrine do Mar</h2>
    <p>Use o código abaixo para ${acao}:</p>
    <p style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#1a365d;background:#f4f7fb;padding:16px;text-align:center;border-radius:8px">${codigo}</p>
    <p style="color:#666;font-size:14px">O código vale por 15 minutos. Se você não pediu isso, pode ignorar este e-mail.</p>
  </div>`,
  }
}

// Moldura padrão dos e-mails da loja
export function moldura(conteudo) {
  return `
  <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#333;line-height:1.5">
    <h2 style="color:#1a365d;margin:0 0 16px">Vitrine do Mar</h2>
    ${conteudo}
  </div>`
}

async function enviarPorBrevo(para, msg) {
  const resposta = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': process.env.BREVO_API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      sender: { name: 'Vitrine do Mar', email: process.env.EMAIL_USER },
      to: [{ email: para }],
      subject: msg.assunto,
      htmlContent: msg.html,
      textContent: msg.texto,
    }),
    signal: AbortSignal.timeout(LIMITE_MS),
  })
  if (!resposta.ok) {
    const corpo = await resposta.text().catch(() => '')
    throw new Error(`Brevo respondeu ${resposta.status}: ${corpo.slice(0, 300)}`)
  }
}

let transporte = null
async function enviarPorSmtp(para, msg) {
  if (!transporte) {
    transporte = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_APP_PASSWORD.replace(/\s+/g, '') },
      // Sem estes limites, um servidor que bloqueia SMTP deixa o cadastro preso por minutos.
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: LIMITE_MS,
    })
  }
  await transporte.sendMail({
    from: `"Vitrine do Mar" <${process.env.EMAIL_USER}>`,
    to: para,
    subject: msg.assunto,
    text: msg.texto,
    html: msg.html,
  })
}

// Garante uma resposta em até 20s, qualquer que seja o motivo da demora.
export function comLimite(promessa, ms = 20000) {
  let timer
  const limite = new Promise((_, rejeitar) => {
    timer = setTimeout(() => rejeitar(new Error(`Envio de e-mail passou de ${ms / 1000}s`)), ms)
  })
  return Promise.race([promessa, limite]).finally(() => clearTimeout(timer))
}

// Envia um e-mail qualquer: { assunto, html, texto }
export async function enviarEmail(para, msg) {
  const envio = process.env.BREVO_API_KEY ? enviarPorBrevo(para, msg) : enviarPorSmtp(para, msg)
  return comLimite(envio)
}

export async function enviarCodigo(para, codigo, finalidade) {
  return enviarEmail(para, montarMensagem(codigo, finalidade))
}
