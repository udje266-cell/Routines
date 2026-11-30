import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { AmountField, TileChoice } from '@/components/inputs';
import { C, Card, Label, Screen, Status, SummaryCard } from '@/components/ui';
import { useFinance } from '@/data/finance-context';
import { currencyCode, CURRENCIES, formatDateFr, formatMoneyLong, todayLocal } from '@/domain';

/**
 * Convertisseur de devises : taux du jour (ExchangeRate-API, accès libre, mis à jour une fois par jour),
 * gardés sur le téléphone pour la journée.
 */
type Rates = { date: string; updated: string; rates: Record<string, number> };

const CODES = Object.keys(CURRENCIES);

async function loadRates(base: string): Promise<Rates> {
  const key = `mes-finances.taux.${base}`;
  const today = todayLocal();
  try {
    const cached = await SecureStore.getItemAsync(key);
    if (cached) {
      const r = JSON.parse(cached) as Rates;
      if (r.date === today) return r;
    }
  } catch {
    // cache illisible : on recharge
  }
  if (!/^[A-Z]{3}$/.test(base)) throw new Error('devise inconnue');
  // 10 secondes au plus : sinon, message « taux indisponibles » plutôt qu'un chargement sans fin.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  let d: { result?: string; rates?: Record<string, unknown>; time_last_update_utc?: string };
  try {
    const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`, { signal: ctrl.signal });
    if (!res.ok) throw new Error('taux indisponibles');
    d = await res.json();
  } finally {
    clearTimeout(timer);
  }
  if (d.result !== 'success' || !d.rates) throw new Error('taux indisponibles');
  // Seulement des taux valables (nombres finis et positifs), pour les devises proposées.
  const rates = Object.fromEntries(CODES.map((c) => [c, d.rates![c]]).filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v > 0)) as Record<string, number>;
  if (!rates[base]) throw new Error('taux indisponibles');
  const out: Rates = { date: today, updated: d.time_last_update_utc ?? '', rates };
  await SecureStore.setItemAsync(key, JSON.stringify(out)).catch(() => {});
  return out;
}

const fmt = (n: number, code: string) => {
  const c = CURRENCIES[code];
  const decimals = n < 100 && !['XOF', 'XAF', 'GNF', 'CDF', 'MGA', 'KMF', 'RWF'].includes(code) ? 2 : 0;
  const text = n > 0 && n < 1
    ? n.toLocaleString('fr-FR', { maximumSignificantDigits: 4 }) // ex. 1 F CFA = 0,001524 €
    : n.toLocaleString('fr-FR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return `${text} ${c?.long ?? code}`;
};

export default function Convertisseur() {
  const { snapshot } = useFinance();
  const mine = snapshot?.profile?.currency ?? currencyCode();
  const [from, setFrom] = useState(mine);
  const [to, setTo] = useState(mine === 'EUR' ? 'XOF' : 'EUR');
  const [amount, setAmount] = useState<number | null>(10_000);
  const [state, setState] = useState<{ base: string; rates: Rates | null; error: string | null } | null>(null);
  const rates = state?.base === from ? state.rates : null;
  const error = state?.base === from ? state.error : null;

  useEffect(() => {
    let alive = true;
    loadRates(from)
      .then((r) => alive && setState({ base: from, rates: r, error: null }))
      .catch(() => alive && setState({ base: from, rates: null, error: 'Taux du jour indisponibles : vérifiez votre connexion Internet.' }));
    return () => {
      alive = false;
    };
  }, [from]);

  const rate = rates?.rates[to];
  const options = CODES.map((c) => ({ value: c, label: `${CURRENCIES[c].name} (${CURRENCIES[c].long})`, icon: 'cash-outline' as const }));

  return (
    <Screen>
      <AmountField label={`Montant en ${CURRENCIES[from].name}`} value={amount} onChange={setAmount} />
      <TileChoice label="De" rowIcon="arrow-up-circle-outline" value={from} onChange={setFrom} options={options} />
      <View style={{ alignItems: 'center' }}>
        <Pressable onPress={() => { setFrom(to); setTo(from); }} accessibilityRole="button" accessibilityLabel="Inverser les deux devises" hitSlop={10}
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 22, backgroundColor: C.violetClair }}>
          <Text style={{ color: C.violet, fontWeight: '700', fontSize: 15 }}>⇅ Inverser</Text>
        </Pressable>
      </View>
      <TileChoice label="Vers" rowIcon="arrow-down-circle-outline" value={to} onChange={setTo} options={options} />

      {error ? <Status tone="attention">{error}</Status> : null}
      {rate && amount !== null ? (
        <SummaryCard label={`${formatMoneyLong(amount, from)} =`} amount={fmt(amount * rate, to)} tone="menthe">
          <Text style={{ fontSize: 15, color: C.texte }}>1 {CURRENCIES[from].long} = {fmt(rate, to)}</Text>
        </SummaryCard>
      ) : !error ? <Label muted>Chargement des taux du jour…</Label> : null}

      <Card>
        <Label muted>
          Taux du jour{rates?.date ? ` (${formatDateFr(rates.date)})` : ''}, mis à jour automatiquement une fois par jour. Source : ExchangeRate-API (exchangerate-api.com).
          Ce sont des taux indicatifs : votre banque ou votre service de transfert applique ses propres taux et frais.
        </Label>
      </Card>
    </Screen>
  );
}
