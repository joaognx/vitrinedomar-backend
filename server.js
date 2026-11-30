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

const app = express()
app.set('trust proxy', 1) // necessário no Render para o limitador de tentativas ler o IP real
app.use(express.json({ limit: '1mb' }))
app.use(cors())

app.get('/', (req, res) => res.json({ ok: true, servico: 'Vitrine do Mar API' }))

app.use('/auth', authRoutes)
app.use('/categorias', categoriaRoutes)
app.use('/produtos', produtosRoutes)
app.use('/pedidos', pedidosRoutes)
app.use('/pagamentos', pagamentosRoutes)
app.use('/usuarios', usuariosRoutes)
app.use('/slides', slidesRoutes)

app.use((req, res) => res.status(404).json({ error: 'Rota não encontrada.' }))

// Express 5 encaminha erros de rotas async para cá.
app.use((err, req, res, next) => {
    console.error(err)
    if (res.headersSent) return next(err)
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.' })
    res.status(500).json({ error: 'Erro interno do servidor.' })
})

const PORT = process.env.PORT || 3000
app.listen(PORT, () => console.log(`API rodando na porta ${PORT}`))
