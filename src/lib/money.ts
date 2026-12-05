/**
 * Money formatting and parsing. Everything off the wire is integer cents;
 * floats only ever exist at the moment of display or division.
 */

const currencyFormatters = new Map<string, Intl.NumberFormat>();
const axisFormatters = new Map<string, Intl.NumberFormat>();

function currencyFormatter(currency: string): Intl.NumberFormat {
  let f = currencyFormatters.get(currency);
  if (!f) {
    f = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    currencyFormatters.set(currency, f);
  }
  return f;
}

function axisFormatter(currency: string): Intl.NumberFormat {
  let f = axisFormatters.get(currency);
  if (!f) {
    f = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      notation: 'compact',
      maximumFractionDigits: 1,
      minimumFractionDigits: 0,
    });
    axisFormatters.set(currency, f);
  }
  return f;
}

export function formatCents(cents: number, currency = 'USD'): string {
  return currencyFormatter(currency).format(cents / 100);
}

export function formatCentsAbs(cents: number, currency = 'USD'): string {
  return formatCents(Math.abs(cents), currency);
}

/** Short form for chart axes: $0, $84, $1.2K. */
export function formatAxis(cents: number, currency = 'USD'): string {
  return axisFormatter(currency).format(cents / 100);
}

/** Display-only inverse of parseAmountToCents, for prefilling the edit field. */
export function centsToInput(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** $10,000,000.00. Anything larger is a typo, not an expense. */
const MAX_CENTS = 1_000_000_000;

/**
 * Parse free text into integer cents. Tolerates "$1,234.56", "12", "12.5",
 * ".99". Returns null when the input can't be a money amount.
 */
export function parseAmountToCents(input: string): number | null {
  let s = input.trim().replace(/[\s,$€£_]/g, '');
  if (s.startsWith('+')) s = s.slice(1);
  if (!s) return null;

  let sign = 1;
  if (s.startsWith('-')) {
    sign = -1;
    s = s.slice(1);
  }

  if (!/^\d*\.?\d*$/.test(s) || s === '' || s === '.') return null;

  const [intPart = '', fracRaw = ''] = s.split('.');
  const dollars = intPart === '' ? 0 : Number(intPart);
  if (!Number.isFinite(dollars)) return null;

  const fracDigits = (fracRaw + '00').slice(0, 2);
  let cents = dollars * 100 + Number(fracDigits);

  // Round half-up on the third decimal, so "0.005" becomes 1 cent.
  if (fracRaw.length > 2 && Number(fracRaw[2]) >= 5) cents += 1;

  if (!Number.isFinite(cents)) return null;
  if (cents > MAX_CENTS) return null;

  return sign * Math.round(cents);
}
