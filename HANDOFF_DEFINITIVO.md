# HANDOFF DEFINITIVO — Orion Print / Orion AT

> Documento de passagem de contexto. Leia inteiro antes de mexer em qualquer coisa.
> Última atualização: 26/12/2026.

## 1. Visão do produto
Orion Print (repo `ORIONS-BELT`) é um SaaS de **gestão de assistência técnica e outsourcing de impressão**:
ordens de serviço, equipamentos, clientes, contratos com franquia de páginas, financeiro + fechamento
mensal, estoque, logística, laboratório, suprimentos por cliente, **monitoramento de impressoras por
agente SNMP**, **MPS** (bilhetagem por usuário), portais do cliente e do monitor, e chat Lua (planejado).
Dono/usuário: **Clairton Alves** (Belo Horizonte, PT-BR). Não programa no dia a dia: prefere **script
pronto**, **comandos um por vez**, **resposta curta e direta**.

## 2. Ambiente
- Repositório: `clalves13/ORIONS-BELT`, branch `main`, pasta local `C:\orion_at`.
- Servidor: `server.js` (Node 18+, Express, MongoDB, express-session + connect-mongo, Cloudinary,
  nodemailer, Telegram, router `/mps`). Banco `orion_at` (+ `orion_mps`).
- Deploy: **Render**, serviço ORIONS-BELT (Docker, plano gratuito que dorme após 15 min).
  URL: `https://orions-belt-bcpq.onrender.com`. Auto-deploy a cada `git push` na `main`.
- **Não apagar**: `Dockerfile`, `.dockerignore`, serviços LUNNA-CLOUD / LUNNA-CLOUD-1.
- Variáveis: `MONGO_URI, SESSION_SECRET, ADMIN_PASSWORD, MASTER_PASSWORD, CLOUDINARY_*, SMTP_*,
  GITHUB_TOKEN, GITHUB_REPO, TELEGRAM_BOT_TOKEN, PORT, TENANT_ISOLATION`.
- Segurança: conta `demo` com senha trocada; `TENANT_ISOLATION=1` ligado no Render.

## 3. Arquivos
- `server.js` (~3,4 mil linhas) — API, sessão, rotas.
- `public/index.html` (~14 mil linhas) — app principal (JS/CSS embutidos).
- `public/js/orion-pro.js` + `public/css/orion-pro.css` — camada visual e blocos novos
  (Financeiro Etapa 2, i18n do login, fundo animado).
- `public/monitor.html`, `public/portal.html`, `public/privacidade.html`, `public/termos.html`, `/accounting`.
- `orion-agente/agent.js` (SNMP v1.0.6, Windows, compilado com pkg).
- `orion-mps/` — router `/mps` + agente Windows de bilhetagem.
- Docs: `HANDOFF.md`, `HANDOFF_MPS.md`, `HANDOFF_LUA.md`, `PLANO_MPS_ORION.md`, `MAPA_DO_CODIGO.md`,
  `PROGRESSO.md`, este arquivo.

## 4. Fluxos críticos
- Agente SNMP -> `monitor_telemetria` (todas as impressoras no instante) + `monitor_impressoras`
  (último estado). Campos de contador: `paginas_total`, `paginas_pb`, `paginas_color`
  (não existe `paginas_mono`).
- Troca automática de toner -> `supr_movs` (`origem:'agente_auto'`).
- Fechamento: `leituraMonitorFin` (telemetria início/fim do mês) + `calcFechFin` (P&B, cor, excedente
  contra franquia) -> `financeiro_fechamentos` (rascunho -> Faturar). O painel "Cópias por cliente no
  mês" usa a mesma leitura/conta.
- Equipamento é a fonte da verdade; monitor liga por série normalizada ou `equipamento_id`. Tela
  "Conciliar com monitor".
- Dashboard: filtro único (cliente/período), mapa MG e rosquinhas clicáveis.
- MPS: agente lê PrintService (Id 307) e envia para `/mps/jobs`; `/mps/consumo` devolve consumo por
  usuário/impressora; `clientKey` = `monitor_key` do cliente.

