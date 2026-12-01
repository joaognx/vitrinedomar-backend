import express from 'express'
import prisma from '../lib/prisma.js'
import { autenticacaoOpcional, exigirLogin, exigirAdmin } from '../middleware/auth.js'
import { idValido, codigoPedido } from '../lib/util.js'
import { formatarProduto } from './produtosRoutes.js'
import { criarPreferencia, criarPagamentoPix, mercadoPagoAtivo } from '../lib/mercadopago.js'
import { criarLinkInfinitePay, MINIMO_INFINITEPAY } from '../lib/infinitepay.js'
import { gerarPixCopiaECola } from '../lib/pix.js'
import { lerConfig } from '../lib/config.js'
import { recursosPagamento } from '../lib/pagamentos.js'
import { sincronizarPagamento } from './pagamentosRoutes.js'
import { baixarPedido, devolverPedido, chaveTamanho } from '../lib/estoque.js'
import { formatarPedido, mudarStatus, cancelarPedidosAbandonados, STATUS_PEDIDO } from '../lib/pedidos.js'
import { notificarNovoPedido } from '../lib/notificacoes.js'
import { novoAcesso, acessoConfere, limitePedidos, limiteConsultas } from '../lib/protecoes.js'
import { registrar } from '../lib/log.js'

const router = express.Router()

const MAX_PEDIDOS_ABERTOS = 3
const METODOS_LOJA = ['DINHEIRO', 'PIX', 'CARTAO_CREDITO', 'CARTAO_DEBITO']

function texto(v, max = 200) {
    return String(v ?? '').trim().slice(0, max)
}

const arredondar = (v) => Math.round(v * 100) / 100

// Confere os itens recebidos e monta as linhas do pedido com preços do banco.
// `precoLivre` permite ao admin vender no balcão por outro preço.
async function montarItens(itensRecebidos, { precoLivre = false } = {}) {
    if (!Array.isArray(itensRecebidos) || itensRecebidos.length === 0) return { erro: 'Nenhum produto informado.' }
    if (itensRecebidos.length > 50) return { erro: 'Pedido com itens demais.' }

    const ids = [...new Set(itensRecebidos.map(i => i.produtoId).filter(idValido))]
    const produtos = (await prisma.produto.findMany({ where: { id: { in: ids } } })).map(p => formatarProduto(p, { admin: true }))
    const porId = new Map(produtos.map(p => [p.id, p]))

    const itens = []
    for (const item of itensRecebidos) {
        const produto = porId.get(item.produtoId)
        if (!produto || (!precoLivre && produto.ativo === false)) {
            return { erro: 'Um dos produtos da sacola não está mais disponível.' }
        }
        const quantidade = Number(item.quantidade)
        if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 99) return { erro: 'Quantidade inválida.' }

        let size = item.size ? chaveTamanho(item.size) : null
        if (produto.sizes.length > 0) {
            if (!size || !produto.sizes.includes(size)) return { erro: `Escolha um tamanho disponível para "${produto.title}".` }
        } else {
            size = null
        }

        let price = produto.price
        if (precoLivre && item.preco !== undefined && item.preco !== '') {
            price = Number(String(item.preco).replace(',', '.'))
            if (!Number.isFinite(price) || price < 0) return { erro: `Preço inválido para "${produto.title}".` }
            price = arredondar(price)
        }
        itens.push({
            produtoId: produto.id, title: produto.title, slug: produto.slug, image: produto.image,
            price, size, quantidade, custoUnitario: produto.custo ?? null,
        })
    }
    return { itens }
}

// Informa ao site quais formas de pagamento estão disponíveis.
router.get('/config', (req, res) => {
    res.json({ mercadoPago: mercadoPagoAtivo() })
})

// ---- Pedido feito pelo site ----
const METODOS_SITE = ['WHATSAPP', 'PIX', 'MERCADO_PAGO', 'INFINITEPAY']

