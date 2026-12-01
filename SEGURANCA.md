# Segurança: teste OWASP Top 10 (2025)

Relatório do teste de segurança da Vitrine do Mar (API + site), feito com base nas
**10 categorias da OWASP Top 10:2025**, a lista de referência mundial dos riscos mais comuns em aplicações web.

**Resultado final:** 44 de 44 verificações automáticas passaram, mais 8 verificações no navegador
com os cabeçalhos de proteção do site ligados. 0 vulnerabilidades conhecidas nas bibliotecas (`npm audit`).

Na primeira rodada, **13 problemas** apareceram. Todos foram corrigidos e testados de novo (veja abaixo).

---

## Como o teste foi feito

- **Ataques automáticos contra a API** (44 verificações): rodam numa cópia local da API com banco em memória
  e Mercado Pago/InfinitePay simulados. Cada verificação tenta um ataque real, por exemplo: forjar login de admin,
  ler pedidos de outras pessoas, injetar comandos no banco, travar o servidor, marcar pedido como pago sem pagar.
- **Teste no navegador** com o site compilado e os mesmos cabeçalhos de segurança da Vercel: compra com Pix,
  página de pagamento, painel com as 12 seções, tentativa de embutir o site em outro site (clickjacking).
- **Revisão das bibliotecas** (`npm audit`) nos dois projetos.
- **Testes antigos de regressão** (estoque, pagamentos, painel, textos, fotos, sessão): todos passaram depois das correções.

---

## Resultado por categoria

| # | Categoria OWASP 2025 | O que foi testado | Situação |
|---|---|---|---|
| A01 | Controle de acesso quebrado | 19 rotas de admin sem login e com conta de cliente; token forjado; token `alg: none`; cliente tentando virar admin; pedidos de outras pessoas | ✅ Corrigido (1 achado) |
| A02 | Configuração insegura | Cabeçalhos de segurança, CORS, mensagens de erro, rotas inexistentes | ✅ Corrigido (3 achados) |
| A03 | Falhas na cadeia de bibliotecas | `npm audit` no site e na API | ✅ Corrigido (bibliotecas atualizadas) |
| A04 | Falhas de criptografia | Algoritmo e validade do login, senhas guardadas com bcrypt, dados sensíveis nas respostas | ✅ Sem achados |
| A05 | Injeção | Operadores do MongoDB (`$ne`) no login e na busca, fórmulas no CSV, links `javascript:`, upload de SVG/HTML, texto com HTML | ✅ Corrigido (2 achados) |
| A06 | Design inseguro | Preço enviado pelo navegador, quantidade negativa, robô esvaziando o estoque com pedidos falsos | ✅ Corrigido (1 achado) |
| A07 | Falhas de autenticação | Descobrir quem tem conta, força bruta, senha fraca, sessões antigas após trocar senha | ✅ Corrigido (3 achados) |
| A08 | Integridade de dados | Avisos falsos de pagamento (webhooks) do Mercado Pago e da InfinitePay | ✅ Sem achados |
| A09 | Registros e alertas | Registro de eventos de segurança | ✅ Corrigido (não havia registro) |
| A10 | Tratamento de erros | Datas impossíveis, corpo gigante, id malformado, API de pé após os ataques | ✅ Corrigido (1 achado) |

---

## Achados e correções

### A01: Controle de acesso
1. **Página de pagamento e resumo do pedido abriam só com o número do pedido.** Os números (ids do MongoDB)
   são previsíveis, então alguém poderia ver itens, valor, primeiro nome e o Pix de pedidos de outras pessoas.
   **Correção:** cada pedido novo ganha um código secreto aleatório (`acesso`, 128 bits). O link do e-mail, da tela
   de compra e de "Meus pedidos" já leva esse código. Sem ele, só o dono logado ou um admin veem o pedido.
   Pedidos antigos (de antes da correção) continuam abrindo como antes.

### A02: Configuração
2. **A API dizia que usa Express** (`X-Powered-By`). **Correção:** removido; cabeçalhos de segurança com `helmet`.
3. **Qualquer site podia chamar a API pelo navegador** (CORS `*`). **Correção:** só o endereço em `FRONTEND_URL`
   (e os de `CORS_ORIGINS`, se houver).
4. **O site não tinha cabeçalhos de proteção.** **Correção:** `vercel.json` agora envia Content-Security-Policy
   (só roda código do próprio site), proibição de ser embutido em outros sites (clickjacking), `nosniff`,
   `Referrer-Policy`, `Permissions-Policy` e HSTS.

