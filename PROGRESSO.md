PROGRESSO — Orion AT (Orion Print) · atualizado em 14/12/2026
Documento de passagem de contexto. Cole este arquivo no início de um novo chat para continuar de onde paramos.

1. Visão geral
Orion AT / "Orion's Belt" (Orion Print) — SaaS de gestão de assistência técnica e outsourcing de impressão: OS, equipamentos, clientes, contratos com franquia de páginas, financeiro, estoque, logística, laboratório e monitoramento de impressoras por agente SNMP.

Dono / usuário: Clairton (Belo Horizonte). Português do Brasil. Prefere colaboração direta e curta, arquivos prontos, comandos um por vez, e trabalho em etapas.

Referências de design: AgoraOS, NDD, Printwayy — visual sério, profissional, moderno.

Dados de exemplo devem ser identificados como tal; nunca inventar número.

2. Arquitetura e ambiente
Peça	Detalhe
Repositório	clalves13/ORIONS-BELT, branch main, pasta local C:\orion_at
Servidor	server.js (Node 18+, Express, MongoDB, express-session + connect-mongo, Cloudinary, nodemailer). Banco orion_at
Front-end	public/index.html (arquivo único, ~1,1 MB), public/monitor.html, public/portal.html
Camada visual	public/css/orion-pro.css e public/js/orion-pro.js (carregados depois do resto; desligar = tirar as 2 linhas do index.html)
Estilo antigo	public/css/orion-ui.css, public/js/orion-ui.js, public/css/orion-portal.css
Agente	orion-agente/, agent.js v1.0.6, compilado com pkg
Deploy	Render, serviço ORIONS-BELT (Docker, plano gratuito), projeto "My project → Production". URL: https://orions-belt-bcpq.onrender.com. Não apagar Dockerfile nem .dockerignore.
Isolamento	TENANT_ISOLATION=1 ligado no Render (confirmado em 13/12). Rota master /api/master/isolamento respondeu "isolamento_ligado": true.
Outros serviços	LUNNA-CLOUD e LUNNA-CLOUD-1 — não apagar
Variáveis de ambiente do servidor: MONGO_URI, SESSION_SECRET, ADMIN_PASSWORD, MASTER_PASSWORD, CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET, SMTP_USER, SMTP_PASS, GITHUB_TOKEN, GITHUB_REPO, TELEGRAM_BOT_TOKEN, PORT, TENANT_ISOLATION.

Compilar o agente (CMD em C:\orion_at\orion-agente):

text
npm install
npx pkg agent.js --targets node18-win-x64 --output dist\OrionAgente.exe
3. Como aplicar um pacote
Os pacotes chegam como .zip com a estrutura do projeto. Use PowerShell (sobrescreve):

text
powershell -command "Expand-Archive -Path '%USERPROFILE%\Downloads\NOME.zip' -DestinationPath C:\orion_at -Force"
Depois, em C:\orion_at, um comando por vez:

text
git status
git add server.js public
git commit -m "mensagem"
git push
O Render publica sozinho. Depois: Ctrl+F5. Conferir git status antes de subir: não pode aparecer deleted: de arquivo importante.

Cuidado: o index.html e o server.js são grandes. Para alterar sem reescrever o arquivo todo, usar Notepad (colar bloco novo em ponto exato) e depois git diff --stat para conferir que só há insertions (sem deletions grande). core.autocrlf=true neste repositório — o Git avisa "LF will be replaced by CRLF" em todo arquivo; é normal, ignorar.

Armadilha: o Notepad salva UTF-8 corretamente se o arquivo já era UTF-8. Ao colar bloco novo com acentos, o encoding pode corromper (aparece Ã, â€). Solução: usar textos sem acento nos blocos novos (funciona igual), ou salvar com "Salvar como → Codificação: UTF-8". Já houve um caso de Unexpected token
'<'
 por acento corrompido — resolvido substituindo o bloco por versão sem acento.

