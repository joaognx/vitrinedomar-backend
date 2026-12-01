import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import categoriaRoutes from './routes/categoriaRoutes.js'
import produtosRoutes from './routes/produtosRoutes.js'
import authRoutes from './routes/authRoutes.js'
import pedidosRoutes from './routes/pedidosRoutes.js'
import pagamentosRoutes from './routes/pagamentosRoutes.js'
import usuariosRoutes from './routes/usuariosRoutes.js'
import slidesRoutes from './routes/slidesRoutes.js'
import estoqueRoutes from './routes/estoqueRoutes.js'
import comprasRoutes from './routes/comprasRoutes.js'
import relatoriosRoutes from './routes/relatoriosRoutes.js'
import configRoutes from './routes/configRoutes.js'
import imagensRoutes from './routes/imagensRoutes.js'
import paginasRoutes from './routes/paginasRoutes.js'
import { cancelarPedidosAbandonados } from './lib/pedidos.js'

const app = express()
app.set('trust proxy', 1) // necessário no Render para o limitador de tentativas ler o IP real
app.use(cors({ exposedHeaders: ['Content-Disposition'] }))
// Fotos chegam como arquivo binário; o resto é JSON.
app.use('/imagens', imagensRoutes)
app.use(express.json({ limit: '1mb' }))

app.get('/', (req, res) => res.json({ ok: true, servico: 'Vitrine do Mar API' }))

app.use('/auth', authRoutes)
app.use('/categorias', categoriaRoutes)
app.use('/produtos', produtosRoutes)
app.use('/pedidos', pedidosRoutes)
app.use('/pagamentos', pagamentosRoutes)
app.use('/usuarios', usuariosRoutes)
app.use('/slides', slidesRoutes)
app.use('/estoque', estoqueRoutes)
app.use('/compras', comprasRoutes)
app.use('/relatorios', relatoriosRoutes)
app.use('/config', configRoutes)
app.use('/paginas', paginasRoutes)

app.use((req, res) => res.status(404).json({ error: 'Rota não encontrada.' }))

// Express 5 encaminha erros de rotas async para cá.
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.' })
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Arquivo grande demais.' })
    if (err.expose && err.status) return res.status(err.status).json({ error: err.message })
    console.error(err)
    res.status(500).json({ error: 'Erro interno do servidor.' })
})

const PORT = process.env.PORT || 3000
app.listen(PORT, () => console.log(`API rodando na porta ${PORT}`))

// Cancela pedidos do Mercado Pago abandonados (devolve as peças ao estoque).
setInterval(() => cancelarPedidosAbandonados().catch((e) => console.error('Pedidos abandonados:', e.message)), 60 * 60 * 1000)
