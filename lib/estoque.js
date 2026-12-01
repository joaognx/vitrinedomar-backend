import prisma from './prisma.js'
import { erroHttp } from './http.js'

// Tamanho usado como chave no estoque ("" = tamanho único).
export const chaveTamanho = (size) => (size ? String(size).trim().toUpperCase() : '')

// Produto sem nenhuma linha de estoque = estoque não controlado (sempre disponível).
export function controlaEstoque(produto) {
    return Array.isArray(produto?.estoque) && produto.estoque.length > 0
}

export function saldoDe(produto, size) {
    if (!controlaEstoque(produto)) return Infinity
    return produto.estoque.find((e) => e.size === chaveTamanho(size))?.quantidade ?? 0
}

export function rotuloItem(produto, size) {
    return size ? `${produto.title} (${size})` : produto.title
}

// Tamanhos que o estoque deve ter: os do produto, ou "" para tamanho único.
export function tamanhosDoEstoque(produto) {
    return produto.sizes?.length ? produto.sizes.map(chaveTamanho) : ['']
}

// Soma `delta` ao estoque de um tamanho. Usa o updatedAt como trava otimista:
// se outra venda alterou o produto no meio do caminho, lê de novo e tenta outra vez.
async function aplicarDelta(produtoId, size, delta, { custoEntrada, permitirNegativo = false } = {}) {
    const chave = chaveTamanho(size)
    for (let tentativa = 0; tentativa < 8; tentativa++) {
        const produto = await prisma.produto.findUnique({ where: { id: produtoId } })
        if (!produto) throw erroHttp(404, 'Produto não encontrado.')

        const lista = controlaEstoque(produto)
            ? produto.estoque.map((e) => ({ size: e.size, quantidade: e.quantidade }))
            : tamanhosDoEstoque(produto).map((s) => ({ size: s, quantidade: 0 }))
        let item = lista.find((e) => e.size === chave)
        if (!item) {
            item = { size: chave, quantidade: 0 }
            lista.push(item)
        }
        const saldoAntes = item.quantidade
        const saldoApos = saldoAntes + delta
        if (saldoApos < 0 && !permitirNegativo) {
            throw erroHttp(409, saldoAntes > 0
                ? `Só ${saldoAntes === 1 ? 'resta 1 unidade' : `restam ${saldoAntes} unidades`} de ${rotuloItem(produto, chave)}.`
                : `${rotuloItem(produto, chave)} está esgotado.`)
        }
        item.quantidade = saldoApos

        const data = { estoque: lista }
        // Custo médio ponderado nas entradas com custo informado
        if (delta > 0 && custoEntrada != null) {
            const totalAntes = lista.reduce((s, e) => s + Math.max(0, e.quantidade), 0) - delta
            const custoAtual = produto.custo
            data.custo = custoAtual != null && totalAntes > 0
                ? Math.round(((custoAtual * totalAntes + custoEntrada * delta) / (totalAntes + delta)) * 100) / 100
                : custoEntrada
        }

        const r = await prisma.produto.updateMany({ where: { id: produtoId, updatedAt: produto.updatedAt }, data })
        if (r.count === 1) return { produto, saldoAntes, saldoApos }
    }
    throw erroHttp(409, 'O estoque foi alterado ao mesmo tempo por outra pessoa. Tente de novo.')
}

// Aplica a variação e registra no histórico.
export async function movimentar({ produtoId, size, delta, tipo, origem, custoUnitario, valorUnitario,
    pedidoId, compraId, motivo, usuarioNome, permitirNegativo }) {
    if (!delta) return null
    const custoEntrada = tipo === 'ENTRADA' && origem === 'COMPRA' ? custoUnitario : undefined
    const { produto, saldoApos } = await aplicarDelta(produtoId, size, delta, { custoEntrada, permitirNegativo })
    return prisma.movimento.create({
        data: {
            produtoId, produtoTitulo: produto.title, size: chaveTamanho(size), tipo, origem,
            quantidade: delta, saldoApos,
            custoUnitario: custoUnitario ?? produto.custo ?? null,
            valorUnitario: valorUnitario ?? null,
            pedidoId: pedidoId ?? null, compraId: compraId ?? null,
            motivo: motivo ?? null, usuarioNome: usuarioNome ?? null,
        },
    })
}

// Dá baixa nos itens de um pedido. Confere tudo antes; se algo falhar no meio, desfaz o que já baixou.
export async function baixarPedido(pedido, origem, usuarioNome) {
    const ids = [...new Set(pedido.itens.map((i) => i.produtoId))]
    const produtos = await prisma.produto.findMany({ where: { id: { in: ids } } })
    const porId = new Map(produtos.map((p) => [p.id, p]))

    // Soma por produto+tamanho (o mesmo item pode aparecer duas vezes)
    const necessidade = new Map()
    for (const item of pedido.itens) {
        const produto = porId.get(item.produtoId)
        if (!produto || !controlaEstoque(produto)) continue
        const chave = `${item.produtoId}|${chaveTamanho(item.size)}`
        const atual = necessidade.get(chave) || { produto, size: chaveTamanho(item.size), quantidade: 0, valor: item.price }
        atual.quantidade += item.quantidade
        necessidade.set(chave, atual)
    }
    for (const n of necessidade.values()) {
        const saldo = saldoDe(n.produto, n.size)
        if (saldo < n.quantidade) {
            throw erroHttp(409, saldo > 0
                ? `Só ${saldo === 1 ? 'resta 1 unidade' : `restam ${saldo} unidades`} de ${rotuloItem(n.produto, n.size)}.`
                : `${rotuloItem(n.produto, n.size)} está esgotado.`)
        }
    }

    const feitos = []
    try {
        for (const n of necessidade.values()) {
            await movimentar({
                produtoId: n.produto.id, size: n.size, delta: -n.quantidade, tipo: 'SAIDA', origem,
                valorUnitario: n.valor, pedidoId: pedido.id, usuarioNome,
            })
            feitos.push(n)
        }
    } catch (erro) {
        for (const n of feitos) {
            await movimentar({
                produtoId: n.produto.id, size: n.size, delta: n.quantidade, tipo: 'ENTRADA', origem: 'CANCELAMENTO',
                pedidoId: pedido.id, motivo: 'Desfeito: falha ao baixar o pedido', permitirNegativo: true,
            }).catch(() => {})
        }
        throw erro
    }
    return necessidade.size > 0
}

// Devolve ao estoque exatamente o que este pedido tirou (pelo histórico), então pode ser chamado mais de uma vez.
export async function devolverPedido(pedido, usuarioNome, motivo = 'Pedido cancelado') {
    const movs = await prisma.movimento.findMany({ where: { pedidoId: pedido.id } })
    const saldoPorItem = new Map()
    for (const m of movs) {
        const chave = `${m.produtoId}|${m.size}`
        saldoPorItem.set(chave, (saldoPorItem.get(chave) || 0) + m.quantidade)
    }
    for (const [chave, liquido] of saldoPorItem) {
        if (liquido >= 0) continue
        const [produtoId, size] = chave.split('|')
        const existe = await prisma.produto.findUnique({ where: { id: produtoId } })
        if (!existe) continue
        await movimentar({
            produtoId, size, delta: -liquido, tipo: 'ENTRADA', origem: 'CANCELAMENTO',
            pedidoId: pedido.id, motivo, usuarioNome, permitirNegativo: true,
        })
    }
}
