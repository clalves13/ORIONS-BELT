# HANDOFF — CONSTELAÇÃO INTERATIVA (ÓRION) NA TELA DE LOGIN

> Documento gerado pelo ChatGPT e preservado aqui como referência.
> **NÃO implementar sem antes ler o HANDOFF_DEFINITIVO.md e cumprir as regras de trabalho.**
> Implementar em ETAPAS, uma por vez, com backup + node --check + git diff --stat.

## Objetivo
Transformar a constelação de Órion (que hoje é só fundo decorativo animado no login) em um
**mapa interativo dos módulos do sistema**: cada estrela principal representa uma área da gestão
de outsourcing de impressão, com hover (cartão do módulo) e clique (leva ao módulo, se logado).

## 1. ARQUIVOS E AMBIENTE
- Repositório: `clalves13/ORIONS-BELT`, branch `main`, pasta `C:\orion_at`.
- App: `public/index.html` · CSS: `public/css/orion-pro.css` · JS: `public/js/orion-pro.js` · Server: `server.js`.
- Hospedagem: Render (auto-deploy via GitHub). Preservar `.orion-universe` como filho direto de `#login-screen`.

## 2. PRESERVAR O UNIVERSO EXISTENTE
Já existe: fundo estrelado animado, camada `.orion-universe`, constelação SVG/CSS, animação das estrelas
pequenas, título institucional, formulário de autenticação, recuperação de senha, seletor PT/EN/ES,
rodapé e termos. **Não recriar o fundo. Não substituir a animação atual.**

## 3. CONSTELAÇÃO REAL DE ÓRION (7 estrelas principais)
- Betelgeuse (ombro superior esquerdo, âmbar/alaranjado) — **destaque**: halo maior, pulsação lenta, rótulo "BETELGEUSE / Central da Operação".
- Bellatrix (ombro superior direito)
- Alnitak, Alnilam, Mintaka (cinturão — 3 estrelas alinhadas)
- Saiph (inferior esquerdo)
- Rigel (inferior direito)
Respeitar a geometria característica de Órion (não é constelação genérica).

## 4. ASSOCIAÇÃO ESTRELA → MÓDULO (proposta)
| Estrela | Módulo |
|---|---|
| Betelgeuse | Dashboard / Central da Operação |
| Rigel | Monitoramento |
| Bellatrix | Cadastros |
| Saiph | Financeiro |
| Alnitak | Bilhetagem / MPS |
| Alnilam | Contratos |
| Mintaka | Logística |

Pontos secundários discretos: OS e Atendimento, Agenda, Laboratório, Estoque, Suprimentos do Cliente,
Relatórios, Equipes e Técnicos, Portais.
**Regra:** os módulos apontam para funções/identificadores REAIS do sistema. Não inventar rotas.
Cada módulo deve chamar a função de navegação existente (ex.: `nav('page-financeiro')` ou equivalente)
depois do login; se não autenticado, focar o formulário de login.

## 5. INTERAÇÃO
- Normal: brilho, halo, pulsação leve, conexões finas.
- Hover: aumenta brilho, destaca a conexão, mostra cartão (nome + descrição), transição suave.
- Clique: apresenta o módulo; **não** permitir acesso não autenticado (se não logado, foca o login;
  se logado, usa a navegação existente).
- Acessibilidade: acesso por teclado, `prefers-reduced-motion`, não depender só de hover.

## 6. BETELGEUSE — DESTAQUE
Tonalidade âmbar/alaranjada, halo maior, pulsação lenta, dispersão de luz, rótulo "BETELGEUSE",
descrição "Central da Operação". Sofisticado, tecnológico, profissional — sem exagero.

## 7. ANIMAÇÃO DO FUNDO
Manter o movimento das estrelas pequenas. Acrescentar apenas: luminosidade discreta, pulsação das
estrelas principais, fluxo nas conexões, profundidade. Não deslocar as estrelas de suas posições.

## 8. DISTRIBUIÇÃO VISUAL
Login à esquerda; título no alto; constelação à direita; cartões dos módulos próximos às estrelas
(sem cobrir a constelação); bandeiras no canto superior direito; rodapé na posição atual.
Não transformar a tela em dashboard.

## 9. RESPONSIVIDADE / ACESSIBILIDADE
Desktop: constelação completa. Notebook: ajustar escala. Tablet: reduzir cartões/espaçamentos.
Celular: preservar o login e navegação adaptada. Teclado + `prefers-reduced-motion` + não depender de hover.

## 10. REGRAS DE IMPLEMENTAÇÃO (obrigatórias)
1. Backup antes de qualquer alteração (`.bak.<nome>.<stamp>`).
2. Inspecionar o código existente antes de escrever.
3. Reutilizar funções, identificadores e classes existentes.
4. Não duplicar animações ou camadas SVG.
5. **Não alterar `doLogin()`, recuperação de senha ou sessões.**
6. **Não inserir CSS que impeça o JavaScript de ocultar o login** (cuidado com `display:flex !important`).
7. Atenção a `display:flex !important` vs `display:none` (lição do incidente de 26/12 — ver HANDOFF_DEFINITIVO §6).
8. **Não usar substituição indiscriminada de `</body>`** (corrompe o `<script>` principal).
9. Não remover funcionalidades existentes.
10. Não alterar o backend para uma mudança exclusivamente visual.

## 11. VALIDAÇÕES OBRIGATÓRIAS
Carregamento inicial; animação do fundo; posição das 7 estrelas; hover/cartões; clique nas estrelas;
login válido; login inválido; recuperação de senha; idiomas PT/EN/ES; ocultação correta da tela de
login; responsividade; console do navegador; compatibilidade com os módulos existentes.
Executar `node --check` nos JS e validar os `<script>` embutidos do HTML.

## 12. ENTREGA
Arquivos modificados, backup criado, descrição das alterações, resultado dos testes, problemas
encontrados, o que não foi testado. **Não fazer deploy sem autorização.**

## RESULTADO ESPERADO
Tela de entrada que mantém o universo animado original do Orion e transforma a constelação real de
Órion em identidade visual interativa, com Betelgeuse em destaque e cada estrela representando uma
área da gestão de outsourcing de impressão.

## REFERÊNCIA VISUAL (mockup)
O mockup (imagem) mostra: login à esquerda (cartão branco), título acima, constelação à direita com
7 estrelas + conexões, **cartões de módulo** (ícone + nome + descrição) ao redor das estrelas,
"Betelgeuse / Central da Operação" em destaque, 4 "chips" na base (Indicadores e Dashboards,
Chamados e Suporte Técnico, Equipes e Produtividade, Equipamentos e Manutenção), bandeiras no topo
direito e rodapé.
Coloque a imagem em `docs/constelacao-mockup.png` (não vai pelo script — anexar manualmente).