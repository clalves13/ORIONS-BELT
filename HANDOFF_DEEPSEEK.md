# HANDOFF — Constelação Orion Print

## Entrega
- `orion-constellation.css`: camada visual isolada.
- `orion-constellation.js`: cria a constelação SVG/HTML e emite eventos de seleção.
- Não substitui nem altera o fundo estrelado já existente.

## Instalação
1. Copie o CSS para `public/css/orion-constellation.css`.
2. Copie o JS para `public/js/orion-constellation.js`.
3. Na página que contém `#login-screen`, carregue os arquivos:
   ```html
   <link rel="stylesheet" href="/css/orion-constellation.css">
   <script src="/js/orion-constellation.js" defer></script>
   ```
4. O script procura `#login-screen` e cria automaticamente `#orion-constellation-mount` como filho dele. Não é necessário inserir HTML adicional.

## Integração com o DeepSeek
O código visual não faz login, não valida sessão e não navega para rotas. Quando uma estrela ou cartão é selecionado, dispara o evento global:

```js
document.addEventListener("orion:module-select", (event) => {
  const { module, star, source } = event.detail;
  // Conectar aqui à lógica de acesso/autenticação já existente.
});
```

Valores de `module` emitidos:
- `dashboard`
- `cadastros`
- `bilhetagem`
- `contratos`
- `logistica`
- `financeiro`
- `monitoramento`

`star` identifica a estrela (`betelgeuse`, `bellatrix`, `alnitak`, `alnilam`, `mintaka`, `saiph`, `rigel`). `source` informa se o clique veio de `star` ou `card`.

**Importante:** os slugs acima são identificadores semânticos da camada visual, não nomes de rotas. O DeepSeek deve mapear cada slug para a rota/função que realmente existe no sistema. Se algum módulo tiver outro nome ou não estiver ativo, ajustar somente o array `MODULES` no JS.

## Posicionamento e compatibilidade
- O mount é criado dentro de `#login-screen`, com posição absoluta e `pointer-events: none` na camada geral; apenas estrelas e cartões recebem clique.
- A camada não altera `doLogin()`, campos, botões, recuperação de senha, sessão, backend ou rotas.
- O script só cria a camada se `#login-screen` existir. Se o login for montado dinamicamente depois do `DOMContentLoaded`, chamar `window.OrionConstellationMount?.()` não está disponível nesta primeira versão; nesse caso, mover o carregamento do script para depois da criação do login ou solicitar ajuste.
- O `#login-screen` precisa ser o contêiner visual da tela de login. Em telas pequenas, os cartões são ocultados e as estrelas ficam discretas para não cobrir o formulário.
- O fundo animado `.orion-universe` existente deve permanecer intacto.

## Verificações antes do deploy
1. Confirmar que a tela não ganhou uma segunda camada de estrelas de fundo.
2. Testar clique/teclado em estrela e cartão e verificar o evento `orion:module-select`.
3. Confirmar que o login tradicional continua funcionando sem clicar na constelação.
4. Confirmar posicionamento em desktop, tablet e celular.
5. Validar no console que não há erros e que os slugs foram mapeados para funções reais.

## Limites desta entrega
É uma primeira implementação visual independente. Não foi conectada às rotas, não foi testada dentro do `index.html` real e não foi feito deploy. A associação estrela/módulo é uma proposta visual e deve ser confirmada com os módulos ativos do Orion.
