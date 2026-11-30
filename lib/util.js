export function gerarSlug(texto) {
    return String(texto)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
}

export function idValido(id) {
    return typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id)
}

export function removerAcentos(str) {
    return String(str).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

// Código curto e legível do pedido (ex.: #A1B2C3) usado no WhatsApp e no painel.
export function codigoPedido(id) {
    return id.slice(-6).toUpperCase()
}

export const TAMANHOS_VALIDOS = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'U', '34', '36', '38', '40', '42', '44', '46']
