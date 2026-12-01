import express from 'express'
import prisma from '../lib/prisma.js'
import { exigirAdmin } from '../middleware/auth.js'
import { codigoPedido } from '../lib/util.js'
import { intervaloDatas, resumoEstoque } from './estoqueRoutes.js'

const router = express.Router()
router.use(exigirAdmin)

// Vendas que contam como faturamento confirmado
const CONFIRMADOS = ['PAGO', 'EM_PREPARO', 'ENVIADO', 'ENTREGUE']
const arred = (v) => Math.round(v * 100) / 100
// Dia no fuso de Brasília (UTC-3), formato AAAA-MM-DD
const diaBR = (d) => new Date(new Date(d).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10)

function periodoPadrao(query) {
    // Sem datas: últimos 30 dias
    if (!query.de && !query.ate) {
        const hoje = diaBR(new Date())
        const inicio = diaBR(Date.now() - 29 * 24 * 3600 * 1000)
        return { de: inicio, ate: hoje }
    }
    return { de: query.de, ate: query.ate }
}

router.get('/resumo', async (req, res) => {
    const { de, ate } = periodoPadrao(req.query)
    const periodo = intervaloDatas(de, ate) || {}

    const [pedidos, compras, movimentos, produtos, aguardando] = await Promise.all([
        prisma.pedido.findMany({ where: { creationAt: periodo } }),
        prisma.compra.findMany({ where: { data: periodo } }),
        prisma.movimento.findMany({ where: { creationAt: periodo } }),
        prisma.produto.findMany({ include: { category: true } }),
        prisma.pedido.findMany({ where: { status: 'AGUARDANDO_PAGAMENTO' } }),
    ])

    const confirmados = pedidos.filter(p => CONFIRMADOS.includes(p.status))
    const pendentes = pedidos.filter(p => p.status === 'AGUARDANDO_PAGAMENTO')
    const faturamento = arred(confirmados.reduce((s, p) => s + p.total, 0))

    let custoVendido = 0
    let itensSemCusto = 0
    const porProduto = new Map()
    for (const p of confirmados) {
        const fator = p.desconto ? (p.total / (p.total + p.desconto)) : 1
        for (const i of p.itens) {
            if (i.custoUnitario != null) custoVendido += i.custoUnitario * i.quantidade
            else itensSemCusto += i.quantidade
            const atual = porProduto.get(i.produtoId) || { produtoId: i.produtoId, title: i.title, quantidade: 0, valor: 0 }
            atual.quantidade += i.quantidade
            atual.valor += i.price * i.quantidade * fator
            porProduto.set(i.produtoId, atual)
        }
    }

    const porOrigem = { SITE: { pedidos: 0, valor: 0 }, LOJA: { pedidos: 0, valor: 0 } }
    const porMetodo = {}
    for (const p of confirmados) {
        const o = p.origem === 'LOJA' ? 'LOJA' : 'SITE'
        porOrigem[o].pedidos++
        porOrigem[o].valor = arred(porOrigem[o].valor + p.total)
        porMetodo[p.metodo] = arred((porMetodo[p.metodo] || 0) + p.total)
    }

    // Faturamento por dia, incluindo dias sem venda
    const serie = []
    const porDia = new Map()
    for (const p of confirmados) porDia.set(diaBR(p.creationAt), (porDia.get(diaBR(p.creationAt)) || 0) + p.total)
    if (de && ate) {
        for (let d = new Date(`${de}T12:00:00Z`); d <= new Date(`${ate}T12:00:00Z`) && serie.length < 400; d = new Date(d.getTime() + 86400000)) {
            const dia = d.toISOString().slice(0, 10)
            serie.push({ dia, valor: arred(porDia.get(dia) || 0) })
        }
    }

    const entradas = movimentos.filter(m => m.quantidade > 0 && m.origem !== 'CANCELAMENTO')
    const saidas = movimentos.filter(m => m.quantidade < 0)
    const devolvidas = movimentos.filter(m => m.origem === 'CANCELAMENTO').reduce((s, m) => s + m.quantidade, 0)

    const estoque = produtos.map(resumoEstoque).filter(p => p.controlaEstoque)
    const baixo = estoque
        .flatMap(p => p.baixos.map(b => ({ produtoId: p.id, title: p.title, size: b.size, quantidade: b.quantidade, minimo: p.minimo })))
        .sort((a, b) => a.quantidade - b.quantidade)

    const doisDias = Date.now() - 2 * 24 * 3600 * 1000
    res.json({
        periodo: { de, ate },
        vendas: {
            pedidos: confirmados.length,
            faturamento,
            ticketMedio: confirmados.length ? arred(faturamento / confirmados.length) : 0,
            pecas: confirmados.reduce((s, p) => s + p.itens.reduce((t, i) => t + i.quantidade, 0), 0),
            custoVendido: arred(custoVendido),
            lucroBruto: arred(faturamento - custoVendido),
            itensSemCusto,
            pendentes: { pedidos: pendentes.length, valor: arred(pendentes.reduce((s, p) => s + p.total, 0)) },
            cancelados: pedidos.filter(p => p.status === 'CANCELADO').length,
            porOrigem,
            porMetodo,
        },
        compras: { quantidade: compras.length, total: arred(compras.reduce((s, c) => s + c.total, 0)) },
        pecas: {
            entraram: entradas.reduce((s, m) => s + m.quantidade, 0),
            sairam: -saidas.reduce((s, m) => s + m.quantidade, 0),
            devolvidas,
        },
        maisVendidos: [...porProduto.values()].sort((a, b) => b.quantidade - a.quantidade).slice(0, 5)
            .map(p => ({ ...p, valor: arred(p.valor) })),
        serie,
        estoque: {
            produtosControlados: estoque.length,
            produtosSemControle: produtos.length - estoque.length,
            pecas: estoque.reduce((s, p) => s + p.total, 0),
            valorCusto: arred(estoque.reduce((s, p) => s + (p.valorCusto || 0), 0)),
            valorVenda: arred(estoque.reduce((s, p) => s + p.valorVenda, 0)),
            semCusto: estoque.filter(p => p.custo == null).length,
            baixo,
        },
        alertas: {
            pedidosParados: aguardando.filter(p => new Date(p.creationAt).getTime() < doisDias).length,
        },
    })
})

