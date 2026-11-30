import nodemailer from 'nodemailer'

// Envio pelo Gmail da loja usando uma "senha de app".
// Sem EMAIL_USER/EMAIL_APP_PASSWORD, a verificação por e-mail fica desligada.
export function emailAtivo() {
  return Boolean(process.env.EMAIL_USER && process.env.EMAIL_APP_PASSWORD)
}

let transporte = null
function obterTransporte() {
  if (!transporte) {
    transporte = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_APP_PASSWORD.replace(/\s+/g, '') },
    })
  }
  return transporte
}

const ASSUNTOS = {
  VERIFICAR: 'Seu código para confirmar o cadastro',
  REDEFINIR: 'Seu código para redefinir a senha',
}

export async function enviarCodigo(para, codigo, finalidade) {
  const acao = finalidade === 'REDEFINIR' ? 'redefinir sua senha' : 'confirmar seu cadastro'
  const html = `
  <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#333">
    <h2 style="color:#1a365d;margin:0 0 16px">Vitrine do Mar</h2>
    <p>Use o código abaixo para ${acao}:</p>
    <p style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#1a365d;background:#f4f7fb;padding:16px;text-align:center;border-radius:8px">${codigo}</p>
    <p style="color:#666;font-size:14px">O código vale por 15 minutos. Se você não pediu isso, pode ignorar este e-mail.</p>
  </div>`
  await obterTransporte().sendMail({
    from: `"Vitrine do Mar" <${process.env.EMAIL_USER}>`,
    to: para,
    subject: `${ASSUNTOS[finalidade] || 'Seu código'}: ${codigo}`,
    text: `Seu código para ${acao} na Vitrine do Mar: ${codigo}\nEle vale por 15 minutos.`,
    html,
  })
}
