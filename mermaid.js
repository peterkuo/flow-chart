'use strict';

// Bidirectional Mermaid flowchart parser, serializer, templates & layered auto-layout.
const FlowMermaid = (() => {
  const SHAPE_SIZES = {
    rect: { w: 164, h: 64 },
    round: { w: 156, h: 56 },
    diamond: { w: 168, h: 96 },
    parallelogram: { w: 176, h: 64 },
    cylinder: { w: 152, h: 74 },
    subroutine: { w: 172, h: 64 },
    circle: { w: 72, h: 72 }
  };

  const VALID_SHAPES = Object.keys(SHAPE_SIZES);
  const VALID_DIRS = ['TD', 'TB', 'LR', 'RL', 'BT'];
  const VALID_EDGE_STYLES = ['solid', 'dashed', 'thick'];
  const VALID_COLORS = ['paper', 'sage', 'amber', 'slate', 'clay'];

  function sizeForShape(shape, label) {
    const base = SHAPE_SIZES[shape] || SHAPE_SIZES.rect;
    const text = String(label || '');
    const lines = text.split('\n');
    let longest = 0;
    for (const line of lines) {
      let units = 0;
      for (const ch of line) {
        units += ch.charCodeAt(0) > 0x2e7f ? 1.85 : 1;
      }
      if (units > longest) longest = units;
    }
    const lineCount = Math.max(1, lines.length);
    if (shape === 'circle') {
      const side = Math.max(base.w, Math.min(136, Math.round(40 + longest * 9)));
      return { w: side, h: side };
    }
    if (shape === 'diamond') {
      const w = Math.max(base.w, Math.min(280, Math.round(92 + longest * 9.8)));
      const h = Math.max(base.h, Math.min(176, Math.round(58 + lineCount * 24 + Math.max(0, longest - 10) * 1.6)));
      return { w: Math.round(w / 8) * 8, h: Math.round(h / 8) * 8 };
    }
    const extraW = shape === 'parallelogram' ? 28 : shape === 'subroutine' ? 20 : 0;
    const extraH = shape === 'cylinder' ? 14 : 0;
    const w = Math.max(base.w, Math.min(300, Math.round(56 + extraW + longest * 9.2)));
    const h = Math.max(base.h, Math.min(168, Math.round(34 + extraH + lineCount * 22)));
    return { w: Math.round(w / 8) * 8, h: Math.round(h / 8) * 8 };
  }

  function sanitizeId(raw) {
    const clean = String(raw || '').trim().replace(/[^A-Za-z0-9_]/g, '_').replace(/^_+/, '');
    if (!clean) return 'n';
    if (/^[0-9]/.test(clean)) return 'n_' + clean;
    if (/^(end|subgraph|graph|flowchart|style|class|classDef|click|direction)$/i.test(clean)) return clean + '_node';
    return clean;
  }

  function normalizeDir(dir) {
    const u = String(dir || 'TD').toUpperCase();
    if (u === 'TB') return 'TD';
    return VALID_DIRS.includes(u) ? u : 'TD';
  }

  function unquoteLabel(raw) {
    let s = String(raw ?? '').trim();
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
      s = s.slice(1, -1);
      s = s.replace(/\\"/g, '"').replace(/\\\\/g, '\\').replace(/&quot;/g, '"');
    }
    s = s.replace(/<br\s*\/?>/gi, '\n').replace(/\\n/g, '\n');
    return s.trim();
  }

  function escapeMermaidText(raw) {
    let s = String(raw ?? '').replace(/\r\n?/g, '\n').trim();
    if (!s) return '""';
    const needsQuote = /[\[\]{}()<>|"'`#;&%\\\/:]/.test(s) || s.includes('\n') || s.includes('--') || s.includes('==') || s.includes('-.');
    if (needsQuote) {
      const safe = s.replace(/\\/g, '\\\\').replace(/"/g, '#quot;').replace(/\n/g, '<br/>');
      return '"' + safe + '"';
    }
    return s;
  }

  function formatNodeMermaid(node) {
    const id = sanitizeId(node.id);
    const label = escapeMermaidText(node.label || id);
    switch (node.shape) {
      case 'round': return `${id}([${label}])`;
      case 'diamond': return `${id}{${label}}`;
      case 'parallelogram': return `${id}[/${label}/]`;
      case 'cylinder': return `${id}[(${label})]`;
      case 'subroutine': return `${id}[[${label}]]`;
      case 'circle': return `${id}((${label}))`;
      default: return `${id}[${label}]`;
    }
  }

  function toMermaid(diagram) {
    const dir = normalizeDir(diagram?.direction || 'TD');
    const nodes = Array.isArray(diagram?.nodes) ? diagram.nodes : [];
    const edges = Array.isArray(diagram?.edges) ? diagram.edges : [];
    const lines = [`flowchart ${dir}`];
    const nodeMap = new Map();
    for (const n of nodes) nodeMap.set(n.id, n);

    const declared = new Set();
    for (const e of edges) {
      const from = nodeMap.get(e.from);
      const to = nodeMap.get(e.to);
      if (!from || !to) continue;
      const lhs = declared.has(from.id) ? sanitizeId(from.id) : formatNodeMermaid(from);
      const rhs = declared.has(to.id) ? sanitizeId(to.id) : formatNodeMermaid(to);
      declared.add(from.id);
      declared.add(to.id);
      let arrow = '-->';
      if (e.style === 'dashed') arrow = '-.->';
      else if (e.style === 'thick') arrow = '==>';
      const lbl = String(e.label || '').trim();
      if (lbl) {
        const cleanLbl = escapeMermaidText(lbl);
        const safePipe = cleanLbl.startsWith('"') ? cleanLbl : lbl.replace(/\|/g, '/').replace(/\n/g, ' ');
        lines.push(`    ${lhs} ${arrow}|${safePipe}| ${rhs}`);
      } else {
        lines.push(`    ${lhs} ${arrow} ${rhs}`);
      }
    }
    for (const n of nodes) {
      if (!declared.has(n.id)) {
        lines.push(`    ${formatNodeMermaid(n)}`);
      }
    }
    return lines.join('\n');
  }

  // Parse a single node token like `A([Start])`, `B{Yes?}`, `C["Quoted (x)"]`, or bare `A`
  function parseNodeToken(token) {
    const t = token.trim();
    if (!t) return null;
    const patterns = [
      { shape: 'round', re: /^([A-Za-z_][A-Za-z0-9_]*)\(\[([\s\S]*?)\]\)$/ },
      { shape: 'cylinder', re: /^([A-Za-z_][A-Za-z0-9_]*)\[\(([\s\S]*?)\)\]$/ },
      { shape: 'subroutine', re: /^([A-Za-z_][A-Za-z0-9_]*)\[\[([\s\S]*?)\]\]$/ },
      { shape: 'parallelogram', re: /^([A-Za-z_][A-Za-z0-9_]*)\[\/([\s\S]*?)\/\]$/ },
      { shape: 'parallelogram', re: /^([A-Za-z_][A-Za-z0-9_]*)\[\\([\s\S]*?)\\\]$/ },
      { shape: 'circle', re: /^([A-Za-z_][A-Za-z0-9_]*)\(\(([\s\S]*?)\)\)$/ },
      { shape: 'diamond', re: /^([A-Za-z_][A-Za-z0-9_]*)\{([\s\S]*?)\}$/ },
      { shape: 'round', re: /^([A-Za-z_][A-Za-z0-9_]*)\(([\s\S]*?)\)$/ },
      { shape: 'rect', re: /^([A-Za-z_][A-Za-z0-9_]*)\[([\s\S]*?)\]$/ }
    ];
    for (const { shape, re } of patterns) {
      const m = re.exec(t);
      if (m) {
        const label = unquoteLabel(m[2].replace(/#quot;/g, '"'));
        return { id: m[1], shape, label: label || m[1], explicit: true };
      }
    }
    const bare = /^([A-Za-z_][A-Za-z0-9_]*)$/.exec(t);
    if (bare) return { id: bare[1], shape: 'rect', label: bare[1], explicit: false };
    return null;
  }

  // Split a Mermaid statement line into alternating node tokens and connector descriptors
  // respecting quotes and brackets.
  function tokenizeEdgeLine(line) {
    const parts = [];
    let i = 0;
    let buf = '';
    let inQuote = null;
    let bracketDepth = 0;

    const pushNode = () => {
      const trimmed = buf.trim();
      if (trimmed) parts.push({ kind: 'node', raw: trimmed });
      buf = '';
    };

    while (i < line.length) {
      const ch = line[i];
      if (inQuote) {
        buf += ch;
        if (ch === '\\' && i + 1 < line.length) {
          buf += line[++i];
        } else if (ch === inQuote) {
          inQuote = null;
        }
        i++;
        continue;
      }
      if (ch === '"') {
        inQuote = '"';
        buf += ch;
        i++;
        continue;
      }
      if (ch === '[' || ch === '(' || ch === '{') {
        bracketDepth++;
        buf += ch;
        i++;
        continue;
      }
      if ((ch === ']' || ch === ')' || ch === '}') && bracketDepth > 0) {
        bracketDepth--;
        buf += ch;
        i++;
        continue;
      }

      if (bracketDepth === 0) {
        const rest = line.slice(i);
        // Pipe-labeled connectors: -->|lbl| , -.->|lbl| , ==>|lbl| , ---|lbl|
        let m = /^(-+\.?-+>|-\.->|={2,}>|-{2,}|={2,})\s*\|([^|]*)\|/.exec(rest);
        if (m) {
          pushNode();
          const op = m[1];
          const style = op.includes('.') ? 'dashed' : op.startsWith('=') ? 'thick' : 'solid';
          parts.push({ kind: 'edge', style, label: unquoteLabel(m[2].replace(/#quot;/g, '"')) });
          i += m[0].length;
          continue;
        }
        // Inline-labeled connectors: -- lbl --> , -. lbl .-> , == lbl ==>
        m = /^--\s+([^->]+?)\s+-->/.exec(rest);
        if (m) {
          pushNode();
          parts.push({ kind: 'edge', style: 'solid', label: unquoteLabel(m[1].replace(/#quot;/g, '"')) });
          i += m[0].length;
          continue;
        }
        m = /^-\.\s+([^.]+?)\s+\.->/.exec(rest);
        if (m) {
          pushNode();
          parts.push({ kind: 'edge', style: 'dashed', label: unquoteLabel(m[1].replace(/#quot;/g, '"')) });
          i += m[0].length;
          continue;
        }
        m = /^==\s+([^=]+?)\s+==>/.exec(rest);
        if (m) {
          pushNode();
          parts.push({ kind: 'edge', style: 'thick', label: unquoteLabel(m[1].replace(/#quot;/g, '"')) });
          i += m[0].length;
          continue;
        }
        // Plain connectors: -.-> , ==> , --> , -> , ---
        m = /^(-\.->|={2,}>|-{2,}>|->|-{3,}|={3,})/.exec(rest);
        if (m) {
          pushNode();
          const op = m[1];
          const style = op.includes('.') ? 'dashed' : op.startsWith('=') ? 'thick' : 'solid';
          parts.push({ kind: 'edge', style, label: '' });
          i += m[0].length;
          continue;
        }
      }

      buf += ch;
      i++;
    }
    pushNode();
    return parts;
  }

  function parseMermaid(text, existingDiagram) {
    const raw = String(text || '').replace(/\r\n?/g, '\n');
    const lines = raw.split('\n');
    const existingNodes = new Map();
    const existingEdges = new Map();
    if (existingDiagram) {
      for (const n of existingDiagram.nodes || []) existingNodes.set(n.id, n);
      for (const e of existingDiagram.edges || []) {
        existingEdges.set(`${e.from}->${e.to}:${e.label || ''}`, e);
      }
    }

    let direction = existingDiagram ? normalizeDir(existingDiagram.direction) : 'TD';
    let sawHeader = false;
    const nodeMap = new Map();
    const nodeOrder = [];
    const edges = [];
    const errors = [];
    const warnings = [];

    const ensureNode = (parsed) => {
      if (!parsed) return null;
      if (nodeMap.has(parsed.id)) {
        const cur = nodeMap.get(parsed.id);
        if (parsed.explicit) {
          cur.shape = parsed.shape;
          cur.label = parsed.label;
        }
        return cur;
      }
      const prev = existingNodes.get(parsed.id);
      const node = {
        id: parsed.id,
        label: parsed.explicit ? parsed.label : (prev ? prev.label : parsed.label),
        shape: parsed.explicit ? parsed.shape : (prev ? prev.shape : parsed.shape),
        color: prev && VALID_COLORS.includes(prev.color) ? prev.color : 'paper',
        x: prev && Number.isFinite(prev.x) ? prev.x : null,
        y: prev && Number.isFinite(prev.y) ? prev.y : null
      };
      nodeMap.set(node.id, node);
      nodeOrder.push(node);
      return node;
    };

    for (let idx = 0; idx < lines.length; idx++) {
      const lineNo = idx + 1;
      let line = lines[idx].trim();
      if (!line || line.startsWith('%%')) continue;

      // Strip trailing inline semicolon used by some Mermaid editors
      if (line.endsWith(';')) line = line.slice(0, -1).trim();
      if (!line) continue;

      const headerMatch = /^(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)\b/i.exec(line);
      if (headerMatch) {
        direction = normalizeDir(headerMatch[1]);
        sawHeader = true;
        continue;
      }
      if (/^(?:flowchart|graph)\b/i.test(line) && !sawHeader) {
        sawHeader = true;
        continue;
      }
      // Gracefully skip non-fatal metadata directives
      if (/^(?:direction\s+(TD|TB|LR|RL|BT)|subgraph\b|end\b|classDef\b|class\b|style\b|linkStyle\b|click\b|accTitle:|accDescr)/i.test(line)) {
        const dirOnly = /^direction\s+(TD|TB|LR|RL|BT)\b/i.exec(line);
        if (dirOnly) direction = normalizeDir(dirOnly[1]);
        continue;
      }

      const tokens = tokenizeEdgeLine(line);
      if (!tokens.length) continue;

      if (tokens.length === 1 && tokens[0].kind === 'node') {
        const parsed = parseNodeToken(tokens[0].raw);
        if (!parsed) {
          errors.push({ line: lineNo, message: `Unrecognized node syntax: ${tokens[0].raw}` });
          continue;
        }
        ensureNode(parsed);
        continue;
      }

      // Alternating node -> edge -> node ...
      let valid = tokens[0].kind === 'node';
      for (let k = 0; k < tokens.length; k++) {
        const expectNode = k % 2 === 0;
        if ((tokens[k].kind === 'node') !== expectNode) { valid = false; break; }
      }
      if (!valid || tokens.length < 3 || tokens.length % 2 === 0) {
        errors.push({ line: lineNo, message: `Invalid statement: ${line}` });
        continue;
      }

      const parsedNodes = [];
      let badToken = false;
      for (let k = 0; k < tokens.length; k += 2) {
        const pn = parseNodeToken(tokens[k].raw);
        if (!pn) {
          errors.push({ line: lineNo, message: `Unrecognized node: ${tokens[k].raw}` });
          badToken = true;
          break;
        }
        parsedNodes.push(ensureNode(pn));
      }
      if (badToken) continue;

      for (let k = 1; k < tokens.length; k += 2) {
        const from = parsedNodes[(k - 1) / 2];
        const to = parsedNodes[(k + 1) / 2];
        const edgeTok = tokens[k];
        const prevEdge = existingEdges.get(`${from.id}->${to.id}:${edgeTok.label || ''}`);
        edges.push({
          id: prevEdge ? prevEdge.id : `e_${edges.length + 1}_${from.id}_${to.id}`,
          from: from.id,
          to: to.id,
          label: edgeTok.label || '',
          style: VALID_EDGE_STYLES.includes(edgeTok.style) ? edgeTok.style : 'solid',
          curve: prevEdge ? prevEdge.curve : 'elbow'
        });
      }
    }

    if (errors.length === 0 && nodeOrder.length === 0 && raw.trim()) {
      warnings.push('No nodes found yet.');
    }

    // Assign positions for nodes that don't have saved coordinates
    const hasMissing = nodeOrder.some(n => n.x === null || n.y === null);
    if (hasMissing && nodeOrder.length > 0) {
      const laidOut = autoLayout({ direction, nodes: nodeOrder.map(n => ({ ...n })), edges });
      const layoutMap = new Map(laidOut.nodes.map(n => [n.id, n]));
      for (const n of nodeOrder) {
        if (n.x === null || n.y === null) {
          const p = layoutMap.get(n.id);
          n.x = p.x;
          n.y = p.y;
        }
      }
    }

    return {
      ok: errors.length === 0,
      direction,
      nodes: nodeOrder,
      edges,
      errors,
      warnings
    };
  }

  // Layered Sugiyama-lite topological layout (handles cycles & disconnected subgraphs cleanly).
  function autoLayout(diagram) {
    const dir = normalizeDir(diagram?.direction || 'TD');
    const nodes = (diagram?.nodes || []).map(n => ({ ...n }));
    const edges = Array.isArray(diagram?.edges) ? diagram.edges : [];
    if (nodes.length === 0) return { direction: dir, nodes, edges };

    const byId = new Map(nodes.map(n => [n.id, n]));
    const out = new Map(nodes.map(n => [n.id, []]));
    const inc = new Map(nodes.map(n => [n.id, []]));
    for (const e of edges) {
      if (e.from === e.to || !byId.has(e.from) || !byId.has(e.to)) continue;
      out.get(e.from).push(e.to);
      inc.get(e.to).push(e.from);
    }

    // Break cycles via DFS back-edge marking
    const color = new Map(); // 0=unvisited, 1=visiting, 2=done
    const dagOut = new Map(nodes.map(n => [n.id, []]));
    const inDeg = new Map(nodes.map(n => [n.id, 0]));

    const visit = (u) => {
      color.set(u, 1);
      for (const v of out.get(u)) {
        const c = color.get(v) || 0;
        if (c === 1) continue; // back-edge in cycle
        dagOut.get(u).push(v);
        inDeg.set(v, (inDeg.get(v) || 0) + 1);
        if (c === 0) visit(v);
      }
      color.set(u, 2);
    };

    // Prefer roots (in-degree 0) first for cleaner flow hierarchy
    const roots = nodes.filter(n => inc.get(n.id).length === 0).map(n => n.id);
    for (const r of roots) if (!color.get(r)) visit(r);
    for (const n of nodes) if (!color.get(n.id)) visit(n.id);

    // Longest-path layer assignment on the DAG
    const rank = new Map(nodes.map(n => [n.id, 0]));
    const queue = nodes.filter(n => (inDeg.get(n.id) || 0) === 0).map(n => n.id);
    const seen = new Set(queue);
    while (queue.length) {
      const u = queue.shift();
      for (const v of dagOut.get(u)) {
        if (rank.get(v) < rank.get(u) + 1) rank.set(v, rank.get(u) + 1);
        inDeg.set(v, inDeg.get(v) - 1);
        if (inDeg.get(v) === 0 && !seen.has(v)) {
          seen.add(v);
          queue.push(v);
        }
      }
    }

    const maxRank = Math.max(...nodes.map(n => rank.get(n.id) || 0));
    const layers = Array.from({ length: maxRank + 1 }, () => []);
    for (const n of nodes) layers[rank.get(n.id) || 0].push(n);

    // Simple barycenter ordering (3 forward/backward passes) to cut edge crossings
    const posIndex = () => {
      const m = new Map();
      for (const layer of layers) layer.forEach((n, i) => m.set(n.id, i));
      return m;
    };
    for (let pass = 0; pass < 3; pass++) {
      let idxMap = posIndex();
      for (let r = 1; r < layers.length; r++) {
        layers[r].sort((a, b) => {
          const ap = inc.get(a.id).filter(id => rank.get(id) < r);
          const bp = inc.get(b.id).filter(id => rank.get(id) < r);
          const ab = ap.length ? ap.reduce((s, id) => s + (idxMap.get(id) || 0), 0) / ap.length : (idxMap.get(a.id) || 0);
          const bb = bp.length ? bp.reduce((s, id) => s + (idxMap.get(id) || 0), 0) / bp.length : (idxMap.get(b.id) || 0);
          return ab - bb;
        });
      }
      idxMap = posIndex();
      for (let r = layers.length - 2; r >= 0; r--) {
        layers[r].sort((a, b) => {
          const an = out.get(a.id).filter(id => rank.get(id) > r);
          const bn = out.get(b.id).filter(id => rank.get(id) > r);
          const ab = an.length ? an.reduce((s, id) => s + (idxMap.get(id) || 0), 0) / an.length : (idxMap.get(a.id) || 0);
          const bb = bn.length ? bn.reduce((s, id) => s + (idxMap.get(id) || 0), 0) / bn.length : (idxMap.get(b.id) || 0);
          return ab - bb;
        });
      }
    }

    const horizontal = dir === 'LR' || dir === 'RL';
    const reversed = dir === 'RL' || dir === 'BT';
    const gapAlong = horizontal ? 76 : 64;
    const gapAcross = horizontal ? 48 : 56;

    const sizes = new Map(nodes.map(n => [n.id, sizeForShape(n.shape, n.label)]));
    const layerSizes = layers.map(layer =>
      Math.max(...layer.map(n => horizontal ? sizes.get(n.id).w : sizes.get(n.id).h))
    );

    const orderedLayers = reversed ? [...layers].reverse() : layers;
    const orderedLayerSizes = reversed ? [...layerSizes].reverse() : layerSizes;

    let cursorAlong = 80;
    const spans = orderedLayers.map(layer => {
      const total = layer.reduce((acc, n, i) => {
        const s = sizes.get(n.id);
        return acc + (horizontal ? s.h : s.w) + (i > 0 ? gapAcross : 0);
      }, 0);
      return total;
    });
    const maxSpan = Math.max(...spans, 300);

    for (let r = 0; r < orderedLayers.length; r++) {
      const layer = orderedLayers[r];
      const depth = orderedLayerSizes[r];
      let cursorAcross = Math.round((maxSpan - spans[r]) / 2) + 80;
      for (const n of layer) {
        const s = sizes.get(n.id);
        const cross = horizontal ? s.h : s.w;
        const main = horizontal ? s.w : s.h;
        const cx = horizontal ? cursorAlong + depth / 2 : cursorAcross + cross / 2;
        const cy = horizontal ? cursorAcross + cross / 2 : cursorAlong + depth / 2;
        n.x = Math.round(cx / 16) * 16;
        n.y = Math.round(cy / 16) * 16;
        cursorAcross += cross + gapAcross;
      }
      cursorAlong += depth + gapAlong;
    }

    return { direction: dir, nodes, edges };
  }

  function createTemplates(lang) {
    const zh = lang === 'zh-TW';
    // Hand-tuned balanced coordinates so branching workflows never overlap on first load
    const order = {
      id: 'order-flow',
      name: zh ? '訂單處理流程' : 'Order Fulfillment',
      direction: 'TD',
      nodes: [
        { id: 'start', label: zh ? '收到訂單' : 'Order Received', shape: 'round', color: 'sage', x: 240, y: 80 },
        { id: 'verify', label: zh ? '驗證付款資料' : 'Verify Payment', shape: 'rect', color: 'paper', x: 240, y: 192 },
        { id: 'stock', label: zh ? '庫存足夠？' : 'In Stock?', shape: 'diamond', color: 'amber', x: 240, y: 328 },
        { id: 'backorder', label: zh ? '通知缺貨與排單' : 'Schedule Backorder', shape: 'parallelogram', color: 'clay', x: 488, y: 328 },
        { id: 'pack', label: zh ? '撿貨與包裝' : 'Pick & Pack', shape: 'rect', color: 'paper', x: 240, y: 472 },
        { id: 'db', label: zh ? '更新庫存資料庫' : 'Update Inventory DB', shape: 'cylinder', color: 'slate', x: 240, y: 592 },
        { id: 'done', label: zh ? '完成出貨' : 'Shipped', shape: 'round', color: 'sage', x: 240, y: 712 }
      ],
      edges: [
        { id: 'e1', from: 'start', to: 'verify', label: '', style: 'solid', curve: 'elbow' },
        { id: 'e2', from: 'verify', to: 'stock', label: '', style: 'solid', curve: 'elbow' },
        { id: 'e3', from: 'stock', to: 'pack', label: zh ? '是' : 'Yes', style: 'solid', curve: 'elbow' },
        { id: 'e4', from: 'stock', to: 'backorder', label: zh ? '否' : 'No', style: 'dashed', curve: 'elbow' },
        { id: 'e5', from: 'backorder', to: 'pack', label: zh ? '補貨完成' : 'Restocked', style: 'dashed', curve: 'elbow' },
        { id: 'e6', from: 'pack', to: 'db', label: '', style: 'solid', curve: 'elbow' },
        { id: 'e7', from: 'db', to: 'done', label: '', style: 'solid', curve: 'elbow' }
      ]
    };

    const bug = {
      id: 'bug-triage',
      name: zh ? '問題回報與分流' : 'Bug Triage Process',
      direction: 'LR',
      nodes: [
        { id: 'report', label: zh ? '收到回報' : 'New Issue', shape: 'round', color: 'sage', x: 112, y: 192 },
        { id: 'repro', label: zh ? '可以重現？' : 'Reproducible?', shape: 'diamond', color: 'amber', x: 336, y: 192 },
        { id: 'info', label: zh ? '請使用者補充資訊' : 'Request Details', shape: 'parallelogram', color: 'clay', x: 336, y: 360 },
        { id: 'fix', label: zh ? '排查並修復程式' : 'Fix & Write Test', shape: 'subroutine', color: 'paper', x: 592, y: 192 },
        { id: 'ship', label: zh ? '合併並發布新版' : 'Release Fix', shape: 'round', color: 'sage', x: 832, y: 192 }
      ],
      edges: [
        { id: 'b1', from: 'report', to: 'repro', label: '', style: 'solid', curve: 'elbow' },
        { id: 'b2', from: 'repro', to: 'fix', label: zh ? '是' : 'Yes', style: 'solid', curve: 'elbow' },
        { id: 'b3', from: 'repro', to: 'info', label: zh ? '否' : 'No', style: 'dashed', curve: 'elbow' },
        { id: 'b4', from: 'info', to: 'repro', label: zh ? '重新確認' : 'Recheck', style: 'dashed', curve: 'elbow' },
        { id: 'b5', from: 'fix', to: 'ship', label: zh ? '驗收通過' : 'Verified', style: 'thick', curve: 'elbow' }
      ]
    };

    const blank = {
      id: 'blank',
      name: zh ? '空白畫布' : 'Blank Diagram',
      direction: 'TD',
      nodes: [
        { id: 'start', label: zh ? '開始' : 'Start', shape: 'round', color: 'sage', x: 240, y: 160 }
      ],
      edges: []
    };

    return [order, bug, blank];
  }

  return {
    SHAPE_SIZES,
    VALID_SHAPES,
    VALID_DIRS,
    VALID_EDGE_STYLES,
    VALID_COLORS,
    sizeForShape,
    sanitizeId,
    normalizeDir,
    escapeMermaidText,
    toMermaid,
    parseMermaid,
    autoLayout,
    createTemplates
  };
})();

if (typeof module !== 'undefined') module.exports = FlowMermaid;