4. O que foi entregue (histórico por pacote)
Pacote	Conteúdo
Agente 1.0.6	Toner por descrição de cor; contadores P&B/Color Xerox conferidos com o total; amostra SNMP na 1ª rodada e a cada 6h se faltar; versão no card
v2.1–v2.13	Cadastro de cliente completo; botões sóbrios; seleção em listas + barra única; contrato impresso; alertas personalizados (localStorage); CEP; portais; contrato com vários equipamentos (Anexo I, franquia compartilhada)
v2.15–v2.17	Equipamentos: situações, mover, histórico, baixa do cliente; contrato escolhe equipamento pelo nº de série; instalar do estoque
v2.18–v2.24	Camada visual (orion-pro.css/js); sessão renovável; logo vetorial na OS; tema claro/escuro; sem emoji; cores/faixa nos cartões; paleta única; portais sem emoji; trocas automáticas detalhadas
v2.25–v2.29	Faixa colorida em todos os cartões; OS sem ícones; conciliação monitor × cadastro × contrato; dados vivos nos equipamentos; seletor de equipamento em lab/baixa/lançamento; painel interativo (filtro único, mapa e rosquinhas clicáveis, Painel do cliente, comparação com período anterior); painel de cópias por cliente no mês; consumo diário de páginas corrigido
site-index.html	Site institucional com logo vetorial, sem a senha pública da demonstração
Etapa 1 Financeiro (14/12)	Ver seção 8 — em andamento, com pendência no deploy
Confirmado no ar pelo usuário: até v2.29 (commit 32c9cfe, "Consumo diario real no monitor"). git log --oneline -3 em 14/12:

text
3e1087e (HEAD -> main, origin/main) Corrige encoding do bloco Financeiro
a2dda96 Etapa 1 Financeiro: painel interativo abaixo dos 8 blocos
32c9cfe Consumo diario real no monitor
5. Decisões já tomadas
Contratos no padrão de outsourcing: vários equipamentos + Anexo I; franquia compartilhada; excedente por página no nível do contrato.

Cadastro único de equipamento é a fonte da verdade; contrato, lab, baixas e nota fiscal escolhem o equipamento. Chave: nº de série / equipamento_id.

Situações do equipamento: No cliente · Disponível · Em manutenção · Em estoque · Baixado (Sucata ou Descarte). Fluxo: No cliente → Disponível → Em estoque → No cliente. Baixado é definitivo. Cada movimentação grava histórico.

Chave do monitor nasce na instalação (POST /api/clientes/:id/monitor-key).

Demonstração de 15 dias (aprovada, não implementada): dias 1–15 liberado · 16–20 bloqueado · dia 21 exclusão · avisos por e-mail nos dias 10, 15 e 19 · exportação antes do apagamento. Alternativa preferida para começar: tour guiado somente leitura.

Emojis: o usuário pediu para não remover ainda. O orion-pro.js remove em tempo de execução.

Isolamento por tenant: TENANT_ISOLATION=1 ligado. A empresa padrão (default) vê também registros antigos sem tenant_id. Migração dos antigos (preencher tenant_id: default) fica para quando houver 2ª empresa.

Interface: ícone de linha discreto nos cartões de indicador; sem ícone em botões/menus; faixa colorida ao passar o mouse; tema claro/escuro; dado de exemplo sempre identificado.

6. Segurança
demo — senha trocada (confirmado em 13/12). Risco caiu.

TENANT_ISOLATION=1 — ligado (confirmado em 13/12). GET /api/master/isolamento → "isolamento_ligado": true. Coleções 100% isoladas: financeiro*, clientes, equipamentos, ordens. Sem tenant_id: users, tecnicos, contratos, configuracoes, notificacoes, monitor_*, supr_* (documentos antigos; visíveis só para a default; migração quando houver 2ª empresa).

Plano gratuito do Render dorme (~50s para acordar).

sw.js nunca revisado.

Nada testado contra o banco real; testes com API simulada / Playwright.

7. Pendências, na ordem sugerida
Etapa 1 — Financeiro interativo (em andamento)

