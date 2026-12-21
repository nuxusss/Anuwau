(() => {
  'use strict';

  const CFG = {
    wallpaper: '',          // свой фон: ссылка на картинку, иначе мягкий градиент
    pageAlpha: 0.15,
    cardAlpha: 0.25,
    messageAlpha: 0.7,
    overlayAlpha: 0.94,     // окна поверх экрана (подарки, меню): почти непрозрачные
    fixOverlays: true,      // не просвечивать нижний экран сквозь окна
    cardBlur: 0,
    glassBlur: 1,
    maxGlass: 4,
    glassIsland: true,
    glassInput: true,
    glassBars: false,
    glassSidebars: false,
    glassButtons: false,
    useLib: false,          // false: стекло на CSS (никогда не «залипает» поверх чатов); true: библиотека LiquidGlass
    rainbow: 0,
  };

  const wall = document.createElement('div');
  wall.id = 'lg-wall';
  document.body.prepend(wall);

  const picture = CFG.wallpaper ? `url("${CFG.wallpaper}") center / cover` : 'var(--lg-mesh)';

  const style = document.createElement('style');
  style.textContent = `
    :root {
      /* как в Telegram / Instagram: мягкая сетка из 3 цветов без резких кругов */
      --lg-mesh:
        radial-gradient(90% 55% at 8% 4%,   rgba(124,92,255,.60) 0%, rgba(124,92,255,0) 70%),
        radial-gradient(80% 50% at 100% 22%, rgba(40,150,255,.46) 0%, rgba(40,150,255,0) 70%),
        radial-gradient(100% 60% at 70% 100%, rgba(226,72,190,.38) 0%, rgba(226,72,190,0) 72%),
        linear-gradient(180deg, #171346 0%, #100f35 55%, #0b0b26 100%);
      --lg-tint: rgba(255,255,255,.12);
      --lg-line: rgba(255,255,255,.30);
    }
    @media (prefers-color-scheme: light) {
      :root {
        --lg-mesh:
          radial-gradient(90% 55% at 8% 4%,   rgba(150,120,255,.50) 0%, rgba(150,120,255,0) 70%),
          radial-gradient(80% 50% at 100% 22%, rgba(90,190,255,.45) 0%, rgba(90,190,255,0) 70%),
          radial-gradient(100% 60% at 70% 100%, rgba(255,140,220,.40) 0%, rgba(255,140,220,0) 72%),
          linear-gradient(180deg, #eef0ff 0%, #f5eeff 55%, #e9f4ff 100%);
        --lg-tint: rgba(255,255,255,.38);
        --lg-line: rgba(255,255,255,.75);
      }
    }
    html, body { background: transparent !important; }
    #lg-wall {
      position: fixed; inset: 0; z-index: -1; pointer-events: none;
      background: ${picture};
      contain: strict; transform: translateZ(0);
    }
    /* тонкий шум, чтобы градиент не «полосил» */
    #lg-wall::before {
      content: ""; position: absolute; inset: 0; opacity: .07; mix-blend-mode: overlay;
      background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>");
    }
    @media (prefers-color-scheme: dark) {
      #lg-wall::after { content: ""; position: absolute; inset: 0; background: rgba(0,0,0,.18); }
    }

    /* стекло на чистом CSS: живёт ТОЛЬКО на своём элементе и исчезает вместе с ним */
    .lg-glass {
      background-color: var(--lg-tint) !important;
      background-image: linear-gradient(180deg, rgba(255,255,255,.26) 0%, rgba(255,255,255,0) 42%) !important;
      -webkit-backdrop-filter: blur(22px) saturate(1.9) brightness(1.08);
      backdrop-filter: blur(22px) saturate(1.9) brightness(1.08);
      border: 1px solid var(--lg-line) !important;
      box-shadow: inset 0 1px 1px rgba(255,255,255,.55), inset 0 -1px 1px rgba(255,255,255,.10),
                  0 10px 30px rgba(0,0,0,.28) !important;
    }

    [data-glass] {
      --glass-blur: ${CFG.glassBlur}; --glass-depth: 60; --glass-bezel: 36;
      --glass-rainbow: ${CFG.rainbow}; --glass-shine: .6; --glass-saturate: 1.8;
    }
    .lg-card { backdrop-filter: blur(${CFG.cardBlur}px); }
    [data-glass='panel']:focus-within, .lg-glass:focus-within {
      box-shadow: 0 0 0 2px rgba(255,255,255,.55), 0 0 18px rgba(160,140,255,.55) !important;
      transition: box-shadow .2s;
    }
    .lg-island {
      margin: 8px 10px 12px !important;
      width: calc(100% - 20px) !important;
      box-sizing: border-box !important;
      border-radius: 28px !important;
    }
    .lg-island:not(.lg-glass) {
      border: 0 !important;
      background-color: rgba(255,255,255,.3) !important;
      box-shadow: 0 6px 16px rgba(0,0,0,.2) !important;
    }
  `;
  document.head.append(style);
  document.body.dataset.glassSource = '#lg-wall';

  const SKIP = 'img, video, canvas, svg, svg *, script, style, #lg-wall';
  const CANDIDATES = 'div, section, aside, header, footer, nav, article, form, main, ul, button';
  const TAGS = new Set(['DIV', 'SECTION', 'ASIDE', 'HEADER', 'FOOTER', 'NAV', 'ARTICLE', 'FORM', 'MAIN', 'UL', 'BUTTON']);
  const done = new WeakSet();
  const tries = new WeakMap();
  const queue = new Set();
  const painted = new WeakMap();
  const pending = new Set();
  let glassN = 0;
  let sideEdge = 0;
  let scheduled = false;
  let islandDone = false;

  const idle = window.requestIdleCallback ||
    (cb => setTimeout(() => cb({ timeRemaining: () => 8 }), 50));

  function enqueue(node) {
    if (node.nodeType !== 1) return;
    queue.add(node);
    node.querySelectorAll(CANDIDATES).forEach(e => queue.add(e));
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    idle(work, { timeout: 400 });
  }

  function decide(el, vw, vh) {
    const box = el.getBoundingClientRect();
    if (box.width < 24 || box.height < 24) {
      const n = (tries.get(el) || 0) + 1;
      tries.set(el, n);
      if (n < 4) pending.add(el);
      else done.add(el);
      return null;
    }
    done.add(el);

    const cs = getComputedStyle(el);
    const m = cs.backgroundColor.match(/^rgba?\(([^)]+)\)/);
    if (!m) return null;
    const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    if (a < 0.6) return null;

    const isButton = el.tagName === 'BUTTON' || el.getAttribute('role') === 'button';
    const isInput = !isButton && box.height < 130 && box.width > 200 &&
      !!el.querySelector(':scope > textarea, :scope > input, :scope > [contenteditable="true"]');
    const isPage = box.width * box.height > vw * vh * 0.45;
    const isBar = box.width > vw * 0.4 && box.height >= 40 && box.height <= 130;
    const isSide = box.height > vh * 0.6 && box.width >= 56 && box.width < vw * 0.45;

    // окно поверх экрана (подарки, меню, шторки): его фон нельзя делать прозрачным,
    // иначе сквозь него просвечивает список чатов
    const z = parseInt(cs.zIndex, 10) || 0;
    const floating = cs.position === 'fixed' || cs.position === 'absolute';
    const isLayer = CFG.fixOverlays && !isInput && !isButton && floating &&
      ((isPage && z > 0) || el.matches('[role="dialog"], [aria-modal="true"]'));

    if (isSide && !isPage && box.left < 8) sideEdge = Math.max(sideEdge, box.right);

    let kind = 'alpha';
    if (isButton && CFG.glassButtons) kind = 'glass-button';
    else if (isInput && CFG.glassInput) kind = 'glass-panel';
    else if (!isPage && ((isBar && CFG.glassBars) || (isSide && CFG.glassSidebars))) kind = 'glass-panel';

    const edge = sideEdge || (vw >= 700 ? vw * 0.26 : Infinity);
    const isMsg = !isPage && !isBar && !isSide && !isInput && box.left >= edge - 2;
    const isBase = isPage || isBar || isSide;

    return { el, kind, r, g, b, isPage, isMsg, isBase, isLayer, big: box.width > 180 && box.height > 80 };
  }

  function apply(d) {
    const { el } = d;
    if (d.kind !== 'alpha') {
      if (!CFG.useLib) {
        // стекло на CSS
        if (!el.closest('.lg-glass') && !el.querySelector('.lg-glass') && glassN < CFG.maxGlass) {
          el.classList.add('lg-glass');
          glassN++;
          return;
        }
      } else if (glassN < CFG.maxGlass && !el.closest('[data-glass]') && !el.querySelector('[data-glass]')) {
        el.dataset.glass = d.kind === 'glass-button' ? 'button' : 'panel';
        glassN++;
        return;
      }
    }
    const alpha = d.isLayer ? CFG.overlayAlpha
      : d.isBase ? CFG.pageAlpha
      : d.isMsg ? CFG.messageAlpha
      : CFG.cardAlpha;
    el.style.setProperty('background-color', `rgba(${d.r}, ${d.g}, ${d.b}, ${alpha})`, 'important');
    painted.set(el, { r: d.r, g: d.g, b: d.b, a: alpha });
    if (CFG.cardBlur > 0 && !d.isPage && d.big) el.classList.add('lg-card');
  }

  function work() {
    scheduled = false;
    const vw = innerWidth, vh = innerHeight;
    const batch = [];
    for (const el of queue) {
      queue.delete(el);
      if (el.isConnected && !done.has(el) && TAGS.has(el.tagName) && !el.matches(SKIP)) {
        batch.push(el);
        if (batch.length >= 120) break;
      }
    }
    const plan = [];
    for (const el of batch) {
      const d = decide(el, vw, vh);
      if (d) plan.push(d);
    }
    for (const d of plan) apply(d);

    if (!islandDone) island();
    if (queue.size) schedule();
  }

  const hoverStyle = document.createElement('style');
  document.head.append(hoverStyle);
  const doneRules = new WeakSet();

  function splitTop(sel) {
    const out = [];
    let depth = 0, cur = '';
    for (const ch of sel) {
      if (ch === '(' || ch === '[') depth++;
      else if (ch === ')' || ch === ']') depth--;
      if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  const hasBg = r =>
    !!(r.style && (r.style.background || r.style.backgroundColor)) ||
    (!!r.cssRules && [...r.cssRules].some(hasBg));

  function fixHover(rules, parent = '') {
    for (const rule of rules) {
      let full = parent;
      if (rule.selectorText !== undefined) {
        const sel = rule.selectorText;
        full = !parent ? sel
          : sel.includes('&') ? sel.replace(/&/g, `:is(${parent})`)
          : `:is(${parent}) :is(${sel})`;
        if (full.includes(':hover') && !doneRules.has(rule) && hasBg(rule)) {
          doneRules.add(rule);
          const hoverSel = splitTop(full).filter(x => x.includes(':hover')).join(', ');
          try {
            hoverStyle.sheet.insertRule(
              `${hoverSel} { background: rgba(255,255,255,.28) !important; }`,
              hoverStyle.sheet.cssRules.length);
          } catch {}
        }
      }
      if (rule.cssRules) fixHover(rule.cssRules, full);
    }
  }

  function scanHover() {
    for (const sheet of document.styleSheets) {
      if (sheet === hoverStyle.sheet || sheet === style.sheet) continue;
      try { fixHover(sheet.cssRules); } catch {}
    }
  }

  function island() {
    const hit = document.evaluate(
      "//*[not(*)][normalize-space(text())='Мой профиль']",
      document.body, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    let el = hit;
    if (!el) return;
    while (el.parentElement && el.parentElement.getBoundingClientRect().height < 110) {
      el = el.parentElement;
    }
    islandDone = true;
    if (el.classList.contains('lg-island')) return;
    done.add(el);
    el.classList.add('lg-island');
    el.removeAttribute('data-glass');
    if (!CFG.glassIsland) return;

    if (!CFG.useLib) {
      // стекло — это стиль самого островка: показался экран с островком — стекло есть,
      // ушли в чат — исчезло вместе с ним
      el.classList.add('lg-glass');
      return;
    }
    el.dataset.glass = 'panel';
    glassN++;
    if (window.LiquidGlass) {
      try {
        if (typeof window.LiquidGlass.auto === 'function') window.LiquidGlass.auto();
        else if (typeof window.LiquidGlass.glass === 'function') window.LiquidGlass.glass(el);
      } catch (e) { console.warn('[mod.js] LiquidGlass:', e); }
    } else {
      setTimeout(() => {
        if (window.LiquidGlass && window.LiquidGlass.auto) window.LiquidGlass.auto();
      }, 500);
    }
  }

  const isLib = n => {
    const c = typeof n.className === 'string' ? n.className : '';
    return /glass|liquid/i.test(c) || /glass/i.test(n.tagName);
  };

  new MutationObserver(muts => {
    let added = false;
    for (const m of muts) {
      if (!m.addedNodes.length) continue;
      const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (!t || t.closest('[data-glass]')) continue;
      for (const n of m.addedNodes) {
        if (n.nodeType === 1 && !isLib(n)) { enqueue(n); added = true; }
      }
    }
    if (added) schedule();
  }).observe(document.body, { childList: true, subtree: true });

  const RGB = /^rgba?\(([^)]+)\)/;
  function keepPainted(el, p) {
    const st = el.style;
    const m = st.backgroundColor.match(RGB);
    let c = null;
    if (m) {
      const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      c = { r, g, b, a };
      if (a === p.a && st.getPropertyPriority('background-color') === 'important') return;
    }
    if (!c || c.a === 0) c = p;
    st.setProperty('background-color', `rgba(${c.r}, ${c.g}, ${c.b}, ${p.a})`, 'important');
  }

  new MutationObserver(muts => {
    let any = false;
    for (const m of muts) {
      const el = m.target;
      if (m.attributeName === 'style') {
        const p = painted.get(el);
        if (p) { keepPainted(el, p); continue; }
        if (!el.style.backgroundColor || !TAGS.has(el.tagName) || el.hasAttribute('data-glass') || el.classList.contains('lg-glass')) continue;
      } else if (painted.has(el) || !TAGS.has(el.tagName) || el.closest('[data-glass]') || el.closest('.lg-glass') || el.id === 'lg-wall') continue;
      done.delete(el);
      tries.delete(el);
      queue.add(el);
      any = true;
    }
    if (any) schedule();
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class', 'style'] });

  let hoverTimer;
  new MutationObserver(() => {
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(scanHover, 1000);
  }).observe(document.head, { childList: true });

  let retryTimer;
  function flushPending() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      for (const el of pending) queue.add(el);
      pending.clear();
      if (queue.size) schedule();
    }, 1200);
  }
  addEventListener('resize', flushPending);
  setInterval(() => { if (pending.size) flushPending(); }, 3000);

  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => location.reload());

  scanHover();
  enqueue(document.body);
  schedule();
})();
