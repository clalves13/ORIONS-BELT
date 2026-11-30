# Orion AT — Retomada rápida (cole isto no início de qualquer conversa nova, com qualquer pessoa ou IA)

**Anexe junto, sempre os ARQUIVOS ATUAIS da pasta C:\orion_at (não versões antigas):**
`PROGRESSO.md` (histórico completo e decisões) · `server.js` · `public/index.html` · `public/monitor.html` · `orion-agente/agent.js`
Quando o assunto for o portal: `public/portal.html`. Quando for o perfil fiscal: `public/dados/*.json` não precisam ser enviados (já conferidos).

## Estado em 29/11/2026
Sistema em produção no **Render** (`https://orions-belt-bcpq.onrender.com`, repositório GitHub `clalves13/ORIONS-BELT`, plano gratuito que dorme após 15 min), MongoDB Atlas. O agente de monitoramento foi instalado pela primeira vez num cliente real (OTSC Outsourcing) em 24/11 e coleta via SNMP.
**O que foi construído nesta fase está testado só em ambiente simulado.** Nada foi validado em campo ainda — a lista de validação está em `PROGRESSO.md` → *Sessão 13 → Pendências*.

## Regras de trabalho (importante)
1. **Sempre partir do arquivo atual do usuário.** O `index.html` dele diverge de qualquer cópia antiga (ele integrou o perfil fiscal com CNAE e município). Copiar um arquivo entregue por cima apaga edições manuais: rodar `git status` antes.
2. **Atualizar o `PROGRESSO.md` a cada alteração.** O `publicar.bat` já acrescenta uma linha automática por envio; decisões e motivos ficam nas seções de sessão.
3. Não inventar dado: o que for suposto ou interpolado deve ser **rotulado como tal** na tela (ex.: PREVISÃO, "Inferido").
4. O usuário prefere receber **arquivos prontos** (não instruções de edição manual) e comandos de uma linha, um por vez.
5. O usuário se comunica em português do Brasil e prefere respostas diretas.

## Como publicar
Dar duplo clique em `publicar.bat` (verifica o `server.js`, envia `server.js`, `public/`, `PROGRESSO.md` e os arquivos do agente, registra o envio). Depois, no Render: **Manual Deploy → Deploy latest commit** (o auto-deploy não é confiável nesta conta) e acompanhar a aba **Logs** até "Orion Print v4 MongoDB porta ...". Ctrl+F5 no navegador; se uma tela nova não aparecer, desregistrar o service worker (`/sw.js`) em F12 → Application.
**Agente:** `cd orion-agente` → `npm run build` → Orion → Configurações → Monitor → Enviar Executável → baixar o pacote do cliente **depois** → no PC do cliente, botão direito no `.exe` → Executar como administrador (instala `C:\OrionAgente` como tarefa agendada).
**Cuidado:** o `package.json` da raiz é o do servidor (`orion-at`); o do agente (`orion-agente`, com `build`) fica só em `orion-agente/`. Já houve deploy quebrado por troca dos dois.

## Próximos passos (ordem)
1. Validar o que já está no código (ver *Pendências* na Sessão 13): deploy "Live", enviar o `.exe` 1.0.5, instalar no cliente, conferir P&B + Color ≈ total, cadastrar números de série dos equipamentos, primeiro fechamento completo (dezembro), chamado de teste no portal.
2. Natureza fiscal por item cobrado + tributos **sugeridos** por regime (editáveis, com aviso "confirme com seu contador").
3. **Espelho da nota** gerado do fechamento → **e-mail ao cliente com conferência manual** (botão travado até conferir) → avisos por data de contrato.
4. Depois: **design visual do Orion** (próxima fase planejada).

## Decisões que não devem ser revertidas
- Orion é **SaaS comercial**: campos tributários selecionáveis (regime, município, CNAE), tributos como **sugestão** editável; boleto fica para depois; nota **assistida** (sem certificado/provedor pago por ora).
- Um único agente válido: `orion-agente/agent.js` (net-snmp). `admin` ≠ `master` (`isMaster` nunca vaza para o admin comum); simulador do Monitor só para o `master`.
- O `.exe` é distribuído via **GitHub Releases** (tag `agente-exe`); variáveis `GITHUB_TOKEN` e `GITHUB_REPO=clalves13/ORIONS-BELT` no Render.
- Dados da OTSC (CNPJ, CNAEs, "Simples") não foram confirmados — conferir com o contador.

## Riscos conhecidos
Instalação do agente como tarefa agendada nunca rodou em Windows real; OIDs Xerox de P&B/Color (`...20.34` preto, `...20.33` colorido) não validados nas máquinas do cliente; rotas do Monitor ainda sem isolamento por empresa (tenant); Render gratuito dorme (primeira requisição leva 30 s–2 min).
