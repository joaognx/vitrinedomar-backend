import { emailAtivo, enviarEmail, moldura } from './email.js'
import { lerConfig } from './config.js'
import { codigoPedido } from './util.js'

const reais = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

const METODOS = {
    WHATSAPP: 'Combinar pelo WhatsApp', MERCADO_PAGO: 'Mercado Pago', DINHEIRO: 'Dinheiro',
    PIX: 'Pix', CARTAO_CREDITO: 'Cartão de crédito', CARTAO_DEBITO: 'Cartão de débito', INFINITEPAY: 'InfinitePay',
}
const STATUS = {
    AGUARDANDO_PAGAMENTO: 'Aguardando pagamento', PAGO: 'Pagamento confirmado', EM_PREPARO: 'Em preparo',
    ENVIADO: 'Enviado', ENTREGUE: 'Entregue', CANCELADO: 'Cancelado',
}

function tabelaItens(pedido) {
    const linhas = pedido.itens.map((i) => `
      <tr>
        <td style="padding:6px 0">${i.quantidade}× ${esc(i.title)}${i.size ? ` <span style="color:#666">(${esc(i.size)})</span>` : ''}</td>
        <td style="padding:6px 0;text-align:right;white-space:nowrap">${reais(i.price * i.quantidade)}</td>
      </tr>`).join('')
    return `<table style="width:100%;border-collapse:collapse;margin:12px 0">${linhas}
      <tr><td style="padding-top:10px;border-top:1px solid #ddd"><strong>Total</strong></td>
      <td style="padding-top:10px;border-top:1px solid #ddd;text-align:right"><strong>${reais(pedido.total)}</strong></td></tr></table>`
}

function enderecoTexto(pedido) {
    if (pedido.entrega !== 'ENTREGA' || !pedido.endereco) return 'Retirada na loja'
    const e = pedido.endereco
    return `${e.rua}, ${e.numero}${e.complemento ? ` – ${e.complemento}` : ''}, ${e.bairro} – ${e.cidade}/${e.uf} – CEP ${e.cep}`
}

function instrucaoPagamento(pedido) {
    const site = (process.env.FRONTEND_URL || '').replace(/\/$/, '')
    if (pedido.metodo === 'WHATSAPP') {
        return '<p>Vamos combinar o pagamento pelo WhatsApp. Se ainda não enviou a mensagem, é só responder este e-mail ou nos chamar.</p>'
    }
    if (pedido.metodo === 'PIX' && pedido.pixCopiaECola) {
        return `<p><strong>Pague com Pix</strong> usando o código abaixo (Pix copia e cola)${site ? ` ou o QR Code na <a href="${site}/pedido/${pedido.id}/pagamento${pedido.acesso ? `?t=${pedido.acesso}` : ''}">página do pedido</a>` : ''}:</p>
            <p style="font-family:monospace;font-size:12px;word-break:break-all;background:#f4f7fb;padding:10px;border-radius:6px">${esc(pedido.pixCopiaECola)}</p>
            <p>${pedido.provedor === 'CHAVE' ? 'Depois de pagar, envie o comprovante pelo WhatsApp da loja.' : 'A confirmação é automática.'}</p>`
    }
    return '<p>Assim que o pagamento for confirmado, você recebe um aviso por aqui.</p>'
}

// Nunca deixa uma falha de e-mail atrapalhar o pedido.
function semEsperar(promessa, contexto) {
    promessa.catch((e) => console.error(`E-mail (${contexto}):`, e.message))
}

export function notificarNovoPedido(pedido) {
    if (!emailAtivo()) return
    semEsperar((async () => {
        const config = await lerConfig()
        const codigo = codigoPedido(pedido.id)
        const destinoLoja = config.emailNotificacoes || config.email || process.env.EMAIL_USER
        const painel = `${(process.env.FRONTEND_URL || '').replace(/\/$/, '')}/admin`

        if (destinoLoja) {
            await enviarEmail(destinoLoja, {
                assunto: `🛍️ Novo pedido #${codigo} – ${reais(pedido.total)}`,
                texto: `Novo pedido #${codigo} de ${pedido.nome} (${pedido.telefone}). Total: ${reais(pedido.total)}. Veja no painel: ${painel}`,
                html: moldura(`
                    <p><strong>Novo pedido #${codigo}</strong> pelo site.</p>
                    <p><strong>${esc(pedido.nome)}</strong><br>${esc(pedido.telefone)}${pedido.email ? `<br>${esc(pedido.email)}` : ''}</p>
                    <p>${esc(enderecoTexto(pedido))}<br>Pagamento: ${METODOS[pedido.metodo] || pedido.metodo}</p>
                    ${pedido.observacao ? `<p style="background:#fcf3cf;padding:8px;border-radius:6px">Obs.: ${esc(pedido.observacao)}</p>` : ''}
                    ${tabelaItens(pedido)}
                    <p><a href="${painel}" style="color:#1a365d;font-weight:bold">Abrir o painel da loja</a></p>`),
            })
        }
        if (pedido.email) {
            await enviarEmail(pedido.email, {
                assunto: `Recebemos seu pedido #${codigo}`,
                texto: `Olá, ${pedido.nome}! Recebemos seu pedido #${codigo} no valor de ${reais(pedido.total)}. Em breve falaremos com você.`,
                html: moldura(`
                    <p>Olá, ${esc(pedido.nome.split(' ')[0])}! Recebemos seu pedido <strong>#${codigo}</strong>.</p>
                    ${tabelaItens(pedido)}
                    <p>${esc(enderecoTexto(pedido))}</p>
                    ${instrucaoPagamento(pedido)}
                    <p style="color:#666;font-size:14px">${esc(config.nome)} · ${esc(config.telefone)}</p>`),
            })
        }
    })(), 'novo pedido')
}

export function notificarStatus(pedido) {
    if (!emailAtivo() || !pedido.email || pedido.origem === 'LOJA') return
    if (!['PAGO', 'ENVIADO', 'ENTREGUE', 'CANCELADO'].includes(pedido.status)) return
    semEsperar((async () => {
        const config = await lerConfig()
        const codigo = codigoPedido(pedido.id)
        const frases = {
            PAGO: 'Confirmamos o pagamento do seu pedido. Já estamos separando tudo com carinho!',
            ENVIADO: pedido.entrega === 'ENTREGA' ? 'Seu pedido saiu para entrega.' : 'Seu pedido está pronto para retirada na loja.',
            ENTREGUE: 'Seu pedido foi entregue. Obrigada por comprar com a gente!',
            CANCELADO: 'Seu pedido foi cancelado. Se tiver dúvidas, fale com a gente pelo WhatsApp.',
        }
        await enviarEmail(pedido.email, {
            assunto: `Pedido #${codigo}: ${STATUS[pedido.status]}`,
            texto: `${frases[pedido.status]} Pedido #${codigo}.`,
            html: moldura(`<p>Olá, ${esc(pedido.nome.split(' ')[0])}!</p><p>${frases[pedido.status]}</p>
                ${tabelaItens(pedido)}
                <p style="color:#666;font-size:14px">${esc(config.nome)} · ${esc(config.telefone)}</p>`),
        })
    })(), 'status')
}
