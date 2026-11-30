import { PrismaClient } from '@prisma/client'

// Uma única instância compartilhada por todas as rotas.
const prisma = new PrismaClient()

export default prisma