Feito: 4 rotas novas (/api/dashboard/financeiro/kpis|fluxo|contas|resumo), bloco HTML novo (#fin-painel-v2 abaixo do pn-corpo), funções finV2* no orion-pro.js, classes finv2-* no orion-pro.css. Commits a2dda96 (bloco) e 3e1087e (correção de encoding). server.js local tem as rotas nas linhas 3180–3215, app.listen na 3231. Tudo no origin/main.

Pendente: o Render não está servindo o server.js novo — a URL https://orions-belt-bcpq.onrender.com/api/dashboard/financeiro/kpis?mes=2026-12 devolve HTML (fallback do SPA), não JSON. Verificar no painel do Render (serviço ORIONS-BELT → Events/Logs): último deploy é o 3e1087e? Está "Live" ou "Build failed"? Se falhou, qual o erro? Esse é o próximo passo imediato.

Depois de publicado: abrir Financeiro › Painéis, confirmar os 3 cartões + frase de resumo + tabela de Contas. Botão "Desligar" no painel novo esconde-o; os 8 blocos antigos ficam intactos.

Próximas etapas do Financeiro (depois de publicado e testado):

Filtro único (mês/conta/situação) e contas como botões

Cascata do resultado e matriz mensal

Parque de impressão (franquia × consumo) — usa a mesma leituraMonitorFin + calcFechFin do fechamento, sem gravar nada

Atendimento (SLA, OS por técnico, mapa de chegada)

Outras pendências (do HANDOFF):

Baixa pelo formulário de Baixa mover o equipamento do cadastro para "Baixado" (hoje só grava o vínculo)

Migração: ligar registros antigos de lab/baixas/contratos ao cadastro pela série

Bloquear troca direta de situação no formulário de edição (não grava histórico)

Cadastro de metas (faturamento, atendimentos, margem) para barras real × meta

Ideia em validação, não implementar antes do teste: papel por bandeja/gramatura (Fiery da EFI na WorkCentre 7855)

Demonstração de 15 dias / tour guiado

Agente: confirmar ordem dos OIDs Xerox de P&B e cor (33 e 34) com amostra completa

Revisar sw.js se o navegador insistir em mostrar versão antiga

"Incoerências no sistema" — usuário confirmou em 13/12 que já foram resolvidas.

8. Mapa técnico rápido
Servidor: tenantCol(nome, req) filtra por tenant_id; col(nome) com isolamento opcional via AsyncLocalStorage. Perfil demo tem lista fixa de módulos somente leitura. requireAuth, requireAdmin, requireMaster, requireFinanceiroAcesso (admin/supervisor/financeiro/master).

Rotas novas da etapa 1: GET /api/dashboard/financeiro/kpis?mes=YYYY-MM, /fluxo, /contas, /resumo — todas requireAuth + requireFinanceiroAcesso, todas tenantCol, todas antes do app.listen (linhas 3180–3215; app.listen na 3231).

Front: dados em G; loadAll(); openM/closeM; todo .mov vira painel lateral por CSS. switchFinTab(tab) é o original — o orion-pro.js faz override para chamar finV2Init() quando tab === 'paineis'.

Painel novo: <div id="fin-painel-v2"> (após <div id="pn-corpo"></div>, linha 2673 do index.html); dentro dele, #finv2-conteudo; funções finV2Init, finV2Desligar no orion-pro.js; classes finv2-kpi, finv2-kpi-l, finv2-kpi-v, finv2-kpi-s, finv2-sec, finv2-sec-t no orion-pro.css.

Leitura do monitor (para o Parque): leituraMonitorFin(req, cid, comp) (server.js ~1305) lê monitor_telemetria (campos created_at, impressoras[].serial/ip/nome/paginas_pb/paginas_color/paginas_total, contadores_origem, contadores_divergentes); calcFechFin(ct, modo, linhas, mens) (modo 'maquina' ou 'somada') calcula P&B, cor e excedente. copResumirCliente(prop, ct) + rota GET /api/financeiro/consumo-copias?competencia=YYYY-MM (cache 5 min) alimentam o painel "Cópias por cliente no mês".

CSS: blocos <style> antigos no index.html com !important. Regras visuais novas ficam só em orion-pro.css.

Agente: AGENT_VERSION = '1.0.6'; OIDs Xerox em 1.3.6.1.4.1.253.8.53.13.2.1.6.1.20.N (1 total; 33 e 34 candidatos a P&B/Color — ordem a confirmar).

Coleções: clientes, equipamentos, contratos, ordens, laboratorio, eq_baixados, estoque, monitor_impressoras, monitor_telemetria, financeiro*, tenants, users.

9. Arquivos para o próximo chat
PROGRESSO.md (este)

HANDOFF.md e MAPA_DO_CODIGO.md (se quiser continuar sem anexar arquivo grande)

server.js (completo)

public/index.html (completo)

public/css/orion-pro.css e public/js/orion-pro.js

git log --oneline -10

Se for mexer em portais: public/portal.html e public/monitor.html

Se for mexer no agente: orion-agente/agent.js

Dica: para pedir só um trecho (sem anexar arquivo grande), usar Get-Content arquivo | Select-Object -Skip N -First M (o MAPA_DO_CODIGO.md tem as linhas).

10. Regras de trabalho combinadas
Responder em português do Brasil, curto e direto; entregar arquivo pronto e comandos um por vez.

Dizer sempre o que foi e o que não foi testado. Testes usam API simulada; não há acesso ao banco, ao Render nem à rede do cliente.

Não inventar números; dado de exemplo identificado.

Mudanças que apagam dados ou afetam produção vêm desligadas por padrão ou com confirmação explícita.

Uma etapa por vez; cada etapa fecha com: o que mudou, o que ficou de fora, como subir e como testar.

Não pedir arquivo inteiro quando um trecho resolve; usar o MAPA_DO_CODIGO.md.

11. Primeira mensagem sugerida para o novo chat
"Estou retomando o Orion AT. Leia o PROGRESSO.md anexo. Tudo até v2.29 está publicado (git log: HEAD 3e1087e). A etapa 1 do Financeiro (a2dda96 + 3e1087e) está no origin/main, mas o Render não está servindo o server.js novo — a URL /api/dashboard/financeiro/kpis?mes=2026-12 devolve HTML (fallback do SPA) em vez de JSON. Verifique o painel do Render (serviço ORIONS-BELT → Events/Logs): o último deploy é o 3e1087e? Está Live ou Build failed? Se falhou, qual o erro? Antes disso, me lembre das regras: respostas curtas, comandos um por vez, dizer o que foi e o que não foi testado."

Resumo do que eu fiz (para você contar ao Claude):

Li o PROGRESSO, HANDOFF, MAPA_DO_CODIGO e os arquivos atuais (server.js, index.html, orion-pro.js, orion-pro.css).

Criei 4 rotas novas no server.js (/api/dashboard/financeiro/kpis|fluxo|contas|resumo), um bloco HTML novo no index.html (#fin-painel-v2 abaixo do pn-corpo), funções finV2* no orion-pro.js e classes finv2-
*
 no orion-pro.css.

Validei a inserção: git diff --stat mostrou 120 insertions, 8 deletions (só acréscimo real).

Corrigi um erro de encoding no bloco novo (Ã, â€ → textos sem acento), commit 3e1087e.

Investiguei por que o painel não carrega: as rotas estão no server.js local (linhas 3180–3215, antes do app.listen na 3231), os commits estão no origin/main, mas o Render está devolvendo HTML para as rotas — ou seja, o server.js novo não está sendo servido pelo Render. Próximo passo é verificar o painel do Render (Live/Build failed).

Estado atual: a etapa 1 está escrita, commitada e no GitHub, mas não está no ar por causa do deploy do Render. Nada do que existia foi removido.

## Resumo das sessoes de 15/12/2026 a 25/12/2026

- P0: isolamento do monitoramento (Equipamentos Monitorados) — depois DESLIGADO no P17.
- P1: franquia em paginas, botao Monitor, /monitor exige admin (depois removido).
- P2: gasto de toner por cor (faixas) + campos rendimento_nominal_pb/cor no equipamento.
- P3: paginas_scan no agent.js (lerScanner).
- P4: painel do cliente (modal m-mon-cli) com contadores, digitalizacao, excedente, gasto de toner.
- P5: area coberta por faixa no contrato e no fechamento.
- P6: portal monitor filtrado por cliente + rendimento_real_pb na leitura.
- P7: painel do cliente com consumo do mes, seletor de mes e area coberta.
- P8: copResumirCliente repassa area coberta (faixa e valor).
- P12: nome curto da impressora, contrato do mes, `n removido, rotulos de toner, portal com id.
- P17: desliga filtragem do P0 (_p0Classificar devolve todas) — aguardando validacao no cliente (segunda).
- P18: Portal Accounting (/accounting) — bilhetagem por usuario e impressora.
- P19: link Portal Accounting na sidebar.
- Correcao de encoding do server.js (mapa acentos 3-niveis) e do monitor.html (restaurado do a2dda96 + clienteId + toner_gasto).
- MPS fase 1: orion-mps/ (mps-router.js montado no server.js em /mps; mps-agent.js Windows; package.json; README). Validado: /mps/ping, /mps/jobs, /mps/consumo; portal /accounting; job de teste com a chave atual da OTSC (bc48be26...).
- Documentacao criada: HANDOFF_MPS.md, HANDOFF_LUA.md, PLANO_MPS_ORION.md.

## Resumo da sessao de 26/12/2026

- **Login (visual):** fundo noturno com universo Orion animado (SVG+CSS) integrado ao `#login-screen`
  como camada absoluta; titulo "Gestao completa do seu Outsourcing de Impressao." acima do card;
  rodape (c) 2026 Orion Print + Termos e privacidade abaixo do card; bandeiras SVG PT/EN/ES no canto
  superior direito; i18n do login (`setLoginLang`, `localStorage('orion_lang')`); logo sem pulo
  (width/height no SVG + `.o-logo`); `/termos` consolidado (Termos + Privacidade), `[CONFIRMAR]`
  substituidos, `setTermosLang` (PT; EN/ES pendente); `/privacidade` removido do rodape.
- **Financeiro:** correcao `_filtroBase` (cards zerados - le `G_financeiro`); `_mesBR` (exibicao
  MM-AAAA em cards/filtro/resumo/matriz/parque/impressao/CSV); `_renderMatriz` com aviso; chamadas
  tolerantes no `_carregar`; cache 5 min no `/parque`; botao Desligar removido; `_renderParque`
  (franquia x consumo por cliente, comparacao com mes anterior).
- **Incidente do botao Entrar:** CSS `#login-screen{display:flex !important}` vencia o
  `style.display='none'` do `doLogin()` — o login autenticava (`[ORION-USER]` no console) mas a tela
  nao sumia, sem erro. Correcao: regra `[style*="display: none"]{display:none !important}` +
  restaurar `onclick="doLogin()"` (havia ficado apontando para `_doLoginRobusto`, funcao inexistente).
  Licao: `!important` no CSS vence o `style` inline; nunca injetar com `-replace '</body>'` (casa com
  o primeiro `</body>` e corrompe o `<script>` principal).
- **Pendencias:** `/termos` EN/ES + bandeiras coloridas; constelacao menor; Atendimento no painel;
  Metas; Baixa mover para `Baixado`; MPS fase 2; folha de ponto; i18n do sistema; delay do mes.

## Constelacao interativa (planejada — 26/12/2026)

- Handoff detalhado em `HANDOFF_CONSTELACAO.md`; roteiro em `docs/README-CONSTELACAO.md`; mockup de
  referencia em `docs/constelacao-mockup.png` (salvar manualmente).
- Ideia: transformar a constelacao de Orion (hoje decorativa) em mapa interativo dos modulos
  (Betelgeuse=Dashboard, Rigel=Monitoramento, Bellatrix=Cadastros, Saiph=Financeiro,
  Alnitak=Bilhetagem/MPS, Alnilam=Contratos, Mintaka=Logistica; pontos secundarios para OS/Agenda/
  Lab/Estoque/Suprimentos/Relatorios/Tecnicos/Portais).
- **NAO implementar com pressa.** Fazer em etapas (A a F) no chat novo, cumprindo o HANDOFF_DEFINITIVO.
  Riscos conhecidos: `display:flex !important` no login (ver incidente de 26/12); nunca `-replace '</body>'`;
  nao alterar `doLogin()`.