router.post('/', limitePedidos, autenticacaoOpcional, async (req, res) => {
    const body = req.body || {}
    const metodo = METODOS_SITE.includes(body.metodo) ? body.metodo : 'WHATSAPP'
    const config = await lerConfig()
    const recursos = recursosPagamento(config)
    const entrega = body.entrega === 'ENTREGA' ? 'ENTREGA' : 'RETIRADA'

    const nome = texto(body.nome, 120)
    const telefone = texto(body.telefone, 30)
    const email = texto(body.email, 120).toLowerCase() || null
    const observacao = texto(body.observacao, 500) || null

    if (!nome) return res.status(400).json({ error: 'Informe seu nome.' })
    if (telefone.replace(/\D/g, '').length < 10) return res.status(400).json({ error: 'Informe um telefone com DDD.' })
    // Cada pedido separa as peças no estoque. Para ninguém "segurar" o estoque com pedidos falsos,
    // o mesmo telefone pode ter no máximo 3 pedidos aguardando pagamento.
    const digitos = telefone.replace(/\D/g, '').slice(-11)
    const emAberto = (await prisma.pedido.findMany({ where: { status: 'AGUARDANDO_PAGAMENTO' } }))
        .filter((p) => p.origem !== 'LOJA' && String(p.telefone || '').replace(/\D/g, '').slice(-11) === digitos)
    if (emAberto.length >= MAX_PEDIDOS_ABERTOS) {
        registrar('pedidos_em_aberto_demais', { telefone: `***${digitos.slice(-4)}` }, req)
        return res.status(429).json({ error: 'Você já tem pedidos aguardando pagamento. Conclua o pagamento deles ou fale com a loja pelo WhatsApp.' })
    }
    // Confere se a forma escolhida está ativa nos Dados da loja
    const indisponivel = { error: 'Essa forma de pagamento não está disponível no momento. Escolha outra.' }
    if (metodo === 'PIX' && !recursos.pix) return res.status(400).json(indisponivel)
    if (metodo === 'MERCADO_PAGO' && (recursos.cartao !== 'MERCADO_PAGO' || !mercadoPagoAtivo())) return res.status(400).json(indisponivel)
    if (metodo === 'INFINITEPAY' && recursos.cartao !== 'INFINITEPAY') return res.status(400).json(indisponivel)
    const usaMercadoPago = metodo === 'MERCADO_PAGO' || (metodo === 'PIX' && recursos.pix === 'MERCADO_PAGO')
    if (usaMercadoPago && !email) return res.status(400).json({ error: 'Informe seu e-mail para pagar online.' })

    let endereco = null
    if (entrega === 'ENTREGA') {
        const e = body.endereco || {}
        endereco = {
            cep: texto(e.cep, 9), rua: texto(e.rua), numero: texto(e.numero, 20),
            complemento: texto(e.complemento) || null, bairro: texto(e.bairro, 100),
            cidade: texto(e.cidade, 100), uf: texto(e.uf, 2).toUpperCase(),
        }
        const faltando = ['cep', 'rua', 'numero', 'bairro', 'cidade', 'uf'].filter(k => !endereco[k])
        if (faltando.length) return res.status(400).json({ error: 'Preencha o endereço completo para entrega.' })
    }

    // Os preços são sempre recalculados no servidor; o carrinho do navegador só informa ids e quantidades.
    if (!Array.isArray(body.itens) || body.itens.length === 0) return res.status(400).json({ error: 'Sua sacola está vazia.' })
    const { itens, erro } = await montarItens(body.itens)
    if (erro) return res.status(400).json({ error: erro })
    const total = arredondar(itens.reduce((s, i) => s + i.price * i.quantidade, 0))
    if (metodo === 'INFINITEPAY' && total < MINIMO_INFINITEPAY) {
        return res.status(400).json({ error: 'O pagamento com cartão é a partir de R$ 1,00. Escolha Pix ou "Combinar pelo WhatsApp".' })
    }

    let pedido = await prisma.pedido.create({
        data: {
            usuarioId: req.usuario?.id ?? null, origem: 'SITE',
            nome, telefone, email, entrega, endereco, observacao, itens, total, metodo,
            acesso: novoAcesso(),
        },
    })

    // Separa as peças no estoque; se faltar algo, o pedido não é criado.
    try {
        if (await baixarPedido(pedido, 'VENDA_SITE', nome)) {
            pedido = await prisma.pedido.update({ where: { id: pedido.id }, data: { estoqueBaixado: true } })
        }
    } catch (error) {
        await prisma.pedido.delete({ where: { id: pedido.id } })
        if (error.expose) return res.status(error.status).json({ error: `${error.message} Atualize a sacola e tente de novo.` })
        throw error
    }

    let checkoutUrl = null
    const codigo = codigoPedido(pedido.id)
    try {
        if (metodo === 'MERCADO_PAGO') {
            const pref = await criarPreferencia(pedido)
            checkoutUrl = pref.init_point
            pedido = await prisma.pedido.update({
                where: { id: pedido.id },
                data: { mpPreferenceId: pref.id, provedor: 'MERCADO_PAGO', checkoutUrl },
            })
        } else if (metodo === 'INFINITEPAY') {
            checkoutUrl = await criarLinkInfinitePay(pedido, config.infinitePayHandle)
            pedido = await prisma.pedido.update({ where: { id: pedido.id }, data: { provedor: 'INFINITEPAY', checkoutUrl } })
        } else if (metodo === 'PIX' && recursos.pix === 'MERCADO_PAGO') {
            const pix = await criarPagamentoPix(pedido, { codigo, loja: config.nome })
            pedido = await prisma.pedido.update({
                where: { id: pedido.id },
                data: { provedor: 'MERCADO_PAGO', mpPaymentId: pix.id, pixCopiaECola: pix.copiaECola, pixExpiraEm: pix.expiraEm },
            })
        } else if (metodo === 'PIX') {
            // Pix direto para a chave da loja: o código já sai com o valor e o número do pedido
            const copiaECola = gerarPixCopiaECola({
                chave: config.pixChave, nome: config.pixNome || config.nome, cidade: config.pixCidade || config.cidade,
                valor: pedido.total, txid: `VDM${codigo}`,
            })
            pedido = await prisma.pedido.update({ where: { id: pedido.id }, data: { provedor: 'CHAVE', pixCopiaECola: copiaECola } })
        }
    } catch (error) {
        console.error(`Erro ao iniciar pagamento (${metodo}):`, error.message, error.detalhes || '')
        await mudarStatus(pedido, 'CANCELADO', { usuarioNome: 'Automático (erro ao iniciar pagamento)' })
        return res.status(502).json({ error: 'Não foi possível iniciar o pagamento agora. Tente de novo ou escolha "Combinar pelo WhatsApp".' })
    }

    notificarNovoPedido(pedido)
    res.status(201).json({ pedido: formatarPedido(pedido), checkoutUrl })
})

