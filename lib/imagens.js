// Fotos enviadas pelo painel ficam em /imagens/<id> nesta API. O endereço completo é gravado
// nos produtos, categorias e slides; se a API mudar de servidor (ex.: Render → Railway), os
// endereços antigos são reescritos aqui para o servidor atual, e nenhuma foto quebra.
const PADRAO = /^(?:https?:\/\/[^/]+)?\/imagens\/([a-f0-9]{24})$/i

export function baseApi() {
    return (process.env.BACKEND_URL || '').replace(/\/$/, '')
}

export function ajustarUrl(url) {
    const base = baseApi()
    if (!base || typeof url !== 'string') return url
    const m = PADRAO.exec(url.trim())
    return m ? `${base}/imagens/${m[1]}` : url
}

export const ajustarLista = (lista) => (Array.isArray(lista) ? lista.map(ajustarUrl) : lista)
