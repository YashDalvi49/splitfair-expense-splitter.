/** Parse a user-typed amount into integer cents. Returns null when invalid. */
export function parseAmount(raw) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return Math.round(raw * 100);
  }
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[,\s₹$€£¥]/g, '').trim();
  if (cleaned === '') return null;
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** Format integer cents with the group's currency symbol. */
export function formatMoney(cents, symbol = '₹') {
  const value = Math.trunc(cents || 0);
  const sign = value < 0 ? '−' : '';
  const abs = Math.abs(value);
  const locale = symbol === '₹' ? 'en-IN' : 'en-US';
  const whole = new Intl.NumberFormat(locale).format(Math.floor(abs / 100));
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}${symbol}${whole}.${frac}`;
}

export function centsToInput(cents) {
  return (Math.trunc(cents || 0) / 100).toFixed(2);
}

export function signedMoney(cents, symbol) {
  if (cents === 0) return `0.00`;
  return `${cents > 0 ? '+' : '−'}${formatMoney(Math.abs(cents), symbol)}`;
}

export const AVATAR_TONES = ['indigo', 'emerald', 'amber', 'rose', 'sky', 'violet', 'teal', 'orange'];

export function memberTone(memberId) {
  const n = Number(memberId) || 0;
  return AVATAR_TONES[Math.abs(n) % AVATAR_TONES.length];
}

export function initials(name = '') {
  const parts = String(name)
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso.length <= 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatWeight(weight) {
  const n = Number(weight);
  if (!Number.isFinite(n)) return '1';
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000);
}

export const EMOJI_CHOICES = ['🧾', '🌴', '🏠', '🍕', '✈️', '🎉', '🚗', '🏕️', '🎬', '🛒', '🍻', '⚽'];
export const CURRENCY_CHOICES = ['₹', '$', '€', '£', '¥'];
