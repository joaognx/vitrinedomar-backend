// Textos originais das páginas. Formato:
//   linha em branco = novo parágrafo · "## " = subtítulo · "- " = item de lista
//   "> " = destaque · **negrito** · [texto](link) · [texto](whatsapp) abre o WhatsApp da loja
//   Campos automáticos: {loja} {identificacao} {endereco} {telefone} {email} {instagram}

export const PAGINAS = {
    sobre: {
        nome: 'Sobre nós',
        rota: '/sobre',
        titulo: 'Sobre nós',
        conteudo: `A {loja} nasceu em 2021, inicialmente como uma loja online, movida pelo desejo de levar estilo, conforto e a essência do verão para o dia a dia das pessoas. Desde o começo, nosso propósito sempre foi oferecer peças que valorizam a beleza, a liberdade e a autenticidade de cada cliente.

Com o crescimento da marca e a confiança conquistada ao longo do tempo, em 2023 demos um passo muito importante: a inauguração da nossa loja física, aproximando ainda mais a {loja} de quem sempre acreditou no nosso trabalho.

Hoje, somos muito mais do que uma loja de biquínis. Trabalhamos com uma variedade de produtos que vão além da moda praia, como acessórios de praia, vestidos, peças casuais e outros itens, sempre escolhidos com cuidado, qualidade e atenção às tendências.

A {loja} é feita para quem ama o clima do mar, do sol e da liberdade, seja na praia ou na cidade. Nosso compromisso é oferecer uma experiência acolhedora, produtos de qualidade e um atendimento que faça você se sentir em casa.`,
    },
    trocas: {
        nome: 'Trocas e devoluções',
        rota: '/troca',
        titulo: 'Trocas e Devoluções',
        conteudo: `## Direito de arrependimento (compras pelo site)

Nas compras feitas pelo site, você pode desistir em até **7 (sete) dias corridos a partir do recebimento** do produto, sem precisar explicar o motivo, conforme o artigo 49 do Código de Defesa do Consumidor. Nesse caso, devolvemos o valor integral pago, incluindo o frete.

Para isso, o produto deve ser devolvido como foi recebido: sem sinais de uso, com etiquetas e, no caso de biquínis, maiôs e peças íntimas, com o protetor higiênico intacto.

## Trocas de tamanho ou modelo

Aceitamos trocas de tamanho ou modelo em até **30 dias** após a compra, mediante disponibilidade no estoque. Por se tratarem de produtos de uso íntimo, não trocamos peças usadas, por questões de higiene e segurança.

Recomendamos atenção às medidas e descrições de cada produto. Em caso de dúvida sobre tamanho ou modelagem, fale com a gente antes da compra: teremos prazer em ajudar.

Nas trocas por escolha do cliente (fora do prazo de arrependimento), o frete de envio da peça para a loja é por conta do cliente, e o frete do novo envio é por conta da {loja}.

> Brindes não são trocados.

## Produto com defeito

Se o produto apresentar defeito de fabricação, você pode reclamar em até **90 dias** (artigo 26 do Código de Defesa do Consumidor). Nesse caso, todos os fretes são por nossa conta, e você escolhe entre a troca, o reembolso ou o abatimento proporcional do preço.

Não são considerados defeitos os danos causados por uso inadequado, lavagem incorreta ou manuseio indevido. Sempre siga as instruções de cuidado descritas no produto.

## Como solicitar

Fale com a gente pelo [WhatsApp {telefone}](whatsapp) ou pelo e-mail [{email}](mailto:{email}), informando:

- Nome completo
- Número do pedido
- Data da compra ou do recebimento
- Nome do(s) produto(s)
- Fotos nítidas do produto (em caso de defeito)
- Motivo da troca ou devolução

O reembolso é feito pela mesma forma de pagamento usada na compra, em até 10 dias úteis após recebermos e conferirmos o produto. Veja também nossa [Política de privacidade](/priv).`,
    },
    medidas: {
        nome: 'Guia de tamanhos',
        rota: '/medidas',
        // Só aparece no site depois que a loja editar e salvar este texto
        somenteSeEditado: true,
        titulo: 'Guia de tamanhos',
        conteudo: `> Exemplo: substitua pelas medidas reais das suas peças antes de salvar. Este guia só aparece no site depois de salvo.

Use uma fita métrica e meça o corpo, sem apertar.

## Partes de cima (biquíni e maiô)

- **P:** busto 82 a 86 cm
- **M:** busto 87 a 91 cm
- **G:** busto 92 a 97 cm

## Partes de baixo

- **P:** quadril 88 a 92 cm
- **M:** quadril 93 a 97 cm
- **G:** quadril 98 a 103 cm

Ficou entre dois tamanhos? Fale com a gente pelo [WhatsApp](whatsapp) que ajudamos a escolher.`,
    },
    privacidade: {
        nome: 'Política de privacidade',
        rota: '/priv',
        titulo: 'Política de Privacidade',
        conteudo: `Esta política explica como a **{identificacao}**, com endereço em {endereco}, trata os seus dados pessoais no site {loja}, de acordo com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018 – LGPD).

## Quais dados coletamos

- **Cadastro:** nome, e-mail, telefone (opcional) e senha. A senha é guardada de forma criptografada; nem nós conseguimos lê-la.
- **Pedidos:** nome, telefone, e-mail, endereço de entrega (quando escolhida), produtos comprados e observações.
- **Pagamento online:** os dados do cartão ou do Pix são informados diretamente ao Mercado Pago. Não temos acesso a eles.
- **No seu navegador:** guardamos a sacola de compras e a sua sessão de login no armazenamento local do navegador. Não usamos cookies de publicidade nem ferramentas de rastreamento.

## Para que usamos

- Processar, entregar e dar suporte aos seus pedidos (execução de contrato).
- Enviar e-mails sobre a sua conta e os seus pedidos, como o código de confirmação e as atualizações de status.
- Cumprir obrigações legais e fiscais.
- Responder às suas mensagens e solicitações.

Não vendemos nem alugamos os seus dados.

## Com quem compartilhamos

Usamos prestadores de serviço que tratam dados apenas para operar o site: hospedagem (Render e Vercel), banco de dados (MongoDB Atlas), envio de e-mails (Brevo) e, quando você escolhe pagar online, o Mercado Pago. Alguns desses serviços armazenam dados fora do Brasil, com garantias de segurança compatíveis com a LGPD. Quando você fala com a gente pelo WhatsApp, a conversa também segue as regras do próprio WhatsApp.

## Por quanto tempo guardamos

Os dados de cadastro ficam guardados enquanto a sua conta existir. Os dados de pedidos são mantidos pelo prazo exigido pela legislação fiscal (em geral, 5 anos) e depois são excluídos.

## Seus direitos

Você pode, a qualquer momento, pedir para confirmar, acessar, corrigir, levar para outro fornecedor (portabilidade) ou excluir os seus dados, além de revogar consentimentos, conforme o artigo 18 da LGPD. É só escrever para **{email}**. Seus dados de cadastro também podem ser alterados em Minha conta.

## Segurança

O site usa conexão criptografada (HTTPS), as senhas são armazenadas com criptografia e o acesso à administração é restrito e protegido.

## Alterações

Esta política pode ser atualizada. A versão em vigor é sempre a publicada nesta página.

Esta política é válida a partir de **1º de dezembro de 2026**.`,
    },
}
