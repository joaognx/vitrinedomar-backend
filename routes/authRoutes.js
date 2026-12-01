import express from 'express'
import bcrypt from 'bcryptjs'
import rateLimit from 'express-rate-limit'
import prisma from '../lib/prisma.js'
import { gerarToken, exigirLogin } from '../middleware/auth.js'
import { validarSenha } from '../lib/senha.js'
import { emailAtivo, enviarEmail, moldura } from '../lib/email.js'
import { registrar } from '../lib/log.js'
import { contaTravada, registrarFalhaLogin, limparFalhasLogin } from '../lib/protecoes.js'
import { gerarEEnviarCodigo, conferirCodigo, LIMPAR_CODIGO } from '../lib/codigo.js'

const router = express.Router()

// Evita tentativas de senha/código em massa.
const limitador = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' },
})

function usuarioPublico(u) {
    return { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role }
}

const sessao = (u, req) => ({ token: gerarToken(u, { lembrar: req?.body?.lembrar === true }), usuario: usuarioPublico(u) })
const emailValido = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 120
const lerEmail = (body) => String(body?.email ?? '').trim().toLowerCase()

// Envia o código sem estourar erro se já houver um recente (o cliente pode usar o anterior).
async function enviarSePossivel(usuario, finalidade) {
    try {
        await gerarEEnviarCodigo(usuario, finalidade)
    } catch (error) {
        if (error.status !== 429) throw error
    }
}

async function avisarContaExistente(usuario) {
    const site = (process.env.FRONTEND_URL || '').replace(/\/$/, '')
    await enviarEmail(usuario.email, {
        assunto: 'Você já tem uma conta na Vitrine do Mar',
        texto: `Alguém tentou criar uma conta com este e-mail, mas você já tem cadastro. Para entrar, use sua senha${site ? ` em ${site}/login` : ''}. Se esqueceu, use "Esqueci minha senha". Se não foi você, pode ignorar este aviso.`,
        html: moldura(`<p>Alguém tentou criar uma conta com este e-mail, mas <strong>você já tem cadastro</strong> na loja.</p>
            <p>Para entrar, use sua senha${site ? ` em <a href="${site}/login">${site}/login</a>` : ''}. Se esqueceu, clique em <strong>Esqueci minha senha</strong> na tela de entrada.</p>
            <p style="color:#666;font-size:14px">Se não foi você, pode ignorar este aviso: nada foi alterado na sua conta.</p>`),
    })
}

router.get('/config', (req, res) => {
    res.json({ verificacaoEmail: emailAtivo() })
})

router.post('/cadastro', limitador, async (req, res) => {
    const name = String(req.body.name ?? '').trim().slice(0, 120)
    const email = lerEmail(req.body)
    const phone = String(req.body.phone ?? '').trim().slice(0, 30) || null
    const password = String(req.body.password ?? '')

    if (!name) return res.status(400).json({ error: 'Informe seu nome.' })
    if (!emailValido(email)) return res.status(400).json({ error: 'E-mail inválido.' })
    const erroSenha = validarSenha(password, { email, nome: name })
    if (erroSenha) return res.status(400).json({ error: erroSenha })

    const passwordHash = await bcrypt.hash(password, 10)
    const existente = await prisma.usuario.findUnique({ where: { email } })

    if (existente && existente.emailVerificado !== false) {
        // Com e-mail ativo, a resposta é igual à de um cadastro novo (não revela quem tem conta);
        // o dono do e-mail recebe um aviso explicando o que fazer.
        if (emailAtivo()) {
            registrar('cadastro_email_existente', { email }, req)
            avisarContaExistente(existente).catch((e) => console.error('Erro ao enviar e-mail:', e.message))
            return res.status(201).json({ verificacaoPendente: true, email })
        }
        return res.status(409).json({ error: 'Já existe uma conta com esse e-mail. Tente entrar ou recuperar a senha.' })
    }

    // Sem e-mail configurado, o cadastro funciona direto (sem código).
    if (!emailAtivo()) {
        const usuario = existente
            ? await prisma.usuario.update({ where: { id: existente.id }, data: { name, phone, passwordHash, emailVerificado: true } })
            : await prisma.usuario.create({ data: { name, email, phone, passwordHash, emailVerificado: true } })
        return res.status(201).json(sessao(usuario, req))
    }

    // Cadastro ainda não confirmado com o mesmo e-mail: atualiza os dados e reenvia o código.
    const usuario = existente
        ? await prisma.usuario.update({ where: { id: existente.id }, data: { name, phone, passwordHash } })
        : await prisma.usuario.create({ data: { name, email, phone, passwordHash, emailVerificado: false } })

    try {
        await enviarSePossivel(usuario, 'VERIFICAR')
    } catch (error) {
        console.error('Erro ao enviar e-mail:', error.message)
        if (!existente) await prisma.usuario.delete({ where: { id: usuario.id } })
        return res.status(502).json({ error: 'Não foi possível enviar o código para esse e-mail. Confira o endereço e tente novamente.' })
    }
    res.status(201).json({ verificacaoPendente: true, email })
})

