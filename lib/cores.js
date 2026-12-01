// Cores da loja escolhidas no painel. O site usa texto branco sobre a cor principal
// e texto na cor principal sobre a cor de destaque, então os dois pares precisam ser legíveis.
export const COR_PRINCIPAL_PADRAO = '#1a365d'
export const COR_DESTAQUE_PADRAO = '#f4e4b7'

export const corValida = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ''))

function luminancia(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contraste(a, b) {
    const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m)
    return (x + 0.05) / (y + 0.05)
}

// Mínimos (WCAG): 4,5 para texto comum. O destaque pede um pouco mais porque o rodapé usa um tom
// um pouco mais claro da cor principal.
export const MINIMO_PRINCIPAL = 4.5
export const MINIMO_DESTAQUE = 5

export function problemaDeCores(principal, destaque) {
    if (contraste(principal, '#ffffff') < MINIMO_PRINCIPAL) {
        return 'A cor principal está clara demais: o texto branco dos botões ficaria ilegível. Escolha um tom mais escuro.'
    }
    if (contraste(principal, destaque) < MINIMO_DESTAQUE) {
        return 'A cor de destaque está parecida demais com a cor principal: os textos do rodapé ficariam ilegíveis. Escolha um tom mais claro.'
    }
    return null
}
