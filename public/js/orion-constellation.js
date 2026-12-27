/* ORION PRINT — CONSTELACAO INTERATIVA (Etapa E-visual)
 * Versao visual SVG (pacote ChatGPT + icones + correcoes de integracao).
 * Preserva modulos, cartoes e evento orion:module-select.
 * Nao executa login, autenticacao ou navegacao.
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

  const MODULES = [
    { star: "betelgeuse", module: "dashboard",     name: "Dashboard",     desc: "Visao central da operacao",        x: 25.5, y: 17.5, cx: 35, cy: 8,  delay: "0s"   },
    { star: "bellatrix",  module: "cadastros",     name: "Cadastros",     desc: "Clientes, equipamentos e dados",   x: 72.5, y: 21.5, cx: 76, cy: 12, delay: ".4s"  },
    { star: "alnitak",    module: "bilhetagem",    name: "Bilhetagem",    desc: "Leituras, paginas e MPS",          x: 45.5, y: 52,   cx: 56, cy: 39, delay: ".8s"  },
    { star: "alnilam",    module: "contratos",     name: "Contratos",     desc: "Franquias, servicos e SLAs",       x: 50,   y: 48.5, cx: 63, cy: 57, delay: "1.2s" },
    { star: "mintaka",    module: "logistica",     name: "Logistica",     desc: "Rotas, entregas e movimentacoes",  x: 54.5, y: 45,   cx: 67, cy: 29, delay: "1.6s" },
    { star: "saiph",      module: "financeiro",    name: "Financeiro",    desc: "Fechamento e controle financeiro", x: 30.5, y: 80,   cx: 10, cy: 72, delay: "2s"   },
    { star: "rigel",      module: "monitoramento", name: "Monitoramento", desc: "Equipamentos e telemetria",        x: 73.5, y: 77,   cx: 76, cy: 76, delay: "2.4s" }
  ];

  const SVG_NS = "http://www.w3.org/2000/svg";

  function createConstellation() {
    return `
      <svg class="oc-lines"
           viewBox="0 0 1000 1000"
           preserveAspectRatio="xMidYMid meet"
           xmlns="${SVG_NS}"
           role="group"
           aria-label="Constelacao de Orion">
        <defs>
          <linearGradient id="oc-lineGrad" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#8ccaff"/>
            <stop offset="50%" stop-color="#d6eaff"/>
            <stop offset="100%" stop-color="#639fff"/>
          </linearGradient>
          <radialGradient id="oc-blueHalo">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
            <stop offset="12%" stop-color="#e5f7ff" stop-opacity=".95"/>
            <stop offset="35%" stop-color="#78c8ff" stop-opacity=".55"/>
            <stop offset="70%" stop-color="#398eff" stop-opacity=".17"/>
            <stop offset="100%" stop-color="#398eff" stop-opacity="0"/>
          </radialGradient>
          <radialGradient id="oc-orangeHalo">
            <stop offset="0%" stop-color="#fff8e9"/>
            <stop offset="18%" stop-color="#ffe7bd"/>
            <stop offset="43%" stop-color="#ffd29b" stop-opacity=".9"/>
            <stop offset="72%" stop-color="#ff9738" stop-opacity=".35"/>
            <stop offset="100%" stop-color="#ff9738" stop-opacity="0"/>
          </radialGradient>
          <filter id="oc-glow" x="-150%" y="-150%" width="400%" height="400%">
            <feGaussianBlur stdDeviation="8" result="blur"/>
            <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
          <filter id="oc-softGlow" x="-150%" y="-150%" width="400%" height="400%">
            <feGaussianBlur stdDeviation="3"/>
          </filter>
        </defs>

        <g class="oc-connection">
          <path d="M255 175 L725 215"/>
          <path d="M255 175 L455 520"/>
          <path d="M725 215 L545 450"/>
          <path d="M455 520 L500 485"/>
          <path d="M500 485 L545 450"/>
          <path d="M455 520 L305 800"/>
          <path d="M545 450 L735 770"/>
          <path d="M305 800 L735 770"/>
        </g>

        <g class="oc-flow-group">
          <path d="M255 175 L725 215"/>
          <path d="M255 175 L455 520"/>
          <path d="M725 215 L545 450"/>
          <path d="M455 520 L500 485"/>
          <path d="M500 485 L545 450"/>
          <path d="M455 520 L305 800"/>
          <path d="M545 450 L735 770"/>
          <path d="M305 800 L735 770"/>
        </g>

        <g class="oc-star-g oc-star-betelgeuse" transform="translate(255 175)"
           data-star="betelgeuse" data-module="dashboard" tabindex="0" role="button"
           aria-label="Betelgeuse: Dashboard">
          <circle class="oc-star-halo" r="105" fill="url(#oc-orangeHalo)"/>
          <circle class="oc-star-aura" r="48" fill="#ffad62" opacity=".12" filter="url(#oc-softGlow)"/>
          <g class="oc-diffraction">
            <path d="M-55 0 H55 M0 -55 V55"/>
            <path d="M-22 -22 L22 22 M22 -22 L-22 22"/>
          </g>
          <circle class="oc-star-core" r="8"/>
          <circle class="oc-star-hit" r="40"/>
          <text class="oc-betelgeuse-label" x="0" y="65" text-anchor="middle">BETELGEUSE</text>
        </g>

        <g class="oc-star-g" transform="translate(725 215)"
           data-star="bellatrix" data-module="cadastros" tabindex="0" role="button"
           aria-label="Bellatrix: Cadastros">
          <circle class="oc-star-halo" r="78" fill="url(#oc-blueHalo)"/>
          <g class="oc-diffraction"><path d="M-40 0 H40 M0 -40 V40"/></g>
          <circle class="oc-star-core" r="6"/>
          <circle class="oc-star-hit" r="40"/>
        </g>

        <g class="oc-star-g" transform="translate(455 520)"
           data-star="alnitak" data-module="bilhetagem" tabindex="0" role="button"
           aria-label="Alnitak: Bilhetagem">
          <circle class="oc-star-halo" r="68" fill="url(#oc-blueHalo)"/>
          <g class="oc-diffraction"><path d="M-35 0 H35 M0 -35 V35"/></g>
          <circle class="oc-star-core" r="5"/>
          <circle class="oc-star-hit" r="40"/>
        </g>

        <g class="oc-star-g" transform="translate(500 485)"
           data-star="alnilam" data-module="contratos" tabindex="0" role="button"
           aria-label="Alnilam: Contratos">
          <circle class="oc-star-halo" r="75" fill="url(#oc-blueHalo)"/>
          <g class="oc-diffraction"><path d="M-40 0 H40 M0 -40 V40"/></g>
          <circle class="oc-star-core" r="6"/>
          <circle class="oc-star-hit" r="40"/>
        </g>

        <g class="oc-star-g" transform="translate(545 450)"
           data-star="mintaka" data-module="logistica" tabindex="0" role="button"
           aria-label="Mintaka: Logistica">
          <circle class="oc-star-halo" r="68" fill="url(#oc-blueHalo)"/>
          <g class="oc-diffraction"><path d="M-35 0 H35 M0 -35 V35"/></g>
          <circle class="oc-star-core" r="5"/>
          <circle class="oc-star-hit" r="40"/>
        </g>

        <g class="oc-star-g" transform="translate(305 800)"
           data-star="saiph" data-module="financeiro" tabindex="0" role="button"
           aria-label="Saiph: Financeiro">
          <circle class="oc-star-halo" r="75" fill="url(#oc-blueHalo)"/>
          <g class="oc-diffraction"><path d="M-40 0 H40 M0 -40 V40"/></g>
          <circle class="oc-star-core" r="6"/>
          <circle class="oc-star-hit" r="40"/>
        </g>

        <g class="oc-star-g" transform="translate(735 770)"
           data-star="rigel" data-module="monitoramento" tabindex="0" role="button"
           aria-label="Rigel: Monitoramento">
          <circle class="oc-star-halo" r="92" fill="url(#oc-blueHalo)"/>
          <g class="oc-diffraction"><path d="M-48 0 H48 M0 -48 V48"/></g>
          <circle class="oc-star-core" r="7"/>
          <circle class="oc-star-hit" r="40"/>
        </g>
      </svg>
    `;
  }

  function mount() {
    if (document.getElementById("orion-constellation-mount")) return;
    const login = document.querySelector("#login-screen");
    if (!login) return;

    // NAO alterar style inline do #login-screen (regra do incidente 26/12).
    const root = document.createElement("div");
    root.id = "orion-constellation-mount";
    root.setAttribute("aria-label", "Atalhos visuais dos modulos Orion");
    root.innerHTML = `
      <div class="oc-scene">
        <div class="oc-art">
          ${createConstellation()}
          <div class="oc-cards"></div>
        </div>
        <div class="oc-hint">Explore os modulos do Orion</div>
      </div>`;
    login.appendChild(root);

    const svg = root.querySelector(".oc-lines");
    const cards = root.querySelector(".oc-cards");

    function select(item, source) {
      root.querySelectorAll(".oc-star-g, .oc-module-card").forEach(el => {
        const active = el.dataset.module === item.module || el.dataset.star === item.star;
        el.classList.toggle("is-active", active);
        if (el.classList.contains("oc-star-g")) el.setAttribute("aria-pressed", String(active));
      });
      document.dispatchEvent(new CustomEvent("orion:module-select", {
        bubbles: true,
        detail: { module: item.module, star: item.star, source }
      }));
    }

    svg.addEventListener("click", event => {
      const target = event.target.closest(".oc-star-g");
      if (!target || !svg.contains(target)) return;
      const item = MODULES.find(m => m.star === target.dataset.star);
      if (item) select(item, "star");
    });

    svg.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const target = event.target.closest(".oc-star-g");
      if (!target) return;
      event.preventDefault();
      const item = MODULES.find(m => m.star === target.dataset.star);
      if (item) select(item, "star");
    });

    MODULES.forEach(item => {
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