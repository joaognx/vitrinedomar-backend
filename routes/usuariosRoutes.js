import express from 'express'
import prisma from '../lib/prisma.js'
import { exigirAdmin } from '../middleware/auth.js'
import { idValido } from '../lib/util.js'
import { registrar } from '../lib/log.js'

const router = express.Router()
router.use(exigirAdmin)

const publico = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, creationAt: u.creationAt })

// Clientes cadastrados, com quantidade e valor dos pedidos
router.get('/clientes', async (req, res) => {
    const busca = String(req.query.busca ?? '').trim().toLowerCase()
    const [clientes, pedidos] = await Promise.all([
        prisma.usuario.findMany({ where: { role: 'CLIENTE' }, orderBy: { creationAt: 'desc' } }),
        prisma.pedido.findMany({ where: { usuarioId: { not: null } } }),
    ])
    const porCliente = new Map()
    for (const p of pedidos) {
        if (!p.usuarioId) continue
        const atual = porCliente.get(p.usuarioId) || { pedidos: 0, total: 0, ultimo: null }
        atual.pedidos++
        if (p.status !== 'CANCELADO') atual.total = Math.round((atual.total + p.total) * 100) / 100
        if (!atual.ultimo || p.creationAt > atual.ultimo) atual.ultimo = p.creationAt
        porCliente.set(p.usuarioId, atual)
    }
    const lista = clientes
        .filter(c => !busca || c.name.toLowerCase().includes(busca) || c.email.includes(busca) || (c.phone || '').includes(busca))
        .map(c => ({
            ...publico(c),
            emailVerificado: c.emailVerificado !== false,
            ...(porCliente.get(c.id) || { pedidos: 0, total: 0, ultimo: null }),
        }))
    res.json(lista)
})

// Exclui a conta de um cliente (os pedidos continuam no histórico, sem vínculo com a conta).
router.delete('/clientes/:id', async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Cliente não encontrado.' })
    const usuario = await prisma.usuario.findUnique({ where: { id: req.params.id } })
    if (!usuario || usuario.role !== 'CLIENTE') return res.status(404).json({ error: 'Cliente não encontrado.' })
    await prisma.pedido.updateMany({ where: { usuarioId: usuario.id }, data: { usuarioId: null } })
    await prisma.usuario.delete({ where: { id: usuario.id } })
    res.json({ ok: true })
})

router.get('/admins', async (req, res) => {
    const admins = await prisma.usuario.findMany({ where: { role: 'ADMIN' }, orderBy: { creationAt: 'asc' } })
    res.json(admins.map(publico))
})

// Promove a admin uma conta que já existe (a pessoa se cadastra no site antes).
router.post('/admins', async (req, res) => {
    const email = String(req.body.email ?? '').trim().toLowerCase()
    if (!email) return res.status(400).json({ error: 'Informe o e-mail da conta.' })
    const usuario = await prisma.usuario.findUnique({ where: { email } })
    if (!usuario) {
        return res.status(404).json({ error: 'Não existe conta com esse e-mail. Peça para a pessoa criar uma conta no site primeiro.' })
    }
    if (usuario.emailVerificado === false) {
        return res.status(400).json({ error: 'Essa pessoa ainda não confirmou o e-mail. Peça para ela concluir o cadastro.' })
    }
    if (usuario.role === 'ADMIN') return res.status(409).json({ error: 'Essa conta já é admin.' })
    const atualizado = await prisma.usuario.update({ where: { id: usuario.id }, data: { role: 'ADMIN' } })
    registrar('admin_adicionado', { alvo: usuario.id }, req)
    res.status(201).json(publico(atualizado))
})

router.delete('/admins/:id', async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Conta não encontrada.' })
    if (req.params.id === req.usuario.id) {
        return res.status(400).json({ error: 'Você não pode remover o seu próprio acesso de admin.' })
    }
    const usuario = await prisma.usuario.findUnique({ where: { id: req.params.id } })
    if (!usuario || usuario.role !== 'ADMIN') return res.status(404).json({ error: 'Admin não encontrado.' })
    const atualizado = await prisma.usuario.update({ where: { id: usuario.id }, data: { role: 'CLIENTE', sessaoVersao: (usuario.sessaoVersao ?? 0) + 1 } })
    registrar('admin_removido', { alvo: usuario.id }, req)
    res.json(publico(atualizado))
})

export default router
