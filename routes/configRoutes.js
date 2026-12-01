import express from 'express'
import prisma from '../lib/prisma.js'
import { exigirAdmin } from '../middleware/auth.js'
import { lerConfig, CAMPOS_CONFIG, CAMPOS_PRIVADOS } from '../lib/config.js'
import { emailAtivo } from '../lib/email.js'
import { recursosPagamento } from '../lib/pagamentos.js'
import { normalizarChave, gerarPixCopiaECola, TIPOS_CHAVE, textoPix } from '../lib/pix.js'
import { testarInfinitePay } from '../lib/infinitepay.js'

const router = express.Router()

// Público: dados que aparecem no site (rodapé, contato, páginas legais) e as formas de pagamento ativas
router.get('/', async (req, res) => {
    const config = await lerConfig()
    const recursos = { ...recursosPagamento(config), verificacaoEmail: emailAtivo() }
    for (const campo of CAMPOS_PRIVADOS) delete config[campo]
    res.json({ ...config, recursos })
})

router.get('/admin', exigirAdmin, async (req, res) => {
    const config = await lerConfig()
    res.json({
        ...config,
        recursos: recursosPagamento(config),
        integracoes: {
            mercadoPago: Boolean(process.env.MP_ACCESS_TOKEN),
            infinitePayChave: Boolean(process.env.INFINITEPAY_API_KEY),
        },
    })
})

// Código Pix da loja para um valor (usado na venda do balcão)
router.get('/pix', exigirAdmin, async (req, res) => {
    const config = await lerConfig()
    if (!config.pixChave) return res.status(400).json({ error: 'Cadastre a chave Pix em Dados da loja → Pagamentos.' })
    const valor = Math.round(Number(req.query.valor) * 100) / 100
    if (!Number.isFinite(valor) || valor <= 0) return res.status(400).json({ error: 'Valor inválido.' })
    res.json({
        copiaECola: gerarPixCopiaECola({
            chave: config.pixChave, nome: config.pixNome || config.nome, cidade: config.pixCidade || config.cidade,
            valor, txid: String(req.query.txid || 'BALCAO'),
        }),
    })
})

// Botão "Testar InfinitePay" do painel: mostra a resposta exata da InfinitePay
router.post('/infinitepay/teste', exigirAdmin, async (req, res) => {
    const config = await lerConfig()
    if (!config.infinitePayHandle) return res.status(400).json({ error: 'Cadastre a InfiniteTag e salve antes de testar.' })
    res.json(await testarInfinitePay(config.infinitePayHandle))
})

const OPCOES = {
    pixProvedor: ['CHAVE', 'MERCADO_PAGO', 'DESLIGADO'],
    cartaoProvedor: ['MERCADO_PAGO', 'INFINITEPAY', 'DESLIGADO'],
}

router.put('/', exigirAdmin, async (req, res) => {
    const data = {}
    for (const campo of CAMPOS_CONFIG) {
        if (req.body[campo] === undefined) continue
        data[campo] = String(req.body[campo] ?? '').trim().slice(0, 300)
    }
    if (data.whatsapp !== undefined) {
        let d = data.whatsapp.replace(/\D/g, '')
        if (d && d.length <= 11) d = '55' + d
        if (d && (d.length < 12 || d.length > 13)) return res.status(400).json({ error: 'WhatsApp inválido. Use DDD + número.' })
        data.whatsapp = d
    }
    if (data.instagram !== undefined) data.instagram = data.instagram.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/$/, '')
    for (const campo of ['email', 'emailNotificacoes']) {
        if (data[campo] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data[campo])) return res.status(400).json({ error: 'E-mail inválido.' })
    }
    if (data.uf !== undefined) data.uf = data.uf.toUpperCase().slice(0, 2)

    // ---- Pagamentos ----
    for (const [campo, validos] of Object.entries(OPCOES)) {
        if (data[campo] !== undefined && !validos.includes(data[campo])) return res.status(400).json({ error: 'Opção de pagamento inválida.' })
    }
    if (data.pixChave !== undefined || data.pixTipoChave !== undefined) {
        const atual = await lerConfig()
        const tipo = data.pixTipoChave ?? atual.pixTipoChave
        const chave = data.pixChave ?? atual.pixChave
        if (chave) {
            if (!TIPOS_CHAVE.includes(tipo)) return res.status(400).json({ error: 'Escolha o tipo da chave Pix.' })
            const normalizada = normalizarChave(tipo, chave)
            if (!normalizada) return res.status(400).json({ error: `Chave Pix inválida para o tipo ${tipo.toLowerCase()}.` })
            data.pixChave = normalizada
        }
    }
    if (data.pixNome !== undefined) data.pixNome = textoPix(data.pixNome, 25)
    if (data.pixCidade !== undefined) data.pixCidade = textoPix(data.pixCidade, 15)
    if (data.infinitePayHandle !== undefined) {
        data.infinitePayHandle = data.infinitePayHandle.replace(/^\$/, '').trim().toLowerCase()
        if (data.infinitePayHandle && !/^[a-z0-9._-]{2,60}$/.test(data.infinitePayHandle)) {
            return res.status(400).json({ error: 'InfiniteTag inválida. Use só a tag, sem o $ (ex.: vitrinedomar).' })
        }
    }

    await prisma.configLoja.upsert({ where: { chave: 'loja' }, update: data, create: { chave: 'loja', ...data } })
    const config = await lerConfig()
    res.json({ ...config, recursos: recursosPagamento(config) })
})

export default router