## 5. Estado atual (o que está no ar / commits)
- v2.29 (`32c9cfe`) -> P0–P19 até `7097ced` (painel do cliente, área coberta, Portal Accounting,
  MPS fase 1, link Accounting).
- **Etapa 1 do Financeiro**: rotas `/api/dashboard/financeiro/kpis|fluxo|contas|resumo` + bloco
  `#fin-painel-v2` + funções `finV2*`.
- **Etapa 2 do Financeiro** (`f138e36` + `5cf72d0` + correção de ordem da rota `/matriz`):
  filtro mês/conta/situação, cascata do resultado, matriz 12 meses, "para onde foi a despesa",
  Imprimir relatório, Exportar CSV; campo **Conta** no modal `m-fin`; `openLancFin` async e
  `saveLancFin` enviando `conta_id`.
- Correções: `_filtroBase` lê `G_financeiro` (cards zerados); `_mesBR` (exibição MM-AAAA);
  `_renderMatriz` com aviso; chamadas tolerantes no `_carregar`; cache 5 min no `/parque`;
  botão Desligar removido; `_renderParque` (parque de impressão) no painel.
- Login (26/12/2026): logo sem pulo (`width/height` no SVG + `.o-logo`); fundo noturno com
  **universo Orion animado** (SVG+CSS) como camada absoluta do `#login-screen`; **título**
  "Gestão completa do seu Outsourcing de Impressão." acima do card; **rodapé** © 2026 Orion Print…
  + Termos e privacidade abaixo do card; **bandeiras SVG PT/EN/ES** no canto superior direito;
  i18n do login (`localStorage('orion_lang')`); `/termos` em PT (EN/ES ainda não);
  `/privacidade` removido do rodapé.
- Termos/Privacidade: `[CONFIRMAR]` substituídos (data 26/12/2026; titular Clairton Alves de Lima,
  CNPJ a informar; suporte@orionprint.com.br; demo 15 dias; foro BH/MG; retenção 1 ano;
  cookies: sessão `connect.sid` + `localStorage` + `sw.js`; encarregado adm@orionprint.com.br).

## 6. Incidente de 26/12 (login) — lição obrigatória
Sintoma: botão Entrar "não fazia nada"; o Console mostrava `[ORION-USER] admin…` (login OK) mas
`getComputedStyle(#login-screen).display` continuava `flex`.
Causa: um bloco CSS novo tinha `#login-screen{ display:flex !important }` — o `!important` vencia o
`style.display='none'` que o `doLogin()` aplica. Por isso a tela de login não sumia, sem erro nenhum.
Correção: regra CSS `html body div#login-screen#login-screen[style*="display: none"]{display:none !important}`
+ restaurar `onclick="doLogin()"` no botão (o `onclick` havia ficado apontando para `_doLoginRobusto`,
  função que não existia -> `ReferenceError`).
Lição: **quando CSS tem `!important`, o `style` inline perde** — se o JS esconde/mostra elemento,
  garantir que o `display:none` inline vença (regra `[style*="display: none"]` ou `setProperty(...,'important')`).
  Antes de culpar JS, checar se o CSS novo não está vencendo o `style`.
Outra lição: **nunca** injetar script com `-replace '</body>'` — casa com o primeiro `</body>` do arquivo
(ele pode estar dentro de template/script) e corrompe o `<script>` principal. Para injetar, usar
`LastIndexOf('</body>')` ou anexar no fim do arquivo.