// Pedidos do cliente logado.
router.get('/meus', exigirLogin, async (req, res) => {
    const pedidos = await prisma.pedido.findMany({
        where: { usuarioId: req.usuario.id },
        orderBy: { creationAt: 'desc' },
    })
    res.json(pedidos.map(formatarPedido))
})

// Só vê o pedido quem tem o link com o código secreto (?t=…), o dono logado ou um admin.
function podeVer(p, req) {
    if (acessoConfere(p, req.query.t)) return true
    if (req.usuario && (req.usuario.role === 'ADMIN' || (p.usuarioId && p.usuarioId === req.usuario.id))) return true
    registrar('pedido_sem_acesso', { pedido: p.id }, req)
    return false
}

// Dados para a página de pagamento do pedido (QR Code Pix). Sem dados pessoais.
const ultimaConsultaMP = new Map()
router.get('/:id/pagamento', limiteConsultas, autenticacaoOpcional, async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Pedido não encontrado.' })
    let p = await prisma.pedido.findUnique({ where: { id: req.params.id } })
    if (!p || p.origem === 'LOJA' || !podeVer(p, req)) return res.status(404).json({ error: 'Pedido não encontrado.' })

    // Pix do Mercado Pago: confere o status direto lá (no máximo a cada 10s), além do webhook
    if (p.status === 'AGUARDANDO_PAGAMENTO' && p.provedor === 'MERCADO_PAGO' && p.mpPaymentId && mercadoPagoAtivo()) {
        const agora = Date.now()
        if (agora - (ultimaConsultaMP.get(p.id) || 0) > 10000) {
            ultimaConsultaMP.set(p.id, agora)
            const atualizado = await sincronizarPagamento(p.mpPaymentId).catch(() => null)
            if (atualizado) p = atualizado
        }
    }
    res.json({
        id: p.id, codigo: codigoPedido(p.id), status: p.status, total: p.total, metodo: p.metodo,
        provedor: p.provedor || null, pixCopiaECola: p.pixCopiaECola || null, pixExpiraEm: p.pixExpiraEm || null,
        checkoutUrl: p.status === 'AGUARDANDO_PAGAMENTO' ? p.checkoutUrl || null : null,
        entrega: p.entrega, primeiroNome: String(p.nome).split(' ')[0],
        itens: p.itens.map(i => ({ title: i.title, size: i.size, quantidade: i.quantidade, price: i.price })),
    })
})

