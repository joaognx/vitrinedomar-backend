// Gera o "Pix copia e cola" (BR Code, padrão EMV do Banco Central) a partir da chave da loja.
// O mesmo texto vira o QR Code. Não passa por nenhum intermediário.

const TIPOS_CHAVE = ['CPF', 'CNPJ', 'TELEFONE', 'EMAIL', 'ALEATORIA']

function campo(id, valor) {
    const v = String(valor)
    return id + String(v.length).padStart(2, '0') + v
}

// CRC16-CCITT (polinômio 0x1021, valor inicial 0xFFFF), exigido no campo 63
export function crc16(texto) {
    let crc = 0xffff
    for (const byte of Buffer.from(texto, 'utf8')) {
        crc ^= byte << 8
        for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
    }
    return crc.toString(16).toUpperCase().padStart(4, '0')
}

// Nome e cidade: sem acentos e só letras, números e espaço
export function textoPix(texto, max) {
    return String(texto ?? '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^A-Za-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
        .toUpperCase().slice(0, max).trim()
}

// Deixa a chave no formato que o Pix espera. Retorna null se for inválida.
export function normalizarChave(tipo, chave) {
    const c = String(chave ?? '').trim()
    const digitos = c.replace(/\D/g, '')
    if (tipo === 'CPF') return digitos.length === 11 ? digitos : null
    if (tipo === 'CNPJ') return digitos.length === 14 ? digitos : null
    if (tipo === 'TELEFONE') {
        const nacional = digitos.startsWith('55') && digitos.length >= 12 ? digitos.slice(2) : digitos
        return nacional.length === 10 || nacional.length === 11 ? `+55${nacional}` : null
    }
    if (tipo === 'EMAIL') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c) && c.length <= 77 ? c.toLowerCase() : null
    if (tipo === 'ALEATORIA') return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c) ? c.toLowerCase() : null
    return null
}

export { TIPOS_CHAVE }

export function gerarPixCopiaECola({ chave, nome, cidade, valor, txid }) {
    const conta = campo('00', 'br.gov.bcb.pix') + campo('01', chave)
    const id = String(txid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***'
    const corpo =
        campo('00', '01') +
        campo('26', conta) +
        campo('52', '0000') +
        campo('53', '986') +
        (valor > 0 ? campo('54', Number(valor).toFixed(2)) : '') +
        campo('58', 'BR') +
        campo('59', textoPix(nome, 25) || 'LOJA') +
        campo('60', textoPix(cidade, 15) || 'BRASIL') +
        campo('62', campo('05', id)) +
        '6304'
    return corpo + crc16(corpo)
}
