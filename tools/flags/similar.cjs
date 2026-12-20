// Similar flags (for Medium's options): same layout (where the edges are)
// and the same set of colours.
const sharp = require('sharp');
const fs = require('fs');
const [root] = process.argv.slice(2);
const { countries } = JSON.parse(fs.readFileSync(`${root}/data/countries.json`));
const W = 48, H = 36;
const REF = { red: [206, 17, 38], white: [255, 255, 255], blue: [0, 40, 120], sky: [80, 160, 220], green: [0, 130, 70], yellow: [252, 209, 22], black: [0, 0, 0], orange: [255, 130, 0], maroon: [130, 20, 40] };
const names = Object.keys(REF);
(async () => {
  const info = {};
  for (const c of countries) {
    const buf = await sharp(fs.readFileSync(`${root}/vendor/flags/4x3/${c.iso2.toLowerCase()}.svg`), { density: 300 }).removeAlpha().resize(W, H, { fit: 'fill' }).raw().toBuffer();
    const hist = Object.fromEntries(names.map((n) => [n, 0]));
    const lab = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const p = [buf[i * 3], buf[i * 3 + 1], buf[i * 3 + 2]];
      let best = 0, bd = Infinity;
      names.forEach((n, k) => { const r = REF[n]; const d = (p[0] - r[0]) ** 2 + (p[1] - r[1]) ** 2 + (p[2] - r[2]) ** 2; if (d < bd) { bd = d; best = k; } });
      lab[i] = best; hist[names[best]]++;
    }
    for (const n of names) hist[n] /= W * H;
    // Edges: where the colour class changes.
    const e = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if ((x + 1 < W && lab[i] !== lab[i + 1]) || (y + 1 < H && lab[i] !== lab[i + W])) e[i] = 1; }
    info[c.iso2] = { hist, e };
  }
  const near = (e, x, y) => { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < W && Y < H && e[Y * W + X]) return true; } return false; };
  function layout(a, b) {
    let ea = 0, eb = 0, ma = 0, mb = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (a[i]) { ea++; if (near(b, x, y)) ma++; }
      if (b[i]) { eb++; if (near(a, x, y)) mb++; }
    }
    return 1 - (ma + mb) / Math.max(1, ea + eb); // 0 = same edges
  }
  const palette = (a, b) => names.reduce((t, n) => t + Math.abs(Math.min(a[n], 0.5) - Math.min(b[n], 0.5)) * (a[n] > 0.03 || b[n] > 0.03 ? 1 : 0), 0) / 2;
  const pairs = JSON.parse(fs.readFileSync('struct.json'));
  const gOf = (a, b) => pairs.find((q) => (q.a === a && q.b === b) || (q.a === b && q.b === a)).g;
  const like = {}, likeGray = {};
  for (const c of countries) {
    likeGray[c.iso2] = countries.filter((o) => o.iso2 !== c.iso2 && o.continent === c.continent)
      .map((o) => ({ o: o.iso2, s: layout(info[c.iso2].e, info[o.iso2].e) + gOf(c.iso2, o.iso2) / 150 }))
      .sort((a, b) => a.s - b.s).slice(0, 10).map((x) => x.o);
    like[c.iso2] = countries.filter((o) => o.iso2 !== c.iso2 && o.continent === c.continent)
      .map((o) => ({ o: o.iso2, s: layout(info[c.iso2].e, info[o.iso2].e) + 0.8 * palette(info[c.iso2].hist, info[o.iso2].hist) }))
      .sort((a, b) => a.s - b.s).slice(0, 10).map((x) => x.o);
  }
  fs.writeFileSync('like.json', JSON.stringify({ like, likeGray }));
  for (const k of ['SE', 'NO', 'FR', 'DE', 'JP', 'US', 'GB', 'BR', 'IT', 'CH', 'KE', 'CN', 'AU', 'IN', 'AR']) console.log(k, like[k].join(','), '| gray', likeGray[k].join(','));
})();