// Resumo público (sem dados pessoais) usado na página de retorno do pagamento.
router.get('/:id/resumo', limiteConsultas, autenticacaoOpcional, async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Pedido não encontrado.' })
    const p = await prisma.pedido.findUnique({ where: { id: req.params.id } })
    if (!p || !podeVer(p, req)) return res.status(404).json({ error: 'Pedido não encontrado.' })
    res.json({ id: p.id, codigo: codigoPedido(p.id), status: p.status, total: p.total, metodo: p.metodo })
})

// ---- Administração ----

router.get('/', exigirAdmin, async (req, res) => {
    await cancelarPedidosAbandonados().catch(() => {})
    const where = {}
    if (STATUS_PEDIDO.includes(req.query.status)) where.status = req.query.status
    let pedidos = await prisma.pedido.findMany({ where, orderBy: { creationAt: 'desc' } })
    if (req.query.origem === 'SITE') pedidos = pedidos.filter(p => p.origem !== 'LOJA')
    if (req.query.origem === 'LOJA') pedidos = pedidos.filter(p => p.origem === 'LOJA')
    res.json(pedidos.map(formatarPedido))
})

// Venda no balcão da loja física: já sai como entregue e dá baixa no estoque.
router.post('/balcao', exigirAdmin, async (req, res) => {
    const body = req.body || {}
    if (!METODOS_LOJA.includes(body.metodo)) return res.status(400).json({ error: 'Escolha a forma de pagamento.' })
    const { itens, erro } = await montarItens(body.itens, { precoLivre: true })
    if (erro) return res.status(400).json({ error: erro })

    const subtotal = arredondar(itens.reduce((s, i) => s + i.price * i.quantidade, 0))
    const desconto = Math.min(subtotal, Math.max(0, arredondar(Number(String(body.desconto ?? 0).replace(',', '.')) || 0)))
    const total = arredondar(subtotal - desconto)

    let pedido = await prisma.pedido.create({
        data: {
            origem: 'LOJA', status: 'ENTREGUE', metodo: body.metodo, entrega: 'RETIRADA',
            nome: texto(body.nome, 120) || 'Cliente da loja', telefone: texto(body.telefone, 30),
            email: null, observacao: texto(body.observacao, 500) || null,
            itens, total, desconto: desconto || null,
        },
    })
    try {
        if (await baixarPedido(pedido, 'VENDA_LOJA', req.usuario.nome)) {
            pedido = await prisma.pedido.update({ where: { id: pedido.id }, data: { estoqueBaixado: true } })
        }
    } catch (error) {
        await prisma.pedido.delete({ where: { id: pedido.id } })
        throw error
    }
    res.status(201).json(formatarPedido(pedido))
})

router.patch('/:id/status', exigirAdmin, async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Pedido não encontrado.' })
    if (!STATUS_PEDIDO.includes(req.body.status)) return res.status(400).json({ error: 'Status inválido.' })
    const pedido = await prisma.pedido.findUnique({ where: { id: req.params.id } })
    if (!pedido) return res.status(404).json({ error: 'Pedido não encontrado.' })
    const atualizado = await mudarStatus(pedido, req.body.status, { usuarioNome: req.usuario.nome })
    res.json(formatarPedido(atualizado))
})

// Excluir (ex.: pedidos de teste). Devolve as peças ao estoque antes.
router.delete('/:id', exigirAdmin, async (req, res) => {
    if (!idValido(req.params.id)) return res.status(404).json({ error: 'Pedido não encontrado.' })
    const pedido = await prisma.pedido.findUnique({ where: { id: req.params.id } })
    if (!pedido) return res.status(404).json({ error: 'Pedido não encontrado.' })
    if (pedido.estoqueBaixado) await devolverPedido(pedido, req.usuario.nome, 'Pedido excluído')
    await prisma.pedido.delete({ where: { id: pedido.id } })
    res.json({ ok: true })
})

export default router
