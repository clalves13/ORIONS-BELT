/* Orion Print — constelacao interativa (Etapa C: upgrade visual)
 * Nao executa login nem navegacao. Ao selecionar modulo, emite:
 * document.dispatchEvent(new CustomEvent("orion:module-select",
 *   { detail: { module: "dashboard", star: "betelgeuse", source: "star" } }));
 */
(() => {
  "use strict";

  // Icones de linha (SVG inline), discretos.
  const ICONS = {
    dashboard: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    cadastros: '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
    bilhetagem: '<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h6M9 16h6"/></svg>',
    contratos: '<svg viewBox="0 0 24 24"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h5M10 17h3"/></svg>',
    logistica: '<svg viewBox="0 0 24 24"><rect x="2" y="7" width="13" height="10" rx="1"/><path d="M15 10h4l3 3v4h-7z"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/></svg>',
    financeiro: '<svg viewBox="0 0 24 24"><path d="M4 19V5M4 19h16"/><path d="M8 15l3-4 3 2 4-6"/></svg>',
    monitoramento: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="M7 10l2 2 3-4 2 3 3-2"/></svg>'
  };

  // Posicoes reais de Orion (x,y em % do palco) + cartao (cx,cy em %).
  const MODULES = [
    { star: "betelgeuse", module: "dashboard",      name: "Dashboard",      desc: "Visao central da operacao",        x: 26, y: 18, cx: 34, cy: 8,  delay: "0s"   },
    { star: "bellatrix",  module: "cadastros",      name: "Cadastros",      desc: "Clientes, equipamentos e dados",   x: 74, y: 22, cx: 80, cy: 12, delay: ".4s"  },
    { star: "alnitak",    module: "bilhetagem",     name: "Bilhetagem",     desc: "Leituras, paginas e MPS",          x: 47, y: 50, cx: 36, cy: 44, delay: ".8s"  },
    { star: "alnilam",    module: "contratos",      name: "Contratos",      desc: "Franquias, servicos e SLAs",       x: 50, y: 47, cx: 60, cy: 58, delay: "1.2s" },
    { star: "mintaka",    module: "logistica",      name: "Logistica",      desc: "Rotas, entregas e movimentacoes",  x: 53, y: 44, cx: 68, cy: 30, delay: "1.6s" },
    { star: "saiph",      module: "financeiro",     name: "Financeiro",     desc: "Fechamento e controle financeiro", x: 30, y: 82, cx: 12, cy: 72, delay: "2s"   },
    { star: "rigel",      module: "monitoramento",  name: "Monitoramento",  desc: "Equipamentos e telemetria",        x: 74, y: 80, cx: 78, cy: 76, delay: "2.4s" }
  ];

  // Linhas de Orion (pares de estrelas) — geometria caracteristica.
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

    const art = root.querySelector(".oc-art");
    const svg = root.querySelector(".oc-lines");
    const stars = root.querySelector(".oc-stars");
    const cards = root.querySelector(".oc-cards");

    const byStar = {};
    MODULES.forEach(m => { byStar[m.star] = m; });

    // Linhas: uma base + uma camada de fluxo por conexao.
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