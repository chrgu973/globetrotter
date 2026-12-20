// Which countries a game asks, by continent and level. Pure (no DOM), so the
// games' logic tests can use it in Node.

export const REGION_IDS = ['europe', 'asia', 'africa', 'north-america', 'south-america', 'oceania', 'world'];

// Big countries that reach well into a neighbouring continent count there too.
const ALSO_ON = { europe: ['TR'], asia: ['RU'] };

// Easy: the big and well-known countries of each continent.
export const EASY = new Set([
  // Europe
  'GB', 'IE', 'FR', 'ES', 'PT', 'DE', 'IT', 'NL', 'BE', 'CH', 'AT', 'PL', 'CZ', 'DK', 'NO', 'SE', 'FI', 'IS',
  'GR', 'UA', 'RU', 'RO', 'HU', 'HR', 'BG', 'TR',
  // Asia
  'CN', 'IN', 'JP', 'SA', 'IR', 'IQ', 'AF', 'PK', 'KZ', 'MN', 'TH', 'VN', 'ID', 'PH', 'KR', 'MY', 'MM', 'NP',
  'IL', 'YE', 'BD', 'LK',
  // Africa
  'EG', 'MA', 'DZ', 'LY', 'TN', 'NG', 'ZA', 'KE', 'ET', 'CD', 'MG', 'TZ', 'SD', 'NA', 'AO', 'ML', 'NE', 'TD',
  'SO', 'GH', 'CM', 'ZM', 'ZW', 'MZ', 'BW',
  // North America
  'CA', 'US', 'MX', 'CU', 'JM', 'HT', 'DO', 'GT', 'HN', 'NI', 'CR', 'PA',
  // South America
  'BR', 'AR', 'CL', 'PE', 'CO', 'VE', 'BO', 'EC', 'PY', 'UY',
  // Oceania
  'AU', 'NZ', 'PG', 'FJ', 'SB', 'VU', 'WS', 'TO',
]);

/** Countries of a continent (or the world); on Easy only the well-known ones. */
export function countryPool(countries, level, region) {
  const inRegion = (c) => region === 'world' || c.continent === region || ALSO_ON[region]?.includes(c.iso2);
  return countries.filter((c) => inRegion(c) && (level !== 'easy' || EASY.has(c.iso2)));
}
