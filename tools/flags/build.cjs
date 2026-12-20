const fs = require('fs');
const [root] = process.argv.slice(2);
const { countries } = JSON.parse(fs.readFileSync(`${root}/data/countries.json`));
const pairs = JSON.parse(fs.readFileSync('struct.json'));
const zoom = JSON.parse(fs.readFileSync('zoom.json'));
const sim = JSON.parse(fs.readFileSync('like.json'));
const cont = Object.fromEntries(countries.map((c) => [c.iso2, c.continent]));
const same = pairs.filter((p) => p.dMax < 30).map((p) => [p.a, p.b]);
const sameGray = pairs.filter((p) => p.dMax < 30 || (p.s <= 3 && p.gMax < 70)).map((p) => [p.a, p.b]);
const flags = {};
for (const c of countries) {
  const k = c.iso2;
  flags[k] = {
    zoom: [zoom.focus[k].left, zoom.focus[k].top],
    like: sim.like[k],
    likeGray: sim.likeGray[k],
    sameZoom: zoom.clash[k].filter(([, d]) => d < 36).map(([o]) => o),
  };
}
const out = {
  source: 'Computed from vendor/flags/4x3 (flag-icons) by rendering every flag small and comparing them. See data/SOURCES.md.',
  zoomWindow: zoom.win,
  same,
  sameGray,
  flags,
};
let s = '{\n';
s += `  "source": ${JSON.stringify(out.source)},\n  "zoomWindow": ${out.zoomWindow},\n`;
s += `  "same": ${JSON.stringify(same)},\n  "sameGray": ${JSON.stringify(sameGray)},\n  "flags": {\n`;
s += Object.entries(flags).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
s += '\n  }\n}\n';
fs.writeFileSync(`${root}/data/flags.json`, s);
console.log('same', same.length, 'sameGray', sameGray.length, 'bytes', s.length);
