// Uso: npm run criar-admin -- email@exemplo.com "senha-forte" "Nome"
// Cria um usuário administrador, ou promove a admin uma conta que já existe.
import 'dotenv/config'
import bcrypt from 'bcryptjs'
import prisma from '../lib/prisma.js'

const [email, senha, nome = 'Administração'] = process.argv.slice(2)

if (!email || !senha || senha.length < 8) {
    console.error('Uso: npm run criar-admin -- email@exemplo.com "senha (mín. 8 caracteres)" "Nome"')
    process.exit(1)
}

const passwordHash = await bcrypt.hash(senha, 10)
const usuario = await prisma.usuario.upsert({
    where: { email: email.toLowerCase() },
    update: { role: 'ADMIN', passwordHash, emailVerificado: true },
    create: { email: email.toLowerCase(), name: nome, passwordHash, role: 'ADMIN', emailVerificado: true },
})
console.log(`Admin pronto: ${usuario.email}`)
await prisma.$disconnect()
