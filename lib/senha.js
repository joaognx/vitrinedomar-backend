// Regras de senha do cadastro e da troca de senha.
const COMUNS = new Set([
  '12345678', '123456789', '1234567890', '87654321', '11111111', '00000000', '12121212', '11223344',
  '12341234', '123123123', 'password', 'password1', 'senha123', 'senha1234', 'senhasenha', 'qwerty123',
  'qwertyuiop', 'abc12345', 'abcd1234', 'a1b2c3d4', 'iloveyou', 'teamo123', 'brasil123', 'mudar123',
  'admin123', 'admin1234', 'administrador', 'flamengo1', 'corinthians1', 'palmeiras1', 'vitrine123',
  'vitrinedomar', 'vitrine1', 'praia123', 'biquini123', 'q1w2e3r4', '1q2w3e4r', '1qaz2wsx', 'aa123456',
  'asdf1234', 'zxcvbnm1', 'gabriel1', 'mariana1', 'jesus123', 'deus1234', 'amor1234', 'familia1',
])

export function validarSenha(senha, { email = '', nome = '' } = {}) {
  const s = String(senha ?? '')
  if (s.length < 8) return 'A senha deve ter pelo menos 8 caracteres.'
  if (s.length > 100) return 'A senha é longa demais.'
  if (!/[A-Za-zÀ-ÿ]/.test(s) || !/\d/.test(s)) return 'A senha deve ter letras e números.'
  const minuscula = s.toLowerCase()
  if (COMUNS.has(minuscula)) return 'Essa senha é muito comum. Escolha outra.'
  if (/^(.)\1+$/.test(s)) return 'A senha não pode ser um caractere repetido.'
  const usuarioEmail = String(email).split('@')[0].toLowerCase()
  if (usuarioEmail.length >= 4 && minuscula.includes(usuarioEmail)) return 'A senha não pode conter o seu e-mail.'
  const primeiroNome = String(nome).trim().split(/\s+/)[0]?.toLowerCase() || ''
  if (primeiroNome.length >= 4 && minuscula.includes(primeiroNome)) return 'A senha não pode conter o seu nome.'
  return null
}
