# Avalie

Sistema open-source de avaliações para restaurantes e estabelecimentos de atendimento.
O Avalie registra a experiência do cliente, organiza o feedback em um painel privado e
permite agradecer ao atendente com uma gorjeta via Pix.

## Para que serve

- Coleta uma nota geral obrigatória de 1 a 5 estrelas.
- Permite avaliar comida, banheiros, recepção e atendimento.
- Permite identificar o atendente por nome e foto, sem tornar isso obrigatório.
- Recebe comentários opcionais e salva as avaliações em um banco SQLite local.
- Gera QR Code e código Pix copia e cola para uma gorjeta sem valor predefinido.
- Oferece um painel administrativo para acompanhar avaliações, atendentes e alertas.

## Tecnologias

- **Node.js 22+** — servidor e execução do SQLite local (`node:sqlite`).
- **Express 5** — rotas HTTP e entrega da aplicação web.
- **SQLite** — armazenamento local de atendentes, avaliações e notificações.
- **HTML, CSS e JavaScript** — interface pública mobile-friendly e painel, sem framework
  de frontend.
- **qrcode** — geração do QR Code Pix.
- **Node.js Test Runner** — testes automatizados.
- **Nodemon** — reinício automático no modo de desenvolvimento.

## Como usar

Requer Node.js 22 ou superior. No PowerShell, na pasta do projeto:

```powershell
npm install
if (!(Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
npm start
```

Preencha `ADMIN_USERNAME` e `ADMIN_PASSWORD` no `.env`. A senha deve ser única e ter
entre 16 e 256 bytes; a aplicação não possui credenciais padrão e não inicia sem essa
configuração. O `.env` contém configurações privadas e não deve ser compartilhado.

- Formulário público: <http://127.0.0.1:3000>
- Painel administrativo: <http://127.0.0.1:3000/admin>
- Cadastro de atendentes: <http://127.0.0.1:3000/admin/atendentes>

O modo de desenvolvimento usa Nodemon:

```powershell
npm run dev
```

## Configuração

O servidor carrega `.env` automaticamente. `.env.example` contém apenas campos de
configuração, sem credenciais. Variáveis disponíveis:

| Variável | Uso |
|---|---|
| `PORT` | Porta HTTP; padrão `3000`. |
| `HOST` | Interface de rede; padrão `127.0.0.1` para acesso somente local. |
| `ADMIN_USERNAME` | Usuário obrigatório do painel. |
| `ADMIN_PASSWORD` | Senha obrigatória, de 16 a 256 bytes. |
| `DATABASE_PATH` | Caminho opcional do arquivo SQLite; por padrão `data/avaliacoes.sqlite`. |
| `PIX_MERCHANT_CITY` | Cidade no payload Pix; padrão `BRASIL`. |
| `COOKIE_SECURE` | Com `true`, exige HTTPS no login e usa cookie `Secure`. |
| `TRUST_PROXY` | Proxy reverso confiável, se houver. Configure apenas proxies controlados por você. |

Para disponibilizar o serviço fora da máquina local, use um proxy reverso com TLS,
configure `TRUST_PROXY` para esse proxy e habilite `COOKIE_SECURE=true`. Em produção
(`NODE_ENV=production`), o login administrativo rejeita conexões que não sejam HTTPS.

## Painel e dados

No `/admin`, é possível filtrar por avaliações boas ou ruins, comentários, atendente e
intervalo de datas `DD/MM`; escolher as 10, 20 ou 50 avaliações mais recentes; apagar
uma avaliação após confirmação; e acompanhar as notas por categoria. O sino exibe
notificações quando um tema acumula pelo menos três notas baixas em dias úteis ou fins
de semana nos últimos 30 dias. Atendentes são gerenciados separadamente em
`/admin/atendentes`.

Os dados ficam em `data/avaliacoes.sqlite`. Fotos são armazenadas no próprio banco; são
aceitos JPG, PNG e WebP de até 2 MB. O `.gitignore` exclui `.env`, arquivos SQLite e
seus sidecars, mantendo `.env.example` disponível para distribuição.

## Medidas de segurança

- Não há usuário ou senha padrão. A inicialização valida as credenciais configuradas.
- O login limita tentativas por IP: cinco erros em 15 minutos acionam bloqueio temporário
  por 15 minutos. O controle é local ao processo; em múltiplas instâncias, configure um
  rate limiter compartilhado no proxy.
- Senhas são comparadas com comparação de tempo constante.
- As sessões usam tokens criptograficamente aleatórios, expiram em 24 horas e são
  protegidas por cookie `HttpOnly` e `SameSite=Strict`; o atributo `Secure` é aplicado
  quando TLS está habilitado.
- O servidor escuta em `127.0.0.1` por padrão. O login exige HTTPS em produção ou quando
  `COOKIE_SECURE=true`.
- Consultas ao SQLite usam parâmetros preparados; validações de entrada e limite de
  tamanho são aplicados aos dados recebidos.
- `.env` e bancos de dados não são incluídos no repositório.

## Testes

```powershell
npm test
npm audit
```

## Código aberto

O projeto está licenciado sob **ISC**; consulte [LICENSE](./LICENSE). A licença permite
uso, estudo, modificação e redistribuição nos termos nela descritos.
