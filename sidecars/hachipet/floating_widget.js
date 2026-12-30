function hachiPetFloatingWidget(baseUrl) {
  'use strict';
  if (window.top !== window) return;
  try { window.__agyHachiPetDispose?.(); } catch {}

  const SOURCE = 'agy-hachipet';
  const HOST_ATTR = 'data-agy-hachipet-host';
  // 舞台固定铺满整个工作区（不可移动）；只有桌宠自己在里面走动、缩放、长高。
  const PREF_KEY = 'agyHachiPet:pref:v1';
  const ORIGIN = new URL(baseUrl).origin;
  const ACTIONS = [
    ['随便来一个', ''], ['滚圈圈', 'roll'], ['弹簧步', 'slinky'], ['吃小鱼干', 'eat'],
    ['洗澡', 'bath'], ['伸懒腰', 'stretch'], ['转圈圈', 'spin'], ['打瞌睡', 'doze'],
    ['打游戏', 'game'], ['变魔术', 'magic'], ['吹泡泡', 'blow'], ['跳舞', 'dance']
  ];
  const SKINS = [['原版', 'anime'], ['糖猫玩偶', 'tang'], ['人形', 'human']];
  const GROWS = [['不变长', 'none'], ['一点点（你走开才长）', 'little'], ['随便长', 'free']];
  const AI_SCOPES = [['仅后台会话', 'bg'], ['全部会话', 'all'], ['关闭', 'off']];
  const SIZES = [['小只', 0.75], ['刚好', 1], ['大只', 1.4]];
  const load = (key, fallback) => {
    try { return { ...fallback, ...(JSON.parse(localStorage.getItem(key) || 'null') || {}) }; } catch { return fallback; }
  };
  const pref = load(PREF_KEY, { open: true, muted: true, skin: 'anime', size: 1, grow: 'little', best: 0, watchAi: true, aiScope: '' });
  pref.open = pref.open !== false;
  pref.muted = pref.muted !== false;
  if (!AI_SCOPES.some((item) => item[1] === pref.aiScope)) {
    pref.aiScope = pref.watchAi === false ? 'off' : 'bg';
  }
  pref.watchAi = pref.aiScope !== 'off';
  if (!SKINS.some((item) => item[1] === pref.skin)) pref.skin = 'anime';
  if (!SIZES.some((item) => item[1] === pref.size)) pref.size = 1;
  if (!GROWS.some((item) => item[1] === pref.grow)) pref.grow = 'little';
  const chipView = { x: 12, y: 12 };
  let chipInTitlebar = false;

  let W = Math.max(1, innerWidth), H = Math.max(1, innerHeight);
  let ready = false;
  let activeNonce = '';
  let lastReadyAt = 0;
  let audioRect = null;
  let menuVisible = false;
  let hitRects = [];
  let queuedRects = null;
  let wantPointer = false;
  let wantEvery = 0;
  let lastPointerAt = 0;
  let avoidKey = '';
  let ledgesKey = '';
  let observedComposer = null;
  let observedSidebar = null;
  let lastSidebarScrollTop = null;
  let sidebarScrollRaf = 0;
  let composerResizeObs = null;
  let composerMutObs = null;
  let sidebarMutObs = null;
  let bodyMutObs = null;
  const floatHostObservers = new Map();
  const floatNodeIds = new WeakMap();
  let floatNodeSeq = 0;
  let aiSeq = 0;
  let aiTurn = null;
  let aiGoneTimer = 0;
  let aiClearTimer = 0;
  let aiTickTimer = 0;
  let remoteSessions = [];
  let watchedActive = [];
  let lastAgentsKey = '';
  let lastAgentsSentAt = 0;
  let sessionFetchInFlight = false;
  let lastPathname = '';
  const sessionTitles = new Map();
  let mountAt = 0;
  let bootRetries = 0;
  let aliveCheckTimer = 0;
  let pingSeq = 0;
  let lastPong = null;
  let lastKickAt = 0;
  let lastGlReloadAt = 0;
  let lastActivityAt = Date.now();
  let lastUserSyncAt = 0;
  let wasAway = false;
  let lastGlobalPointer = { x: innerWidth / 2, y: innerHeight / 2 };
  let state = { acts: [], long: true, muted: pref.muted, skin: pref.skin, size: pref.size, grow: pref.grow, toy: false };
  const activePointers = new Map();
  let disposed = false;

  document.querySelectorAll('[' + HOST_ATTR + ']').forEach((node) => node.remove());
  const host = document.createElement('div');
  host.setAttribute(HOST_ATTR, '1');
  host.dataset.origin = ORIGIN;
  host.dataset.ready = '0';
  host.dataset.skin = pref.skin;
  host.dataset.muted = pref.muted ? '1' : '0';
  host.dataset.open = pref.open ? '1' : '0';
  host.dataset.watchAi = pref.aiScope !== 'off' ? '1' : '0';
  host.dataset.aiScope = pref.aiScope;
  host.dataset.aiWorking = '0';
  host.dataset.aiCount = '0';
  host.dataset.audioLocked = '0';
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483100;';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    *{box-sizing:border-box}button{font:inherit}
    .chip{position:fixed;height:26px;display:flex;align-items:center;gap:5px;padding:3px 8px 3px 7px;
      pointer-events:auto;-webkit-app-region:no-drag;app-region:no-drag;border:1px solid rgba(117,93,151,.28);border-radius:999px;
      background:rgba(255,250,246,.92);color:#493a6c;box-shadow:0 2px 10px rgba(23,17,43,.14);
      backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);user-select:none;touch-action:none;
      font:600 11.5px/1 "Segoe UI","Microsoft YaHei",sans-serif;cursor:pointer;opacity:.92}
    .chip:hover{opacity:1;border-color:rgba(206,112,163,.55)}
    .chip.dark{background:rgba(35,29,48,.92);color:#f4eafa;border-color:rgba(229,197,255,.25)}
    .chip .cat{font-size:15px;line-height:1}
    .chip .dot{width:6px;height:6px;border-radius:50%;background:#4ade80}
    .chip .dot.busy{background:#f472b6;animation:hp-pulse 1.6s ease-in-out infinite}
    .chip .dot.off{background:#9aa3b2;animation:none}
    @keyframes hp-pulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.35);opacity:.65}}
    .stage{position:fixed;inset:0;pointer-events:none;overflow:hidden}
    .view{position:absolute;inset:0;overflow:hidden;pointer-events:none}
    iframe{position:absolute;left:0;top:0;width:100%;height:100%;border:0;background:transparent;pointer-events:none}
    .hits{position:absolute;inset:0;pointer-events:none;overflow:hidden}
    .hits.pass .hit{pointer-events:none}
    .hit{position:absolute;pointer-events:auto;background:transparent;touch-action:none;cursor:grab}
    .hit:active{cursor:grabbing}
    .drag-shield{position:fixed;inset:0;display:none;pointer-events:none;background:transparent;
      touch-action:none;cursor:grabbing;-webkit-app-region:no-drag;app-region:no-drag;z-index:10}
    .drag-shield.on{display:block;pointer-events:auto}
    .menu{position:fixed;width:238px;max-height:calc(100vh - 56px);overflow:auto;pointer-events:auto;
      -webkit-app-region:no-drag;app-region:no-drag;padding:5px;border:1px solid rgba(117,93,151,.32);border-radius:12px;background:#fffaf6;
      color:#493a6c;box-shadow:0 12px 36px rgba(23,17,43,.28);font:12px/1.2 "Segoe UI","Microsoft YaHei",sans-serif}
    .menu.dark{background:#231d30;color:#f4eafa;border-color:rgba(229,197,255,.28)}
    .section{padding:5px 7px 2px;font-size:10px;font-weight:700;opacity:.62}
    .item{display:flex;align-items:center;width:100%;min-height:25px;padding:3px 8px;border:0;border-radius:7px;
      background:transparent;color:inherit;text-align:left;cursor:pointer}
    .item:hover:not(:disabled){background:rgba(206,112,163,.14)}
    .item:disabled{opacity:.48;cursor:default}.check{display:inline-block;width:18px;color:#ce70a3}
    .sep{height:1px;margin:4px 5px;background:rgba(117,93,151,.2)}
    @media(prefers-reduced-motion:reduce){*{transition:none!important}}
  `;
  shadow.appendChild(style);

  const chip = document.createElement('div');
  chip.className = 'chip';
  chip.id = 'hp-chip';
  chip.title = '哈基米 · 单击开菜单 / 双击躲起来';
  const cat = document.createElement('span'); cat.className = 'cat'; cat.textContent = '🐱';
  const dot = document.createElement('span'); dot.className = 'dot';
  const chipLabel = document.createElement('span'); chipLabel.textContent = '哈基米';
  chip.append(cat, dot, chipLabel);

  const stage = document.createElement('div'); stage.className = 'stage';
  const view = document.createElement('div'); view.className = 'view';
  const iframe = document.createElement('iframe');
  iframe.title = 'HachiPet';
  iframe.setAttribute('allow', 'autoplay');
  iframe.src = ORIGIN + '/?embed=1&parentOrigin=' + encodeURIComponent(location.origin);
  const hits = document.createElement('div'); hits.className = 'hits';
  const dragShield = document.createElement('div'); dragShield.className = 'drag-shield';
  view.append(iframe);
  stage.append(view, hits, dragShield);
  const menu = document.createElement('div'); menu.className = 'menu'; menu.hidden = true;
  shadow.append(stage, chip, menu);

  const dark = () => matchMedia('(prefers-color-scheme: dark)').matches;
  function savePref() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({
        open: pref.open, muted: pref.muted !== false, skin: pref.skin,
        size: pref.size, grow: pref.grow, best: pref.best || 0,
        watchAi: pref.aiScope !== 'off', aiScope: pref.aiScope
      }));
    } catch {}
  }
  function send(method, args = []) {
    if (!iframe.contentWindow) return;
    iframe.contentWindow.postMessage({ source: SOURCE, type: 'pet-command', method, args }, ORIGIN);
  }
  function applyPrefs() {
    send('mute', [pref.muted !== false]);
    send('skin', [pref.skin]);
    send('setSize', [pref.size]);
    send('grow', [pref.grow]);
    if (pref.best > 0) send('best', [pref.best]);
    send('visibility', [!document.hidden]);
    send('manual', [!pref.open]);
  }
  function reloadIframe() {
    if (disposed) return;
    ready = false;
    activeNonce = '';
    mountAt = Date.now();
    host.dataset.ready = '0';
    layout();
    iframe.src = ORIGIN + '/?embed=1&parentOrigin=' + encodeURIComponent(location.origin) + '&r=' + mountAt;
  }
  // 无感重启跨源 iframe 合成层：等价于一次极快的“隐藏/召回”，修复 Electron 重启偶发 rAF/合成假死。
  function kickCompositor() {
    if (disposed || !ready || !pref.open || document.hidden) return;
    const now = Date.now();
    if (now - lastKickAt < 4000) return;
    lastKickAt = now;
    stage.style.display = 'none';
    void stage.offsetHeight;
    stage.style.display = 'block';
    send('visibility', [!document.hidden]);
    send('manual', [false]);
    syncAvoid(true);
    syncLedges(true);
  }
  function checkAlive(delay = 450) {
    if (disposed || !ready || !pref.open || document.hidden) return;
    clearTimeout(aliveCheckTimer);
    const seq1 = ++pingSeq;
    lastPong = null;
    send('ping', [seq1]);
    aliveCheckTimer = setTimeout(() => {
      aliveCheckTimer = 0;
      if (disposed || !ready || !pref.open || document.hidden) return;
      const first = lastPong;
      if (!first) { kickCompositor(); return; }
      if (first.manual) return;
      if (first.glLost) {
        const now = Date.now();
        if (now - lastGlReloadAt > 8000) { lastGlReloadAt = now; reloadIframe(); }
        return;
      }
      const seq2 = ++pingSeq;
      send('ping', [seq2]);
      aliveCheckTimer = setTimeout(() => {
        aliveCheckTimer = 0;
        if (disposed || !ready || !pref.open || document.hidden) return;
        if (lastPong?.manual) return;
        if (!lastPong || lastPong.seq !== seq2 || lastPong.ticks <= first.ticks) {
          kickCompositor();
        }
      }, 360);
    }, delay);
  }
  function skinName(value) { return SKINS.find((item) => item[1] === value)?.[0] || '原版'; }

  // 输入框（composer）：找到离底部最近、最像输入区的块，桌宠会自己让开。
  function findComposer() {
    const pick = (el) => {
      const r = el.getBoundingClientRect();
      return r && r.width >= 60 && r.height >= 12 ? r : null;
    };
    let el = document.querySelector('.surface-composer');
    if (!el) {
      const fields = [...document.querySelectorAll('[contenteditable="true"],[role="combobox"],textarea,[role="textbox"]')]
        .filter((node) => !node.closest('[' + HOST_ATTR + ']'))
        .map((node) => ({ node, r: pick(node) }))
        .filter((item) => item.r && item.r.top > innerHeight * 0.45);
      fields.sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height);
      if (fields.length) el = fields[0].node;
    }
    return el || null;
  }
  function composerRect(el = findComposer()) {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r || r.width < 60 || r.height < 12) return null;
    // 输入框的上沿直接当“地面”，不要留边距，桌宠才会贴着它站。
    return {
      x: Math.max(0, Math.round(r.left)), y: Math.max(0, Math.round(r.top)),
      w: Math.round(Math.min(innerWidth, r.right) - Math.max(0, r.left)),
      h: Math.round(Math.min(innerHeight, r.bottom) - Math.max(0, r.top))
    };
  }
  function detachComposerObservers() {
    try { composerResizeObs?.disconnect(); } catch {}
    try { composerMutObs?.disconnect(); } catch {}
    composerResizeObs = null;
    composerMutObs = null;
    observedComposer = null;
  }
  function ensureComposerObservers(el) {
    if (!el || el === observedComposer) return;
    detachComposerObservers();
    observedComposer = el;
    if (typeof ResizeObserver === 'function') {
      composerResizeObs = new ResizeObserver(() => {
        if (!disposed && pref.open && !document.hidden) syncAvoid();
      });
      try { composerResizeObs.observe(el); } catch {}
    }
    if (typeof MutationObserver === 'function') {
      composerMutObs = new MutationObserver(() => {
        if (!disposed && pref.open) syncAiState();
      });
      try { composerMutObs.observe(el, { childList: true, subtree: true }); } catch {}
    }
  }
  function syncAvoid(force = false) {
    if (!ready) return;
    if (!force && (!pref.open || document.hidden)) return;
    const el = findComposer();
    ensureComposerObservers(el);
    const rect = composerRect(el);
    const key = rect ? `${rect.x},${rect.y},${rect.w},${rect.h}` : 'none';
    if (!force && key === avoidKey) return;
    avoidKey = key;
    host.dataset.avoid = key;
    send('avoid', [rect]);
  }
  function detachSidebarObservers() {
    if (observedSidebar) {
      try { observedSidebar.removeEventListener('scroll', onSidebarScroll); } catch {}
    }
    try { sidebarMutObs?.disconnect(); } catch {}
    sidebarMutObs = null;
    observedSidebar = null;
    lastSidebarScrollTop = null;
    if (sidebarScrollRaf) { cancelAnimationFrame(sidebarScrollRaf); sidebarScrollRaf = 0; }
  }
  function onSidebarScroll() {
    if (disposed || !ready || !pref.open || document.hidden) return;
    // scroll 事件已按浏览器 vsync 节流，直接同步避免额外延迟 1 帧。
    syncLedges();
  }
  function onSidebarMutate() {
    if (disposed || !ready || !pref.open || document.hidden || sidebarScrollRaf) return;
    sidebarScrollRaf = requestAnimationFrame(() => {
      sidebarScrollRaf = 0;
      syncLedges();
    });
  }
  function findSidebarScroll() {
    const first = document.querySelector('[data-testid="project-header"]');
    if (!first) return null;
    let cur = first.parentElement;
    while (cur && cur !== document.body) {
      const cls = String(cur.className || '');
      if (cls.includes('overflow-y-auto') || cls.includes('overflow-auto')) return cur;
      const ov = getComputedStyle(cur).overflowY;
      if (ov === 'auto' || ov === 'scroll') return cur;
      cur = cur.parentElement;
    }
    return first.parentElement;
  }
  function ensureSidebarObservers(el) {
    if (el === observedSidebar) return;
    detachSidebarObservers();
    if (!el) return;
    observedSidebar = el;
    lastSidebarScrollTop = el.scrollTop;
    try { el.addEventListener('scroll', onSidebarScroll, { passive: true }); } catch {}
    if (typeof MutationObserver === 'function') {
      sidebarMutObs = new MutationObserver(() => {
        if (!disposed && ready && pref.open && !document.hidden) onSidebarMutate();
      });
      try { sidebarMutObs.observe(el, { childList: true, subtree: true }); } catch {}
    }
  }
  // 采集左侧项目栏可见的每个项目标题行与 session 会话行作为单向落脚平台。
  function collectLedges() {
    const box = observedSidebar?.isConnected ? observedSidebar : findSidebarScroll();
    ensureSidebarObservers(box);
    if (!box) return [];
    const br = box.getBoundingClientRect();
    if (!br || br.width < 80 || br.height < 80 || br.right <= 0 || br.left >= innerWidth) return [];
    const minY = Math.max(br.top, 168);
    const maxY = Math.min(br.bottom, innerHeight - 36);
    const rows = [];
    const nodes = box.querySelectorAll('[data-testid="project-header"], a[href*="/c/"]');
    for (const node of nodes) {
      const href = node.getAttribute?.('href') || '';
      const m = href.match(/\/c\/([0-9a-f-]{20,})/i);
      if (m) {
        const row = node.parentElement?.parentElement || node.parentElement;
        const txt = (row?.textContent || '').replace(/Ctrl\+\d+/gi, '').replace(/\b\d+(?:m|h|d|w|mo)\b\s*$/i, '').trim();
        if (txt) cacheSessionTitle(m[1], txt);
      }
      const r = node.getBoundingClientRect();
      if (!r || r.width < 80 || r.height < 16) continue;
      if (r.top < minY || r.top > maxY) continue;
      const x = Math.max(0, Math.round(r.left));
      const y = Math.round(r.top * 10) / 10;
      const w = Math.round(Math.min(br.right, r.right) - x);
      const h = Math.round(r.height);
      if (w < 60) continue;
      rows.push({ x, y, w, h, kind: node.getAttribute('data-testid') === 'project-header' ? 'project' : 'session' });
    }
    rows.sort((a, b) => a.y - b.y);
    // 合并 y 坐标相差 <= 4px 的重复行，避免同一视觉行出现双平台。
    const dedup = [];
    for (const row of rows) {
      if (!dedup.length || Math.abs(row.y - dedup[dedup.length - 1].y) > 4) dedup.push(row);
    }
    return dedup;
  }
  function detachFloatObservers() {
    try { bodyMutObs?.disconnect(); } catch {}
    bodyMutObs = null;
    for (const obs of floatHostObservers.values()) {
      try { obs.disconnect(); } catch {}
    }
    floatHostObservers.clear();
  }
  function scheduleFloatSync() {
    if (disposed || !ready || !pref.open || document.hidden || sidebarScrollRaf) return;
    sidebarScrollRaf = requestAnimationFrame(() => {
      sidebarScrollRaf = 0;
      syncLedges();
    });
  }
  function ensureBodyFloatObserver() {
    if (bodyMutObs || typeof MutationObserver !== 'function' || !document.body) return;
    bodyMutObs = new MutationObserver(() => scheduleFloatSync());
    try { bodyMutObs.observe(document.body, { childList: true }); } catch {}
  }
  function getFloatNodeId(node) {
    let id = floatNodeIds.get(node);
    if (!id) {
      id = 'flt-' + (++floatNodeSeq);
      floatNodeIds.set(node, id);
    }
    return id;
  }
  function isVisibleFloatRect(el, st, r) {
    if (!r || !st) return false;
    if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) <= 0.1) return false;
    if (st.pointerEvents === 'none') return false;
    if (r.width < 64 || r.height < 18) return false;
    if (r.width > innerWidth * 0.85 || r.height > innerHeight * 0.85) return false;
    if (r.top < 108 || r.top > innerHeight - 36 || r.right <= 8 || r.left >= innerWidth - 8) return false;
    return true;
  }
  // 通用发现页面中的其他悬浮插件/卡片/弹窗（支持开放 Shadow DOM 如 quota 悬浮窗、Light DOM fixed/dialog 与 data-hachipet-platform）
  function collectFloatingPlatforms() {
    if (!document.body) return [];
    ensureBodyFloatObserver();
    const activeHosts = new Set();
    const found = [];
    const seen = new Set();

    const addCandidate = (el, rootHost) => {
      if (!el || seen.has(el)) return;
      if (el.hasAttribute?.('data-hachipet-ignore') || el.closest?.('[data-hachipet-ignore]')) return;
      if (el.hasAttribute?.('data-window-controls') || el.getAttribute?.('data-testid') === 'custom-window-controls') return;
      seen.add(el);
      let st;
      try { st = getComputedStyle(el); } catch { return; }
      const r = el.getBoundingClientRect?.();
      if (!isVisibleFloatRect(el, st, r)) return;
      const x = Math.max(0, Math.round(r.left * 10) / 10);
      const y = Math.round(r.top * 10) / 10;
      const right = Math.min(innerWidth, r.right);
      const w = Math.round((right - x) * 10) / 10;
      const h = Math.round(r.height);
      if (w < 64) return;
      found.push({ id: getFloatNodeId(el), x, y, w, h, kind: 'float', _host: rootHost });
    };

    const children = [...(document.body.children || [])];
    for (const child of children) {
      if (!child || child === host || child.hasAttribute?.(HOST_ATTR)) continue;
      if (child.tagName === 'SCRIPT' || child.tagName === 'STYLE' || child.tagName === 'LINK') continue;
      if (child.hasAttribute?.('data-hachipet-ignore')) continue;
      if (child.shadowRoot) {
        activeHosts.add(child);
        if (!floatHostObservers.has(child) && typeof MutationObserver === 'function') {
          const obs = new MutationObserver(() => scheduleFloatSync());
          try { obs.observe(child.shadowRoot, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] }); } catch {}
          floatHostObservers.set(child, obs);
        }
        const nodes = child.shadowRoot.querySelectorAll?.('*') || [];
        for (const node of nodes) {
          let st;
          try { st = getComputedStyle(node); } catch { continue; }
          if (st.position === 'fixed' || st.position === 'absolute' || node.hasAttribute?.('data-hachipet-platform')) {
            addCandidate(node, child);
          }
        }
      } else {
        let st;
        try { st = getComputedStyle(child); } catch { st = null; }
        if (st && (st.position === 'fixed' || child.getAttribute?.('role') === 'dialog' || child.hasAttribute?.('data-hachipet-platform'))) {
          addCandidate(child, child);
        }
      }
    }

    // 也支持页面主体内显式声明的 data-hachipet-platform 或悬浮 dialog
    try {
      for (const el of document.querySelectorAll('[data-hachipet-platform], [role="dialog"]')) {
        if (el.closest?.('[' + HOST_ATTR + ']')) continue;
        addCandidate(el, el);
      }
    } catch {}

    // 清理已卸载的悬浮宿主监听器
    for (const [node, obs] of floatHostObservers) {
      if (!activeHosts.has(node) || !node.isConnected) {
        try { obs.disconnect(); } catch {}
        floatHostObservers.delete(node);
      }
    }

    // 同位置嵌套盒子去重：保留最外层/更宽的顶边
    found.sort((a, b) => a.y - b.y || b.w - a.w);
    const dedup = [];
    for (const item of found) {
      const dup = dedup.some((p) =>
        Math.abs(p.y - item.y) <= 6 &&
        Math.min(p.x + p.w, item.x + item.w) - Math.max(p.x, item.x) > Math.min(p.w, item.w) * 0.6
      );
      if (!dup) dedup.push({ id: item.id, x: item.x, y: item.y, w: item.w, h: item.h, kind: 'float' });
    }
    return dedup;
  }
  function syncLedges(force = false) {
    if (!ready) return;
    if (!force && (!pref.open || document.hidden)) return;
    const sidebarLedges = collectLedges();
    const floatLedges = collectFloatingPlatforms();
    const ledges = [...sidebarLedges, ...floatLedges];
    let scrollDy = 0;
    if (observedSidebar && observedSidebar.isConnected) {
      const curTop = observedSidebar.scrollTop;
      if (lastSidebarScrollTop !== null) scrollDy = Math.round((lastSidebarScrollTop - curTop) * 10) / 10;
      lastSidebarScrollTop = curTop;
    }
    const key = ledges.length
      ? ledges.map((r) => `${r.kind}:${r.id || ''}:${r.x},${r.y},${r.w}`).join(';')
      : 'none';
    if (!force && Math.abs(scrollDy) < 0.05 && key === ledgesKey) return;
    ledgesKey = key;
    host.dataset.ledgeCount = String(ledges.length);
    host.dataset.floatCount = String(floatLedges.length);
    send('ledges', [ledges, scrollDy]);
  }
  function fmtElapsed(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  }
  function currentSessionId() {
    const m = String(location?.pathname || '').match(/\/c\/([0-9a-f-]{20,})/i);
    return m ? m[1] : '';
  }
  function cacheSessionTitle(id, raw) {
    if (!id || typeof raw !== 'string') return;
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (!clean) return;
    if (sessionTitles.size > 200 && !sessionTitles.has(id)) {
      const firstKey = sessionTitles.keys().next().value;
      if (firstKey) sessionTitles.delete(firstKey);
    }
    sessionTitles.set(id, clean.slice(0, 32));
  }
  function sessionLabel(id, fallback = '') {
    const t = (id && sessionTitles.get(id)) || fallback || 'Antigravity';
    return t.length > 14 ? t.slice(0, 13) + '…' : t;
  }
  function navigateToSession(id) {
    if (!id) return;
    const link = document.querySelector(`a[href*="/c/${id}"]`);
    if (link && typeof link.click === 'function') { link.click(); return; }
    try { location.href = '/c/' + encodeURIComponent(id); } catch {}
  }
  function refreshChipStatus() {
    const nowSec = Date.now() / 1000;
    const active = watchedActive;
    if (!pref.open) {
      chipLabel.textContent = '唤出桌宠';
      chip.title = '哈基米 · 单击开菜单 / 双击出来';
    } else if (active.length && ready && pref.aiScope !== 'off') {
      const longest = active[0];
      const clock = fmtElapsed(nowSec - longest.start);
      const tag = pref.aiScope === 'bg' ? '后台' : '哈基米';
      chipLabel.textContent = active.length > 1 ? `${tag} ${active.length}个 ${clock}` : `${tag} ${clock}`;
      const lines = active.slice(0, 5).map((s) => `• ${s.who}（${fmtElapsed(nowSec - s.start)}）`);
      chip.title = `哈基米 · ${active.length} 个${pref.aiScope === 'bg' ? '后台' : ''}会话干活中（满 45 秒自动起身，单击菜单可跳转）：\n${lines.join('\n')}`;
    } else {
      chipLabel.textContent = '哈基米';
      chip.title = pref.aiScope === 'bg'
        ? '哈基米 · 正在监视后台会话（单击开菜单 / 双击躲起来）'
        : '哈基米 · 单击开菜单 / 双击躲起来';
    }
    dot.classList.toggle('off', !ready);
    dot.classList.toggle('busy', Boolean(ready && active.length && pref.aiScope !== 'off'));
    // 宽度变化时（如 "哈基米" <-> "后台 2个 1:32"）即时贴齐顶栏右锚点
    if (chipInTitlebar) {
      const titleAnchor = document.querySelector('[data-testid="titlebar-more-actions"], [data-testid="toggle-overview-panel"], [data-testid="toggle-aux-sidebar"]');
      const ar = titleAnchor?.getBoundingClientRect?.();
      const cw = Math.round(chip.getBoundingClientRect?.().width || 0);
      if (ar && cw >= 48 && ar.left > cw + 16) {
        chipView.x = Math.max(8, Math.min(W - cw - 8, Math.round(ar.left - cw - 8)));
        chip.style.left = chipView.x + 'px';
        host.dataset.chipX = String(chipView.x);
      }
    }
  }
  function stopAiWatch() {
    clearTimeout(aiGoneTimer);
    aiGoneTimer = 0;
    clearTimeout(aiClearTimer);
    aiClearTimer = 0;
    clearInterval(aiTickTimer);
    aiTickTimer = 0;
    aiTurn = null;
    watchedActive = [];
    lastAgentsKey = '';
    send('stopAgents');
    host.dataset.aiWorking = '0';
    host.dataset.aiCount = '0';
    refreshChipStatus();
  }
  function notifyCancelToSidecar(id) {
    if (!id || typeof fetch !== 'function') return;
    try {
      fetch(ORIGIN + '/session-cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id })
      }).catch(() => {});
    } catch {}
  }
  function pushAgentsToPet(force = false) {
    if (!ready) return;
    if (pref.aiScope === 'off') {
      if (watchedActive.length || lastAgentsKey) stopAiWatch();
      return;
    }
    const curId = currentSessionId();
    if (curId && document.title) {
      const t = document.title.split(' - ')[0].trim();
      if (t && t !== 'Antigravity') cacheSessionTitle(curId, t);
    }
    const nowSec = Date.now() / 1000;
    const merged = new Map();
    for (const s of remoteSessions) {
      if (!s || !s.id || s.canceled) continue;
      if (pref.aiScope === 'bg' && curId && s.id === curId) continue;
      const entry = {
        id: s.id,
        who: sessionLabel(s.id, s.label),
        start: Number(s.start) || nowSec,
        working: s.working === null ? null : Boolean(s.working)
      };
      if (entry.working === false && Number.isFinite(Number(s.end))) entry.end = Number(s.end);
      merged.set(s.id, entry);
    }
    // 当前窗口 DOM 停止按钮作为「全部会话」模式的前台即时兜底（无需等待重启加载 hooks.json）
    if (pref.aiScope === 'all' && aiTurn && !aiTurn.canceled) {
      const localId = curId || aiTurn.id;
      if (!merged.has(localId)) {
        merged.set(localId, {
          id: localId,
          who: sessionLabel(curId, '当前窗口'),
          start: aiTurn.start,
          working: true
        });
      }
    }

    const list = [...merged.values()];
    const active = list
      .filter((item) => item.working === true)
      .sort((a, b) => a.start - b.start);
    const hadActive = watchedActive.length > 0;
    const hasCompletion = list.some((item) => item.working === false);
    watchedActive = active;

    host.dataset.aiWorking = active.length ? '1' : '0';
    host.dataset.aiCount = String(active.length);
    if (active.length && !aiTickTimer) {
      aiTickTimer = setInterval(() => {
        if (!disposed && watchedActive.length) refreshChipStatus();
      }, 1000);
    } else if (!active.length && aiTickTimer) {
      clearInterval(aiTickTimer);
      aiTickTimer = 0;
    }

    const key = list.map((a) => `${a.id}:${a.working}:${Math.round(a.start)}:${a.end ? Math.round(a.end) : ''}`).sort().join('|');
    // 若仅因用户切入后台会话导致关注列表归零（并无完成事件），立即安静坐下，不误报喜
    if (!active.length && !hasCompletion && hadActive && !list.length) {
      lastAgentsKey = '';
      lastAgentsSentAt = nowSec;
      send('stopAgents');
      refreshChipStatus();
      return;
    }
    if (force || key !== lastAgentsKey || (active.length && nowSec - lastAgentsSentAt >= 6)) {
      lastAgentsKey = key;
      lastAgentsSentAt = nowSec;
      send('agents', [list]);
    }
    refreshChipStatus();
  }
  function pollSidecarSessions(force = false) {
    if (disposed || !ready || pref.aiScope === 'off' || typeof fetch !== 'function' || sessionFetchInFlight) return;
    sessionFetchInFlight = true;
    fetch(ORIGIN + '/sessions', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (disposed || !data || !Array.isArray(data.sessions)) return;
        remoteSessions = data.sessions;
        pushAgentsToPet(force);
      })
      .catch(() => {})
      .finally(() => { sessionFetchInFlight = false; });
  }
  function finalizeAiTurn(done, endSec) {
    if (aiTurn !== done) return;
    aiTurn = null;
    const curId = currentSessionId();
    if (done.canceled) {
      if (curId) notifyCancelToSidecar(curId);
      if (pref.aiScope === 'all') {
        remoteSessions = remoteSessions.filter((s) => s.id !== curId);
        pushAgentsToPet(true);
      }
      return;
    }
    if (pref.aiScope === 'all' && !remoteSessions.some((s) => s.id === curId && s.working === false)) {
      const localId = curId || done.id;
      send('agents', [[
        ...remoteSessions
          .filter((s) => s && s.id && !s.canceled && s.id !== localId)
          .map((s) => ({ id: s.id, who: sessionLabel(s.id, s.label), start: s.start, working: s.working, ...(s.working === false && s.end ? { end: s.end } : {}) })),
        { id: localId, who: sessionLabel(curId, '当前窗口'), start: done.start, working: false, end: endSec }
      ]]);
      clearTimeout(aiClearTimer);
      aiClearTimer = setTimeout(() => {
        aiClearTimer = 0;
        if (!disposed && ready) pushAgentsToPet(true);
      }, 1200);
    } else {
      pushAgentsToPet(true);
    }
  }
  // 后台优先 + 复数会话追踪：
  // 1) 从 Sidecar `/sessions` 拉取所有会话（由插件内置 hooks.json 上报，含后台与并行多会话）；
  // 2) 结合当前窗口 URL `/c/<id>` 自动区分前台焦点与后台会话（默认仅关注后台会话）；
  // 3) 观察当前窗口 composer 停止按钮，用于实时捕获手动取消及「全部会话」模式的前台兜底。
  function syncAiState(forceHeartbeat = false) {
    if (!ready || pref.aiScope === 'off') {
      if (watchedActive.length || aiTurn) stopAiWatch();
      return;
    }
    const pathNow = String(location?.pathname || '');
    const pathChanged = pathNow !== lastPathname;
    if (pathChanged) lastPathname = pathNow;

    const el = observedComposer?.isConnected ? observedComposer : findComposer();
    if (el) ensureComposerObservers(el);
    const cancelBtn = el?.querySelector?.('button[data-testid="input-cancel-button"], button.agy-stop-button') || null;
    const nowSec = Date.now() / 1000;
    if (cancelBtn) {
      if (aiGoneTimer) { clearTimeout(aiGoneTimer); aiGoneTimer = 0; }
      clearTimeout(aiClearTimer);
      aiClearTimer = 0;
      if (!aiTurn) {
        aiTurn = { id: 'agy-' + (++aiSeq), start: nowSec, canceled: false, lastSent: 0 };
      }
    } else if (aiTurn && !aiGoneTimer) {
      const targetTurn = aiTurn;
      const seenGoneAt = nowSec;
      const delay = targetTurn.canceled ? 150 : 2000;
      aiGoneTimer = setTimeout(() => {
        aiGoneTimer = 0;
        if (disposed || aiTurn !== targetTurn) return;
        const curEl = observedComposer?.isConnected ? observedComposer : findComposer();
        const stillThere = curEl?.querySelector?.('button[data-testid="input-cancel-button"], button.agy-stop-button');
        if (stillThere) return;
        finalizeAiTurn(targetTurn, seenGoneAt);
      }, delay);
    }
    pushAgentsToPet(forceHeartbeat || pathChanged);
    pollSidecarSessions(forceHeartbeat || pathChanged);
  }
  function noteActivity() {
    lastActivityAt = Date.now();
    if (wasAway && ready && pref.open) {
      wasAway = false;
      lastUserSyncAt = lastActivityAt;
      send('user', [0, false]);
    }
  }
  function syncUserIdle(force = false) {
    if (!ready || !pref.open || document.hidden) return;
    const now = Date.now();
    if (!force && now - lastUserSyncAt < 10000) return;
    lastUserSyncAt = now;
    const idleSec = Math.max(0, Math.floor((now - lastActivityAt) / 1000));
    wasAway = idleSec > 180;
    send('user', [idleSec, false]);
  }

  // 音频被浏览器挂起时，只让“点击开启声音”这一小块真正命中 iframe；
  // iframe 自身尺寸保持全窗口，桌宠不会因此重建或跳位。
  function applyAudioCrop() {
    if (!audioRect) {
      view.style.left = '0px'; view.style.top = '0px'; view.style.width = '100%'; view.style.height = '100%';
      iframe.style.left = '0px'; iframe.style.top = '0px'; iframe.style.width = '100%'; iframe.style.height = '100%';
      iframe.style.pointerEvents = 'none';
      return;
    }
    view.style.left = audioRect.x + 'px'; view.style.top = audioRect.y + 'px';
    view.style.width = audioRect.w + 'px'; view.style.height = audioRect.h + 'px';
    iframe.style.left = (-audioRect.x) + 'px'; iframe.style.top = (-audioRect.y) + 'px';
    iframe.style.width = W + 'px'; iframe.style.height = H + 'px';
    iframe.style.pointerEvents = 'auto';
  }
  function setAudioLock(locked, rect) {
    const ok = rect && [rect.x, rect.y, rect.w, rect.h].every(Number.isFinite) && rect.w > 0 && rect.h > 0;
    audioRect = locked && ok ? { x: rect.x, y: rect.y, w: rect.w, h: rect.h } : null;
    host.dataset.audioLocked = audioRect ? '1' : '0';
    hits.style.visibility = audioRect ? 'hidden' : 'visible';
    applyAudioCrop();
  }

  function layout() {
    const vw = Math.max(120, innerWidth), vh = Math.max(80, innerHeight);
    if (vw !== W || vh !== H) {
      W = vw; H = vh;
      iframe.style.width = W + 'px'; iframe.style.height = H + 'px';
    }
    stage.style.display = pref.open ? 'block' : 'none';
    refreshChipStatus();
    // 优先停靠在顶栏右上角“更多操作”按钮左侧，避开左下角「设置」按钮与输入框；
    // 非 Antigravity 预览或无顶栏时回退左下角。
    const titleAnchor = document.querySelector('[data-testid="titlebar-more-actions"], [data-testid="toggle-overview-panel"], [data-testid="toggle-aux-sidebar"]');
    const ar = titleAnchor?.getBoundingClientRect?.();
    const measuredW = Math.round(chip.getBoundingClientRect?.().width || 0);
    const cw = measuredW >= 48 ? measuredW : 88;
    if (ar && ar.width > 0 && ar.height > 0 && ar.top >= 0 && ar.top < 60 && ar.left > cw + 16) {
      const ch = 26;
      chipInTitlebar = true;
      chipView.x = Math.max(8, Math.min(vw - cw - 8, Math.round(ar.left - cw - 8)));
      chipView.y = Math.max(4, Math.round(ar.top + (ar.height - ch) / 2));
      chip.style.height = ch + 'px';
    } else {
      const ch = 30;
      chipInTitlebar = false;
      chipView.x = 8;
      chipView.y = Math.max(4, vh - ch - 10);
      chip.style.height = ch + 'px';
    }
    chip.style.left = chipView.x + 'px'; chip.style.top = chipView.y + 'px';
    chip.classList.toggle('dark', dark()); menu.classList.toggle('dark', dark());
    dot.classList.toggle('off', !ready);
    dot.classList.toggle('busy', Boolean(ready && watchedActive.length && pref.aiScope !== 'off'));
    host.dataset.open = pref.open ? '1' : '0';
    host.dataset.watchAi = pref.aiScope !== 'off' ? '1' : '0';
    host.dataset.aiScope = pref.aiScope;
    host.dataset.chipDock = chipInTitlebar ? 'titlebar' : 'bottom-left';
    host.dataset.stageX = '0'; host.dataset.stageY = '0';
    host.dataset.stageW = String(W); host.dataset.stageH = String(H);
    host.dataset.chipX = String(chipView.x); host.dataset.chipY = String(chipView.y);
    applyAudioCrop();
    if (menuVisible) placeMenu(lastMenuPoint.x, lastMenuPoint.y, lastMenuPoint.fromChip);
  }

  function closeMenu() { menuVisible = false; menu.hidden = true; }
  let lastMenuPoint = { x: 0, y: 0, fromChip: false };
  function placeMenu(x, y, fromChip = false) {
    lastMenuPoint = { x, y, fromChip };
    const mh = Math.min(menu.offsetHeight || 420, innerHeight - 16);
    let targetX = x, targetY = y;
    if (fromChip) {
      const cw = Math.round(chip.getBoundingClientRect?.().width || 88);
      const ch = chip.offsetHeight || (chipInTitlebar ? 26 : 30);
      if (chipInTitlebar) {
        targetX = chipView.x + cw - 238;
        targetY = chipView.y + ch + 8;
      } else {
        targetX = chipView.x;
        targetY = chipView.y - mh - 8;
      }
    }
    menu.style.left = Math.max(8, Math.min(innerWidth - 246, targetX)) + 'px';
    menu.style.top = Math.max(8, Math.min(innerHeight - mh - 8, targetY)) + 'px';
  }
  function section(text) { const node = document.createElement('div'); node.className = 'section'; node.textContent = text; menu.appendChild(node); }
  function separator() { const node = document.createElement('div'); node.className = 'sep'; menu.appendChild(node); }
  function item(text, method, args = [], options = {}) {
    const button = document.createElement('button'); button.className = 'item'; button.disabled = Boolean(options.disabled);
    if (options.testId) button.dataset.test = options.testId;
    const check = document.createElement('span'); check.className = 'check'; check.textContent = options.checked ? '✓' : '';
    const textNode = document.createElement('span'); textNode.textContent = text;
    button.append(check, textNode);
    button.addEventListener('click', () => {
      closeMenu();
      if (method === '$toggle') toggleOpen();
      else if (method === '$aiScope') setAiScope(args[0]);
      else if (method === '$jumpSession') navigateToSession(args[0]);
      else {
        if (pref.open && !document.hidden) send('visibility', [true]);
        send(method, args);
        if (pref.open && !document.hidden) checkAlive(180);
      }
    });
    menu.appendChild(button);
  }
  function openMenu(x, y, anchorBottom = false) {
    menu.replaceChildren();
    if (watchedActive.length && pref.aiScope !== 'off') {
      const nowSec = Date.now() / 1000;
      section(pref.aiScope === 'bg' ? `进行中的后台会话（${watchedActive.length}）` : `进行中的会话（${watchedActive.length}）`);
      for (const s of watchedActive.slice(0, 5)) {
        item(`${s.who} · ${fmtElapsed(nowSec - s.start)}`, '$jumpSession', [s.id], { testId: 'jump-' + s.id.slice(0, 8) });
      }
      separator();
    }
    section('小动作');
    for (const [text, id] of ACTIONS) {
      item(text, 'act', id ? [id] : [], { disabled: !ready || (id ? !state.acts?.includes(id) : !state.acts?.length), testId: id ? 'act-' + id : 'act-any' });
    }
    separator();
    item(state.toy ? '收起逗猫棒' : '拿出逗猫棒', 'toy', [!state.toy], { disabled: !ready, testId: 'toy' });
    item('快进看她变长', 'demo', [], { disabled: !ready || state.long === false, testId: 'demo' });
    section('陪我等 AI');
    for (const [text, id] of AI_SCOPES) {
      item(text, '$aiScope', [id], { checked: pref.aiScope === id, disabled: !ready, testId: 'ai-scope-' + id });
    }
    section('长度');
    for (const [text, id] of GROWS) item(text, 'grow', [id], { checked: state.grow === id, disabled: !ready || state.long === false, testId: 'grow-' + id });
    separator();
    item('出声', 'mute', [state.muted === false], { checked: state.muted === false, disabled: !ready, testId: 'mute' });
    section('皮肤');
    for (const [text, id] of SKINS) item(text, 'skin', [id], { checked: state.skin === id, disabled: !ready, testId: 'skin-' + id });
    section('大小');
    for (const [text, value] of SIZES) item(text, 'setSize', [value], { checked: state.size === value, disabled: !ready, testId: 'size-' + value });
    separator();
    item('叫她回来', 'home', [], { disabled: !ready, testId: 'home' });
    item(pref.open ? '躲起来' : '出来', '$toggle', [], { testId: 'visibility' });
    menu.hidden = false; menuVisible = true; placeMenu(x, y, anchorBottom);
  }

  function eventPayload(event, type) {
    return { type, x: event.clientX, y: event.clientY, button: event.button || 0, buttons: event.buttons || 0 };
  }
  function finishPointer(event, cancel = false) {
    const captureNode = activePointers.get(event.pointerId);
    if (!captureNode) return;
    activePointers.delete(event.pointerId);
    send('dispatch', [eventPayload(event, cancel ? 'pointercancel' : 'pointerup')]);
    try { captureNode.releasePointerCapture(event.pointerId); } catch {}
    if (!activePointers.size) {
      dragShield.classList.remove('on');
      if (queuedRects) { queuedRects = null; renderHits(hitRects); }
    }
  }
  dragShield.addEventListener('pointermove', (event) => {
    if (!activePointers.has(event.pointerId)) return;
    event.stopPropagation();
    if (event.buttons === 0) { finishPointer(event, false); return; }
    send('dispatch', [eventPayload(event, 'pointermove')]);
  });
  dragShield.addEventListener('pointerup', (event) => {
    if (!activePointers.has(event.pointerId)) return;
    event.preventDefault(); event.stopPropagation(); finishPointer(event, false);
  });
  dragShield.addEventListener('pointercancel', (event) => {
    if (!activePointers.has(event.pointerId)) return;
    event.stopPropagation(); finishPointer(event, true);
  });
  dragShield.addEventListener('lostpointercapture', (event) => {
    // 靠近窗口边缘或顶栏若浏览器临时释放捕获，左键仍按住时不要提前松手，交由 window pointermove 继续跟踪。
    if (!activePointers.has(event.pointerId)) return;
    if ((event.buttons & 1) === 0) finishPointer(event, false);
  });
  function bindHit(hit) {
    hit.addEventListener('pointerdown', (event) => {
      event.preventDefault(); event.stopPropagation(); closeMenu();
      if (event.button === 0) {
        dragShield.classList.add('on');
        activePointers.set(event.pointerId, dragShield);
        try { dragShield.setPointerCapture(event.pointerId); } catch {}
      }
      send('dispatch', [eventPayload(event, 'pointerdown')]);
    });
    hit.addEventListener('pointermove', (event) => {
      if (activePointers.has(event.pointerId)) return;
      event.stopPropagation(); send('dispatch', [eventPayload(event, 'pointermove')]);
    });
    hit.addEventListener('pointerleave', () => {
      if (activePointers.size || wantPointer) return;
      send('dispatch', [{ type: 'pointermove', x: -999, y: -999, button: 0, buttons: 0 }]);
    });
    hit.addEventListener('pointerup', (event) => { event.preventDefault(); event.stopPropagation(); finishPointer(event); });
    hit.addEventListener('pointercancel', (event) => { event.stopPropagation(); finishPointer(event, true); });
    hit.addEventListener('lostpointercapture', (event) => {
      if (activePointers.has(event.pointerId) && (event.buttons & 1) === 0) finishPointer(event, false);
    });
    hit.addEventListener('contextmenu', (event) => {
      event.preventDefault(); event.stopPropagation(); send('dispatch', [eventPayload(event, 'contextmenu')]);
    });
    // 鼠标停在桌宠身上滚轮时，穿透把滚动转发给下方最近的可滚动容器（左侧栏 / 对话流）
    hit.addEventListener('wheel', (event) => {
      noteActivity();
      hits.classList.add('pass');
      const under = document.elementFromPoint(event.clientX, event.clientY);
      hits.classList.remove('pass');
      const scale = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? innerHeight : 1;
      const dy = event.deltaY * scale;
      const dx = event.deltaX * scale;
      let scroller = under;
      while (scroller && scroller !== document.body && scroller !== document.documentElement) {
        const st = getComputedStyle(scroller);
        const canY = (st.overflowY === 'auto' || st.overflowY === 'scroll') && scroller.scrollHeight > scroller.clientHeight + 1;
        const canX = (st.overflowX === 'auto' || st.overflowX === 'scroll') && scroller.scrollWidth > scroller.clientWidth + 1;
        if (canY || canX) {
          if (canY && dy) scroller.scrollTop += dy;
          if (canX && dx) scroller.scrollLeft += dx;
          if (canY && dy && scroller === observedSidebar) syncLedges();
          event.preventDefault();
          break;
        }
        scroller = scroller.parentElement;
      }
    }, { passive: false });
  }
  function renderHits(rects) {
    hitRects = rects;
    if (activePointers.size) { queuedRects = rects; return; }
    hits.replaceChildren();
    for (const rect of hitRects.slice(0, 64)) {
      if (!Array.isArray(rect) || rect.length !== 4 || !rect.every((value) => Number.isFinite(Number(value)))) continue;
      const [x, y, w, h] = rect.map(Number);
      if (w <= 0 || h <= 0) continue;
      const left = Math.max(0, x), top = Math.max(0, y);
      const right = Math.min(W, x + w), bottom = Math.min(H, y + h);
      if (right <= left || bottom <= top) continue;
      const hit = document.createElement('div'); hit.className = 'hit';
      hit.style.left = left + 'px'; hit.style.top = top + 'px';
      hit.style.width = (right - left) + 'px'; hit.style.height = (bottom - top) + 'px';
      bindHit(hit); hits.appendChild(hit);
    }
  }

  function onMessage(event) {
    if (event.origin !== ORIGIN || event.source !== iframe.contentWindow) return;
    const packet = event.data;
    if (packet?.source !== SOURCE || packet.type !== 'pet-bridge') return;
    const message = packet.message;
    if (!message || typeof message.type !== 'string') return;
    const nonce = typeof packet.nonce === 'string' ? packet.nonce : '';
    if (!nonce) return;
    if (message.type === 'ready') {
      const at = Number(message.at) || 0;
      if (at < lastReadyAt || (ready && nonce === activeNonce)) return;
      bootRetries = 0;
      activeNonce = nonce; lastReadyAt = at; ready = true; host.dataset.ready = '1';
      setAudioLock(false);
      if (!(pref.best > 0) && Number(message.best) > 0) pref.best = Number(message.best);
      applyPrefs(); savePref(); layout();
      syncAvoid(true);
      syncLedges(true);
      syncUserIdle(true);
      syncAiState(true);
      if (pref.open) send('home');
      if (pref.open && !document.hidden) checkAlive(900);
      return;
    }
    if (!ready || nonce !== activeNonce) return;
    if (message.type === 'pong') {
      lastPong = { seq: Number(message.seq) || 0, ticks: Number(message.ticks) || 0, manual: Boolean(message.manual), glLost: Boolean(message.glLost) };
      return;
    }
    if (message.type === 'raf-stall') {
      kickCompositor();
      return;
    }
    if (message.type === 'gl-lost') {
      const now = Date.now();
      if (now - lastGlReloadAt > 8000) { lastGlReloadAt = now; reloadIframe(); }
      return;
    }
    if (message.type === 'hit') {
      if (Array.isArray(message.rects)) renderHits(message.rects.slice(0, 64)); return;
    }
    if (message.type === 'audio') { setAudioLock(Boolean(message.locked), message.rect); return; }
    if (message.type === 'want') {
      wantPointer = Boolean(message.pointer);
      wantEvery = Math.max(16, Math.min(250, Number(message.every) || 33));
      renderHits(hitRects);
      if (wantPointer) send('pointer', [lastGlobalPointer.x, lastGlobalPointer.y]);
      return;
    }
    if (message.type === 'menu') {
      if (pref.open) openMenu(Number(message.x || chipView.x), Number(message.y || chipView.y));
      return;
    }
    if (message.type === 'state') {
      if (typeof message.muted === 'boolean') state.muted = message.muted;
      if (SKINS.some((item) => item[1] === message.skin)) state.skin = message.skin;
      if (SIZES.some((item) => item[1] === Number(message.size))) state.size = Number(message.size);
      if (GROWS.some((item) => item[1] === message.grow)) state.grow = message.grow;
      if (Array.isArray(message.acts)) state.acts = message.acts.filter((id) => ACTIONS.some((item) => item[1] === id));
      if (typeof message.long === 'boolean') state.long = message.long;
      state.toy = Boolean(message.toy);
      host.dataset.skin = state.skin; host.dataset.muted = state.muted === false ? '0' : '1';
      if (state.muted !== false) setAudioLock(false);
      if (ready) {
        pref.muted = state.muted; pref.skin = state.skin; pref.size = state.size; pref.grow = state.grow;
        if (Number.isFinite(Number(message.best))) pref.best = Math.max(0, Number(message.best));
        savePref();
      }
      layout();
    }
  }

  function toggleOpen() {
    pref.open = !pref.open; closeMenu(); savePref();
    send('visibility', [!document.hidden]);
    send('manual', [!pref.open]);
    if (pref.open) {
      syncAvoid(true);
      syncLedges(true);
      syncUserIdle(true);
      syncAiState(true);
    }
    layout();
    if (pref.open && !document.hidden) checkAlive(450);
  }
  function setAiScope(scope) {
    if (!AI_SCOPES.some((item) => item[1] === scope)) return;
    pref.aiScope = scope;
    pref.watchAi = scope !== 'off';
    savePref();
    if (pref.aiScope === 'off') stopAiWatch();
    else syncAiState(true);
    layout();
  }

  chip.addEventListener('click', () => {
    if (menuVisible) closeMenu();
    else openMenu(chipView.x, chipView.y, true);
  });
  chip.addEventListener('dblclick', (event) => { event.preventDefault(); toggleOpen(); });
  chip.addEventListener('contextmenu', (event) => { event.preventDefault(); openMenu(chipView.x, chipView.y, true); });

  function onPointerMove(event) {
    lastGlobalPointer = { x: event.clientX, y: event.clientY };
    noteActivity();
    if (activePointers.has(event.pointerId)) {
      if (event.buttons === 0) { finishPointer(event, false); return; }
      if (event.composedPath?.()[0] !== dragShield) send('dispatch', [eventPayload(event, 'pointermove')]);
      return;
    }
    if (!ready || !wantPointer || !pref.open) return;
    const now = performance.now(); if (now - lastPointerAt < wantEvery) return;
    lastPointerAt = now;
    send('pointer', [event.clientX, event.clientY]);
  }
  function onGlobalPointerUp(event) {
    if (activePointers.has(event.pointerId)) finishPointer(event, false);
  }
  function onWindowBlur() {
    if (!activePointers.size) return;
    for (const [pointerId, node] of [...activePointers]) {
      activePointers.delete(pointerId);
      try { node.releasePointerCapture(pointerId); } catch {}
    }
    dragShield.classList.remove('on');
    send('dispatch', [{ type: 'blur' }]);
    if (queuedRects) { queuedRects = null; renderHits(hitRects); }
  }
  function onDocumentPointer(event) {
    noteActivity();
    if (event.target?.closest?.('button[data-testid="input-cancel-button"], button.agy-stop-button')) {
      if (aiTurn) aiTurn.canceled = true;
      const curId = currentSessionId();
      if (curId) notifyCancelToSidecar(curId);
    }
    if (menuVisible && !event.composedPath().includes(host)) closeMenu();
  }
  function onResize() { closeMenu(); layout(); syncAvoid(true); syncLedges(true); }
  function onKey(event) {
    noteActivity();
    if ((event.ctrlKey || event.metaKey) && String(event.key || '').toLowerCase() === 'd') {
      if (aiTurn) aiTurn.canceled = true;
      const curId = currentSessionId();
      if (curId) notifyCancelToSidecar(curId);
    }
    if (event.key === 'Escape') closeMenu();
  }
  function onWheel() { noteActivity(); }
  function onVisibility() {
    if (!ready) return;
    send('visibility', [!document.hidden]);
    if (!document.hidden && pref.open) {
      syncAvoid(true);
      syncLedges(true);
      syncUserIdle(true);
      syncAiState(true);
      checkAlive(450);
    }
  }
  function onStorage(event) {
    if (event.key !== PREF_KEY || !event.newValue) return;
    try {
      const next = JSON.parse(event.newValue);
      if (!next || typeof next !== 'object') return;
      const prevOpen = pref.open;
      const prevScope = pref.aiScope;
      const nextSkin = SKINS.some((item) => item[1] === next.skin) ? next.skin : pref.skin;
      const nextSize = SIZES.some((item) => item[1] === Number(next.size)) ? Number(next.size) : pref.size;
      const nextGrow = GROWS.some((item) => item[1] === next.grow) ? next.grow : pref.grow;
      const nextMuted = next.muted !== false;
      const nextBest = Number.isFinite(Number(next.best)) ? Math.max(0, Number(next.best)) : pref.best;
      const nextScope = AI_SCOPES.some((item) => item[1] === next.aiScope)
        ? next.aiScope
        : (next.watchAi === false ? 'off' : 'bg');
      pref.open = next.open !== false;
      pref.muted = nextMuted;
      pref.aiScope = nextScope;
      pref.watchAi = nextScope !== 'off';
      pref.skin = nextSkin;
      pref.size = nextSize;
      pref.grow = nextGrow;
      pref.best = nextBest;
      if (ready) {
        if (nextMuted !== (state.muted !== false)) send('mute', [nextMuted]);
        if (nextSkin !== state.skin) send('skin', [nextSkin]);
        if (nextSize !== Number(state.size)) send('setSize', [nextSize]);
        if (nextGrow !== state.grow) send('grow', [nextGrow]);
        if (nextBest > 0) send('best', [nextBest]);
        if (pref.open !== prevOpen) send('manual', [!pref.open]);
        if (pref.aiScope !== prevScope) {
          if (pref.aiScope === 'off') stopAiWatch(); else syncAiState(true);
        }
      }
      layout();
    } catch {}
  }
  function mount() {
    if (disposed) return;
    if (!document.body) { document.addEventListener('DOMContentLoaded', mount, { once: true }); return; }
    mountAt = Date.now();
    document.body.appendChild(host); layout();
  }

  window.addEventListener('message', onMessage);
  window.addEventListener('pointermove', onPointerMove, true);
  window.addEventListener('pointerup', onGlobalPointerUp, true);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('resize', onResize);
  window.addEventListener('storage', onStorage);
  window.addEventListener('wheel', onWheel, { passive: true, capture: true });
  document.addEventListener('pointerdown', onDocumentPointer, true);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('visibilitychange', onVisibility);
  const housekeepTimer = setInterval(() => {
    if (disposed) return;
    if (!ready) {
      if (mountAt && bootRetries < 2 && Date.now() - mountAt >= 8000) {
        bootRetries += 1;
        reloadIframe();
      }
      return;
    }
    if (pref.open && !document.hidden) {
      layout();
      syncAvoid();
      syncLedges();
      syncUserIdle();
    }
    syncAiState();
  }, 2500);
  window.__agyHachiPetInstalled = true;
  window.__agyHachiPetDispose = () => {
    disposed = true; closeMenu();
    detachComposerObservers();
    detachSidebarObservers();
    detachFloatObservers();
    clearTimeout(aiGoneTimer);
    clearTimeout(aiClearTimer);
    clearInterval(aiTickTimer);
    clearTimeout(aliveCheckTimer);
    clearInterval(housekeepTimer);
    window.removeEventListener('message', onMessage);
    window.removeEventListener('pointermove', onPointerMove, true);
    window.removeEventListener('pointerup', onGlobalPointerUp, true);
    window.removeEventListener('blur', onWindowBlur);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('wheel', onWheel, { capture: true });
    document.removeEventListener('pointerdown', onDocumentPointer, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('visibilitychange', onVisibility);
    try { iframe.src = 'about:blank'; } catch {}
    host.remove();
    delete window.__agyHachiPetInstalled;
    delete window.__agyHachiPetDispose;
  };
  mount();
}

export function buildFloatingWidgetScript(baseUrl) {
  const parsed = new URL(baseUrl);
  if (parsed.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) {
    throw new Error('HachiPet resources must use loopback HTTP');
  }
  return `(${hachiPetFloatingWidget.toString()})(${JSON.stringify(parsed.origin)});`;
}
