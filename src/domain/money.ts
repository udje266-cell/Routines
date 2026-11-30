/** Montants entiers dans la devise du compte (FCFA par défaut ; sans centimes, même pour l'euro ou le dollar). */
export type Francs = number;

/** Devises proposées : symbole court (dans les listes) et forme longue (gros montants). */
export const CURRENCIES: Record<string, { name: string; short: string; long: string }> = {
  XOF: { name: 'Franc CFA (UEMOA)', short: 'F', long: 'F CFA' },
  XAF: { name: 'Franc CFA (CEMAC)', short: 'F', long: 'F CFA' },
  GNF: { name: 'Franc guinéen', short: 'FG', long: 'FG' },
  CDF: { name: 'Franc congolais', short: 'FC', long: 'FC' },
  MGA: { name: 'Ariary', short: 'Ar', long: 'Ar' },
  KMF: { name: 'Franc comorien', short: 'FC', long: 'FC' },
  MAD: { name: 'Dirham marocain', short: 'DH', long: 'DH' },
  TND: { name: 'Dinar tunisien', short: 'DT', long: 'DT' },
  DZD: { name: 'Dinar algérien', short: 'DA', long: 'DA' },
  GHS: { name: 'Cedi', short: 'GH₵', long: 'GH₵' },
  NGN: { name: 'Naira', short: '₦', long: '₦' },
  KES: { name: 'Shilling kényan', short: 'KSh', long: 'KSh' },
  RWF: { name: 'Franc rwandais', short: 'FRw', long: 'FRw' },
  HTG: { name: 'Gourde', short: 'G', long: 'G' },
  EUR: { name: 'Euro', short: '€', long: '€' },
  USD: { name: 'Dollar américain', short: '$', long: '$' },
  CAD: { name: 'Dollar canadien', short: '$', long: '$ CA' },
  CHF: { name: 'Franc suisse', short: 'CHF', long: 'CHF' },
  GBP: { name: 'Livre sterling', short: '£', long: '£' },
};

let current = 'XOF';
/** Devise d'affichage (celle du compte), réglée au chargement du profil. */
export function setCurrency(code: string): void {
  current = CURRENCIES[code] ? code : 'XOF';
}
export function currencyCode(): string {
  return current;
}
export function currencyShort(): string {
  return CURRENCIES[current].short;
}
export function currencyLong(): string {
  return CURRENCIES[current].long;
}

const digitsOf = (n: number) => Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');

/** Forme longue : « 15 000 F CFA », « 250 € ». */
export function formatMoneyLong(n: Francs, code: string = current): string {
  return `${n < 0 ? '−' : ''}${digitsOf(n)}\u00a0${(CURRENCIES[code] ?? CURRENCIES.XOF).long}`;
}

export function assertFrancs(n: number): Francs {
  if (!Number.isSafeInteger(n)) throw new Error(`Montant non entier : ${n}`);
  return n;
}

/** 30000 → « 30 000 F » (espace insécable : visible même en gras, jamais coupée en fin de ligne). */
export function formatFcfa(n: Francs, code: string = current): string {
  return `${n < 0 ? '−' : ''}${digitsOf(n)}\u00a0${(CURRENCIES[code] ?? CURRENCIES.XOF).short}`;
}

/** « 30 000 », « 30000 F » → 30000 ; null si invalide. */
export function parseFcfa(text: string): Francs | null {
  const t = text.trim().replace(/\s*(F ?CFA|[A-Za-z₵₦€$£]+)$/i, '').replace(/[\s\u00a0\u202f]/g, '');
  // Le point n'est accepté que comme séparateur de milliers (« 30.000 ») : « 1.5 » est refusé, pas lu 15.
  if (t.includes('.') && !/^\d{1,3}(\.\d{3})+$/.test(t)) return null;
  const clean = t.replace(/\./g, '');
  if (!/^\d{1,12}$/.test(clean)) return null;
  return Number(clean);
}
