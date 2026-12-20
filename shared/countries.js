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
