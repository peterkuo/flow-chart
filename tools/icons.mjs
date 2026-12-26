// Custom Flow Chart app icon generator (zero-dependency pure PNG via zlib).
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function number(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([number(data.length), input, number(crc32(input))]);
}

function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function sdDiamond(px, py, cx, cy, hw, hh) {
  const x = Math.abs(px - cx);
  const y = Math.abs(py - cy);
  const q = (x / hw + y / hh - 1);
  return q * Math.min(hw, hh) * 0.7071;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax, pay = py - ay;
  const bax = bx - ax, bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

// Crisp minimalist flowchart glyph in normalized [0..1] space:
// Top stadium (Start) -> Center diamond (Decision) -> Two bottom process boxes
function sampleGlyph(u, v) {
  const stroke = 0.032;
  const dStart = Math.abs(sdRoundedBox(u, v, 0.50, 0.21, 0.20, 0.075, 0.075)) - stroke * 0.5;
  const dDiamond = Math.abs(sdDiamond(u, v, 0.50, 0.50, 0.165, 0.125)) - stroke * 0.5;
  const dLeft = Math.abs(sdRoundedBox(u, v, 0.28, 0.79, 0.135, 0.078, 0.025)) - stroke * 0.5;
  const dRight = Math.abs(sdRoundedBox(u, v, 0.72, 0.79, 0.135, 0.078, 0.025)) - stroke * 0.5;

  // Fill soft highlight inside top stadium so the icon reads immediately at 24px
  const fillStart = sdRoundedBox(u, v, 0.50, 0.21, 0.195, 0.070, 0.070);

  // Connecting orthogonal lines
  const l1 = sdSegment(u, v, 0.50, 0.295, 0.50, 0.375) - stroke * 0.48;
  const l2 = sdSegment(u, v, 0.335, 0.50, 0.28, 0.50) - stroke * 0.48;
  const l3 = sdSegment(u, v, 0.28, 0.50, 0.28, 0.708) - stroke * 0.48;
  const l4 = sdSegment(u, v, 0.665, 0.50, 0.72, 0.50) - stroke * 0.48;
  const l5 = sdSegment(u, v, 0.72, 0.50, 0.72, 0.708) - stroke * 0.48;

  // Arrowheads
  const a1 = sdSegment(u, v, 0.465, 0.34, 0.50, 0.375) - stroke * 0.42;
  const a2 = sdSegment(u, v, 0.535, 0.34, 0.50, 0.375) - stroke * 0.42;
  const a3 = sdSegment(u, v, 0.245, 0.665, 0.28, 0.705) - stroke * 0.42;
  const a4 = sdSegment(u, v, 0.315, 0.665, 0.28, 0.705) - stroke * 0.42;
  const a5 = sdSegment(u, v, 0.685, 0.665, 0.72, 0.705) - stroke * 0.42;
  const a6 = sdSegment(u, v, 0.755, 0.665, 0.72, 0.705) - stroke * 0.42;

  const dStroke = Math.min(dStart, dDiamond, dLeft, dRight, l1, l2, l3, l4, l5, a1, a2, a3, a4, a5, a6);
  return { dStroke, fillStart, dDiamond, dLeft, dRight };
}

const bg = [0x34, 0x57, 0x47];      // #345747 deep sage
const fg = [0xf5, 0xf3, 0xec];      // #f5f3ec warm paper
const fillSoft = [0xe8, 0xe4, 0xd6];// soft cream inside Start pill
const fillDim = [0x41, 0x6b, 0x58]; // subtle tint inside decision/process nodes

mkdirSync('icons', { recursive: true });
const samples = [
  [-0.25, -0.25], [0.25, -0.25],
  [-0.25, 0.25], [0.25, 0.25]
];

for (const n of [180, 192, 512]) {
  const data = Buffer.alloc((n * 3 + 1) * n);
  for (let y = 0; y < n; y++) {
    const row = y * (n * 3 + 1);
    data[row] = 0;
    for (let x = 0; x < n; x++) {
      let r = 0, g = 0, b = 0;
      for (const [ox, oy] of samples) {
        const u = (x + 0.5 + ox) / n;
        const v = (y + 0.5 + oy) / n;
        const s = sampleGlyph(u, v);
        let c = bg;
        if (s.fillStart <= 0) c = fillSoft;
        else if (s.dDiamond < 0 || s.dLeft < 0 || s.dRight < 0) c = fillDim;
        if (s.dStroke <= 0) c = fg;
        r += c[0]; g += c[1]; b += c[2];
      }
      const off = row + 1 + x * 3;
      data[off] = Math.round(r / samples.length);
      data[off + 1] = Math.round(g / samples.length);
      data[off + 2] = Math.round(b / samples.length);
    }
  }
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([number(n), number(n), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  writeFileSync('icons/app-' + n + '.png', png);
}
console.log('Generated custom flow-chart icons (180, 192, 512).');
