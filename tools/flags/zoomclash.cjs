// Zoomed flags: pick the window that sets the flag apart (and has detail),
// then find other flags that show the same thing anywhere.
const sharp = require('sharp');
const fs = require('fs');
const [root] = process.argv.slice(2);
const { countries } = JSON.parse(fs.readFileSync(`${root}/data/countries.json`));
const W = 40, H = 30, WIN = 0.45, BL = 4;
const ww = Math.round(W * WIN), wh = Math.round(H * WIN); // 18 x 14 (rounded)
(async () => {
  const px = {};
  for (const c of countries) px[c.iso2] = await sharp(fs.readFileSync(`${root}/vendor/flags/4x3/${c.iso2.toLowerCase()}.svg`), { density: 300 }).removeAlpha().resize(W, H, { fit: 'fill' }).raw().toBuffer();
  const iso = countries.map((c) => c.iso2);
  // Max block difference between a's window at (ax, ay) and b's at (bx, by).
  function cmp(a, ax, ay, b, bx, by, cap) {
    let maxB = 0;
    for (let j0 = 0; j0 < wh; j0 += BL) for (let i0 = 0; i0 < ww; i0 += BL) {
      let s = 0, n = 0;
      for (let j = j0; j < Math.min(j0 + BL, wh); j++) for (let i = i0; i < Math.min(i0 + BL, ww); i++) {
        const p = ((ay + j) * W + ax + i) * 3, q = ((by + j) * W + bx + i) * 3;
        s += (Math.abs(a[p] - b[q]) + Math.abs(a[p + 1] - b[q + 1]) + Math.abs(a[p + 2] - b[q + 2])) / 3; n++;
      }
      maxB = Math.max(maxB, s / n);
      if (maxB >= cap) return maxB; // already different enough
    }
    return maxB;
  }
  // Closest look of window (x, y) of flag k anywhere in flag o.
  const anywhere = (k, x, y, o, cap = 999) => {
    let best = Infinity;
    for (let by = 0; by + wh <= H; by += 1) for (let bx = 0; bx + ww <= W; bx += 1) best = Math.min(best, cmp(px[k], x, y, px[o], bx, by, Math.min(cap, best)));
    return best;
  };
  const sd = (k, x, y) => { let s = [0, 0, 0], ss = [0, 0, 0]; for (let j = y; j < y + wh; j++) for (let i = x; i < x + ww; i++) { const q = (j * W + i) * 3; for (let c = 0; c < 3; c++) { s[c] += px[k][q + c]; ss[c] += px[k][q + c] ** 2; } } const n = ww * wh; return Math.sqrt([0, 1, 2].reduce((t, c) => t + ss[c] / n - (s[c] / n) ** 2, 0)); };
  const focus = {}, clash = {};
  for (const k of iso) {
    // Candidate windows on a 2-px grid; score = how far the closest other flag is (anywhere), capped, plus detail.
    let best = { score: -1 };
    for (let y = 0; y + wh <= H; y += 2) for (let x = 0; x + ww <= W; x += 2) {
      let closest = 60;
      for (const o of iso) if (o !== k) { closest = Math.min(closest, anywhere(k, x, y, o, closest)); if (closest < 5) break; }
      const centre = 1 - 0.2 * Math.hypot((x + ww / 2) / W - 0.5, (y + wh / 2) / H - 0.5);
      const score = (closest + 0.4 * sd(k, x, y)) * centre;
      if (score > best.score) best = { score, x, y, closest };
    }
    focus[k] = { left: +(best.x / W).toFixed(3), top: +(best.y / H).toFixed(3), closest: Math.round(best.closest) };
    clash[k] = iso.filter((o) => o !== k).map((o) => [o, anywhere(k, best.x, best.y, o, 60)]).filter(([, d]) => d < 45).sort((a, b) => a[1] - b[1]).map(([o, d]) => [o, Math.round(d)]);
  }
  fs.writeFileSync('zoom.json', JSON.stringify({ focus, clash, win: WIN }));
  console.log('weak:', Object.entries(focus).filter(([, f]) => f.closest < 30).map(([k, f]) => `${k} ${f.closest}`).join('  '));
  console.log('clashes:', Object.entries(clash).filter(([, c]) => c.length).map(([k, c]) => `${k}: ${c.map(([o, d]) => o + d).join(' ')}`).join(' | '));
})();
