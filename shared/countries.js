// Country names from ISO codes: Intl.DisplayNames, with plainer names where
// the built-in English one is awkward for children ("Congo - Kinshasa",
// "St. Kitts & Nevis"). data/countries.json uses the same names.

const displayNames = new Intl.DisplayNames('en', { type: 'region' });

const OVERRIDES = {
  XK: 'Kosovo', // not known to every browser
  CD: 'DR Congo',
  CG: 'Republic of the Congo',
  MM: 'Myanmar',
  PS: 'Palestine',
  HK: 'Hong Kong',
  MO: 'Macao',
  TR: 'Turkey',
  CI: "Côte d'Ivoire",
  VA: 'Vatican City',
  FM: 'Micronesia',
};

export function countryName(iso2) {
  if (OVERRIDES[iso2]) return OVERRIDES[iso2];
  let name;
  try {
    name = displayNames.of(iso2) ?? iso2;
  } catch {
    return iso2;
  }
  return name.replace(/ & /g, ' and ').replace(/^St\. /, 'Saint ');
}

// --- Typed answers --------------------------------------------------------
// Matching a typed country name: case, accents and punctuation do not count,
// aliases ("UK", "Holland") are fine, and small typos too: 1 for names up to
// 6 letters, 2 for longer ones (a swap of two letters counts as one typo).
// Short abbreviations (3 letters or less, like "UK") must be exact.

/** "Côte d'Ivoire" -> "cote d ivoire"; "The Netherlands" -> "netherlands". */
export function normalizeName(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^the /, '');
}

const typosAllowed = (name) => {
  const n = name.replace(/ /g, '').length;
  return n <= 3 ? 0 : n <= 6 ? 1 : 2;
};

/** Edit distance with swaps of neighbouring letters (optimal string alignment), capped. */
export function typoDistance(a, b, cap = 3) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

const namesOf = (c) => [c.name, ...(c.aliases ?? [])].map(normalizeName);

/**
 * The countries a typed name means: one when it is clear, several when it
 * is just as close to more than one ("Irn": Iran or Iraq), none when it is
 * not a country.
 */
export function matchCountries(input, countries) {
  const n = normalizeName(input);
  if (!n) return [];
  const exact = countries.filter((c) => namesOf(c).includes(n));
  if (exact.length) return exact;
  let best = Infinity;
  let found = [];
  for (const c of countries) {
    const d = Math.min(
      ...namesOf(c).map((name) => {
        const x = typoDistance(n, name);
        return x <= typosAllowed(name) ? x : Infinity;
      }),
    );
    if (d < best) [best, found] = [d, [c]];
    else if (d === best && d !== Infinity) found.push(c);
  }
  return found;
}

/** Suggestions while typing: names (or aliases, or a word in them) that start with the text. */
export function suggestCountries(input, countries, max = 4) {
  const n = normalizeName(input);
  if (n.length < 2) return [];
  const rank = (c) => {
    const names = namesOf(c);
    if (names[0].startsWith(n)) return 0;
    if (names.some((x) => x.startsWith(n))) return 1;
    if (names.some((x) => x.split(' ').some((w) => w.startsWith(n)))) return 2;
    return 3;
  };
  const hits = countries
    .map((c) => [rank(c), c])
    .filter(([r]) => r < 3)
    .sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name))
    .map(([, c]) => c);
  return (hits.length ? hits : matchCountries(input, countries)).slice(0, max);
}
