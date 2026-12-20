// Renders every flag small and compares them. Look-alikes are judged by the
// most different block (8 x 8 px of 64 x 48), so a small star counts.
const sharp = require('sharp');
const fs = require('fs');
const [root, outFile] = process.argv.slice(2);
const { countries } = JSON.parse(fs.readFileSync(`${root}/data/countries.json`));
const W = 64, H = 48, B = 8;
const ZW = 32, ZH = 24, WIN = 0.45; // zoom search grid, window share
(async () => {
  const px = {}, sm = {};
  for (const c of countries) {
    const svg = fs.readFileSync(`${root}/vendor/flags/4x3/${c.iso2.toLowerCase()}.svg`);
    const img = sharp(svg, { density: 300 }).removeAlpha();
    px[c.iso2] = await img.clone().resize(W, H, { fit: 'fill' }).raw().toBuffer();
    sm[c.iso2] = await img.clone().resize(ZW, ZH, { fit: 'fill' }).raw().toBuffer();
  }
  const iso = countries.map((c) => c.iso2);
  const lum = (b, i) => 0.299 * b[i] + 0.587 * b[i + 1] + 0.114 * b[i + 2];
  const pd = (a, b, i, mono) => (mono ? Math.abs(lum(a, i) - lum(b, i)) : (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3);
  // { mean, max block } difference over a window (px of a w-wide image).
  function diff(a, b, w, x0, y0, ww, wh, mono = false, blk = B) {
    let total = 0, maxB = 0;
    for (let by = y0; by < y0 + wh; by += blk) for (let bx = x0; bx < x0 + ww; bx += blk) {
      let s = 0, n = 0;
      for (let y = by; y < Math.min(by + blk, y0 + wh); y++) for (let x = bx; x < Math.min(bx + blk, x0 + ww); x++) { s += pd(a, b, (y * w + x) * 3, mono); n++; }
      total += s; maxB = Math.max(maxB, s / n);
    }
    return { mean: total / (ww * wh), max: maxB };
  }
  const pairs = {};
  for (let i = 0; i < iso.length; i++) for (let j = i + 1; j < iso.length; j++) {
    const a = px[iso[i]], b = px[iso[j]];
    const c = diff(a, b, W, 0, 0, W, H), g = diff(a, b, W, 0, 0, W, H, true);
    pairs[`${iso[i]}-${iso[j]}`] = { a: iso[i], b: iso[j], d: c.mean, dMax: c.max, g: g.mean, gMax: g.max };
  }
  // Zoom window: where the flag differs most from the flag most like it there.
  const ww = Math.round(ZW * WIN), wh = Math.round(ZH * WIN);
  const focus = {};
  for (const k of iso) {
    let best = { score: -1 };
    for (let y = 0; y + wh <= ZH; y++) for (let x = 0; x + ww <= ZW; x++) {
      let closest = Infinity;
      for (const o of iso) if (o !== k) closest = Math.min(closest, diff(sm[k], sm[o], ZW, x, y, ww, wh, false, 4).max);
      // Some detail too (a plain field is never the answer to "which flag?").
      let s = [0, 0, 0], ss = [0, 0, 0];
      for (let j = y; j < y + wh; j++) for (let i = x; i < x + ww; i++) { const q = (j * ZW + i) * 3; for (let c = 0; c < 3; c++) { s[c] += sm[k][q + c]; ss[c] += sm[k][q + c] ** 2; } }
      const n = ww * wh, sd = Math.sqrt([0, 1, 2].reduce((t, c) => t + ss[c] / n - (s[c] / n) ** 2, 0));
      const centre = 1 - 0.15 * Math.hypot((x + ww / 2) / ZW - 0.5, (y + wh / 2) / ZH - 0.5);
      const score = (Math.min(closest, 80) + 0.3 * sd) * centre;
      if (score > best.score) best = { score, x, y, closest, sd };
    }
    focus[k] = { left: +(best.x / ZW).toFixed(3), top: +(best.y / ZH).toFixed(3), closest: Math.round(best.closest), sd: Math.round(best.sd) };
  }
  // Zoomed: other flags that look the same in that window.
  const zoom = [];
  for (const a of iso) for (const b of iso) if (a !== b) {
    const f = focus[a];
    const x = Math.round(f.left * W), y = Math.round(f.top * H);
    const z = diff(px[a], px[b], W, x, y, Math.round(W * WIN), Math.round(H * WIN));
    zoom.push({ a, b, z: z.max });
  }
  fs.writeFileSync(outFile, JSON.stringify({ focus, pairs: Object.values(pairs), zoom, win: WIN }));
  const top = (list, key, n) => [...list].sort((x, y) => x[key] - y[key]).slice(0, n).map((p) => `${p.a}-${p.b} ${p[key].toFixed(0)}`).join('  ');
  console.log('colour, max block:', top(Object.values(pairs), 'dMax', 40));
  console.log('gray, max block:', top(Object.values(pairs), 'gMax', 50));
  console.log('zoom, max block:', top(zoom, 'z', 30));
  console.log('weak zoom windows:', Object.entries(focus).filter(([, f]) => f.closest < 30).map(([k, f]) => `${k} ${f.closest}`).join('  '));
})();
