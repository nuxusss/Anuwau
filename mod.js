(() => {
  'use strict';

  // ===== ОПРЕДЕЛЕНИЕ iOS WKWebView =====
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
                (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // ===== НАСТРОЙКИ =====
  const CFG = {
    wallpaper: '',
    pageAlpha: 0.15,
    cardAlpha: 0.25,
    messageAlpha: 0.7,
    cardBlur: 0,
    glassBlur: 1,
    maxGlass: 4,
    glassIsland: true,
    glassInput: true,
    glassBars: false,
    glassSidebars: false,
    glassButtons: false,
    rainbow: 0,
    // На iOS WKWebView SVG-фильтры в backdrop-filter не работают —
    // отключаем "настоящее стекло", оставляем только прозрачность
    disableSvgGlassOnIOS: true,
  };

  // ===== СТИЛИ =====
  const style = document.createElement('style');
  style.textContent = `
    html, body { background: transparent !important; background-color: transparent !important; }
    #lg-wall {
      position: fixed; inset: 0; z-index: -1; pointer-events: none;
      background: ${CFG.wallpaper
        ? `url("${CFG.wallpaper}") center / cover`
        : `repeating-linear-gradient(115deg, #fff3 0 6px, transparent 6px 46px),
           radial-gradient(circle at 18% 22%, #ffb347 0 13vmax, transparent 13.2vmax),
           radial-gradient(circle at 82% 30%, #ff4f9a 0 16vmax, transparent 16.2vmax),
           radial-gradient(circle at 40% 85%, #2fe6c8 0 18vmax, transparent 18.2vmax),
           linear-gradient(135deg, #2b4bd8, #6a2bbd)`};
      contain: strict; transform: translateZ(0);
    }
    @media (prefers-color-scheme: dark) {
      #lg-wall::after { content: ""; position: absolute; inset: 0; background: rgba(0,0,0,.45); }
    }
    [data-glass] {
      --glass-blur: ${CFG.glassBlur}; --glass-depth: 60; --glass-bezel: 36;
      --glass-rainbow: ${CFG.rainbow}; --glass-shine: .6; --glass-saturate: 1.8;
    }
    .lg-card {
      -webkit-backdrop-filter: blur(${CFG.cardBlur}px);
      backdrop-filter: blur(${CFG.cardBlur}px);
    }
    [data-glass='panel']:focus-within {
      box-shadow: 0 0 0 2px rgba(255,255,255,.55), 0 0 18px rgba(160,140,255,.55) !important;
      transition: box-shadow .2s;
    }
    .lg-island {
      margin: 8px 10px 12px !important;
      width: calc(100% - 20px) !important;
      box-sizing: border-box !important;
      border: 0 !important;
      border-radius: 28px !important;
      background-color: rgba(255,255,255,.3) !important;
      box-shadow: 0 6px 16px rgba(0,0,0,.2) !important;
    }
  `;

  function injectStyle() {
    if (!document.head) {
      requestAnimationFrame(injectStyle);
      return;
    }
    document.head.append(style);

    // Фон-подложка
    if (!document.getElementById('lg-wall')) {
      const wall = document.createElement('div');
      wall.id = 'lg-wall';
      document.body.prepend(wall);
    }
    document.body.dataset.glassSource = '#lg-wall';
  }

  // ===== РАЗБОР СТРАНИЦЫ =====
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

  const idle = window.requestIdleCallback
    ? window.requestIdleCallback
    : (cb) => setTimeout(() => cb({ timeRemaining: () => 8 }), 50);

  function enqueue(node) {
    if (!node || node.nodeType !== 1) return;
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

    const m = getComputedStyle(el).backgroundColor.match(/^rgba?\(([^)]+)\)/);
    if (!m) return null;
    const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    if (a < 0.6) return null;

    const isButton = el.tagName === 'BUTTON' || el.getAttribute('role') === 'button';
    const isInput = !isButton && box.height < 130 && box.width > 200 &&
      !!el.querySelector(':scope > textarea, :scope > input, :scope > [contenteditable="true"]');
    const isPage = box.width * box.height > vw * vh * 0.45;
    const isBar = box.width > vw * 0.4 && box.height >= 40 && box.height <= 130;
    const isSide = box.height > vh * 0.6 && box.width >= 56 && box.width < vw * 0.45;

    if (isSide && !isPage && box.left < 8) sideEdge = Math.max(sideEdge, box.right);

    let kind = 'alpha';
    if (isButton && CFG.glassButtons) kind = 'glass-button';
    else if (isInput && CFG.glassInput) kind = 'glass-panel';
    else if (!isPage && ((isBar && CFG.glassBars) || (isSide && CFG.glassSidebars))) kind = 'glass-panel';

    const edge = sideEdge || (vw >= 700 ? vw * 0.26 : Infinity);
    const isMsg = !isPage && !isBar && !isSide && !isInput && box.left >= edge - 2;
    const isBase = isPage || isBar || isSide;

    return { el, kind, r, g, b, isPage, isMsg, isBase, big: box.width > 180 && box.height > 80 };
  }

  function apply(d) {
    const { el } = d;
    // На iOS не включаем SVG-стекло — только прозрачность
    const canUseGlass = !(isIOS && CFG.disableSvgGlassOnIOS) &&
                        d.kind !== 'alpha' && glassN < CFG.maxGlass &&
                        !el.closest('[data-glass]') && !el.querySelector('[data-glass]');

    if (canUseGlass) {
      el.dataset.glass = d.kind === 'glass-button' ? 'button' : 'panel';
      glassN++;
      return;
    }
    const alpha = d.isBase ? CFG.pageAlpha : d.isMsg ? CFG.messageAlpha : CFG.cardAlpha;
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

  // ===== НАВЕДЕНИЕ =====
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

  // ===== НИЖНЯЯ ПАНЕЛЬ ОСТРОВКОМ =====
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
    if (!CFG.glassIsland) { el.classList.add('lg-island'); done.add(el); return; }
    if (el.hasAttribute('data-glass')) glassN--;
    el.removeAttribute('data-glass');
    el.classList.add('lg-island');
    done.add(el);
    el.dataset.glass = 'panel';
    glassN++;
  }

  // ===== НАБЛЮДАТЕЛИ =====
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

  let styleDebounce;
  new MutationObserver(muts => {
    let any = false;
    for (const m of muts) {
      const el = m.target;
      if (m.attributeName === 'style') {
        const p = painted.get(el);
        if (p) { keepPainted(el, p); continue; }
        if (!el.style.backgroundColor || !TAGS.has(el.tagName) || el.hasAttribute('data-glass')) continue;
      } else if (painted.has(el) || !TAGS.has(el.tagName) || el.closest('[data-glass]') || el.id === 'lg-wall') continue;
      done.delete(el);
      tries.delete(el);
      queue.add(el);
      any = true;
    }
    if (any) {
      clearTimeout(styleDebounce);
      styleDebounce = setTimeout(schedule, 100);
    }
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

  // ===== СТАРТ ПОСЛЕ DOMContentLoaded =====
  function start() {
    injectStyle();
    scanHover();
    enqueue(document.body);
    schedule();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
