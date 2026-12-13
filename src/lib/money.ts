/**
 * Money is stored as integer minor units (1 MRU = 100 units) so that no
 * floating point arithmetic ever touches a balance.
 */
export type Minor = number;
export const SCALE = 100;
export const MAX_MINOR = 999_999_999_999; // ~10 billion MRU, well inside Number.MAX_SAFE_INTEGER

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function latinDigits(s: string): string {
  return s.replace(/[٠-٩۰-۹]/g, (d) => {
    const i = AR_DIGITS.indexOf(d);
    return String(i >= 0 ? i : FA_DIGITS.indexOf(d));
  });
}

export function isValidMinor(v: unknown): v is Minor {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= MAX_MINOR;
}

/**
 * Parses user text into minor units. Accepts Arabic-Indic digits, spaces,
 * thin spaces, "," or "." as thousands or decimal separators.
 * Returns null for anything that is not a valid, non-negative amount.
 */
export function parseMoney(input: string | number | null | undefined): Minor | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0) return null;
    const m = Math.round(input * SCALE);
    return isValidMinor(m) ? m : null;
  }
  let s = latinDigits(String(input)).trim().replace(/[\s   ']/g, '').replace(/٫/g, '.').replace(/٬/g, ',');
  s = s.replace(/(MRU|UM|أوقية)$/i, '');
  if (!s) return null;
  if (!/^[0-9.,]+$/.test(s)) return null;
  let intPart = s;
  let frac = '';
  const lastSep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  if (lastSep >= 0) {
    const after = s.slice(lastSep + 1);
    const sepChar = s[lastSep];
    const sepCount = s.split(sepChar).length - 1;
    const otherSep = sepChar === '.' ? ',' : '.';
    const hasOther = s.includes(otherSep);
    // decimal separator if 1–2 digits follow, or it is the last of two different separators
    if ((after.length >= 1 && after.length <= 2 && sepCount === 1) || (hasOther && sepCount === 1 && after.length !== 3)) {
      intPart = s.slice(0, lastSep);
      frac = after;
    } else if (after.length === 0) {
      intPart = s.slice(0, lastSep);
    }
  }
  intPart = intPart.replace(/[.,]/g, '');
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(frac) || frac.length > 2) return null;
  if (!intPart && !frac) return null;
  const units = BigInt(intPart || '0') * 100n + BigInt((frac + '00').slice(0, 2));
  if (units > BigInt(MAX_MINOR)) return null;
  return Number(units);
}

export type Grouping = 'space' | 'comma' | 'dot';

export function formatMinor(v: Minor, opts: { grouping?: Grouping; decimals?: 'auto' | 'always'; arabicDigits?: boolean } = {}): string {
  const { grouping = 'space', decimals = 'auto', arabicDigits = false } = opts;
  const neg = v < 0;
  const abs = Math.abs(v);
  const int = Math.floor(abs / SCALE);
  const frac = abs % SCALE;
  const sep = grouping === 'comma' ? ',' : grouping === 'dot' ? '.' : ' ';
  const dec = grouping === 'comma' ? '.' : ',';
  let s = String(int).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  if (decimals === 'always' || frac !== 0) s += dec + String(frac).padStart(2, '0');
  if (neg) s = '-' + s;
  if (arabicDigits) s = s.replace(/\d/g, (d) => AR_DIGITS[Number(d)]);
  return s;
}

/** For editable inputs: plain, no grouping, "." decimal. */
export function minorToInput(v: Minor | null | undefined): string {
  if (v === null || v === undefined) return '';
  const int = Math.floor(v / SCALE);
  const frac = v % SCALE;
  return frac ? `${int}.${String(frac).padStart(2, '0')}` : String(int);
}

export const sum = (values: Iterable<Minor>): Minor => {
  let t = 0;
  for (const v of values) t += v;
  return t;
};
