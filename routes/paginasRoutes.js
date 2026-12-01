import express from 'express'
import prisma from '../lib/prisma.js'
import { exigirAdmin } from '../middleware/auth.js'
import { PAGINAS } from '../lib/paginasPadrao.js'

const router = express.Router()
const LIMITE = 40000

function montar(slug, salvo) {
    const padrao = PAGINAS[slug]
    return {
        slug,
        nome: padrao.nome,
        rota: padrao.rota,
        titulo: salvo?.titulo ?? padrao.titulo,
        conteudo: salvo?.conteudo ?? padrao.conteudo,
        personalizado: Boolean(salvo),
        somenteSeEditado: Boolean(padrao.somenteSeEditado),
        atualizadoEm: salvo?.updatedAt ?? null,
        atualizadoPor: salvo?.usuarioNome ?? null,
    }
}

// Lista para o painel (inclui o texto original, para comparar/restaurar)
router.get('/', exigirAdmin, async (req, res) => {
    const salvos = await prisma.pagina.findMany()
    res.json(Object.keys(PAGINAS).map((slug) => ({
        ...montar(slug, salvos.find((p) => p.slug === slug)),
        original: { titulo: PAGINAS[slug].titulo, conteudo: PAGINAS[slug].conteudo },
    })))
})

router.get('/:slug', async (req, res) => {
    if (!PAGINAS[req.params.slug]) return res.status(404).json({ error: 'Página não encontrada.' })
    const salvo = await prisma.pagina.findUnique({ where: { slug: req.params.slug } })
    res.json(montar(req.params.slug, salvo))
})

router.put('/:slug', exigirAdmin, async (req, res) => {
    const slug = req.params.slug
    if (!PAGINAS[slug]) return res.status(404).json({ error: 'Página não encontrada.' })
    const titulo = String(req.body.titulo ?? '').trim().slice(0, 120)
    const conteudo = String(req.body.conteudo ?? '').replace(/\r\n/g, '\n').trim()
    if (!titulo) return res.status(400).json({ error: 'Informe o título da página.' })
    if (!conteudo) return res.status(400).json({ error: 'O texto não pode ficar vazio.' })
    if (conteudo.length > LIMITE) return res.status(400).json({ error: 'Texto longo demais.' })
    const dados = { titulo, conteudo, usuarioNome: req.usuario.nome }
    const salvo = await prisma.pagina.upsert({ where: { slug }, update: dados, create: { slug, ...dados } })
    res.json(montar(slug, salvo))
})

// Volta ao texto original
router.delete('/:slug', exigirAdmin, async (req, res) => {
    const slug = req.params.slug
    if (!PAGINAS[slug]) return res.status(404).json({ error: 'Página não encontrada.' })
    const salvo = await prisma.pagina.findUnique({ where: { slug } })
    if (salvo) await prisma.pagina.delete({ where: { slug } })
    res.json(montar(slug, null))
})

export default router
