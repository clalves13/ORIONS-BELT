# Constelação interativa — referência visual e roteiro

## Imagem de referência
Coloque aqui o mockup gerado pelo ChatGPT como `docs/constelacao-mockup.png`.
(Ela veio anexada no chat, não tem URL pública — precisa ser salva manualmente nesta pasta.)

## Roteiro de implementação (em etapas, uma por vez)
1. **Etapa A — SVG da constelação real**: substituir o SVG decorativo atual pelo desenho das 7 estrelas
   (Betelgeuse, Bellatrix, Alnitak, Alnilam, Mintaka, Saiph, Rigel) com as posições astronômicas,
   mantendo o fundo `.orion-universe` intacto. Sem interação ainda. Testar visual.
2. **Etapa B — destaques e animação**: Betelgeuse em âmbar com halo maior; pulsação leve; conexões
   finas; `prefers-reduced-motion`. Sem cartões ainda.
3. **Etapa C — cartões de módulo (hover)**: cartões com ícone + nome + descrição, posicionados ao lado
   das estrelas (sem cobrir a constelação). Acessíveis por teclado (focus) e hover.
4. **Etapa D — clique/navegação**: cada estrela chama a função de navegação existente do módulo
   correspondente; se não autenticado, foca o campo de usuário do login. Não inventar rotas —
   mapear para as funções reais do `index.html` (ex.: `nav('page-financeiro')`, `nav('page-os')` etc.).
5. **Etapa E — pontos secundários + chips da base**: OS/Atendimento, Agenda, Laboratório, Estoque,
   Suprimentos, Relatórios, Técnicos, Portais; 4 chips (Indicadores, Chamados, Equipes, Equipamentos).
6. **Etapa F — responsividade e acessibilidade**: escalas por breakpoint, teclado, `prefers-reduced-motion`.

## Regras (repetidas do HANDOFF_DEFINITIVO)
- Script PowerShell único com backup, `node --check`, validação dos `<script>` inline, `git diff --stat`.
- Comandos git separados, um por vez, `git add` listando arquivos.
- **Nunca** `-replace '</body>'`.
- **Nunca** CSS com `display:flex !important` em `#login-screen` que impeça o `style.display='none'` do `doLogin()`.
- Não alterar `doLogin`, recuperação de senha, sessão.
- Dizer sempre o que foi e o que não foi testado.