router.post('/verificar', limitador, async (req, res) => {
    const email = lerEmail(req.body)
    const usuario = await prisma.usuario.findUnique({ where: { email } })
    if (!usuario || usuario.emailVerificado !== false) {
        return res.status(400).json({ error: 'Não há cadastro aguardando confirmação para esse e-mail.' })
    }
    const erro = await conferirCodigo(usuario, req.body.codigo, 'VERIFICAR')
    if (erro) return res.status(400).json({ error: erro })

    const verificado = await prisma.usuario.update({
        where: { id: usuario.id },
        data: { emailVerificado: true, ...LIMPAR_CODIGO },
    })
    res.json(sessao(verificado, req))
})

router.post('/reenviar-codigo', limitador, async (req, res) => {
    const email = lerEmail(req.body)
    const usuario = await prisma.usuario.findUnique({ where: { email } })
    if (usuario && usuario.emailVerificado === false && emailAtivo()) {
        try {
            await gerarEEnviarCodigo(usuario, 'VERIFICAR')
        } catch (error) {
            if (error.status === 429) return res.status(429).json({ error: error.message })
            console.error('Erro ao enviar e-mail:', error.message)
            return res.status(502).json({ error: 'Não foi possível enviar o código agora.' })
        }
    }
    res.json({ ok: true })
})

router.post('/login', limitador, async (req, res) => {
    const email = lerEmail(req.body)
    const password = String(req.body.password ?? '')
    if (contaTravada(email)) {
        registrar('login_bloqueado', { email }, req)
        return res.status(429).json({ error: 'Muitas tentativas para esta conta. Aguarde 15 minutos ou use "Esqueci minha senha".' })
    }
    const usuario = await prisma.usuario.findUnique({ where: { email } })

    if (!usuario || !(await bcrypt.compare(password, usuario.passwordHash))) {
        const travou = registrarFalhaLogin(email)
        registrar(travou ? 'conta_travada' : 'login_falhou', { email }, req)
        return res.status(401).json({ error: 'E-mail ou senha incorretos.' })
    }
    limparFalhasLogin(email)

    if (usuario.emailVerificado === false) {
        if (!emailAtivo()) {
            const liberado = await prisma.usuario.update({ where: { id: usuario.id }, data: { emailVerificado: true } })
            return res.json(sessao(liberado, req))
        }
        try {
            await enviarSePossivel(usuario, 'VERIFICAR')
        } catch (error) {
            console.error('Erro ao enviar e-mail:', error.message)
        }
        return res.status(403).json({
            error: 'Confirme seu e-mail para entrar. Enviamos um código para você.',
            verificacaoPendente: true,
            email,
        })
    }
    res.json(sessao(usuario, req))
})

