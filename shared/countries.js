// Country names from ISO codes. Later games will add data/countries.json
// lookups and fuzzy name matching here.

const displayNames = new Intl.DisplayNames('en', { type: 'region' });

// Codes some browsers do not know or name differently.
const OVERRIDES = { XK: 'Kosovo' };

export function countryName(iso2) {
  if (OVERRIDES[iso2]) return OVERRIDES[iso2];
  try {
    return displayNames.of(iso2) ?? iso2;
  } catch {
    return iso2;
  }
}
