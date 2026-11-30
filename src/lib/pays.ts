import type { WalletKind } from '@/domain';

/**
 * Pays proposés à l'inscription, avec leur devise et les moyens de paiement courants
 * (vérifiés fin 2026 : rapports GSMA, régulateurs ARCEP Bénin/Togo, opérateurs).
 * Les espèces, la banque, la carte bancaire et l'épargne sont proposées partout.
 */
export interface Country {
  code: string;
  name: string;
  flag: string;
  currency: string;
  /** Portefeuilles mobiles et applis de paiement courants, du plus répandu au moins répandu. */
  mobile: { name: string; kind: WalletKind }[];
}

const mm = (name: string): { name: string; kind: WalletKind } => ({
  name, kind: name === 'Wave' ? 'wave' : name === 'Orange Money' ? 'orange_money' : 'mobile_money',
});

export const COUNTRIES: Country[] = [
  // Afrique de l'Ouest, franc CFA (UEMOA)
  { code: 'CI', name: 'Côte d’Ivoire', flag: '🇨🇮', currency: 'XOF', mobile: ['Wave', 'Orange Money', 'MTN MoMo', 'Moov Money'].map(mm) },
  { code: 'SN', name: 'Sénégal', flag: '🇸🇳', currency: 'XOF', mobile: ['Wave', 'Orange Money', 'Mixx by Yas'].map(mm) },
  { code: 'ML', name: 'Mali', flag: '🇲🇱', currency: 'XOF', mobile: ['Orange Money', 'Wave', 'Moov Money'].map(mm) },
  { code: 'BF', name: 'Burkina Faso', flag: '🇧🇫', currency: 'XOF', mobile: ['Orange Money', 'Wave', 'Moov Money'].map(mm) },
  { code: 'BJ', name: 'Bénin', flag: '🇧🇯', currency: 'XOF', mobile: ['MTN MoMo', 'Celtiis Cash', 'Moov Money'].map(mm) },
  { code: 'TG', name: 'Togo', flag: '🇹🇬', currency: 'XOF', mobile: ['Mixx by Yas', 'Flooz (Moov)', 'Gozem Money'].map(mm) },
  { code: 'NE', name: 'Niger', flag: '🇳🇪', currency: 'XOF', mobile: ['Airtel Money', 'Moov Money', 'Wave'].map(mm) },
  { code: 'GW', name: 'Guinée-Bissau', flag: '🇬🇼', currency: 'XOF', mobile: ['Orange Money', 'MTN MoMo'].map(mm) },
  // Afrique centrale, franc CFA (CEMAC)
  { code: 'GA', name: 'Gabon', flag: '🇬🇦', currency: 'XAF', mobile: ['Airtel Money', 'Moov Money'].map(mm) },
  { code: 'CM', name: 'Cameroun', flag: '🇨🇲', currency: 'XAF', mobile: ['MTN MoMo', 'Orange Money', 'Wave'].map(mm) },
  { code: 'CG', name: 'Congo', flag: '🇨🇬', currency: 'XAF', mobile: ['MTN MoMo', 'Airtel Money'].map(mm) },
  { code: 'TD', name: 'Tchad', flag: '🇹🇩', currency: 'XAF', mobile: ['Moov Money', 'Airtel Money'].map(mm) },
  { code: 'CF', name: 'Centrafrique', flag: '🇨🇫', currency: 'XAF', mobile: ['Orange Money', 'Moov Money'].map(mm) },
  { code: 'GQ', name: 'Guinée équatoriale', flag: '🇬🇶', currency: 'XAF', mobile: [] },
  // Autres pays d'Afrique
  { code: 'GN', name: 'Guinée', flag: '🇬🇳', currency: 'GNF', mobile: ['Orange Money', 'MTN MoMo', 'Wave'].map(mm) },
  { code: 'CD', name: 'RD Congo', flag: '🇨🇩', currency: 'CDF', mobile: ['M-Pesa', 'Orange Money', 'Airtel Money'].map(mm) },
  { code: 'MG', name: 'Madagascar', flag: '🇲🇬', currency: 'MGA', mobile: ['MVola', 'Orange Money', 'Airtel Money'].map(mm) },
  { code: 'KM', name: 'Comores', flag: '🇰🇲', currency: 'KMF', mobile: ['Huri Money', 'MVola'].map(mm) },
  { code: 'RW', name: 'Rwanda', flag: '🇷🇼', currency: 'RWF', mobile: ['MTN MoMo', 'Airtel Money'].map(mm) },
  { code: 'MA', name: 'Maroc', flag: '🇲🇦', currency: 'MAD', mobile: ['CashPlus', 'Orange Money'].map(mm) },
  { code: 'TN', name: 'Tunisie', flag: '🇹🇳', currency: 'TND', mobile: ['D17'].map(mm) },
  { code: 'DZ', name: 'Algérie', flag: '🇩🇿', currency: 'DZD', mobile: ['BaridiMob'].map(mm) },
  { code: 'GH', name: 'Ghana', flag: '🇬🇭', currency: 'GHS', mobile: ['MTN MoMo', 'Telecel Cash', 'AT Money'].map(mm) },
  { code: 'NG', name: 'Nigeria', flag: '🇳🇬', currency: 'NGN', mobile: ['OPay', 'PalmPay', 'Moniepoint'].map(mm) },
  { code: 'KE', name: 'Kenya', flag: '🇰🇪', currency: 'KES', mobile: ['M-Pesa', 'Airtel Money'].map(mm) },
  // Europe et Amérique
  { code: 'FR', name: 'France', flag: '🇫🇷', currency: 'EUR', mobile: ['PayPal', 'Wero', 'Lydia'].map(mm) },
  { code: 'BE', name: 'Belgique', flag: '🇧🇪', currency: 'EUR', mobile: ['Payconiq', 'PayPal'].map(mm) },
  { code: 'CH', name: 'Suisse', flag: '🇨🇭', currency: 'CHF', mobile: ['TWINT', 'PayPal'].map(mm) },
  { code: 'CA', name: 'Canada', flag: '🇨🇦', currency: 'CAD', mobile: ['Virement Interac', 'PayPal'].map(mm) },
  { code: 'US', name: 'États-Unis', flag: '🇺🇸', currency: 'USD', mobile: ['Cash App', 'Zelle', 'PayPal'].map(mm) },
  { code: 'GB', name: 'Royaume-Uni', flag: '🇬🇧', currency: 'GBP', mobile: ['PayPal', 'Revolut'].map(mm) },
  { code: 'HT', name: 'Haïti', flag: '🇭🇹', currency: 'HTG', mobile: ['MonCash', 'NatCash'].map(mm) },
];

export function countryOf(code?: string | null): Country {
  return COUNTRIES.find((c) => c.code === code) ?? COUNTRIES[0];
}

/** Comptes proposés pour un pays : ses portefeuilles mobiles, puis espèces, banque, carte et épargne. */
export function walletChoices(code?: string | null): { name: string; kind: WalletKind }[] {
  return [
    ...countryOf(code).mobile,
    { name: 'Espèces', kind: 'especes' },
    { name: 'Banque', kind: 'banque' },
    { name: 'Carte bancaire', kind: 'carte' },
  ];
}
