/* Orion Print — constelacao interativa (Etapa D-visual: geometria real + composicao)
 * Nao executa login nem navegacao. Emite:
 * document.dispatchEvent(new CustomEvent("orion:module-select",
 *   { detail: { module: "dashboard", star: "betelgeuse", source: "star" } }));
 */
(() => {
  "use strict";

  const ICONS = {
    dashboard: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    cadastros: '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
    bilhetagem: '<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h6M9 16h6"/></svg>',
    contratos: '<svg viewBox="0 0 24 24"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h5M10 17h3"/></svg>',
    logistica: '<svg viewBox="0 0 24 24"><rect x="2" y="7" width="13" height="10" rx="1"/><path d="M15 10h4l3 3v4h-7z"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/></svg>',
    financeiro: '<svg viewBox="0 0 24 24"><path d="M4 19V5M4 19h16"/><path d="M8 15l3-4 3 2 4-6"/></svg>',
    monitoramento: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="M7 10l2 2 3-4 2 3 3-2"/></svg>'
  };

  // Geometria real de Orion + cartoes fora da constelacao.
  const MODULES = [
    { star: "betelgeuse", module: "dashboard",     name: "Dashboard",     desc: "Visao central da operacao",        x: 24, y: 14, cx: 30, cy: 4,  delay: "0s"   },
    { star: "bellatrix",  module: "cadastros",     name: "Cadastros",     desc: "Clientes, equipamentos e dados",   x: 76, y: 18, cx: 82, cy: 10, delay: ".4s"  },
    { star: "alnitak",    module: "bilhetagem",    name: "Bilhetagem",    desc: "Leituras, paginas e MPS",          x: 43, y: 50, cx: 18, cy: 44, delay: ".8s"  },
    { star: "alnilam",    module: "contratos",     name: "Contratos",     desc: "Franquias, servicos e SLAs",       x: 50, y: 47, cx: 56, cy: 62, delay: "1.2s" },
    { star: "mintaka",    module: "logistica",     name: "Logistica",     desc: "Rotas, entregas e movimentacoes",  x: 57, y: 44, cx: 70, cy: 32, delay: "1.6s" },
    { star: "saiph",      module: "financeiro",    name: "Financeiro",    desc: "Fechamento e controle financeiro", x: 28, y: 84, cx: 8,  cy: 74, delay: "2s"   },
    { star: "rigel",      module: "monitoramento", name: "Monitoramento", desc: "Equipamentos e telemetria",        x: 76, y: 80, cx: 80, cy: 76, delay: "2.4s" }
  ];

  const LINKS = [
    ["betelgeuse","bellatrix"],
    ["betelgeuse","alnitak"],
    ["bellatrix","mintaka"],
    ["alnitak","alnilam"],
    ["alnilam","mintaka"],
    ["alnitak","saiph"],
    ["mintaka","rigel"],
    ["saiph","rigel"]
  ];

  function mount() {
    if (document.getElementById("orion-constellation-mount")) return;
    const login = document.querySelector("#login-screen");
    if (!login) return;

    const root = document.createElement("div");
    root.id = "orion-constellation-mount";
    root.setAttribute("aria-label", "Atalhos visuais dos modulos Orion");
    root.innerHTML = `
      <div class="oc-scene">
        <div class="oc-dust" aria-hidden="true"></div>
        <div class="oc-art">
          <svg class="oc-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"></svg>
          <div class="oc-stars"></div>
          <div class="oc-cards"></div>
        </div>
        <div class="oc-hint">Explore os modulos do Orion</div>
      </div>`;
    login.appendChild(root);

    const svg = root.querySelector(".oc-lines");
    const stars = root.querySelector(".oc-stars");
    const cards = root.querySelector(".oc-cards");

    const byStar = {};
    MODULES.forEach(m => { byStar[m.star] = m; });

    const NS = "http://www.w3.org/2000/svg";
    LINKS.forEach(pair => {
      const a = byStar[pair[0]], b = byStar[pair[1]];
      if (!a || !b) return;
      const d = `M${a.x} ${a.y} L${b.x} ${b.y}`;
      const base = document.createElementNS(NS, "path");
      base.setAttribute("d", d);
      base.setAttribute("class", "oc-line-base");
      svg.appendChild(base);
      const flow = document.createElementNS(NS, "path");
      flow.setAttribute("d", d);
      flow.setAttribute("class", "oc-flow");
      flow.style.animationDelay = (Math.random() * 4).toFixed(2) + "s";
      svg.appendChild(flow);
    });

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
      star.setAttribute("aria-label", `${item.name}: selecionar modulo`);
      if (item.star === "betelgeuse") {
        const label = document.createElement("span");
        label.className = "oc-star-label";
        label.textContent = "BETELGEUSE";
        star.appendChild(label);
      }
      star.addEventListener("click", () => select(item, "star"));
      stars.appendChild(star);

      const card = document.createElement("button");
      card.type = "button";
      card.className = "oc-module-card";
      card.dataset.module = item.module;
      card.dataset.star = item.star;
      card.style.setProperty("--cx", `${item.cx}%`);
      card.style.setProperty("--cy", `${item.cy}%`);
      card.innerHTML = `<span class="oc-ico" aria-hidden="true">${ICONS[item.module] || ""}</span><span class="oc-txt"><strong></strong><span></span></span>`;
      card.querySelector("strong").textContent = item.name;
      card.querySelector(".oc-txt span").textContent = item.desc;
      card.setAttribute("aria-label", `${item.name}: selecionar modulo`);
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