import prisma from './prisma.js'
import { ajustarUrl } from './imagens.js'
import { COR_PRINCIPAL_PADRAO, COR_DESTAQUE_PADRAO } from './cores.js'

// Valores usados até a loja preencher as configurações no painel.
export const CONFIG_PADRAO = {
    nome: 'Vitrine do Mar',
    razaoSocial: '',
    documento: '',
    endereco: 'Avenida Manoel Matias',
    cidade: 'Bernardo do Mearim',
    uf: 'MA',
    cep: '',
    telefone: '(99) 98457-9458',
    whatsapp: '5599984579458',
    email: 'vitrinedomarbm@gmail.com',
    instagram: 'lojavitrinedomar',
    horario: '',
    emailNotificacoes: '',
    // Pagamentos
    pixChave: '',
    pixTipoChave: '',
    pixNome: '',
    pixCidade: '',
    pixProvedor: 'CHAVE', // CHAVE | MERCADO_PAGO | DESLIGADO
    cartaoProvedor: 'MERCADO_PAGO', // MERCADO_PAGO | INFINITEPAY | DESLIGADO
    infinitePayHandle: '',
    // Aparência (vazio = logo original do site)
    corPrincipal: COR_PRINCIPAL_PADRAO,
    corDestaque: COR_DESTAQUE_PADRAO,
    logo: '',
    logoEscuro: '',
    icone: '',
}

export const CAMPOS_IMAGEM = ['logo', 'logoEscuro', 'icone']

// Campos que nunca saem na configuração pública
export const CAMPOS_PRIVADOS = ['emailNotificacoes', 'pixChave', 'pixTipoChave', 'pixNome', 'pixCidade', 'infinitePayHandle']

export const CAMPOS_CONFIG = Object.keys(CONFIG_PADRAO)

export async function lerConfig() {
    const salvo = await prisma.configLoja.findUnique({ where: { chave: 'loja' } })
    const config = { ...CONFIG_PADRAO }
    for (const campo of CAMPOS_CONFIG) {
        if (salvo?.[campo] != null && salvo[campo] !== '') config[campo] = salvo[campo]
        else if (salvo && salvo[campo] === '' ) config[campo] = ''
    }
    if (!config.corPrincipal) config.corPrincipal = COR_PRINCIPAL_PADRAO
    if (!config.corDestaque) config.corDestaque = COR_DESTAQUE_PADRAO
    for (const campo of CAMPOS_IMAGEM) config[campo] = ajustarUrl(config[campo])
    return config
}
