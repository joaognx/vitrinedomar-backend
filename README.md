# Vitrine do Mar – API

API REST da loja Vitrine do Mar, feita com Express 5, Prisma e MongoDB.

## Configuração

1. Instale as dependências (o Prisma Client é gerado automaticamente):
   ```bash
   npm install
   ```
2. Copie `.env.example` para `.env` e preencha:
   | Variável | Para quê |
   |---|---|
   | `DATABASE_URL` | Conexão do MongoDB Atlas |
   | `JWT_SECRET` | Segredo dos logins. Gere com `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
   | `FRONTEND_URL` | Endereço do site (retorno do Mercado Pago) |
   | `BACKEND_URL` | Endereço desta API (webhook do Mercado Pago) |
   | `MP_ACCESS_TOKEN` | Access Token do Mercado Pago. Vazio = só pedidos pelo WhatsApp |
   | `EMAIL_USER` | E-mail que envia os códigos (ex.: o Gmail da loja), verificado no Brevo |
   | `BREVO_API_KEY` | Chave de API do Brevo (veja abaixo). Vazio = cadastro sem código |
3. Crie os índices novos no banco (e-mail único dos usuários etc.):
   ```bash
   npm run db:push
   ```
4. Crie a conta de administradora da loja:
   ```bash
   npm run criar-admin -- email@loja.com "senha-com-8-ou-mais" "Nome"
   ```
5. Rode:
   ```bash
   npm run dev
   ```

## Deploy no Render
- **Build command:** `npm install` · **Start command:** `npm start`
- Cadastre as variáveis do `.env` em *Environment*.
- Depois do primeiro deploy, rode `npm run db:push` e `npm run criar-admin` uma vez (no Shell do Render ou na sua máquina, apontando para o mesmo `DATABASE_URL`).

## Código de confirmação por e-mail (Brevo)
Com `EMAIL_USER` e `BREVO_API_KEY` configurados:
- O **cadastro** só é concluído depois que a pessoa digita o código de 6 dígitos enviado para o e-mail dela.
- **Esqueci minha senha** passa a funcionar (código por e-mail).
- Contas criadas antes desta mudança continuam entrando normalmente.

> **Por que Brevo e não o Gmail direto?** O plano gratuito do Render bloqueia o envio por SMTP (portas 25, 465 e 587).
> O Brevo envia pela web (HTTPS), que não é bloqueado. Plano gratuito: 300 e-mails por dia.
> O envio por SMTP do Gmail (`EMAIL_APP_PASSWORD`) continua disponível para quem usa um plano pago.

Para configurar o Brevo:
1. Crie uma conta gratuita em brevo.com.
2. Em **Remetentes, domínios e IPs dedicados → Remetentes**, adicione o Gmail da loja e confirme pelo e-mail que o Brevo enviar.
3. Em **SMTP e API → Chaves de API**, gere uma chave e copie.
4. No Render, preencha `EMAIL_USER` com o Gmail e `BREVO_API_KEY` com a chave. Apague `EMAIL_APP_PASSWORD`, se existir.

Regras de senha: mínimo de 8 caracteres, com letras e números; senhas muito comuns (como `12345678` ou `senha123`) e senhas que contêm o nome ou o e-mail são recusadas.

## Administradores
- **Pelo painel** (recomendado): a pessoa cria uma conta no site e confirma o e-mail. Depois, em *Painel da loja → Admins*, digite o e-mail dela e clique em **Tornar admin**. Na mesma tela é possível remover o acesso. Ninguém consegue remover o próprio acesso, então sempre sobra pelo menos um admin.
- **Pelo terminal** (para o primeiro admin, ou se perder o acesso): `npm run criar-admin -- email "senha" "Nome"`.
- O acesso de admin é conferido no banco a cada ação: quem tiver o acesso removido perde o painel na hora.

## Mercado Pago
1. Em [Suas integrações](https://www.mercadopago.com.br/developers/panel/app), crie uma aplicação do tipo *Checkout Pro*.
2. Copie o **Access Token de produção** (ou o de teste, para testar) para `MP_ACCESS_TOKEN`.
3. Não precisa cadastrar webhook no painel: a API envia o endereço `BACKEND_URL/pagamentos/webhook` em cada pagamento.
   O status do pedido muda para **Pago** sozinho quando o pagamento é aprovado.

## Rotas

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| GET | `/categorias` · `/categorias/:slug` | público | Lista / detalhe |
| POST, PUT, DELETE | `/categorias[/:id]` | admin | Gerenciar categorias |
| GET | `/produtos?categoria=&q=&tamanho=&limit=` | público | Lista (mais recentes primeiro) |
| GET | `/produtos/slug/:slug` · `/produtos/:id` | público | Detalhe |
| POST, PUT, DELETE | `/produtos[/:id]` | admin | Gerenciar produtos (`images[]`, `sizes[]`) |
| POST | `/auth/cadastro` | público | Retorna `{ token, usuario }` ou `{ verificacaoPendente, email }` |
| POST | `/auth/verificar` · `/auth/reenviar-codigo` | público | Confirma o e-mail com o código / reenvia |
| POST | `/auth/login` | público | Retorna `{ token, usuario }` (403 com `verificacaoPendente` se faltar confirmar) |
| POST | `/auth/esqueci-senha` · `/auth/redefinir-senha` | público | Recuperação de senha por código |
| GET, PUT | `/auth/eu` | logado | Dados da conta |
| GET | `/pedidos/config` | público | Formas de pagamento ativas |
| POST | `/pedidos` | público (login opcional) | Cria pedido; preços sempre recalculados no servidor |
| GET | `/pedidos/meus` | logado | Pedidos do cliente |
| GET | `/pedidos/:id/resumo` | público | Status/total (página de retorno) |
| GET | `/pedidos?status=` | admin | Todos os pedidos |
| PATCH | `/pedidos/:id/status` | admin | Alterar status |
| GET | `/slides` | público | Slides ativos do carrossel |
| GET | `/slides/todos` | admin | Todos os slides |
| POST, PUT, DELETE | `/slides[/:id]` · PUT `/slides/ordem` | admin | Gerenciar e reordenar o carrossel |
| GET, POST | `/usuarios/admins` | admin | Listar admins / tornar uma conta admin |
| DELETE | `/usuarios/admins/:id` | admin | Remover acesso de admin |
| POST | `/pagamentos/webhook` | Mercado Pago | Notificações de pagamento |
| GET | `/pagamentos/confirmar?payment_id=` | público | Sincroniza status com o Mercado Pago |

Rotas de admin/logado exigem o cabeçalho `Authorization: Bearer <token>`.
