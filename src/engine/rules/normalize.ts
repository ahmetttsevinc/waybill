// Address/date helpers used by the duplicate check. Deterministic on purpose.

export function normalizeText(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents (Düsseldorf -> Dusseldorf)
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/\bstr\.?(?=\s|\d|$)/g, 'strasse') // "Gewerbestr. 19" -> "gewerbestrasse 19"
    .replace(/str\.(?=\s|\d)/g, 'strasse')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Comparable key for an address: street + house number and the postcode digits. */
export function addressKey(address: string): { street: string; postcode: string } {
  const firstPart = address.split(',')[0] ?? address;
  const street = normalizeText(firstPart);
  const m = address.match(/\b(\d{4,5})(?:\s?[A-Z]{2})?\b(?=\s+[A-Za-zÀ-ÿ])/);
  return { street, postcode: m ? m[1] : '' };
}

export function sameAddress(a: string, b: string): boolean {
  const ka = addressKey(a);
  const kb = addressKey(b);
  if (!ka.street || !kb.street) return false;
  const postcodeOk = !ka.postcode || !kb.postcode || ka.postcode === kb.postcode;
  return ka.street === kb.street && postcodeOk;
}

export function isValidIsoDate(s: string | null | undefined): boolean {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Haulbook expects time_window as "HH:MM-HH:MM" (API doc example "08:00-12:00").
 * Returns that form for clear ranges ("8-12", "08.00 to 12.00", "08:00–12:00"), else null.
 * Open-ended text such as "from 06:00" is not a range and returns null; it goes into the notes instead.
 */
export function normalizeTimeWindow(s: string | null | undefined): string | null {
  if (!s) return null;
  const m = s.trim().match(/^(\d{1,2})(?:[:.h](\d{2}))?\s*(?:-|–|—|to|bis|till|until)\s*(\d{1,2})(?:[:.h](\d{2}))?(?:\s*h)?$/i);
  if (!m) return null;
  const [h1, m1, h2, m2] = [Number(m[1]), Number(m[2] ?? 0), Number(m[3]), Number(m[4] ?? 0)];
  if (h1 > 23 || h2 > 24 || m1 > 59 || m2 > 59 || h1 * 60 + m1 >= h2 * 60 + m2) return null;
  const f = (h: number, mm: number) => `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  return `${f(h1, m1)}-${f(h2, m2)}`;
}

const COUNTRY_NAMES = /\b(netherlands|nederland|holland|germany|deutschland|belgium|belgi[eë]|belgique|france|sweden|sverige|denmark|poland|austria|luxembourg|switzerland|italy|spain|czech(ia| republic)?)\s*$/i;

/** True when an address ends with a country: a 2-letter code (", DE") or a country name. The agent never guesses it. */
export function hasCountry(address: string): boolean {
  const last = address.split(',').pop()!.trim();
  return /^[A-Z]{2}$/.test(last) || COUNTRY_NAMES.test(address.trim());
}

export function emailAddress(from: string): string {
  const m = from.match(/<([^>]+)>/);
  return (m ? m[1] : from).trim().toLowerCase();
}
