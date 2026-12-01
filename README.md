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
   | `FRONTEND_URL` | Endereço do site, exatamente como aparece no navegador. Só esse site consegue usar a API |
   | `CORS_ORIGINS` | (Opcional) outros endereços do site, separados por vírgula (ex.: domínio próprio com e sem www) |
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

## Estoque, compras e vendas
- **Estoque por tamanho.** Um produto sem nenhuma quantidade cadastrada fica "não controlado" e aparece sempre disponível. Ao definir as quantidades (no cadastro, na aba Estoque ou numa compra), o site passa a mostrar "Esgotado".
- **Pedido do site:** separa as peças na hora. Se faltar, o pedido é recusado com a mensagem "Só resta 1 unidade…". **Cancelar** devolve as peças, e voltar de "cancelado" tira de novo.
- **Venda no balcão** (`POST /pedidos/balcao`): já sai como entregue, dá baixa e entra no faturamento. Aceita preço diferente e desconto.
- **Compras** (`/compras`): dão entrada nas peças e atualizam o **custo médio** do produto. Uma compra lançada por engano pode ser desfeita enquanto as peças ainda estiverem no estoque.
- **Histórico** (`/estoque/movimentos`): toda entrada e saída fica registrada com data, saldo, motivo e quem fez.
- **Relatórios** (`/relatorios/resumo`): faturamento confirmado, lucro bruto (preço − custo da peça no momento da venda), ticket médio, site × loja, formas de pagamento, peças que entraram e saíram, mais vendidos, valor do estoque e estoque baixo. Exportação em CSV para o Excel: `vendas.csv`, `movimentos.csv` e `estoque.csv`.
- Pedidos do Mercado Pago que ficam 4 dias sem pagamento são cancelados sozinhos e devolvem as peças.
- Duas vendas ao mesmo tempo do último item não conseguem baixar o mesmo saldo (há uma trava que confere a versão do produto).

## Dados da loja e fotos
- `/config`: nome, razão social, CNPJ/CPF, endereço, horário, WhatsApp, e-mail, Instagram e o e-mail que recebe aviso de pedido novo. Tudo editável no painel.
- `/imagens`: as fotos enviadas pelo painel ficam guardadas no próprio MongoDB, já reduzidas pelo navegador (~150–300 KB cada). O plano gratuito do Atlas (512 MB) comporta alguns milhares de fotos.

## Textos das páginas
As páginas **Sobre nós**, **Trocas e devoluções** e **Política de privacidade** são editáveis no painel (aba *Textos*). O texto original fica em `lib/paginasPadrao.js` e pode ser restaurado a qualquer momento.

Formato: linha em branco separa parágrafos; `## ` subtítulo; `- ` lista; `> ` destaque; `**negrito**`; `[texto](https://…)`, `[texto](/priv)` ou `[texto](whatsapp)` para links. Campos automáticos que puxam os dados da loja: `{loja}`, `{identificacao}`, `{endereco}`, `{telefone}`, `{email}`, `{instagram}`. O site nunca interpreta HTML digitado, e links só aceitam páginas do site, `https`, `mailto`, `tel` ou o WhatsApp da loja.

## Pagamentos
Configurados no painel, em **Dados da loja → Pagamentos**:

| Forma | Como funciona | Confirmação |
|---|---|---|
| **Pix na chave da loja** | O site gera o QR Code e o "copia e cola" (BR Code do Banco Central) com o valor e o número do pedido. Sem taxa. | Manual: o cliente envia o comprovante pelo WhatsApp e a loja marca o pedido como **Pago** |
| **Pix pelo Mercado Pago** | Cobrança Pix do Mercado Pago (vale 24h). Exige `MP_ACCESS_TOKEN`. | Automática (webhook + consulta) |
| **Cartão pelo Mercado Pago** | Checkout Pro (também aceita Pix e boleto). | Automática |
| **Cartão pela InfinitePay** | Link de pagamento do Checkout Integrado, usando a **InfiniteTag** cadastrada no painel. Se a conta exigir, coloque `INFINITEPAY_API_KEY` no `.env`. | Automática: a API consulta `payment_check` e só marca como pago se o valor bater |
| **Combinar pelo WhatsApp** | Sempre disponível. | Manual |

- A chave Pix e a InfiniteTag não aparecem na configuração pública da API.
- Na venda do balcão, o painel mostra um QR Code Pix com o valor exato da venda.
- Pagamentos online abandonados são cancelados e devolvem as peças (Mercado Pago: 4 dias; Pix do Mercado Pago e InfinitePay: 2 dias). O Pix pela chave da loja não é cancelado sozinho.

## Fotos e mudança de servidor
As fotos ficam em `/imagens/<id>` desta API. Se a API mudar de endereço, atualize o `BACKEND_URL`: os endereços de fotos já gravados são reescritos automaticamente para o servidor novo.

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
| GET | `/produtos/admin/todos` | admin | Todos os produtos, com custo e ocultos |
| POST | `/pedidos/balcao` | admin | Venda na loja física |
| DELETE | `/pedidos/:id` | admin | Excluir pedido (devolve o estoque) |
| GET, PUT | `/estoque` · `/estoque/:produtoId` | admin | Estoque, ajustes, custo e mínimo |
| GET | `/estoque/movimentos` | admin | Histórico de entradas e saídas |
| GET, POST, DELETE | `/compras[/:id]` | admin | Compras de fornecedor |
| GET | `/relatorios/resumo` · `/relatorios/*.csv` | admin | Relatórios e exportação |
| GET · PUT | `/config` · `/config/admin` | público / admin | Dados da loja |
| POST · GET | `/imagens` · `/imagens/:id` | admin / público | Envio e leitura de fotos |
| GET, DELETE | `/usuarios/clientes[/:id]` | admin | Clientes cadastrados |
| GET · PUT · DELETE | `/paginas/:slug` | público / admin | Textos das páginas (DELETE restaura o original) |
| PUT | `/categorias/ordem` | admin | Ordem das categorias (menu e Populares) |
| GET · PUT | `/produtos/novidades` | público / admin | Novidades da página inicial |
| GET | `/produtos/disponibilidade?ids=` | público | Preço e estoque atuais (sacola) |
| GET | `/pedidos/:id/pagamento` | público | QR Code Pix e status do pedido (sem dados pessoais) |
| GET | `/config/pix?valor=` | admin | Código Pix para venda no balcão |
| GET · POST | `/pagamentos/infinitepay/confirmar` · `/pagamentos/infinitepay/webhook` | público | Confirmação InfinitePay |
| GET | `/slides` | público | Slides ativos do carrossel |
| GET | `/slides/todos` | admin | Todos os slides |
| POST, PUT, DELETE | `/slides[/:id]` · PUT `/slides/ordem` | admin | Gerenciar e reordenar o carrossel |
| GET, POST | `/usuarios/admins` | admin | Listar admins / tornar uma conta admin |
| DELETE | `/usuarios/admins/:id` | admin | Remover acesso de admin |
| POST | `/pagamentos/webhook` | Mercado Pago | Notificações de pagamento |
| GET | `/pagamentos/confirmar?payment_id=` | público | Sincroniza status com o Mercado Pago |

Rotas de admin/logado exigem o cabeçalho `Authorization: Bearer <token>`.