### A03: Bibliotecas
5. Havia falhas conhecidas em `react-router` (site) e em `body-parser`, `path-to-regexp`, `qs`, `proxy-addr` (API),
   além de `deepmerge-ts` e `effect` usadas pela ferramenta do Prisma. **Correção:** atualizadas; as duas últimas
   foram fixadas em versões corrigidas (`overrides` no `package.json`) sem trocar a versão do Prisma.
   Resultado: `npm audit` = 0 vulnerabilidades nos dois projetos.

### A05: Injeção
6. **Fórmulas no relatório em CSV.** Um cliente com nome `=HYPERLINK(...)` virava fórmula ao abrir o relatório
   no Excel. **Correção:** textos que começam com `=`, `+`, `-`, `@` são gravados como texto puro.
7. **Datas do relatório sem validação** iam para o nome do arquivo (uma quebra de linha causava erro 500).
   **Correção:** datas são conferidas e, se inválidas, a API responde com aviso.

### A06: Design
8. **Um robô podia esvaziar o estoque** com pedidos falsos (cada pedido separa as peças).
   **Correção:** no máximo 15 pedidos por hora por conexão e **no máximo 3 pedidos aguardando pagamento
   por telefone**. No teste: 40 tentativas → 3 aceitas, 37 barradas.

### A07: Autenticação
9. **O cadastro revelava se um e-mail já tinha conta.** **Correção:** a resposta é igual à de um cadastro novo;
   o dono do e-mail recebe um aviso explicando como entrar ou recuperar a senha.
10. **Força bruta numa conta a partir de vários IPs.** **Correção:** depois de 8 senhas erradas em 15 minutos,
    a conta fica 15 minutos travada (além do limite por IP que já existia).
11. **Trocar a senha não desconectava os outros aparelhos.** **Correção:** trocar ou redefinir a senha
    (e remover um admin) derruba todos os logins antigos. Quem trocou a senha continua conectado no aparelho atual.

### A09: Registros
12. **Não havia registro de eventos de segurança.** **Correção:** a API grava nos Logs do Render, em uma linha JSON
    com `"tipo":"seguranca"`: login errado, conta travada, acesso negado ao painel, pedido aberto sem o código,
    pedidos em aberto demais, senha alterada/redefinida, admin adicionado/removido, erro interno.
    Nunca são gravados senhas, tokens ou códigos.

### A10: Erros
13. **Datas impossíveis** (ex.: 45/13/2026) eram aceitas em silêncio. **Correção:** a API recusa com aviso.
    Também foram adicionados registros para falhas inesperadas fora das rotas.

### Reforços extras
- O login só aceita o algoritmo HS256 (bloqueia o truque `alg: none`).
- Limite de consultas nas páginas de pagamento e de confirmação de pagamento.

---

## O que já estava protegido (sem achados)
- Preços sempre recalculados no servidor; quantidade negativa recusada.
- Papel de admin conferido no banco a cada acesso (um admin removido perde o acesso na hora).
- Senhas com bcrypt; regras de senha forte; código de confirmação por e-mail.
- Webhooks do Mercado Pago e da InfinitePay nunca marcam "pago" sozinhos: a API sempre consulta o provedor
  e confere o valor.
- Chave Pix, handle da InfinitePay e tokens nunca aparecem na configuração pública.
- Fotos: só JPG/PNG/WEBP/GIF (SVG e HTML recusados); textos da loja exibidos sem executar HTML.

---

## Riscos que continuam (e por quê)
- **Login guardado no navegador** (`localStorage`/`sessionStorage`). É o padrão de sites como este; o risco
  (roubo por script malicioso) fica bem reduzido pela Content-Security-Policy, que só deixa rodar o código do próprio site.
- **Limites de tentativas ficam na memória do servidor**: zeram quando o Render reinicia o servidor. Suficiente para
  uma loja deste porte.
- **Um ataque com muitos IPs e muitos telefones** ainda conseguiria segurar algumas peças. O pedido aparece no painel
  e pode ser cancelado (as peças voltam ao estoque); pedidos de cartão e de Pix automático não pagos são cancelados sozinhos.

## Recomendações para a loja
1. Ative a **verificação em duas etapas** nas contas de Render, Vercel, GitHub, MongoDB Atlas, Mercado Pago,
   InfinitePay, Brevo e no Gmail da loja.
2. Confira se `FRONTEND_URL` no Render é **exatamente** o endereço do site (ex.: `https://vitrinedomar.vercel.app`).
   Se usar domínio próprio, coloque os outros endereços em `CORS_ORIGINS`.
3. Se o `JWT_SECRET` vazar, troque por um novo: todos os logins são desconectados.
4. Ative backups no MongoDB Atlas e limite o acesso de rede do banco quando possível.
5. Rode `npm audit` de tempos em tempos e atualize as bibliotecas.
