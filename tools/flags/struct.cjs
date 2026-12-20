// Gray look-alikes by layout: the same edges (stripes, emblems, stars) in
// the same places, whatever the shades.
const sharp = require('sharp');
const fs = require('fs');
const [root] = process.argv.slice(2);
const { countries } = JSON.parse(fs.readFileSync(`${root}/data/countries.json`));
const raw = JSON.parse(fs.readFileSync('raw.json'));
const W = 64, H = 48, B = 8;
(async () => {
  const edges = {}, lum = {};
  for (const c of countries) {
    const buf = await sharp(fs.readFileSync(`${root}/vendor/flags/4x3/${c.iso2.toLowerCase()}.svg`), { density: 300 }).removeAlpha().resize(W, H, { fit: 'fill' }).grayscale().raw().toBuffer();
    lum[c.iso2] = buf;
    const e = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = buf[y * W + x];
      if ((x + 1 < W && Math.abs(v - buf[y * W + x + 1]) > 30) || (y + 1 < H && Math.abs(v - buf[(y + 1) * W + x]) > 30)) e[y * W + x] = 1;
    }
    edges[c.iso2] = e;
  }
  const near = (e, x, y) => { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < W && Y < H && e[Y * W + X]) return true; } return false; };
  const out = [];
  for (const p of raw.pairs) {
    const a = edges[p.a], b = edges[p.b];
    let maxB = 0;
    for (let by = 0; by < H; by += B) for (let bx = 0; bx < W; bx += B) {
      let n = 0;
      for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) {
        if (a[y * W + x] && !near(b, x, y)) n++;
        if (b[y * W + x] && !near(a, x, y)) n++;
      }
      maxB = Math.max(maxB, n);
    }
    out.push({ ...p, s: maxB });
  }
  fs.writeFileSync('struct.json', JSON.stringify(out));
  const same = out.filter((p) => p.s <= 3).sort((x, y) => x.gMax - y.gMax);
  console.log(same.length, 'same layout:', same.map((p) => `${p.a}-${p.b} ${p.gMax.toFixed(0)}`).join('  '));
})();