// ---- Exportação em CSV (abre no Excel em português) ----
const num = (v) => (v == null ? '' : String(Number(v).toFixed(2)).replace('.', ','))
const celula = (v) => {
    let t = String(v ?? '')
    // Texto que começa com = + - @ seria lido como fórmula pelo Excel (risco de golpe): vira texto puro.
    // Números negativos (ex.: -2 na saída de estoque) continuam números.
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t) && !/^-\d+(,\d+)?$/.test(t)) t = `'${t}`
    return /[";\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}
const dataHora = (d) => new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })

function enviarCsv(res, nome, cabecalho, linhas) {
    const corpo = [cabecalho, ...linhas].map(l => l.map(celula).join(';')).join('\r\n')
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${nome}"`)
    res.send('﻿' + corpo)
}

const NOMES = {
    WHATSAPP: 'WhatsApp', MERCADO_PAGO: 'Mercado Pago', DINHEIRO: 'Dinheiro', PIX: 'Pix',
    CARTAO_CREDITO: 'Cartão de crédito', CARTAO_DEBITO: 'Cartão de débito', INFINITEPAY: 'InfinitePay',
    ESTOQUE_INICIAL: 'Estoque inicial', COMPRA: 'Compra', VENDA_SITE: 'Venda no site', VENDA_LOJA: 'Venda na loja',
    CANCELAMENTO: 'Devolução (cancelamento)', AJUSTE_MANUAL: 'Ajuste',
}

router.get('/vendas.csv', async (req, res) => {
    const { de, ate } = periodoPadrao(req.query)
    const pedidos = await prisma.pedido.findMany({ where: { creationAt: intervaloDatas(de, ate) || {} }, orderBy: { creationAt: 'asc' } })
    const linhas = []
    for (const p of pedidos) {
        for (const i of p.itens) {
            linhas.push([
                dataHora(p.creationAt), codigoPedido(p.id), p.origem === 'LOJA' ? 'Loja' : 'Site', p.status, NOMES[p.metodo] || p.metodo,
                p.nome, i.title, i.size || '', i.quantidade, num(i.price), num(i.price * i.quantidade), num(i.custoUnitario),
                num(p.desconto), num(p.total),
            ])
        }
    }
    enviarCsv(res, `vendas_${de}_a_${ate}.csv`,
        ['Data', 'Pedido', 'Origem', 'Status', 'Pagamento', 'Cliente', 'Produto', 'Tamanho', 'Qtd', 'Preço un.', 'Subtotal', 'Custo un.', 'Desconto do pedido', 'Total do pedido'],
        linhas)
})

router.get('/movimentos.csv', async (req, res) => {
    const { de, ate } = periodoPadrao(req.query)
    const movs = await prisma.movimento.findMany({ where: { creationAt: intervaloDatas(de, ate) || {} }, orderBy: { creationAt: 'asc' } })
    enviarCsv(res, `estoque_${de}_a_${ate}.csv`,
        ['Data', 'Produto', 'Tamanho', 'Tipo', 'Quantidade', 'Saldo após', 'Custo un.', 'Valor un.', 'Motivo', 'Feito por'],
        movs.map(m => [
            dataHora(m.creationAt), m.produtoTitulo, m.size || 'Único', NOMES[m.origem] || m.origem, m.quantidade, m.saldoApos,
            num(m.custoUnitario), num(m.valorUnitario), m.motivo || '', m.usuarioNome || '',
        ]))
})

router.get('/estoque.csv', async (req, res) => {
    const produtos = (await prisma.produto.findMany({ include: { category: true }, orderBy: { title: 'asc' } })).map(resumoEstoque)
    const linhas = []
    for (const p of produtos) {
        if (!p.controlaEstoque) {
            linhas.push([p.title, p.category?.name || '', '', 'Não controlado', num(p.custo), num(p.price), p.ativo ? 'Sim' : 'Não'])
            continue
        }
        for (const e of p.estoque) linhas.push([p.title, p.category?.name || '', e.size || 'Único', e.quantidade, num(p.custo), num(p.price), p.ativo ? 'Sim' : 'Não'])
    }
    enviarCsv(res, `estoque_atual.csv`, ['Produto', 'Categoria', 'Tamanho', 'Quantidade', 'Custo médio', 'Preço de venda', 'Visível no site'], linhas)
})

export default router
