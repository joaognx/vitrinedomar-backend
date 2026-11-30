import crypto from 'crypto'
import prisma from './prisma.js'
import { enviarCodigo } from './email.js'

const VALIDADE_MIN = 15
const INTERVALO_REENVIO_S = 60
const MAX_TENTATIVAS = 5

function hash(usuarioId, codigo) {
  return crypto.createHash('sha256').update(`${usuarioId}:${codigo}:${process.env.JWT_SECRET}`).digest('hex')
}

// Gera um código de 6 dígitos, salva o hash e envia por e-mail.
export async function gerarEEnviarCodigo(usuario, finalidade, { ignorarIntervalo = false } = {}) {
  if (!ignorarIntervalo && usuario.codigoEnviadoEm) {
    const passou = (Date.now() - new Date(usuario.codigoEnviadoEm).getTime()) / 1000
    if (passou < INTERVALO_REENVIO_S) {
      const erro = new Error(`Aguarde ${Math.ceil(INTERVALO_REENVIO_S - passou)} segundos para pedir um novo código.`)
      erro.status = 429
      throw erro
    }
  }
  const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, '0')
  await prisma.usuario.update({
    where: { id: usuario.id },
    data: {
      codigoHash: hash(usuario.id, codigo),
      codigoFinalidade: finalidade,
      codigoExpira: new Date(Date.now() + VALIDADE_MIN * 60 * 1000),
      codigoTentativas: 0,
      codigoEnviadoEm: new Date(),
    },
  })
  await enviarCodigo(usuario.email, codigo, finalidade)
}

// Retorna null se o código confere, ou a mensagem de erro.
export async function conferirCodigo(usuario, codigo, finalidade) {
  if (!usuario?.codigoHash || usuario.codigoFinalidade !== finalidade) {
    return 'Peça um novo código.'
  }
  if (new Date(usuario.codigoExpira) < new Date()) return 'O código expirou. Peça um novo.'
  if ((usuario.codigoTentativas ?? 0) >= MAX_TENTATIVAS) return 'Muitas tentativas erradas. Peça um novo código.'

  const recebido = hash(usuario.id, String(codigo ?? '').replace(/\D/g, ''))
  const iguais = crypto.timingSafeEqual(Buffer.from(recebido), Buffer.from(usuario.codigoHash))
  if (!iguais) {
    await prisma.usuario.update({
      where: { id: usuario.id },
      data: { codigoTentativas: (usuario.codigoTentativas ?? 0) + 1 },
    })
    return 'Código incorreto.'
  }
  return null
}

export const LIMPAR_CODIGO = {
  codigoHash: null, codigoFinalidade: null, codigoExpira: null, codigoTentativas: null, codigoEnviadoEm: null,
}
