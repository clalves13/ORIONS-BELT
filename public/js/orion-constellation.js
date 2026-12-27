/* Orion Print — constelação interativa
 * Não executa login nem navegação. Ao selecionar módulo, emite:
 * document.dispatchEvent(new CustomEvent("orion:module-select",
 *   { detail: { module: "dashboard", star: "betelgeuse" } }));
 */
(() => {
  "use strict";

  const MODULES = [
    { star: "betelgeuse", module: "dashboard", name: "Dashboard", desc: "Visão central da operação", x: 28, y: 20, cx: 35, cy: 8, delay: "0s" },
    { star: "bellatrix", module: "cadastros", name: "Cadastros", desc: "Clientes, equipamentos e dados", x: 72, y: 24, cx: 76, cy: 12, delay: ".4s" },
    { star: "alnitak", module: "bilhetagem", name: "Bilhetagem", desc: "Leituras, páginas e MPS", x: 47, y: 50, cx: 56, cy: 39, delay: ".8s" },
    { star: "alnilam", module: "contratos", name: "Contratos", desc: "Franquias, serviços e SLAs", x: 50, y: 47, cx: 63, cy: 57, delay: "1.2s" },
    { star: "mintaka", module: "logistica", name: "Logística", desc: "Rotas, entregas e movimentações", x: 53, y: 44, cx: 67, cy: 29, delay: "1.6s" },
    { star: "saiph", module: "financeiro", name: "Financeiro", desc: "Fechamento e controle financeiro", x: 31, y: 82, cx: 10, cy: 72, delay: "2s" },
    { star: "rigel", module: "monitoramento", name: "Monitoramento", desc: "Equipamentos e telemetria", x: 73, y: 80, cx: 76, cy: 76, delay: "2.4s" }
  ];

  function mount() {
    if (document.getElementById("orion-constellation-mount")) return;
    const login = document.querySelector("#login-screen");
    if (!login) return;

    // A camada é posicionada sobre o login, sem alterar seus controles.
    // (removido) nao alterar style inline do #login-screen
    const root = document.createElement("div");
    root.id = "orion-constellation-mount";
    root.setAttribute("aria-label", "Atalhos visuais dos módulos Orion");
    root.innerHTML = `
      <div class="oc-scene">
        <div class="oc-art">
          <svg class="oc-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path d="M28 20 L49 48 L55 46 L61 44 L72 24 M49 48 L31 82 M55 46 L73 80 M28 20 L72 24 M31 82 L73 80"/>
          </svg>
          <div class="oc-stars"></div>
          <div class="oc-cards"></div>
        </div>
        <div class="oc-hint">Explore os módulos do Orion</div>
      </div>`;
    login.appendChild(root);

    const stars = root.querySelector(".oc-stars");
    const cards = root.querySelector(".oc-cards");

    function select(item, source) {
      root.querySelectorAll(".oc-star, .oc-module-card").forEach(el => {
        const active = el.dataset.module === item.module || el.dataset.star === item.star;
        el.classList.toggle("is-active", active);
      });
      document.dispatchEvent(new CustomEvent("orion:module-select", {
        bubbles: true,
        detail: { module: item.module, star: item.star, source }
      }));
    }

    MODULES.forEach(item => {
      const star = document.createElement("button");
      star.type = "button";
      star.className = "oc-star";
      star.dataset.star = item.star;
      star.dataset.module = item.module;
      star.style.setProperty("--x", `${item.x}%`);
      star.style.setProperty("--y", `${item.y}%`);
      star.style.setProperty("--delay", item.delay);
      star.setAttribute("aria-label", `${item.name}: selecionar módulo`);
      const label = document.createElement("span");
      label.className = "oc-star-label";
      label.textContent = item.star === "betelgeuse" ? "BETELGEUSE" : item.star.toUpperCase();
      star.appendChild(label);
      star.addEventListener("click", () => select(item, "star"));
      stars.appendChild(star);

      const card = document.createElement("button");
      card.type = "button";
      card.className = "oc-module-card";
      card.dataset.module = item.module;
      card.dataset.star = item.star;
      card.style.setProperty("--cx", `${item.cx}%`);
      card.style.setProperty("--cy", `${item.cy}%`);
      card.innerHTML = `<strong></strong><span></span>`;
      card.querySelector("strong").textContent = item.name;
      card.querySelector("span").textContent = item.desc;
      card.setAttribute("aria-label", `${item.name}: selecionar módulo`);
      card.addEventListener("click", () => select(item, "card"));
      cards.appendChild(card);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  } else {
    mount();
  }
})(); 
