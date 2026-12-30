// Antigravity iframe bridge. Only explicit PET commands cross the frame boundary.
(() => {
  'use strict';
  const SOURCE = 'agy-hachipet';
  const ORIGIN = location.origin;
  const NONCE = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  let PARENT_ORIGIN = new URLSearchParams(location.search).get('parentOrigin') || '';
  if (!PARENT_ORIGIN && document.referrer) {
    try { PARENT_ORIGIN = new URL(document.referrer).origin; } catch {}
  }
  const METHODS = new Set([
    'skin', 'setSize', 'mute', 'grow', 'toy', 'home', 'act', 'demo',
    'pointer', 'user', 'agents', 'stopAgents', 'manual', 'dispatch', 'best', 'avoid', 'ledges',
    'visibility', 'ping'
  ]);
  let menuPoint = { x: innerWidth / 2, y: innerHeight / 2 };
  const pending = [];
  let avoidRect = null;
  let ledges = [];                 // 左侧项目栏各行 + 页面内其他悬浮插件/卡片（如 quota 悬浮窗）的单向落脚平台
  let prevPlatformFloor = null;
  let prevPlatformId = null;
  let prevPlatformX = null;
  let wasOnPlatform = false;
  let wasOnKind = null;            // 'composer' | 'sidebar' | 'float' | null
  let pendingSidebarDy = 0;        // 左侧栏滚动带来的屏幕坐标垂直位移（上滚为负、下滚为正）
  let pressing = false;
  let hookedBody = null;
  let descend = false;             // 主动跳下平台的那一次，落地前跳过当前层
  let descendUntilY = Infinity;    // 跳往下一行时允许落在目标行；Infinity 表示直落窗口底部
  let levelCooldownUntil = 0;      // 上下层切换的冷却，避免来回频繁蹦
  addEventListener('mousedown', () => { pressing = true; }, true);
  addEventListener('mouseup', () => { pressing = false; }, true);
  addEventListener('resize', () => { hookPet(); avoidNow(); });

  addEventListener('contextmenu', (event) => {
    menuPoint = { x: event.clientX, y: event.clientY };
  }, true);

  const canvasEl = document.getElementById('c');
  if (canvasEl) {
    canvasEl.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      post({ type: 'gl-lost' });
    });
    canvasEl.addEventListener('webglcontextrestored', () => {
      window.PET?.manual?.(false);
    });
  }

  function post(message) {
    if (window.parent === window) return;
    if (message?.type === 'ready') {
      let best = 0;
      try { best = Number(localStorage.getItem('best')) || 0; } catch {}
      if (window.PET?.sound) PET.sound.onchange = () => setTimeout(reportAudio, 0);
      message = { ...message, best, at: performance.timeOrigin };
    }
    if (message?.type === 'menu') {
      message = { ...message, x: menuPoint.x, y: menuPoint.y };
    }
    if (message?.type === 'state') { hookPet(); setTimeout(reportAudio, 0); }
    if (!PARENT_ORIGIN) return;
    window.parent.postMessage({ source: SOURCE, type: 'pet-bridge', nonce: NONCE, message }, PARENT_ORIGIN);
  }

  const chrome = window.chrome || (window.chrome = {});
  Object.defineProperty(chrome, 'webview', {
    value: Object.freeze({ postMessage: post }), configurable: true
  });

  const audioButton = document.createElement('button');
  audioButton.id = 'hachipet-audio-unlock';
  audioButton.type = 'button';
  audioButton.textContent = '🔊 点击开启声音';
  audioButton.style.cssText = 'position:fixed;left:0;top:0;z-index:99;display:none;pointer-events:auto;' +
    'padding:6px 9px;border:1px solid #b59ac8;border-radius:9px;background:#fffaf6;color:#493a6c;' +
    'font:12px "Segoe UI","Microsoft YaHei",sans-serif;box-shadow:0 4px 14px #0002;cursor:pointer;';
  document.body.appendChild(audioButton);

  function reportAudio() {
    if (!window.PET) return;
    const locked = Boolean(PET.sound.on && PET.sound.state !== 'running');
    audioButton.dataset.reported = `${PET.sound.on}:${PET.sound.state}`;
    audioButton.style.display = locked ? 'block' : 'none';
    const bounds = locked ? audioButton.getBoundingClientRect() : null;
    post({ type: 'audio', locked, rect: bounds ? { x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height } : null });
  }
  audioButton.addEventListener('click', () => {
    if (!window.PET) return;
    PET.mute(false);
    PET.sound.init();
    setTimeout(reportAudio, 80);
    setTimeout(reportAudio, 500);
    setTimeout(reportAudio, 1200);
  });

  function dispatchMouse(input) {
    if (!input || typeof input !== 'object') return;
    const names = {
      pointerdown: 'mousedown', pointermove: 'mousemove', pointerup: 'mouseup',
      contextmenu: 'contextmenu'
    };
    if (input.type === 'blur' || input.type === 'pointercancel') {
      window.dispatchEvent(new Event('blur'));
      return;
    }
    const type = names[input.type];
    if (!type) return;
    const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
    window.dispatchEvent(new MouseEvent(type, {
      clientX: number(input.x), clientY: number(input.y),
      button: Math.max(0, Math.min(2, number(input.button))),
      buttons: Math.max(0, number(input.buttons)),
      bubbles: true, cancelable: true, view: window
    }));
  }

  function run(command) {
    const method = command?.method;
    if (!METHODS.has(method) || !window.PET) return;
    hookPet();
    if (method === 'dispatch') {
      dispatchMouse(command.args?.[0]);
      return;
    }
    if (method === 'visibility') {
      window.PET.setVisible?.(Boolean(command.args?.[0]));
      return;
    }
    if (method === 'ping') {
      const seq = Number(command.args?.[0]) || 0;
      const glLost = Boolean(document.getElementById('c')?.getContext?.('webgl2')?.isContextLost?.());
      post({ type: 'pong', seq, ticks: window.PET.tickCount ?? 0, manual: Boolean(window.PET.isManual), glLost, w: innerWidth, h: innerHeight });
      return;
    }
    if (method === 'avoid') {
      const rect = command.args?.[0];
      avoidRect = rect && [rect.x, rect.y, rect.w, rect.h].every(Number.isFinite) && rect.w > 0 && rect.h > 0
        ? { x: rect.x, y: rect.y, w: rect.w, h: rect.h } : null;
      avoidNow();
      return;
    }
    if (method === 'ledges') {
      const list = command.args?.[0];
      const scrollDy = Number(command.args?.[1]) || 0;
      ledges = Array.isArray(list)
        ? list.filter((r) => r && [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0)
            .map((r) => ({
              id: typeof r.id === 'string' ? r.id : '',
              x: r.x, y: r.y, w: r.w, h: r.h,
              kind: r.kind === 'float' ? 'float' : r.kind === 'project' ? 'project' : 'session'
            }))
            .sort((a, b) => a.y - b.y)
        : [];
      if (scrollDy) pendingSidebarDy += scrollDy;
      avoidNow();
      return;
    }
    const fn = window.PET[method];
    if (typeof fn !== 'function') return;
    const args = Array.isArray(command.args) ? command.args.slice(0, 4) : [];
    try { fn.apply(window.PET, args); } catch (error) {
      console.warn('[agy-hachipet] command failed:', method, error?.message || error);
    }
    if (method === 'home') { descend = false; descendUntilY = Infinity; avoidNow(); }
    if (method === 'mute') setTimeout(reportAudio, 0);
  }

  function halfWidth() {
    const b = window.PET?.body, c = window.PET?.cfg?.sit;
    if (!b || !c) return 0;
    return (c.bodyW * (b.dim.sitH / (c.foot - c.top))) / 2;
  }

  // 挂到桌宠自己的物理循环上：后台窗口里 setInterval 会被限流，跟着帧走才稳。
  function hookPet() {
    const body = window.PET?.body;
    // 换皮肤 / 改大小都会重建 body，所以按实例去重，重建后自动重新挂上。
    if (!body || body === hookedBody || typeof body.step !== 'function') return;
    hookedBody = body;
    const step = body.step.bind(body);
    let n = 0;
    body.step = (dt) => {
      step(dt);
      // 影子所在的地面跟着真实地面缓动，切换时平滑滑过去。
      if (!Number.isFinite(body.shadowFloor)) body.shadowFloor = body.floor;
      else {
        const k = 1 - Math.exp(-12 * Math.max(0, dt));
        body.shadowFloor += (body.floor - body.shadowFloor) * k;
        if (Math.abs(body.floor - body.shadowFloor) < 0.5) body.shadowFloor = body.floor;
      }
      // 运动/悬空/拖拽时每帧检查地面（比 20Hz 定时器更跟手），静止时仅低频复核，零额外后台唤醒。
      const active = !body.planted || body.mode !== 'sit' || Boolean(body.pull) || Math.abs(body.F.vx) > 0.5;
      if (active || (++n & 3) === 0) avoidNow();
    };

    // 在输入框或左侧项目栏上方挪动时，偶尔跳到上方行/平台或跳下到下方行。
    const hop = typeof body.hopTo === 'function' ? body.hopTo.bind(body) : null;
    if (hop) {
      body.hopTo = (x, far) => {
        const now = performance.now();
        const onComposer = Boolean(avoidRect) && body.planted && Math.abs(body.F.y - avoidRect.y) < 2;
        const sidebarLedges = ledges.filter((r) => r.kind !== 'float');
        const floatLedges = ledges.filter((r) => r.kind === 'float');
        const sidebarMatches = sidebarLedges.filter((r) => body.F.x >= r.x && body.F.x <= r.x + r.w);
        const curLedgeIdx = sidebarMatches.findIndex((r) => body.planted && Math.abs(body.F.y - r.y) < 3);
        const onLedge = curLedgeIdx >= 0;
        const half = halfWidth();
        const onFloat = floatLedges.find((r) => body.F.x + half > r.x && body.F.x - half < r.x + r.w && body.planted && Math.abs(body.F.y - r.y) < 3) || null;
        const canSwitchLevel = body.planted && now >= levelCooldownUntil;
        hop(x, far);
        if (!(body.F.vy < 0)) return;

        // 0) 其他悬浮插件/卡片（如 quota 悬浮窗）：支持偶尔跳上与跳下
        if (onFloat) {
          if (!canSwitchLevel || Math.random() > 0.35) return;
          window.__hpJumpDown = (window.__hpJumpDown || 0) + 1;
          descend = true;
          descendUntilY = Infinity;
          levelCooldownUntil = now + 9000 + Math.random() * 9000;
          return;
        }
        if (canSwitchLevel && floatLedges.length) {
          const targetFloat = floatLedges.find((r) =>
            x + half > r.x && x - half < r.x + r.w &&
            r.y < body.F.y - 12 && body.F.y - r.y <= 260 &&
            r.y >= (body.minSitFootY ?? 158)
          );
          if (targetFloat && Math.random() < 0.35) {
            const need = body.F.y - targetFloat.y + 24;
            const vy = Math.sqrt(2 * 2600 * need);
            const wasVy = Math.abs(body.F.vy);
            body.F.vx *= wasVy / vy;
            body.F.vy = -vy;
            levelCooldownUntil = now + 9000 + Math.random() * 9000;
            return;
          }
        }

        // 1) 左侧项目栏：支持在各个项目行 / session 行之间上下跳跃
        if (sidebarMatches.length) {
          if (onLedge) {
            if (!canSwitchLevel) return;
            const roll = Math.random();
            if (roll < 0.35 && curLedgeIdx > 0) {
              // 往上跳 1~3 行
              const step = 1 + Math.floor(Math.random() * Math.min(3, curLedgeIdx));
              const target = sidebarMatches[curLedgeIdx - step];
              const need = body.F.y - target.y + 24;
              if (need > 0 && target.y >= (body.minSitFootY ?? 158)) {
                const vy = Math.sqrt(2 * 2600 * need);
                const wasVy = Math.abs(body.F.vy);
                body.F.vx *= wasVy / vy;
                body.F.vy = -vy;
                levelCooldownUntil = now + 7000 + Math.random() * 8000;
                return;
              }
            } else if (roll < 0.7) {
              // 往下跳 1~3 行，或直接落回窗口底部
              window.__hpJumpDown = (window.__hpJumpDown || 0) + 1;
              descend = true;
              const below = sidebarMatches.slice(curLedgeIdx + 1);
              if (below.length && Math.random() < 0.75) {
                const pickIdx = Math.min(below.length - 1, Math.floor(Math.random() * Math.min(3, below.length)));
                descendUntilY = below[pickIdx].y - 2;
              } else {
                descendUntilY = Infinity;
              }
              levelCooldownUntil = now + 7000 + Math.random() * 8000;
              return;
            }
            return;
          }
          // 站在左侧栏正下方窗口底部时，偶尔往上跳到最下几行 session/项目上
          const targetOverSidebar = ledges.some((r) => x >= r.x && x <= r.x + r.w);
          if (canSwitchLevel && targetOverSidebar && Math.random() < 0.38) {
            const above = sidebarMatches.filter((r) => r.y < body.F.y - 8 && r.y >= (body.minSitFootY ?? 158));
            if (above.length) {
              const tail = above.slice(-Math.min(4, above.length));
              const target = tail[Math.floor(Math.random() * tail.length)];
              const need = body.F.y - target.y + 24;
              if (need > 0) {
                const vy = Math.sqrt(2 * 2600 * need);
                const wasVy = Math.abs(body.F.vy);
                body.F.vx *= wasVy / vy;
                body.F.vy = -vy;
                levelCooldownUntil = now + 7000 + Math.random() * 8000;
                return;
              }
            }
          }
        }

        // 2) 输入框（.surface-composer）单向平台跳跃逻辑（保留原有验收契约）
        if (!avoidRect) return;
        if (onComposer) {
          if (!canSwitchLevel || Math.random() > 0.35) return;
          window.__hpJumpDown = (window.__hpJumpDown || 0) + 1;
          descend = true;
          descendUntilY = Infinity;
          levelCooldownUntil = now + 12000 + Math.random() * 10000;
          return;
        }
        if (!canSwitchLevel || body.F.y <= avoidRect.y + 8) return;
        const targetOver = x + half > avoidRect.x && x - half < avoidRect.x + avoidRect.w;
        if (!targetOver || Math.random() > 0.35) return;
        const need = body.F.y - avoidRect.y + 26;
        if (need <= 0) return;
        const vy = Math.sqrt(2 * 2600 * need);
        const wasVy = Math.abs(body.F.vy);
        // 起跳更高、留空更久，按同样落点缩短水平速度，别冲出去。
        body.F.vx *= wasVy / vy;
        body.F.vy = -vy;
        levelCooldownUntil = now + 12000 + Math.random() * 10000;
      };
    }
  }

  // 输入框上沿与左侧项目栏各行都是“单向地面”：只有从上方落下来时才停在对应行上沿。
  // 已经在窗口底部的桌宠不会被弹上去；从平台上往下拖，会落到下方行或窗口底部。
  // 站在平台上若输入框增高或侧栏滚动向上移动，桌宠脚底跟着抬升，不穿模掉落。
  function avoidNow() {
    hookPet();
    const b = window.PET?.body;
    if (!b) return;
    window.__hpAvoidCalls = (window.__hpAvoidCalls || 0) + 1;
    const base = innerHeight - 6;
    const minPlatY = Math.min(base, Math.max(120, b.minSitFootY ?? 150));
    const half = halfWidth();
    const draggingDown = Boolean(b.pull && (b.pull.y - b.pull.y0) > 60);
    const refY = draggingDown ? b.pull.y : b.F.y;

    // 收集当前横向命中的所有候选平台（输入框 + 左侧栏可见项目/会话行 + 其他悬浮插件/卡片）
    // 仅在拎起（held）态过滤明显高于腋下的侧栏/悬浮行；输入框与自由下落回弹（free）态不做腋下高度过滤，
    // 防止下落缩回坐姿前 H.y 降低导致输入框被误过滤而直接穿模落回窗口底部。
    const sidebarMinY = b.mode === 'held' ? Math.max(minPlatY, b.H.y + 20) : minPlatY;
    const hits = [];
    if (avoidRect && b.F.x + half > avoidRect.x && b.F.x - half < avoidRect.x + avoidRect.w) {
      hits.push({ id: 'composer', x: avoidRect.x, y: Math.min(base, Math.max(120, avoidRect.y)), kind: 'composer' });
    }
    const whipping = b.mode === 'held' && Math.hypot(b.F.vx, b.F.vy) > 850;
    for (const r of ledges) {
      if (r.kind === 'float') {
        if (!whipping && b.F.x + half > r.x && b.F.x - half < r.x + r.w && r.y >= sidebarMinY && r.y < base - 8) {
          hits.push({ id: r.id || '', x: r.x, y: r.y, kind: 'float' });
        }
      } else if (!whipping && b.F.x >= r.x && b.F.x <= r.x + r.w && r.y >= sidebarMinY && r.y < base - 8) {
        hits.push({ id: '', x: r.x, y: r.y, kind: 'sidebar' });
      }
    }
    hits.sort((a, c) => a.y - c.y);

    const scrollDy = pendingSidebarDy;
    pendingSidebarDy = 0;

    let floor = base;
    let landedKind = null;
    let landedId = null;
    let landedX = null;

    // 站在悬浮插件（如 quota 悬浮窗）上时，若用户拖动悬浮窗移动，桌宠跟着 1:1 水平+垂直乘车移动
    const movedFloat = (!descend && !draggingDown && wasOnPlatform && wasOnKind === 'float' &&
      prevPlatformId && b.mode === 'sit' && !b.pull && prevPlatformFloor !== null &&
      Math.abs(b.F.y - prevPlatformFloor) <= 4)
      ? ledges.find((r) => r.kind === 'float' && r.id === prevPlatformId && r.y >= minPlatY && r.y < base - 8 &&
          ((prevPlatformX !== null && Math.abs(r.x - prevPlatformX) > 0.05) || Math.abs(r.y - prevPlatformFloor) > 0.05 ||
            (b.F.x + half > r.x && b.F.x - half < r.x + r.w)))
      : null;

    if (movedFloat) {
      const dx = prevPlatformX !== null ? (movedFloat.x - prevPlatformX) : 0;
      const dy = movedFloat.y - prevPlatformFloor;
      if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
        const px = b.padX ?? 40;
        b.F.x = Math.max(px, Math.min(innerWidth - px, b.F.x + dx));
        b.F.y = movedFloat.y;
        b.shadowFloor = movedFloat.y;
        window.PET?.boost?.(280);
      }
      floor = movedFloat.y;
      landedKind = 'float';
      landedId = movedFloat.id;
      landedX = movedFloat.x;
    } else if (hits.length) {
      if (descend) {
        // 向下跳时跳过当前层，只接住 >= descendUntilY 的下层目标行（Infinity 则直落底部）
        const nextFloor = hits.find((p) => p.y >= descendUntilY && refY <= p.y + 1);
        if (nextFloor) { floor = nextFloor.y; landedKind = nextFloor.kind; landedId = nextFloor.id; landedX = nextFloor.x; }
      } else if (!draggingDown && wasOnPlatform && wasOnKind === 'sidebar' && scrollDy !== 0 &&
          b.mode === 'sit' && !b.pull && prevPlatformFloor !== null && Math.abs(b.F.y - prevPlatformFloor) <= 4) {
        // 站在左侧栏行上且侧栏正在滚动：按精确滚轮位移 1:1 跟随该行上下移动；
        // 若该行滚出可视区顶部/底部，再自然落到最近可见行或窗口底部。
        const shiftedY = prevPlatformFloor + scrollDy;
        const sidebarHits = hits.filter((p) => p.kind === 'sidebar');
        let best = null;
        for (const p of sidebarHits) {
          if (Math.abs(p.y - shiftedY) <= 14 && (!best || Math.abs(p.y - shiftedY) < Math.abs(best.y - shiftedY))) {
            best = p;
          }
        }
        if (best) {
          floor = best.y;
          landedKind = 'sidebar';
          landedId = best.id;
          landedX = best.x;
          b.F.y = best.y;
          b.shadowFloor = best.y;
          window.PET?.boost?.(280);
        } else {
          // 原行已滚出可视区：从当前位置往下找最近的平台承接，找不到则自然落回窗口底部
          const fallback = hits.find((p) => Math.max(minPlatY, shiftedY) <= p.y + 1);
          if (fallback) { floor = fallback.y; landedKind = fallback.kind; landedId = fallback.id; landedX = fallback.x; }
          window.PET?.boost?.(280);
        }
      } else {
        // 输入框多行增高时向上同步抬升（仅当原平台高度已消失，避免误跳到别的静止行）
        const stillSamePlatform = prevPlatformFloor !== null && hits.some((p) => Math.abs(p.y - prevPlatformFloor) <= 2);
        const ridingTarget = (!draggingDown && wasOnPlatform && wasOnKind === 'composer' && b.mode === 'sit' && !b.pull &&
          prevPlatformFloor !== null && !stillSamePlatform && Math.abs(b.F.y - prevPlatformFloor) <= 4)
          ? hits.reduce((best, p) => (p.kind === 'composer' && p.y < prevPlatformFloor && prevPlatformFloor - p.y <= 80 && (!best || p.y > best.y) ? p : best), null)
          : null;
        if (ridingTarget) {
          floor = ridingTarget.y;
          landedKind = ridingTarget.kind;
          landedId = ridingTarget.id;
          landedX = ridingTarget.x;
          b.F.y = ridingTarget.y;
          if (Number.isFinite(b.shadowFloor) && Math.abs(b.shadowFloor - prevPlatformFloor) <= 6) {
            b.shadowFloor = ridingTarget.y;
          }
          window.PET?.boost?.(280);
        } else {
          const landed = hits.find((p) => refY <= p.y + 1);
          if (landed) { floor = landed.y; landedKind = landed.kind; landedId = landed.id; landedX = landed.x; }
        }
      }
    }

    // 跳下来的这一次落稳在目标平台或底部后，恢复正常判定。
    if (descend && b.planted && Math.abs(b.F.y - floor) < 2) {
      descend = false;
      descendUntilY = Infinity;
    }
    b.floor = floor;
    wasOnPlatform = floor < base - 2 && Math.abs(b.F.y - floor) <= 4 && b.mode === 'sit';
    wasOnKind = wasOnPlatform ? landedKind : null;
    prevPlatformFloor = wasOnPlatform ? floor : null;
    prevPlatformId = wasOnPlatform ? landedId : null;
    prevPlatformX = wasOnPlatform ? landedX : null;
  }

  addEventListener('message', (event) => {
    if (!PARENT_ORIGIN || event.origin !== PARENT_ORIGIN || event.source !== window.parent) return;
    const command = event.data;
    if (command?.source !== SOURCE || command.type !== 'pet-command') return;
    if (!METHODS.has(command.method)) return;
    if (!window.PET) {
      if (pending.length < 80 && command.method !== 'pointer') pending.push(command);
      return;
    }
    hookPet();
    while (pending.length) run(pending.shift());
    run(command);
  });

  // 验收脚本用的只读诊断：当前平台矩形、左侧栏行平台与悬浮插件平台。
  window.__hpDiag = () => ({
    avoid: avoidRect, ledgesCount: ledges.length, ledgesSample: ledges.slice(0, 5),
    floats: ledges.filter((r) => r.kind === 'float'),
    floor: window.PET?.body?.floor ?? null,
    x: window.PET?.body?.F?.x ?? null, y: window.PET?.body?.F?.y ?? null,
    mode: window.PET?.body?.mode ?? null, hooked: hookedBody === window.PET?.body, calls: window.__hpAvoidCalls || 0,
    descend, levelCooldownMs: Math.max(0, Math.round(levelCooldownUntil - performance.now())),
    shadow: window.PET?.body?.shadowFloor ?? null, jumpDown: window.__hpJumpDown || 0,
    hopHooked: typeof window.PET?.body?.hopTo === 'function'
  });
  window.__hpAvoidNow = () => { avoidNow(); return window.__hpDiag(); };
  // 验收脚本用：清掉上下层冷却，方便重复验证概率（页面内自用，不影响运行逻辑）。
  window.__hpResetLevelCooldown = () => { levelCooldownUntil = 0; descend = false; descendUntilY = Infinity; return true; };
})();