## 7. Pendências (ordem sugerida)
1. Confirmar no ar o último commit (login com a regra FIX LOGIN + onclick doLogin()).
2. **`/termos` EN/ES** + bandeiras coloridas (as atuais viraram quadrados escuros — falta `fill`/CSS).
3. **Constelação menor** (ajustar `width`/`scale` do `.orion-universe`/`.orion-constellation` se ainda grande).
4. **Atendimento no painel interativo** (SLA, OS por técnico, mapa de chegada).
5. **Metas** (faturamento, atendimentos, margem) — barras real x meta.
6. **Baixa** no formulário de Baixa move equipamento para `Baixado`.
7. **Migração** de lab/baixas/contratos antigos para o cadastro pela série.
8. **Bloquear troca direta de situação** no form de edição (sem histórico).
9. **MPS fase 2** (P&B/cor por job, contador, preço por usuário, tenant).
10. **Folha de ponto** (Bloco B1 do PLANO_MPS_ORION).
11. **Geolocalização + mapa/roteirização** (Leaflet/OSM).
12. **Demo 15 dias / tour guiado**.
13. **OIDs Xerox** (33/34) confirmar com amostra SNMP.
14. **Rotação de chave do MPS** (aviso/tela).
15. **i18n do sistema inteiro** (dicionário ~500 textos) — projeto à parte.
16. **Delay ao trocar mês no painel** — índice em `monitor_telemetria` + paralelizar `leituraMonitorFin`.
17. **Limpeza opcional** dos `.bak.*` no tracking do git (não fazer sem pedir).

## 8. Regras de trabalho (obrigatórias)
- **Script PowerShell único**: `Set-Location 'C:\orion_at'`, `$ErrorActionPreference='Stop'`,
  backup `.bak.<nome>.<stamp>`, `[System.IO.File]::ReadAllText(...,UTF8)`,
  `IndexOf`/`-notmatch` + `throw`/`exit 1` se não achar, patch por `Substring`/Replace,
  `WriteAllText` **UTF-8 com BOM** em `index.html`/`server.js` e **sem BOM** em `orion-pro.js`/`.css`,
  `node --check`, validar `<script>` inline do `index.html`, `git diff --stat` no fim.
- **Comandos git separados, um por vez**, `git add` listando arquivos (nunca `git add public` — arrasta
  `.bak.*`).
- **Nunca** pedir para colar código manualmente em arquivo grande; **nunca** pedir arquivo inteiro —
  usar `MAPA_DO_CODIGO.md` + `Select-String` + `Get-Content -Skip -First`.
- **Ordem de rotas**: toda rota nova de API **antes** do fallback do SPA (`app.get('*'`/`app.use('*'`).
- **Não remover** nada existente; mudança destrutiva desligada por padrão ou com confirmação.
- **Dizer sempre o que foi e o que NÃO foi testado**; nunca inventar número; dado de exemplo identificado.
- **Resposta curta, direta, PT-BR**. Datas na exibição em `MM-AAAA`.

## 9. Armadilhas conhecidas
- `let G_financeiro` **não** é `window.G_financeiro` -> usar `typeof G_financeiro !== 'undefined'`.
- `git add public` arrasta backups.
- Encoding: `index.html`/`server.js` com BOM; `orion-pro.js`/css sem BOM.
- `#login-screen` tem `style="display:flex"` inline e `#lbox` fecha antes do `</div></div>` do
  `#login-screen` — cuidado ao inserir blocos (usar âncora pelo botão `doLogin()` / fechamento do `#lbox`).
- O `.orion-universe` precisa ficar **como filho direto do `#login-screen`** (camada absoluta), não
  dentro do `.login-right`, senão vira "TV ao lado".
- CSS com `!important` vence `style.display='none'` do JS (ver seção 6).
- Render dorme; primeira requisição demora.
- `sw.js` nunca revisado (se tela nova não aparecer: F12 -> Application -> Unregister; ou janela anônima).

## 10. Mensagem de abertura para o chat novo
> Estou retomando o Orion Print. Leia este HANDOFF_DEFINITIVO.md e o MAPA_DO_CODIGO.md.
> O Financeiro (Etapa 1+2) e o login (constelação integrada, título/rodapé, i18n PT/EN/ES, `/termos` PT)
> estão no ar. A correção do login (CSS `!important` vencendo o `display:none` do `doLogin`) foi aplicada.
> Próximo passo: confirmar no ar e seguir para **Atendimento no painel interativo**.
> Regras: script PowerShell único com backup + patch no lugar certo + `node --check` + `git diff --stat`;
> comandos git separados; nunca pedir para colar código manualmente; nunca pedir arquivo inteiro;
> sempre dizer o que foi e o que não foi testado; CSS com `!important` vence `style.display` do JS;
> nunca injetar com `-replace '</body>'`.