// Esqueci minha senha: envia um código para o e-mail.
router.post('/esqueci-senha', limitador, async (req, res) => {
    if (!emailAtivo()) {
        return res.status(503).json({ error: 'Recuperação de senha indisponível no momento. Fale com a loja pelo WhatsApp.' })
    }
    const email = lerEmail(req.body)
    const usuario = await prisma.usuario.findUnique({ where: { email } })
    // Responde igual mesmo se o e-mail não existir, para não revelar quem tem conta.
    if (usuario) {
        try {
            await gerarEEnviarCodigo(usuario, 'REDEFINIR')
        } catch (error) {
            if (error.status === 429) return res.status(429).json({ error: error.message })
            console.error('Erro ao enviar e-mail:', error.message)
            return res.status(502).json({ error: 'Não foi possível enviar o código agora.' })
        }
    }
    res.json({ ok: true })
})

router.post('/redefinir-senha', limitador, async (req, res) => {
    const email = lerEmail(req.body)
    const password = String(req.body.password ?? '')
    const usuario = await prisma.usuario.findUnique({ where: { email } })
    if (!usuario) return res.status(400).json({ error: 'Código incorreto.' })

    const erroSenha = validarSenha(password, { email, nome: usuario.name })
    if (erroSenha) return res.status(400).json({ error: erroSenha })

    const erro = await conferirCodigo(usuario, req.body.codigo, 'REDEFINIR')
    if (erro) return res.status(400).json({ error: erro })

    const atualizado = await prisma.usuario.update({
        where: { id: usuario.id },
        // Quem recebeu o código provou que é dono do e-mail.
        data: {
            passwordHash: await bcrypt.hash(password, 10),
            emailVerificado: true,
            sessaoVersao: (usuario.sessaoVersao ?? 0) + 1, // derruba logins antigos
            ...LIMPAR_CODIGO,
        },
    })
    limparFalhasLogin(email)
    registrar('senha_redefinida', { usuario: usuario.id }, req)
    res.json(sessao(atualizado, req))
})

router.get('/eu', exigirLogin, async (req, res) => {
    const usuario = await prisma.usuario.findUnique({ where: { id: req.usuario.id } })
    if (!usuario) return res.status(401).json({ error: 'Sessão expirada.' })
    res.json(usuarioPublico(usuario))
})

router.put('/eu', exigirLogin, async (req, res) => {
    const atual = await prisma.usuario.findUnique({ where: { id: req.usuario.id } })
    if (!atual) return res.status(401).json({ error: 'Sessão expirada.' })
    const data = {}
    if (req.body.name !== undefined) {
        const name = String(req.body.name).trim().slice(0, 120)
        if (!name) return res.status(400).json({ error: 'Informe seu nome.' })
        data.name = name
    }
    if (req.body.phone !== undefined) data.phone = String(req.body.phone).trim().slice(0, 30) || null
    if (req.body.password) {
        if (!(await bcrypt.compare(String(req.body.senhaAtual ?? ''), atual.passwordHash))) {
            return res.status(400).json({ error: 'Senha atual incorreta.' })
        }
        const erroSenha = validarSenha(req.body.password, { email: atual.email, nome: data.name ?? atual.name })
        if (erroSenha) return res.status(400).json({ error: erroSenha })
        data.passwordHash = await bcrypt.hash(String(req.body.password), 10)
        data.sessaoVersao = (atual.sessaoVersao ?? 0) + 1 // sai de todos os outros aparelhos
    }
    const usuario = await prisma.usuario.update({ where: { id: req.usuario.id }, data })
    if (data.passwordHash) {
        registrar('senha_alterada', {}, req)
        // Este aparelho continua conectado com um novo acesso
        return res.json({ ...usuarioPublico(usuario), token: gerarToken(usuario, { lembrar: req.body.lembrar === true }) })
    }
    res.json(usuarioPublico(usuario))
})

export default router
