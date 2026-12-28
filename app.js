'use strict';

(() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const LANG_KEY = 'flow-chart.language';
  const STORE_KEY = 'flow-chart.diagrams.v1';
  const MAX_UNDO = 50;
  const GRID = 16;

  const COLOR_FILLS = {
    paper: '#fffef9',
    sage: '#e3ece6',
    amber: '#faefd6',
    slate: '#e4ebf2',
    clay: '#f4e2dc'
  };

  const el = id => document.getElementById(id);
  const svgEl = (tag, attrs = {}) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) node.setAttribute(k, String(v));
    }
    return node;
  };

  // --- Toast ---
  const toast = el('toast');
  let toastTimer = 0;
  function showToast(message, durationMs = 1900) {
    if (!toast) return;
    clearTimeout(toastTimer);
    toast.textContent = String(message ?? '');
    if (typeof toast.showPopover === 'function') {
      try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
      try { toast.showPopover(); } catch {}
    }
    toast.classList.add('show');
    toastTimer = setTimeout(() => {
      toast.classList.remove('show');
      if (typeof toast.hidePopover === 'function') {
        try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
      }
    }, durationMs);
  }

  // --- Language setup (Beta: full EN + zh-TW in selector; 18-locale fallback for shell/help) ---
  const languageSelect = el('language');
  let langChoice = matchLanguage(new URLSearchParams(location.search).get('lang'));
  try { langChoice ||= matchLanguage(localStorage.getItem(LANG_KEY)); } catch {}
  el('version').textContent = (typeof RELEASE === 'string' ? RELEASE : 'v001') + ' · Beta';

  const activeLangCode = () => {
    const detected = langChoice || detectLanguage(navigator.languages, navigator.language);
    return messages[detected] ? detected : 'en';
  };
  const ui = () => getUiText(activeLangCode());

  function populateLanguageOptions() {
    languageSelect.replaceChildren();
    languageSelect.add(new Option('', 'auto'));
    languageSelect.add(new Option(messages.en.name, 'en'));
    languageSelect.add(new Option(messages['zh-TW'].name, 'zh-TW'));
  }
  populateLanguageOptions();

  function translate() {
    const code = activeLangCode();
    const t = messages[code] || messages.en;
    const u = ui();
    document.documentElement.lang = code;
    document.documentElement.dir = code === 'ar' ? 'rtl' : 'ltr';
    document.title = u.docTitle;
    el('appTitle').textContent = u.appTitle;

    languageSelect.options[0].textContent = t.auto;
    languageSelect.value = (langChoice === 'en' || langChoice === 'zh-TW') ? langChoice : 'auto';
    for (const id of ['language', 'help', 'close']) {
      if (el(id)) el(id).setAttribute('aria-label', t[id] || messages.en[id]);
    }
    for (const node of document.querySelectorAll('[data-text]')) {
      const k = node.dataset.text;
      node.textContent = t[k] || messages.en[k] || '';
    }
    for (const node of document.querySelectorAll('[data-ui]')) {
      const k = node.dataset.ui;
      node.textContent = u[k] || '';
    }
    // Update shape & edge selects
    const shapeNames = {
      round: u.shapeRound, rect: u.shapeRect, diamond: u.shapeDiamond,
      parallelogram: u.shapeParallelogram, cylinder: u.shapeCylinder,
      subroutine: u.shapeSubroutine, circle: u.shapeCircle
    };
    for (const opt of el('nodeShapeSelect').options) opt.textContent = shapeNames[opt.value] || opt.value;
    const styleNames = { solid: u.edgeSolid, dashed: u.edgeDashed, thick: u.edgeThick };
    for (const opt of el('edgeStyleSelect').options) opt.textContent = styleNames[opt.value] || opt.value;
    const curveNames = { elbow: u.edgeElbow, smooth: u.edgeSmooth, straight: u.edgeStraight };
    for (const opt of el('edgeCurveSelect').options) opt.textContent = curveNames[opt.value] || opt.value;
    el('nodeLabelInput').placeholder = u.nodeLabel;
    el('edgeLabelInput').placeholder = u.edgeLabel;
    el('undoBtn').title = u.undo + ' (Ctrl+Z)';
    el('undoBtn').setAttribute('aria-label', u.undo);
    el('redoBtn').title = u.redo + ' (Ctrl+Shift+Z)';
    el('redoBtn').setAttribute('aria-label', u.redo);
    el('closeDiagrams').setAttribute('aria-label', t.close || 'Close');
    el('closeExport').setAttribute('aria-label', t.close || 'Close');
    el('mobDiagramsBtn').setAttribute('aria-label', u.diagrams);

    const fb = el('feedback');
    if (fb) {
      const ver = typeof RELEASE === 'string' ? RELEASE : 'v001';
      const params = new URLSearchParams({ app: 'flow-chart', v: ver, lang: code });
      fb.setAttribute('href', 'https://peterkuo.github.io/webApps/feedback/?' + params.toString());
    }
    updateStats();
  }

  languageSelect.onchange = () => {
    const val = languageSelect.value;
    langChoice = val === 'auto' ? undefined : matchLanguage(val);
    try {
      if (langChoice) localStorage.setItem(LANG_KEY, langChoice);
      else localStorage.removeItem(LANG_KEY);
    } catch {}
    if (location.protocol !== 'file:') {
      try {
        const url = new URL(location.href);
        url.searchParams.delete('lang');
        history.replaceState(null, '', url);
      } catch {}
    }
    translate();
  };
  window.addEventListener('languagechange', () => { if (!langChoice) translate(); });

  // --- State & Storage ---
  let store = { diagrams: [], activeId: '' };
  let undoStack = [];
  let redoStack = [];
  let selected = null; // { kind: 'node'|'edge', id }
  let connectSourceId = null;
  let snapToGrid = true;
  let view = { x: 0, y: 0, scale: 1 };
  let mermaidOpen = window.innerWidth > 1024;
  let mermaidParseTimer = 0;
  let mermaidHasFocusError = false;
  let editingTarget = null; // { kind, id }
  let dragState = null;
  let spaceHeld = false;
  let saveRecovered = false;

  const deepClone = obj => {
    try { return structuredClone(obj); } catch { return JSON.parse(JSON.stringify(obj)); }
  };

  function validateDiagram(d) {
    if (!d || typeof d !== 'object' || !Array.isArray(d.nodes) || !Array.isArray(d.edges)) return null;
    const nodes = [];
    const seen = new Set();
    for (const n of d.nodes) {
      if (!n || typeof n.id !== 'string' || !n.id.trim() || seen.has(n.id)) continue;
      seen.add(n.id);
      nodes.push({
        id: FlowMermaid.sanitizeId(n.id),
        label: String(n.label ?? n.id).slice(0, 200),
        shape: FlowMermaid.VALID_SHAPES.includes(n.shape) ? n.shape : 'rect',
        color: FlowMermaid.VALID_COLORS.includes(n.color) ? n.color : 'paper',
        x: Number.isFinite(n.x) ? n.x : 200,
        y: Number.isFinite(n.y) ? n.y : 200
      });
    }
    const validIds = new Set(nodes.map(n => n.id));
    const edges = [];
    for (let i = 0; i < d.edges.length; i++) {
      const e = d.edges[i];
      if (!e || typeof e.from !== 'string' || typeof e.to !== 'string') continue;
      const from = FlowMermaid.sanitizeId(e.from);
      const to = FlowMermaid.sanitizeId(e.to);
      if (!validIds.has(from) || !validIds.has(to)) continue;
      edges.push({
        id: typeof e.id === 'string' && e.id ? e.id : `e_${i}_${Date.now().toString(36)}`,
        from,
        to,
        label: String(e.label ?? '').slice(0, 120),
        style: FlowMermaid.VALID_EDGE_STYLES.includes(e.style) ? e.style : 'solid',
        curve: ['elbow', 'smooth', 'straight'].includes(e.curve) ? e.curve : 'elbow'
      });
    }
    return {
      id: typeof d.id === 'string' && d.id ? d.id : 'd_' + Date.now().toString(36),
      name: String(d.name || 'Untitled').slice(0, 80),
      direction: FlowMermaid.normalizeDir(d.direction || 'TD'),
      nodes,
      edges
    };
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      lastRaw = raw;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.diagrams)) {
          const valid = parsed.diagrams.map(validateDiagram).filter(Boolean);
          if (valid.length > 0) {
            store = {
              diagrams: valid,
              activeId: valid.some(d => d.id === parsed.activeId) ? parsed.activeId : valid[0].id
            };
            return;
          }
        }
        saveRecovered = true;
      }
    } catch {
      saveRecovered = true;
    }
    const templates = FlowMermaid.createTemplates(activeLangCode());
    store = { diagrams: [deepClone(templates[0])], activeId: templates[0].id };
  }

  let baseStore;
  let lastRaw;
  let savePending = false;
  let saveFailed = false;
  const localText = (zh, en) => activeLangCode() === 'zh-TW' ? zh : en;
  const same = (a, b) => a === b || Boolean(a && b && JSON.stringify(validateDiagram(a)) === JSON.stringify(validateDiagram(b)));

  function warnUnsaved() {
    saveFailed = true;
    showToast(localText('無法安全寫入，請先匯出 JSON 備份。', 'Unable to save safely. Export a JSON backup.'), 6500);
  }

  function warnStale() {
    showToast(localText('其他分頁已更新。相同流程圖的變更會另存副本。', 'Another tab saved changes. Conflicting edits will be saved as a copy.'), 4800);
  }

  // Web Locks serialize callbacks, but renderer storage updates can arrive
  // after the next callback begins. Detect writes sharing the same parent.
  let lastWrite;
  const settle = () => new Promise(resolve => setTimeout(resolve, 15));
  function writeStore(next, previous, replacing = false) {
    let parent = '';
    try { parent = JSON.parse(previous)?.revision || ''; } catch {}
    const revision = crypto.randomUUID();
    const raw = JSON.stringify({ version: 'v001', parent, revision, activeId: next.activeId, diagrams: next.diagrams });
    localStorage.setItem(STORE_KEY, raw);
    lastWrite = { parent, revision, base: baseStore, replacing };
    lastRaw = raw;
    saveFailed = false;
  }

  // Never replace a workspace from a stale tab. Compare each diagram with
  // the last version this editor actually saw, inside the origin-wide lock.
  function flushStore() {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw === lastRaw) {
      writeStore(store, raw);
      baseStore = deepClone(store);
      return;
    }
    const latest = raw ? JSON.parse(raw) : { diagrams: [] };
    if (!Array.isArray(latest.diagrams)) throw Error('Invalid workspace');
    const remote = new Map(latest.diagrams.map(d => [d.id, d]));
    if (remote.size !== latest.diagrams.length) throw Error('Duplicate diagram');
    const base = new Map(baseStore.diagrams.map(d => [d.id, d]));
    const local = new Map(store.diagrams.map(d => [d.id, d]));
    let conflict = false;
    for (const [id, before] of base) {
      if (local.has(id)) continue;
      if (same(remote.get(id), before)) remote.delete(id);
      else if (remote.has(id)) conflict = true;
    }
    const forks = [];
    for (const [id, diagram] of local) {
      const before = base.get(id);
      const other = remote.get(id);
      if (same(diagram, before) || same(diagram, other)) continue;
      if (same(other, before)) {
        remote.set(id, diagram);
      } else {
        const copy = { ...diagram, id: 'd_' + crypto.randomUUID(),
          name: diagram.name.slice(0, 60) + localText('（衝突副本）', ' (conflict copy)') };
        remote.set(copy.id, copy);
        forks.push([id, copy]);
        conflict = true;
      }
    }
    if (!remote.size) throw Error('Workspace cleared elsewhere');
    const active = forks.find(([id]) => id === store.activeId)?.[1].id || store.activeId;
    const next = { diagrams: [...remote.values()], activeId: remote.has(active) ? active : remote.keys().next().value };
    writeStore(next, raw);
    for (const [oldId, copy] of forks) {
      if (oldId !== store.activeId) continue;
      for (const d of [...undoStack, ...redoStack]) d.id = copy.id;
    }
    store = next;
    baseStore = deepClone(store);
    selected = null;
    if (el('diagramsDialog').open) renderDiagramsDialog();
    renderAll({ syncMermaid: true });
    if (conflict) showToast(localText('偵測到衝突，已保留其他分頁的版本。請從圖表清單核對。', 'Conflict detected. The other version was kept. Check the diagrams list.'), 6000);
  }

  function saveStore() {
    if (savePending) return;
    if (!navigator.locks?.request) { warnUnsaved(); return; }
    savePending = true;
    navigator.locks.request(STORE_KEY, async () => {
      await settle();
      savePending = false;
      flushStore();
      await settle();
    }).catch(() => { savePending = false; warnUnsaved(); });
  }

  window.addEventListener('storage', event => {
    if (event.key !== STORE_KEY && event.key !== null) return;
    try {
      if (event.newValue !== localStorage.getItem(STORE_KEY) || event.newValue === lastRaw) return;
      warnStale();
      const own = lastWrite;
      lastWrite = null;
      if (!own || !event.newValue) return;
      const incoming = JSON.parse(event.newValue);
      if (incoming.revision && incoming.revision !== own.revision && incoming.parent === own.parent) {
        // Replay only unsaved edits, never an entire workspace replacement.
        if (own.replacing) { warnUnsaved(); return; }
        baseStore = own.base;
        saveStore();
      }
    } catch { warnUnsaved(); }
  });
  window.addEventListener('beforeunload', event => {
    if (savePending || saveFailed || mermaidParseTimer || mermaidHasFocusError) {
      event.preventDefault();
      event.returnValue = true;
    }
  });

  const currentDiagram = () => store.diagrams.find(d => d.id === store.activeId) || store.diagrams[0];

  function pushUndo() {
    undoStack.push(deepClone(currentDiagram()));
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack = [];
    updateUndoButtons();
  }

  function updateUndoButtons() {
    const canUndo = undoStack.length > 0;
    const canRedo = redoStack.length > 0;
    el('undoBtn').disabled = !canUndo;
    el('mobUndoBtn').disabled = !canUndo;
    el('redoBtn').disabled = !canRedo;
  }

  function doUndo() {
    if (!undoStack.length) return;
    redoStack.push(deepClone(currentDiagram()));
    const prev = undoStack.pop();
    const idx = store.diagrams.findIndex(d => d.id === store.activeId);
    if (idx >= 0) store.diagrams[idx] = prev;
    selected = null;
    connectSourceId = null;
    saveStore();
    renderAll({ syncMermaid: true });
    updateUndoButtons();
  }

  function doRedo() {
    if (!redoStack.length) return;
    undoStack.push(deepClone(currentDiagram()));
    const next = redoStack.pop();
    const idx = store.diagrams.findIndex(d => d.id === store.activeId);
    if (idx >= 0) store.diagrams[idx] = next;
    selected = null;
    connectSourceId = null;
    saveStore();
    renderAll({ syncMermaid: true });
    updateUndoButtons();
  }

  function uniqueNodeId(diagram, base = 'n') {
    const ids = new Set(diagram.nodes.map(n => n.id));
    let i = diagram.nodes.length + 1;
    while (ids.has(`${base}${i}`)) i++;
    return `${base}${i}`;
  }

  function snap(v) {
    return snapToGrid ? Math.round(v / GRID) * GRID : Math.round(v);
  }

  // Expose guards for site.js manual update check
  window.isEditingText = () => Boolean(editingTarget) ||
    ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName || '');
  window.hasUnsavedChanges = () => false; // Auto-saved immediately in browser storage

  // --- Geometry & Smart Orthogonal Routing ---
  function nodeBounds(node) {
    const s = FlowMermaid.sizeForShape(node.shape, node.label);
    return {
      cx: node.x, cy: node.y, w: s.w, h: s.h,
      left: node.x - s.w / 2, right: node.x + s.w / 2,
      top: node.y - s.h / 2, bottom: node.y + s.h / 2
    };
  }

  function portPoint(node, side) {
    const b = nodeBounds(node);
    if (side === 'N') return { x: b.cx, y: b.top };
    if (side === 'S') return { x: b.cx, y: b.bottom };
    if (side === 'W') return { x: b.left, y: b.cy };
    return { x: b.right, y: b.cy };
  }

  function choosePorts(fromNode, toNode, dir) {
    if (fromNode.id === toNode.id) return { fromSide: 'E', toSide: 'N' };
    const dx = toNode.x - fromNode.x;
    const dy = toNode.y - fromNode.y;
    const horiz = dir === 'LR' || dir === 'RL';
    if (horiz) {
      if (Math.abs(dx) > 100 && Math.abs(dy) > 80) {
        return dy > 0 ? { fromSide: 'E', toSide: 'N' } : { fromSide: 'S', toSide: 'W' };
      }
      if (Math.abs(dx) >= Math.abs(dy) * 0.45) {
        return dx >= 0 ? { fromSide: 'E', toSide: 'W' } : { fromSide: 'W', toSide: 'E' };
      }
      return dy >= 0 ? { fromSide: 'S', toSide: 'N' } : { fromSide: 'N', toSide: 'S' };
    }
    if (Math.abs(dx) > 100 && Math.abs(dy) > 80) {
      return dy > 0 ? { fromSide: 'S', toSide: dx < 0 ? 'E' : 'W' } : { fromSide: dx < 0 ? 'W' : 'E', toSide: 'S' };
    }
    if (Math.abs(dy) >= Math.abs(dx) * 0.45) {
      return dy >= 0 ? { fromSide: 'S', toSide: 'N' } : { fromSide: 'N', toSide: 'S' };
    }
    return dx >= 0 ? { fromSide: 'E', toSide: 'W' } : { fromSide: 'W', toSide: 'E' };
  }

  function sideVec(side) {
    if (side === 'N') return { x: 0, y: -1 };
    if (side === 'S') return { x: 0, y: 1 };
    if (side === 'W') return { x: -1, y: 0 };
    return { x: 1, y: 0 };
  }

  function roundedOrthoPath(pts, radius = 10) {
    if (pts.length < 2) return '';
    // Deduplicate collinear/zero-length consecutive points
    const clean = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const prev = clean[clean.length - 1];
      if (Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y) > 1) clean.push(pts[i]);
    }
    if (clean.length < 2) return '';
    let d = `M ${clean[0].x} ${clean[0].y}`;
    for (let i = 1; i < clean.length - 1; i++) {
      const p0 = clean[i - 1], p1 = clean[i], p2 = clean[i + 1];
      const v1x = p1.x - p0.x, v1y = p1.y - p0.y;
      const v2x = p2.x - p1.x, v2y = p2.y - p1.y;
      const len1 = Math.hypot(v1x, v1y);
      const len2 = Math.hypot(v2x, v2y);
      const r = Math.min(radius, len1 / 2, len2 / 2);
      if (r < 1) {
        d += ` L ${p1.x} ${p1.y}`;
        continue;
      }
      const ax = p1.x - (v1x / len1) * r;
      const ay = p1.y - (v1y / len1) * r;
      const bx = p1.x + (v2x / len2) * r;
      const by = p1.y + (v2y / len2) * r;
      d += ` L ${ax} ${ay} Q ${p1.x} ${p1.y} ${bx} ${by}`;
    }
    const last = clean[clean.length - 1];
    d += ` L ${last.x} ${last.y}`;
    return d;
  }

  function routeEdge(fromNode, toNode, edge, dir) {
    if (fromNode.id === toNode.id) {
      const b = nodeBounds(fromNode);
      const p1 = { x: b.right, y: b.cy };
      const p2 = { x: b.right + 34, y: b.cy };
      const p3 = { x: b.right + 34, y: b.top - 28 };
      const p4 = { x: b.cx, y: b.top - 28 };
      const p5 = { x: b.cx, y: b.top - 2 };
      return {
        d: roundedOrthoPath([p1, p2, p3, p4, p5], 10),
        labelPos: { x: b.right + 34, y: b.top - 8 }
      };
    }

    const { fromSide, toSide } = choosePorts(fromNode, toNode, dir);
    const pStart = portPoint(fromNode, fromSide);
    const pEnd = portPoint(toNode, toSide);
    const vStart = sideVec(fromSide);
    const vEnd = sideVec(toSide);

    if (edge.curve === 'straight') {
      return {
        d: `M ${pStart.x} ${pStart.y} L ${pEnd.x} ${pEnd.y}`,
        labelPos: { x: (pStart.x + pEnd.x) / 2, y: (pStart.y + pEnd.y) / 2 }
      };
    }

    if (edge.curve === 'smooth') {
      const dist = Math.max(44, Math.min(130, Math.hypot(pEnd.x - pStart.x, pEnd.y - pStart.y) * 0.45));
      const c1 = { x: pStart.x + vStart.x * dist, y: pStart.y + vStart.y * dist };
      const c2 = { x: pEnd.x + vEnd.x * dist, y: pEnd.y + vEnd.y * dist };
      const t = 0.5;
      const mt = 1 - t;
      const lx = mt ** 3 * pStart.x + 3 * mt ** 2 * t * c1.x + 3 * mt * t ** 2 * c2.x + t ** 3 * pEnd.x;
      const ly = mt ** 3 * pStart.y + 3 * mt ** 2 * t * c1.y + 3 * mt * t ** 2 * c2.y + t ** 3 * pEnd.y;
      return {
        d: `M ${pStart.x} ${pStart.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${pEnd.x} ${pEnd.y}`,
        labelPos: { x: lx, y: ly }
      };
    }

    // Orthogonal elbow routing
    const stub = 24;
    const pts = [pStart];
    const oppositeVert = (fromSide === 'S' && toSide === 'N') || (fromSide === 'N' && toSide === 'S');
    const oppositeHorz = (fromSide === 'E' && toSide === 'W') || (fromSide === 'W' && toSide === 'E');

    if (oppositeVert) {
      const forward = fromSide === 'S' ? pEnd.y > pStart.y + 12 : pEnd.y < pStart.y - 12;
      if (Math.abs(pStart.x - pEnd.x) < 3 && forward) {
        pts.push(pEnd);
        return {
          d: roundedOrthoPath(pts),
          labelPos: { x: (pStart.x + pEnd.x) / 2, y: (pStart.y + pEnd.y) / 2 }
        };
      }
      if (forward) {
        const midY = (pStart.y + pEnd.y) / 2;
        pts.push({ x: pStart.x, y: midY }, { x: pEnd.x, y: midY }, pEnd);
        return {
          d: roundedOrthoPath(pts),
          labelPos: { x: (pStart.x + pEnd.x) / 2, y: midY }
        };
      }
      // Back-edge detour around wider bounding box
      const b1 = nodeBounds(fromNode), b2 = nodeBounds(toNode);
      const sideX = Math.max(b1.right, b2.right) + 40;
      const y1 = pStart.y + vStart.y * stub;
      const y2 = pEnd.y + vEnd.y * stub;
      pts.push({ x: pStart.x, y: y1 }, { x: sideX, y: y1 }, { x: sideX, y: y2 }, { x: pEnd.x, y: y2 }, pEnd);
      return {
        d: roundedOrthoPath(pts),
        labelPos: { x: sideX, y: (y1 + y2) / 2 }
      };
    }

    if (oppositeHorz) {
      const forward = fromSide === 'E' ? pEnd.x > pStart.x + 12 : pEnd.x < pStart.x - 12;
      if (Math.abs(pStart.y - pEnd.y) < 3 && forward) {
        pts.push(pEnd);
        return {
          d: roundedOrthoPath(pts),
          labelPos: { x: (pStart.x + pEnd.x) / 2, y: (pStart.y + pEnd.y) / 2 }
        };
      }
      if (forward) {
        const midX = (pStart.x + pEnd.x) / 2;
        pts.push({ x: midX, y: pStart.y }, { x: midX, y: pEnd.y }, pEnd);
        return {
          d: roundedOrthoPath(pts),
          labelPos: { x: midX, y: (pStart.y + pEnd.y) / 2 }
        };
      }
      const b1 = nodeBounds(fromNode), b2 = nodeBounds(toNode);
      const sideY = Math.max(b1.bottom, b2.bottom) + 38;
      const x1 = pStart.x + vStart.x * stub;
      const x2 = pEnd.x + vEnd.x * stub;
      pts.push({ x: x1, y: pStart.y }, { x: x1, y: sideY }, { x: x2, y: sideY }, { x: x2, y: pEnd.y }, pEnd);
      return {
        d: roundedOrthoPath(pts),
        labelPos: { x: (x1 + x2) / 2, y: sideY }
      };
    }

    // Perpendicular turn (e.g. East -> North or South -> East)
    const isFromHorz = fromSide === 'E' || fromSide === 'W';
    const corner = isFromHorz ? { x: pEnd.x, y: pStart.y } : { x: pStart.x, y: pEnd.y };
    pts.push(corner, pEnd);
    return {
      d: roundedOrthoPath(pts),
      labelPos: { x: (pStart.x + corner.x) / 2 * 0.55 + (corner.x + pEnd.x) / 2 * 0.45,
                  y: (pStart.y + corner.y) / 2 * 0.55 + (corner.y + pEnd.y) / 2 * 0.45 }
    };
  }

  // --- SVG Rendering ---
  function createNodeShapeElement(node, b, fill) {
    const { left, top, w, h, cx, cy } = b;
    switch (node.shape) {
      case 'round':
        return svgEl('rect', { class: 'node-shape', x: left, y: top, width: w, height: h, rx: h / 2, ry: h / 2, fill });
      case 'diamond': {
        const pts = `${cx},${top} ${left + w},${cy} ${cx},${top + h} ${left},${cy}`;
        return svgEl('polygon', { class: 'node-shape', points: pts, fill, 'stroke-linejoin': 'round' });
      }
      case 'parallelogram': {
        const skew = 16;
        const pts = `${left + skew},${top} ${left + w},${top} ${left + w - skew},${top + h} ${left},${top + h}`;
        return svgEl('polygon', { class: 'node-shape', points: pts, fill, 'stroke-linejoin': 'round' });
      }
      case 'cylinder': {
        const ry = 9;
        const g = svgEl('g');
        const body = `M ${left} ${top + ry} L ${left} ${top + h - ry} A ${w / 2} ${ry} 0 0 0 ${left + w} ${top + h - ry} L ${left + w} ${top + ry} Z`;
        g.append(
          svgEl('path', { class: 'node-shape', d: body, fill }),
          svgEl('ellipse', { class: 'node-shape', cx, cy: top + ry, rx: w / 2, ry, fill }),
          svgEl('path', { d: `M ${left} ${top + ry} A ${w / 2} ${ry} 0 0 0 ${left + w} ${top + ry}`, fill: 'none', stroke: '#2c382f', 'stroke-width': 1.4 })
        );
        return g;
      }
      case 'subroutine': {
        const g = svgEl('g');
        g.append(
          svgEl('rect', { class: 'node-shape', x: left, y: top, width: w, height: h, rx: 4, fill }),
          svgEl('line', { x1: left + 12, y1: top, x2: left + 12, y2: top + h, stroke: '#2c382f', 'stroke-width': 1.4 }),
          svgEl('line', { x1: left + w - 12, y1: top, x2: left + w - 12, y2: top + h, stroke: '#2c382f', 'stroke-width': 1.4 })
        );
        return g;
      }
      case 'circle':
        return svgEl('circle', { class: 'node-shape', cx, cy, r: w / 2, fill });
      default:
        return svgEl('rect', { class: 'node-shape', x: left, y: top, width: w, height: h, rx: 8, fill });
    }
  }

  function appendMultilineText(group, text, cx, cy, cls = 'node-label') {
    const lines = String(text || '').split('\n');
    const lineH = 18;
    const startY = cy - ((lines.length - 1) * lineH) / 2;
    const t = svgEl('text', { class: cls, x: cx, y: startY });
    lines.forEach((line, i) => {
      const span = svgEl('tspan', { x: cx, y: startY + i * lineH });
      span.textContent = line || ' ';
      t.append(span);
    });
    group.append(t);
  }

  function applyViewport() {
    el('viewport').setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.scale})`);
    el('fitViewBtn').textContent = Math.round(view.scale * 100) + '%';
    const stage = el('canvasStage');
    const step = Math.max(12, 24 * view.scale);
    stage.style.backgroundSize = `${step}px ${step}px`;
    stage.style.backgroundPosition = `${view.x % step}px ${view.y % step}px`;
  }

  function updateStats() {
    const d = currentDiagram();
    const u = ui();
    el('statsPill').textContent = `${d.nodes.length} ${u.statsNodes} · ${d.edges.length} ${u.statsEdges}`;
    el('currentDiagramName').textContent = d.name;
    el('dirToggleBtn').textContent = d.direction;
    el('snapToggleBtn').classList.toggle('active', snapToGrid);
    el('snapToggleBtn').setAttribute('aria-pressed', String(snapToGrid));
  }

  function renderInspector() {
    const bar = el('inspectorBar');
    const nodeBox = el('nodeInspector');
    const edgeBox = el('edgeInspector');
    const banner = el('connectBanner');
    const stage = el('canvasStage');

    banner.hidden = !connectSourceId;
    stage.classList.toggle('connecting', Boolean(connectSourceId));

    if (!selected) {
      bar.hidden = true;
      nodeBox.hidden = true;
      edgeBox.hidden = true;
      return;
    }
    const d = currentDiagram();
    if (selected.kind === 'node') {
      const node = d.nodes.find(n => n.id === selected.id);
      if (!node) { selected = null; bar.hidden = true; return; }
      bar.hidden = false;
      nodeBox.hidden = false;
      edgeBox.hidden = true;
      if (document.activeElement !== el('nodeLabelInput')) el('nodeLabelInput').value = node.label;
      el('nodeShapeSelect').value = node.shape;
      for (const sw of el('nodeColorSwatches').querySelectorAll('.swatch')) {
        sw.classList.toggle('active', sw.dataset.color === (node.color || 'paper'));
      }
      el('connectNodeBtn').textContent = connectSourceId === node.id ? ui().connectCancel : ui().connectBtn;
    } else {
      const edge = d.edges.find(e => e.id === selected.id);
      if (!edge) { selected = null; bar.hidden = true; return; }
      bar.hidden = false;
      nodeBox.hidden = true;
      edgeBox.hidden = false;
      if (document.activeElement !== el('edgeLabelInput')) el('edgeLabelInput').value = edge.label;
      el('edgeStyleSelect').value = edge.style;
      el('edgeCurveSelect').value = edge.curve || 'elbow';
    }
  }

  function renderCanvas() {
    const d = currentDiagram();
    const byId = new Map(d.nodes.map(n => [n.id, n]));
    const edgesLayer = el('edgesLayer');
    const nodesLayer = el('nodesLayer');
    const portsLayer = el('portsLayer');
    edgesLayer.replaceChildren();
    nodesLayer.replaceChildren();
    portsLayer.replaceChildren();

    // Render edges
    for (const edge of d.edges) {
      const from = byId.get(edge.from);
      const to = byId.get(edge.to);
      if (!from || !to) continue;
      const isSel = selected?.kind === 'edge' && selected.id === edge.id;
      const { d: pathD, labelPos } = routeEdge(from, to, edge, d.direction);
      const g = svgEl('g', { class: 'fc-edge' + (isSel ? ' selected' : ''), 'data-edge-id': edge.id });
      const hit = svgEl('path', { class: 'fc-edge-hit', d: pathD });
      const p = svgEl('path', {
        class: 'fc-edge-path ' + (edge.style || 'solid'),
        d: pathD,
        'marker-end': isSel ? 'url(#arrowActive)' : 'url(#arrowSolid)'
      });
      g.append(hit, p);
      if (edge.label) {
        let units = 0;
        for (const ch of edge.label) units += ch.charCodeAt(0) > 0x2e7f ? 1.65 : 1;
        const tw = Math.max(32, Math.round(units * 7.8 + 16));
        const bg = svgEl('rect', {
          class: 'fc-edge-label-bg',
          x: labelPos.x - tw / 2, y: labelPos.y - 11,
          width: tw, height: 22, rx: 11
        });
        const txt = svgEl('text', { class: 'fc-edge-label', x: labelPos.x, y: labelPos.y });
        txt.textContent = edge.label;
        g.append(bg, txt);
      }
      edgesLayer.append(g);
    }

    // Render nodes
    for (const node of d.nodes) {
      const b = nodeBounds(node);
      const isSel = selected?.kind === 'node' && selected.id === node.id;
      const isConnectTarget = Boolean(connectSourceId && connectSourceId !== node.id);
      const fill = COLOR_FILLS[node.color] || COLOR_FILLS.paper;
      const cls = 'fc-node' + (isSel ? ' selected' : '') + (isConnectTarget ? ' connect-target' : '');
      const g = svgEl('g', { class: cls, 'data-node-id': node.id });
      g.append(createNodeShapeElement(node, b, fill));
      appendMultilineText(g, node.label, b.cx, b.cy);
      if (isSel) {
        g.append(svgEl('rect', {
          class: 'node-ring',
          x: b.left - 5, y: b.top - 5, width: b.w + 10, height: b.h + 10, rx: 10
        }));
      }
      nodesLayer.append(g);
    }

    // Render connector anchor ports on selected node
    if (selected?.kind === 'node') {
      const node = byId.get(selected.id);
      if (node) {
        for (const side of ['N', 'E', 'S', 'W']) {
          const pt = portPoint(node, side);
          portsLayer.append(svgEl('circle', {
            class: 'fc-port',
            cx: pt.x, cy: pt.y, r: 5.5,
            'data-port-node': node.id,
            'data-port-side': side
          }));
        }
      }
    }

    applyViewport();
  }

  function syncMermaidFromCanvas() {
    if (mermaidHasFocusError || mermaidParseTimer) return;
    const code = FlowMermaid.toMermaid(currentDiagram());
    if (el('mermaidInput').value !== code) {
      el('mermaidInput').value = code;
    }
    el('mermaidInput').classList.remove('has-error');
    const st = el('mermaidStatus');
    st.textContent = ui().mermaidSynced;
    st.className = 'sync-status ok';
  }

  function renderAll({ syncMermaid = false } = {}) {
    renderCanvas();
    renderInspector();
    updateStats();
    updateUndoButtons();
    if (syncMermaid) syncMermaidFromCanvas();
  }

  function fitView() {
    const d = currentDiagram();
    const rect = el('canvasSvg').getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    if (!d.nodes.length) {
      view = { x: rect.width / 2, y: rect.height / 2, scale: 1 };
      applyViewport();
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of d.nodes) {
      const b = nodeBounds(n);
      minX = Math.min(minX, b.left);
      minY = Math.min(minY, b.top);
      maxX = Math.max(maxX, b.right);
      maxY = Math.max(maxY, b.bottom);
    }
    const padX = 56;
    const padY = window.innerWidth <= 768 ? 96 : 84;
    const bw = Math.max(120, maxX - minX);
    const bh = Math.max(100, maxY - minY);
    const sx = (rect.width - padX * 2) / bw;
    const sy = (rect.height - padY * 2) / bh;
    const scale = Math.max(0.32, Math.min(1.15, Math.min(sx, sy)));
    view.scale = scale;
    view.x = (rect.width - bw * scale) / 2 - minX * scale;
    view.y = (rect.height - bh * scale) / 2 - minY * scale - (window.innerWidth <= 768 ? 14 : 0);
    applyViewport();
  }

  function screenToWorld(clientX, clientY) {
    const rect = el('canvasSvg').getBoundingClientRect();
    return {
      x: (clientX - rect.left - view.x) / view.scale,
      y: (clientY - rect.top - view.y) / view.scale
    };
  }

  // --- Mutations ---
  function addNode(shape = 'rect', at = null, labelOverride = null) {
    const d = currentDiagram();
    pushUndo();
    const u = ui();
    const defaults = {
      round: u.shapeRound, rect: u.shapeRect, diamond: u.shapeDiamond,
      parallelogram: u.shapeParallelogram, cylinder: u.shapeCylinder,
      subroutine: u.shapeSubroutine, circle: 'A'
    };
    const defaultColors = { round: 'sage', diamond: 'amber', parallelogram: 'clay', cylinder: 'slate' };
    const rect = el('canvasSvg').getBoundingClientRect();
    const center = at || screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
    const offset = (d.nodes.length % 4) * 16;
    const node = {
      id: uniqueNodeId(d, shape === 'diamond' ? 'd' : 'n'),
      label: labelOverride || defaults[shape] || 'Step',
      shape,
      color: defaultColors[shape] || 'paper',
      x: snap(center.x + (at ? 0 : offset)),
      y: snap(center.y + (at ? 0 : offset))
    };
    d.nodes.push(node);
    selected = { kind: 'node', id: node.id };
    saveStore();
    renderAll({ syncMermaid: true });
    // On mobile, close shapes sheet after adding a node
    el('workspace').classList.remove('mob-shapes');
    el('mobShapesBtn').classList.remove('active');
    return node;
  }

  function connectNodes(fromId, toId) {
    if (!fromId || !toId) return;
    const d = currentDiagram();
    const exists = d.edges.some(e => e.from === fromId && e.to === toId);
    if (exists) {
      connectSourceId = null;
      renderAll();
      return;
    }
    pushUndo();
    const edge = {
      id: 'e_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 1e4),
      from: fromId,
      to: toId,
      label: '',
      style: 'solid',
      curve: 'elbow'
    };
    d.edges.push(edge);
    connectSourceId = null;
    selected = { kind: 'edge', id: edge.id };
    saveStore();
    renderAll({ syncMermaid: true });
  }

  function deleteSelected() {
    if (!selected) return;
    const d = currentDiagram();
    pushUndo();
    if (selected.kind === 'node') {
      const id = selected.id;
      d.nodes = d.nodes.filter(n => n.id !== id);
      d.edges = d.edges.filter(e => e.from !== id && e.to !== id);
    } else {
      d.edges = d.edges.filter(e => e.id !== selected.id);
    }
    selected = null;
    connectSourceId = null;
    saveStore();
    renderAll({ syncMermaid: true });
  }

  function duplicateSelectedNode() {
    if (selected?.kind !== 'node') return;
    const d = currentDiagram();
    const orig = d.nodes.find(n => n.id === selected.id);
    if (!orig) return;
    pushUndo();
    const copy = { ...orig, id: uniqueNodeId(d, 'n'), x: snap(orig.x + 48), y: snap(orig.y + 48) };
    d.nodes.push(copy);
    selected = { kind: 'node', id: copy.id };
    saveStore();
    renderAll({ syncMermaid: true });
  }

  function addConnectedNext() {
    if (selected?.kind !== 'node') return;
    const d = currentDiagram();
    const orig = d.nodes.find(n => n.id === selected.id);
    if (!orig) return;
    const horiz = d.direction === 'LR' || d.direction === 'RL';
    const nextPos = {
      x: orig.x + (horiz ? 230 : 0),
      y: orig.y + (horiz ? 0 : 128)
    };
    const nextNode = addNode('rect', nextPos, activeLangCode() === 'zh-TW' ? '下一步' : 'Next step');
    d.edges.push({
      id: 'e_' + Date.now().toString(36),
      from: orig.id,
      to: nextNode.id,
      label: '',
      style: 'solid',
      curve: 'elbow'
    });
    selected = { kind: 'node', id: nextNode.id };
    saveStore();
    renderAll({ syncMermaid: true });
  }

  function runAutoLayout() {
    if (mermaidHasFocusError || mermaidParseTimer) return;
    const d = currentDiagram();
    pushUndo();
    const laid = FlowMermaid.autoLayout(d);
    d.nodes = laid.nodes;
    saveStore();
    renderAll({ syncMermaid: true });
    fitView();
  }

  function toggleDirection() {
    if (mermaidHasFocusError || mermaidParseTimer) return;
    const d = currentDiagram();
    pushUndo();
    d.direction = d.direction === 'TD' ? 'LR' : 'TD';
    const laid = FlowMermaid.autoLayout(d);
    d.nodes = laid.nodes;
    saveStore();
    renderAll({ syncMermaid: true });
    fitView();
  }

  // --- Inline Text Editor ---
  function openInlineEditor(kind, id) {
    const d = currentDiagram();
    const ed = el('inlineEditor');
    const stageRect = el('canvasStage').getBoundingClientRect();
    let val = '', cx = 0, cy = 0, w = 160, h = 52;
    if (kind === 'node') {
      const n = d.nodes.find(x => x.id === id);
      if (!n) return;
      const b = nodeBounds(n);
      val = n.label;
      cx = view.x + b.cx * view.scale;
      cy = view.y + b.cy * view.scale;
      w = Math.max(150, b.w * view.scale);
      h = Math.max(54, b.h * view.scale);
    } else {
      const e = d.edges.find(x => x.id === id);
      if (!e) return;
      const fn = d.nodes.find(x => x.id === e.from);
      const tn = d.nodes.find(x => x.id === e.to);
      if (!fn || !tn) return;
      const { labelPos } = routeEdge(fn, tn, e, d.direction);
      val = e.label;
      cx = view.x + labelPos.x * view.scale;
      cy = view.y + labelPos.y * view.scale;
      w = 140;
      h = 44;
    }
    editingTarget = { kind, id };
    ed.value = val;
    ed.style.width = w + 'px';
    ed.style.minHeight = h + 'px';
    ed.style.left = Math.max(8, Math.min(stageRect.width - w - 8, cx - w / 2)) + 'px';
    ed.style.top = Math.max(8, Math.min(stageRect.height - h - 8, cy - h / 2)) + 'px';
    ed.hidden = false;
    ed.focus();
    ed.select();
  }

  function commitInlineEditor(save = true) {
    if (!editingTarget) return;
    const target = editingTarget;
    editingTarget = null;
    const ed = el('inlineEditor');
    const nextText = ed.value.trim();
    ed.hidden = true;
    if (!save) return;
    const d = currentDiagram();
    if (target.kind === 'node') {
      const n = d.nodes.find(x => x.id === target.id);
      if (n && n.label !== nextText) {
        pushUndo();
        n.label = nextText || n.id;
        saveStore();
        renderAll({ syncMermaid: true });
      }
    } else {
      const e = d.edges.find(x => x.id === target.id);
      if (e && e.label !== nextText) {
        pushUndo();
        e.label = nextText;
        saveStore();
        renderAll({ syncMermaid: true });
      }
    }
  }

  el('inlineEditor').addEventListener('keydown', ev => {
    if (ev.key === 'Escape') { ev.preventDefault(); commitInlineEditor(false); }
    else if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); commitInlineEditor(true); }
  });
  el('inlineEditor').addEventListener('blur', () => commitInlineEditor(true));

  // --- Pointer Interactions (Drag node, Pan, Port drag-connect) ---
  const canvasSvg = el('canvasSvg');
  canvasSvg.addEventListener('pointerdown', ev => {
    if (editingTarget) commitInlineEditor(true);
    const port = ev.target.closest?.('.fc-port');
    const nodeEl = ev.target.closest?.('.fc-node');
    const edgeEl = ev.target.closest?.('.fc-edge');

    if (port && ev.button === 0) {
      ev.stopPropagation();
      const fromId = port.getAttribute('data-port-node');
      const side = port.getAttribute('data-port-side');
      const fromNode = currentDiagram().nodes.find(n => n.id === fromId);
      if (!fromNode) return;
      const startPt = portPoint(fromNode, side);
      dragState = { mode: 'port', fromId, startPt, cur: screenToWorld(ev.clientX, ev.clientY) };
      canvasSvg.setPointerCapture(ev.pointerId);
      return;
    }

    if (nodeEl && !spaceHeld && ev.button === 0) {
      const nodeId = nodeEl.getAttribute('data-node-id');
      if (connectSourceId) {
        connectNodes(connectSourceId, nodeId);
        return;
      }
      const d = currentDiagram();
      const node = d.nodes.find(n => n.id === nodeId);
      if (!node) return;
      selected = { kind: 'node', id: nodeId };
      const world = screenToWorld(ev.clientX, ev.clientY);
      dragState = {
        mode: 'node', nodeId,
        dx: node.x - world.x, dy: node.y - world.y,
        origX: node.x, origY: node.y,
        beforeSnapshot: deepClone(d),
        moved: false
      };
      canvasSvg.setPointerCapture(ev.pointerId);
      renderAll();
      return;
    }

    if (edgeEl && !spaceHeld && ev.button === 0) {
      selected = { kind: 'edge', id: edgeEl.getAttribute('data-edge-id') };
      connectSourceId = null;
      renderAll();
      return;
    }

    // Pan canvas on background drag
    if (ev.button === 0 || ev.button === 1) {
      if (!connectSourceId) selected = null;
      dragState = {
        mode: 'pan',
        startX: ev.clientX, startY: ev.clientY,
        origX: view.x, origY: view.y
      };
      el('canvasStage').classList.add('panning');
      canvasSvg.setPointerCapture(ev.pointerId);
      renderAll();
    }
  });

  canvasSvg.addEventListener('pointermove', ev => {
    if (!dragState) return;
    if (dragState.mode === 'pan') {
      view.x = dragState.origX + (ev.clientX - dragState.startX);
      view.y = dragState.origY + (ev.clientY - dragState.startY);
      applyViewport();
    } else if (dragState.mode === 'node') {
      const world = screenToWorld(ev.clientX, ev.clientY);
      const node = currentDiagram().nodes.find(n => n.id === dragState.nodeId);
      if (!node) return;
      const nx = snap(world.x + dragState.dx);
      const ny = snap(world.y + dragState.dy);
      if (nx !== node.x || ny !== node.y) {
        node.x = nx;
        node.y = ny;
        dragState.moved = true;
        renderCanvas();
      }
    } else if (dragState.mode === 'port') {
      dragState.cur = screenToWorld(ev.clientX, ev.clientY);
      const draftLayer = el('draftEdgeLayer');
      draftLayer.replaceChildren(svgEl('path', {
        class: 'draft-edge',
        d: `M ${dragState.startPt.x} ${dragState.startPt.y} L ${dragState.cur.x} ${dragState.cur.y}`,
        'marker-end': 'url(#arrowActive)'
      }));
    }
  });

  const endDrag = ev => {
    if (!dragState) return;
    const st = dragState;
    dragState = null;
    el('canvasStage').classList.remove('panning');
    try { canvasSvg.releasePointerCapture(ev.pointerId); } catch {}
    if (st.mode === 'node' && st.moved) {
      undoStack.push(st.beforeSnapshot);
      if (undoStack.length > MAX_UNDO) undoStack.shift();
      redoStack = [];
      saveStore();
      updateUndoButtons();
    } else if (st.mode === 'port') {
      el('draftEdgeLayer').replaceChildren();
      const hitEl = document.elementFromPoint(ev.clientX, ev.clientY);
      const targetNode = hitEl?.closest?.('.fc-node');
      if (targetNode) {
        const toId = targetNode.getAttribute('data-node-id');
        if (toId) connectNodes(st.fromId, toId);
      } else {
        const world = screenToWorld(ev.clientX, ev.clientY);
        if (Math.hypot(world.x - st.startPt.x, world.y - st.startPt.y) > 48) {
          const next = addNode('rect', world, activeLangCode() === 'zh-TW' ? '新步驟' : 'New step');
          connectNodes(st.fromId, next.id);
        }
      }
    }
  };
  canvasSvg.addEventListener('pointerup', endDrag);
  canvasSvg.addEventListener('pointercancel', endDrag);

  canvasSvg.addEventListener('dblclick', ev => {
    const nodeEl = ev.target.closest?.('.fc-node');
    if (nodeEl) {
      openInlineEditor('node', nodeEl.getAttribute('data-node-id'));
      return;
    }
    const edgeEl = ev.target.closest?.('.fc-edge');
    if (edgeEl) {
      openInlineEditor('edge', edgeEl.getAttribute('data-edge-id'));
    }
  });

  // Wheel zoom around cursor
  canvasSvg.addEventListener('wheel', ev => {
    ev.preventDefault();
    const factor = ev.deltaY < 0 ? 1.09 : 0.92;
    const nextScale = Math.max(0.25, Math.min(2.6, view.scale * factor));
    const rect = canvasSvg.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    const my = ev.clientY - rect.top;
    const wx = (mx - view.x) / view.scale;
    const wy = (my - view.y) / view.scale;
    view.scale = nextScale;
    view.x = mx - wx * nextScale;
    view.y = my - wy * nextScale;
    applyViewport();
  }, { passive: false });

  // Palette drag-and-drop & click-to-add
  for (const btn of el('paletteList').querySelectorAll('.shape-btn')) {
    const shape = btn.dataset.shape;
    btn.addEventListener('click', () => addNode(shape));
    btn.addEventListener('dragstart', ev => {
      ev.dataTransfer?.setData('text/plain', 'shape:' + shape);
    });
  }
  el('canvasStage').addEventListener('dragover', ev => ev.preventDefault());
  el('canvasStage').addEventListener('drop', ev => {
    ev.preventDefault();
    const payload = ev.dataTransfer?.getData('text/plain') || '';
    if (payload.startsWith('shape:')) {
      addNode(payload.slice(6), screenToWorld(ev.clientX, ev.clientY));
    }
  });

  // --- Inspector Controls ---
  el('nodeLabelInput').addEventListener('input', ev => {
    if (selected?.kind !== 'node') return;
    const node = currentDiagram().nodes.find(n => n.id === selected.id);
    if (!node) return;
    node.label = ev.target.value;
    saveStore();
    renderCanvas();
    syncMermaidFromCanvas();
  });
  el('nodeShapeSelect').addEventListener('change', ev => {
    if (selected?.kind !== 'node') return;
    const node = currentDiagram().nodes.find(n => n.id === selected.id);
    if (!node) return;
    pushUndo();
    node.shape = ev.target.value;
    saveStore();
    renderAll({ syncMermaid: true });
  });
  for (const sw of el('nodeColorSwatches').querySelectorAll('.swatch')) {
    sw.addEventListener('click', () => {
      if (selected?.kind !== 'node') return;
      const node = currentDiagram().nodes.find(n => n.id === selected.id);
      if (!node) return;
      pushUndo();
      node.color = sw.dataset.color;
      saveStore();
      renderAll();
    });
  }
  el('connectNodeBtn').addEventListener('click', () => {
    if (selected?.kind !== 'node') return;
    connectSourceId = connectSourceId === selected.id ? null : selected.id;
    renderAll();
  });
  el('cancelConnectBtn').addEventListener('click', () => { connectSourceId = null; renderAll(); });
  el('addNextNodeBtn').addEventListener('click', addConnectedNext);
  el('dupNodeBtn').addEventListener('click', duplicateSelectedNode);
  el('delNodeBtn').addEventListener('click', deleteSelected);

  el('edgeLabelInput').addEventListener('input', ev => {
    if (selected?.kind !== 'edge') return;
    const edge = currentDiagram().edges.find(e => e.id === selected.id);
    if (!edge) return;
    edge.label = ev.target.value;
    saveStore();
    renderCanvas();
    syncMermaidFromCanvas();
  });
  el('edgeStyleSelect').addEventListener('change', ev => {
    if (selected?.kind !== 'edge') return;
    const edge = currentDiagram().edges.find(e => e.id === selected.id);
    if (!edge) return;
    pushUndo();
    edge.style = ev.target.value;
    saveStore();
    renderAll({ syncMermaid: true });
  });
  el('edgeCurveSelect').addEventListener('change', ev => {
    if (selected?.kind !== 'edge') return;
    const edge = currentDiagram().edges.find(e => e.id === selected.id);
    if (!edge) return;
    pushUndo();
    edge.curve = ev.target.value;
    saveStore();
    renderAll();
  });
  el('reverseEdgeBtn').addEventListener('click', () => {
    if (selected?.kind !== 'edge') return;
    const edge = currentDiagram().edges.find(e => e.id === selected.id);
    if (!edge) return;
    pushUndo();
    [edge.from, edge.to] = [edge.to, edge.from];
    saveStore();
    renderAll({ syncMermaid: true });
  });
  el('delEdgeBtn').addEventListener('click', deleteSelected);

  // --- HUD & Topbar Controls ---
  el('undoBtn').addEventListener('click', doUndo);
  el('mobUndoBtn').addEventListener('click', doUndo);
  el('redoBtn').addEventListener('click', doRedo);
  el('dirToggleBtn').addEventListener('click', toggleDirection);
  el('autoLayoutBtn').addEventListener('click', runAutoLayout);
  el('snapToggleBtn').addEventListener('click', () => {
    snapToGrid = !snapToGrid;
    updateStats();
  });

  function zoomBy(factor) {
    const rect = canvasSvg.getBoundingClientRect();
    const mx = rect.width / 2, my = rect.height / 2;
    const wx = (mx - view.x) / view.scale;
    const wy = (my - view.y) / view.scale;
    view.scale = Math.max(0.25, Math.min(2.6, view.scale * factor));
    view.x = mx - wx * view.scale;
    view.y = my - wy * view.scale;
    applyViewport();
  }
  el('zoomInBtn').addEventListener('click', () => zoomBy(1.18));
  el('zoomOutBtn').addEventListener('click', () => zoomBy(0.84));
  el('fitViewBtn').addEventListener('click', fitView);

  function setMermaidOpen(open) {
    mermaidOpen = open;
    const ws = el('workspace');
    if (window.innerWidth <= 1024) {
      ws.classList.toggle('mob-mermaid', open);
      el('mobMermaidBtn').classList.toggle('active', open);
      if (open) {
        ws.classList.remove('mob-shapes');
        el('mobShapesBtn').classList.remove('active');
      }
    } else {
      ws.classList.toggle('mermaid-closed', !open);
      el('mermaidToggleBtn').classList.toggle('active', open);
      el('mermaidToggleBtn').setAttribute('aria-pressed', String(open));
    }
    requestAnimationFrame(() => fitView());
  }
  el('mermaidToggleBtn').addEventListener('click', () => setMermaidOpen(!mermaidOpen));
  el('closeMermaidBtn').addEventListener('click', () => setMermaidOpen(false));
  el('mobMermaidBtn').addEventListener('click', () => {
    const open = !el('workspace').classList.contains('mob-mermaid');
    setMermaidOpen(open);
  });
  el('mobShapesBtn').addEventListener('click', () => {
    const ws = el('workspace');
    const open = !ws.classList.contains('mob-shapes');
    ws.classList.toggle('mob-shapes', open);
    el('mobShapesBtn').classList.toggle('active', open);
    if (open) {
      ws.classList.remove('mob-mermaid');
      el('mobMermaidBtn').classList.remove('active');
    }
  });

  // --- Bidirectional Mermaid Input ---
  el('mermaidInput').addEventListener('input', () => {
    clearTimeout(mermaidParseTimer);
    el('mermaidFormatBtn').disabled = true;
    el('autoLayoutBtn').disabled = true;
    mermaidParseTimer = setTimeout(() => {
      mermaidParseTimer = 0;
      const code = el('mermaidInput').value;
      const d = currentDiagram();
      const res = FlowMermaid.parseMermaid(code, d);
      const st = el('mermaidStatus');
      if (!res.ok) {
        mermaidHasFocusError = true;
        el('mermaidInput').classList.add('has-error');
        const first = res.errors[0];
        st.textContent = activeLangCode() === 'zh-TW'
          ? `${ui().mermaidError} ${first.line} 行`
          : `${ui().mermaidError} ${first.line}`;
        st.textContent += localText(' · 保留上次成功的圖，草稿可另存 .mmd', ' · Last valid canvas. Save draft as .mmd');
        st.className = 'sync-status err';
        return;
      }
      mermaidHasFocusError = false;
      el('mermaidFormatBtn').disabled = false;
      el('autoLayoutBtn').disabled = false;
      el('mermaidInput').classList.remove('has-error');
      st.textContent = ui().mermaidSynced;
      st.className = 'sync-status ok';
      const changed = res.direction !== d.direction ||
        JSON.stringify(res.nodes.map(n => [n.id, n.label, n.shape])) !== JSON.stringify(d.nodes.map(n => [n.id, n.label, n.shape])) ||
        JSON.stringify(res.edges.map(e => [e.from, e.to, e.label, e.style])) !== JSON.stringify(d.edges.map(e => [e.from, e.to, e.label, e.style]));
      if (changed) {
        pushUndo();
        d.direction = res.direction;
        d.nodes = res.nodes;
        d.edges = res.edges;
        if (selected?.kind === 'node' && !d.nodes.some(n => n.id === selected.id)) selected = null;
        if (selected?.kind === 'edge' && !d.edges.some(e => e.id === selected.id)) selected = null;
        saveStore();
        renderAll({ syncMermaid: false });
      }
    }, 140);
  });

  el('mermaidFormatBtn').addEventListener('click', runAutoLayout);

  async function copyText(text) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showToast(ui().copied);
        return true;
      }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      showToast(ok ? ui().copied : ui().copyFailed);
      return ok;
    } catch {
      showToast(ui().copyFailed);
      return false;
    }
  }

  function downloadFile(filename, content, mime) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.setAttribute('href', url);
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function safeFilename(name) {
    return (String(name || 'flow-chart').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim().slice(0, 60) || 'flow-chart');
  }

  function mermaidText() {
    return mermaidHasFocusError || mermaidParseTimer
      ? el('mermaidInput').value
      : FlowMermaid.toMermaid(currentDiagram()) + '\n';
  }
  function draftBlocksSwitch() {
    if (!mermaidHasFocusError && !mermaidParseTimer) return false;
    showToast(localText('請先修正 Mermaid 草稿，可用 .mmd 另存原文。', 'Correct the Mermaid draft first. Save the text as .mmd.'), 4500);
    return true;
  }

  el('mermaidCopyBtn').addEventListener('click', () => copyText(mermaidText()));
  el('mermaidDownloadBtn').addEventListener('click', () => {
    downloadFile(safeFilename(currentDiagram().name) + '.mmd', mermaidText(), 'text/plain;charset=utf-8');
    showToast(ui().exportedMmd);
  });

  // --- Standalone SVG / PNG / JSON Export ---
  function buildStandaloneSvg(transparent = false) {
    const d = currentDiagram();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of d.nodes) {
      const b = nodeBounds(n);
      minX = Math.min(minX, b.left);
      minY = Math.min(minY, b.top);
      maxX = Math.max(maxX, b.right);
      maxY = Math.max(maxY, b.bottom);
    }
    if (!Number.isFinite(minX)) { minX = 0; minY = 0; maxX = 320; maxY = 180; }
    const pad = 40;
    const vx = Math.floor(minX - pad);
    const vy = Math.floor(minY - pad);
    const vw = Math.ceil(maxX - minX + pad * 2);
    const vh = Math.ceil(maxY - minY + pad * 2);

    const root = svgEl('svg', {
      xmlns: SVG_NS,
      viewBox: `${vx} ${vy} ${vw} ${vh}`,
      width: vw, height: vh
    });
    const style = svgEl('style');
    style.textContent =
      '.node-shape{stroke:#2c382f;stroke-width:1.6}' +
      '.node-label{fill:#2c382f;font:600 13.5px system-ui,-apple-system,"Segoe UI","PingFang TC","Noto Sans TC",sans-serif;text-anchor:middle;dominant-baseline:central}' +
      '.fc-edge-path{fill:none;stroke:#2c382f;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}' +
      '.fc-edge-path.dashed{stroke-dasharray:6 4}.fc-edge-path.thick{stroke-width:3}' +
      '.fc-edge-label-bg{fill:#fffef9;stroke:#d8d6cb;stroke-width:1}' +
      '.fc-edge-label{fill:#2c382f;font:600 11.5px system-ui,-apple-system,"Segoe UI",sans-serif;text-anchor:middle;dominant-baseline:central}';
    const defs = svgEl('defs');
    const marker = svgEl('marker', {
      id: 'fcArrow', viewBox: '0 0 10 10', refX: 8.5, refY: 5,
      markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse'
    });
    marker.append(svgEl('path', { d: 'M 1 1.2 L 9 5 L 1 8.8 z', fill: '#2c382f' }));
    defs.append(marker);
    root.append(style, defs);

    if (!transparent) {
      root.append(svgEl('rect', { x: vx, y: vy, width: vw, height: vh, fill: '#f5f3ec' }));
    }

    const byId = new Map(d.nodes.map(n => [n.id, n]));
    for (const edge of d.edges) {
      const fn = byId.get(edge.from), tn = byId.get(edge.to);
      if (!fn || !tn) continue;
      const { d: pathD, labelPos } = routeEdge(fn, tn, edge, d.direction);
      root.append(svgEl('path', {
        class: 'fc-edge-path ' + (edge.style || 'solid'),
        d: pathD,
        'marker-end': 'url(#fcArrow)'
      }));
      if (edge.label) {
        let units = 0;
        for (const ch of edge.label) units += ch.charCodeAt(0) > 0x2e7f ? 1.65 : 1;
        const tw = Math.max(32, Math.round(units * 7.8 + 16));
        root.append(svgEl('rect', {
          class: 'fc-edge-label-bg',
          x: labelPos.x - tw / 2, y: labelPos.y - 11,
          width: tw, height: 22, rx: 11
        }));
        const txt = svgEl('text', { class: 'fc-edge-label', x: labelPos.x, y: labelPos.y });
        txt.textContent = edge.label;
        root.append(txt);
      }
    }
    for (const node of d.nodes) {
      const b = nodeBounds(node);
      const fill = COLOR_FILLS[node.color] || COLOR_FILLS.paper;
      const g = svgEl('g');
      g.append(createNodeShapeElement(node, b, fill));
      appendMultilineText(g, node.label, b.cx, b.cy);
      root.append(g);
    }

    const markup = '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(root);
    return { markup, width: vw, height: vh };
  }

  function exportPng() {
    const transparent = el('transparentBgCheck').checked;
    const { markup, width, height } = buildStandaloneSvg(transparent);
    const scale = 2;
    const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.min(4096, Math.round(width * scale));
        canvas.height = Math.min(4096, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (!transparent) {
          ctx.fillStyle = '#f5f3ec';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(pngBlob => {
          URL.revokeObjectURL(url);
          if (pngBlob) {
            downloadFile(safeFilename(currentDiagram().name) + '.png', pngBlob, 'image/png');
            showToast(ui().exportedPng);
          }
        }, 'image/png');
      } catch {
        URL.revokeObjectURL(url);
        showToast(ui().copyFailed);
      }
    };
    img.onerror = () => { URL.revokeObjectURL(url); showToast(ui().copyFailed); };
    img.setAttribute('src', url);
  }

  el('exportBtn').addEventListener('click', () => el('exportDialog').showModal());
  el('mobExportBtn').addEventListener('click', () => el('exportDialog').showModal());
  el('exportSvgBtn').addEventListener('click', () => {
    const { markup } = buildStandaloneSvg(el('transparentBgCheck').checked);
    downloadFile(safeFilename(currentDiagram().name) + '.svg', markup, 'image/svg+xml;charset=utf-8');
    showToast(ui().exportedSvg);
  });
  el('copySvgBtn').addEventListener('click', () => {
    const { markup } = buildStandaloneSvg(el('transparentBgCheck').checked);
    copyText(markup);
  });
  el('exportPngBtn').addEventListener('click', exportPng);
  el('exportMmdBtn').addEventListener('click', () => {
    downloadFile(safeFilename(currentDiagram().name) + '.mmd', mermaidText(), 'text/plain;charset=utf-8');
    showToast(ui().exportedMmd);
  });
  el('shareMermaidBtn').addEventListener('click', async () => {
    const text = FlowMermaid.toMermaid(currentDiagram());
    if (navigator.share) {
      try {
        await navigator.share({ title: currentDiagram().name, text });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    await copyText(text);
  });
  el('exportJsonBtn').addEventListener('click', () => {
    const payload = JSON.stringify({
      app: 'flow-chart',
      version: typeof RELEASE === 'string' ? RELEASE : 'v001',
      exportedAt: new Date().toISOString(),
      activeId: store.activeId,
      diagrams: store.diagrams
    }, null, 2);
    downloadFile('flow-chart-backup.json', payload, 'application/json;charset=utf-8');
    showToast(ui().exportedJson);
  });
  el('importJsonBtn').addEventListener('click', () => el('importJsonInput').click());
  el('importJsonInput').addEventListener('change', async ev => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file || draftBlocksSwitch()) return;
    const expected = lastRaw;
    try {
      const parsed = JSON.parse(await file.text());
      const incoming = Array.isArray(parsed?.diagrams) ? parsed.diagrams.map(validateDiagram).filter(Boolean)
        : (validateDiagram(parsed) ? [validateDiagram(parsed)] : []);
      if (!incoming.length) throw Error('empty');
      if (new Set(incoming.map(d => d.id)).size !== incoming.length) throw Error('duplicate');
      if (!navigator.locks?.request) { warnUnsaved(); return; }
      const replaced = await navigator.locks.request(STORE_KEY, async () => {
        await settle();
        if (expected !== lastRaw || expected !== localStorage.getItem(STORE_KEY) ||
            savePending || saveFailed || draftBlocksSwitch()) return false;
        const next = { diagrams: incoming,
          activeId: incoming.some(d => d.id === parsed.activeId) ? parsed.activeId : incoming[0].id };
        writeStore(next, expected, true);
        store = next;
        baseStore = deepClone(store);
        undoStack = [];
        redoStack = [];
        selected = null;
        await settle();
        return true;
      });
      if (!replaced) {
        showToast(localText('圖表已更新，匯入已取消。請先備份並重開核對。', 'Workspace changed. Import cancelled. Back up and reload to review.'), 6000);
        return;
      }
      renderAll({ syncMermaid: true });
      fitView();
      el('exportDialog').close();
      showToast(ui().importedJson);
    } catch {
      showToast(ui().importInvalid);
    }
  });
  el('resetDemoBtn').addEventListener('click', () => {
    const tpl = FlowMermaid.createTemplates(activeLangCode())[0];
    pushUndo();
    const d = currentDiagram();
    d.name = tpl.name;
    d.direction = tpl.direction;
    d.nodes = deepClone(tpl.nodes);
    d.edges = deepClone(tpl.edges);
    selected = null;
    saveStore();
    renderAll({ syncMermaid: true });
    fitView();
    el('exportDialog').close();
    showToast(ui().restoredExample);
  });

  // --- Diagrams Manager Dialog ---
  function renderDiagramsDialog() {
    const cur = currentDiagram();
    el('diagramNameInput').value = cur.name;
    const list = el('diagramsList');
    list.replaceChildren();
    const u = ui();
    for (const d of store.diagrams) {
      const li = document.createElement('li');
      if (d.id === store.activeId) li.classList.add('active');
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'diagram-pick';
      const title = document.createElement('span');
      title.textContent = d.name;
      const meta = document.createElement('small');
      meta.textContent = `${d.nodes.length} ${u.statsNodes} · ${d.edges.length} ${u.statsEdges}`;
      pick.append(title, meta);
      pick.onclick = () => {
        store.activeId = d.id;
        undoStack = [];
        redoStack = [];
        selected = null;
        saveStore();
        renderAll({ syncMermaid: true });
        fitView();
        el('diagramsDialog').close();
      };
      const dup = document.createElement('button');
      dup.type = 'button';
      dup.className = 'chip-btn';
      dup.textContent = u.dupNode;
      dup.onclick = () => {
        const copy = deepClone(d);
        copy.id = 'd_' + Date.now().toString(36) + '_' + store.diagrams.length;
        copy.name = d.name + ' (2)';
        undoStack = [];
        redoStack = [];
        store.diagrams.push(copy);
        store.activeId = copy.id;
        saveStore();
        renderDiagramsDialog();
        renderAll({ syncMermaid: true });
        fitView();
      };
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'chip-btn danger';
      del.textContent = '×';
      del.setAttribute('aria-label', u.deleteDiagram);
      del.onclick = () => {
        if (store.diagrams.length <= 1) { showToast(u.cannotDeleteLast); return; }
        store.diagrams = store.diagrams.filter(x => x.id !== d.id);
        if (store.activeId === d.id) {
          store.activeId = store.diagrams[0].id;
          undoStack = [];
          redoStack = [];
        }
        selected = null;
        saveStore();
        renderDiagramsDialog();
        renderAll({ syncMermaid: true });
        fitView();
      };
      li.append(pick, dup, del);
      list.append(li);
    }

    const tGrid = el('templatesGrid');
    tGrid.replaceChildren();
    for (const tpl of FlowMermaid.createTemplates(activeLangCode())) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'template-card';
      card.textContent = tpl.name;
      card.onclick = () => {
        const copy = deepClone(tpl);
        copy.id = 'd_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 999);
        store.diagrams.push(copy);
        store.activeId = copy.id;
        undoStack = [];
        redoStack = [];
        selected = null;
        saveStore();
        renderAll({ syncMermaid: true });
        fitView();
        el('diagramsDialog').close();
      };
      tGrid.append(card);
    }
  }

  const openDiagrams = () => {
    if (draftBlocksSwitch()) return;
    renderDiagramsDialog();
    el('diagramsDialog').showModal();
  };
  el('diagramsBtn').addEventListener('click', openDiagrams);
  el('mobDiagramsBtn').addEventListener('click', openDiagrams);
  el('diagramNameInput').addEventListener('input', ev => {
    currentDiagram().name = ev.target.value.slice(0, 80) || 'Untitled';
    saveStore();
    updateStats();
  });
  el('newDiagramBtn').addEventListener('click', () => {
    const blank = FlowMermaid.createTemplates(activeLangCode())[2];
    const copy = deepClone(blank);
    copy.id = 'd_' + Date.now().toString(36);
    copy.name = activeLangCode() === 'zh-TW' ? `新圖表 ${store.diagrams.length + 1}` : `Diagram ${store.diagrams.length + 1}`;
    store.diagrams.push(copy);
    store.activeId = copy.id;
    undoStack = [];
    redoStack = [];
    selected = null;
    saveStore();
    renderDiagramsDialog();
    renderAll({ syncMermaid: true });
    fitView();
  });

  // Help dialog
  el('help').addEventListener('click', () => el('helpDialog').showModal());

  // Global Keyboard Shortcuts (Ctrl+S stays reserved for download.js!)
  document.addEventListener('keydown', ev => {
    if (ev.code === 'Space' && !window.isEditingText()) spaceHeld = true;
    if (window.isEditingText()) return;
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) doRedo();
      else doUndo();
    } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'd') {
      if (selected?.kind === 'node') {
        ev.preventDefault();
        duplicateSelectedNode();
      }
    } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
      if (selected && !document.querySelector('dialog[open]')) {
        ev.preventDefault();
        deleteSelected();
      }
    } else if (ev.key === 'Escape') {
      if (connectSourceId) { connectSourceId = null; renderAll(); }
      else if (selected) { selected = null; renderAll(); }
    }
  });
  document.addEventListener('keyup', ev => {
    if (ev.code === 'Space') spaceHeld = false;
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth > 1024) {
      el('workspace').classList.remove('mob-mermaid', 'mob-shapes');
      el('workspace').classList.toggle('mermaid-closed', !mermaidOpen);
    }
    fitView();
  });

  // --- Initial Boot ---
  loadStore();
  baseStore = deepClone(store);
  translate();
  if (window.innerWidth <= 1024) {
    mermaidOpen = false;
  }
  el('workspace').classList.toggle('mermaid-closed', !mermaidOpen);
  el('mermaidToggleBtn').classList.toggle('active', mermaidOpen);
  el('mermaidToggleBtn').setAttribute('aria-pressed', String(mermaidOpen));
  renderAll({ syncMermaid: true });
  requestAnimationFrame(() => fitView());
  if (saveRecovered) showToast(ui().storageRecovered);
})();
