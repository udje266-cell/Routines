import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Choice, Label, Screen, Status, Title } from '@/components/ui';
import { AmountField } from '@/components/inputs';
import { useFinance } from '@/data/finance-context';
import {
  adviseSavings, currentCycle, formatDateFr, formatFcfa, incomeStats, parseFcfa, progressOf, REPERES_ABIDJAN, simulateScenario,
  spendingPace, upcomingEssentials,
  monthPlan,
} from '@/domain';

const n = (t: string) => parseFcfa(t) ?? 0;

export default function MonBudget() {
  const { snapshot } = useFinance();
  const today = snapshot?.today ?? '2026-11-12';
  const { start: cycleStart, end: cycleEnd } = snapshot ? currentCycle(snapshot) : { start: today, end: today };

  // Valeurs réelles tirées des opérations enregistrées ; modifiables pour simuler d'autres hypothèses.
  const stats = useMemo(() => incomeStats(snapshot?.operations ?? [], today, cycleStart), [snapshot, today, cycleStart]);
  const realEssentials = snapshot ? upcomingEssentials(snapshot) : 0;
  // Le budget réel (même calcul que l'accueil), pour comparer la simulation à la réalité.
  const real = useMemo(() => (snapshot ? monthPlan(snapshot).budget : null), [snapshot]);
  const [income, setIncome] = useState(String(stats.mainMonthly || ''));
  const [small, setSmall] = useState(String(stats.smallMonthly || ''));
  const [essentials, setEssentials] = useState(String(realEssentials || ''));
  const [plannedSpend, setPlannedSpend] = useState(String(Math.max(0, stats.mainMonthly - realEssentials) || ''));
  const [months, setMonths] = useState<'6' | '12' | '24'>('12');
  const [rate, setRate] = useState('20');
  const [daily, setDaily] = useState('5 000');

  const advice = useMemo(
    () => adviseSavings({
      today, income: n(income), smallIncome: n(small), essentials: n(essentials),
      goals: (snapshot?.goals ?? []).filter((g) => g.status === 'actif')
        .map((g) => ({ id: g.id, name: g.name, target: g.target, saved: progressOf(g), date: g.date })),
    }),
    [snapshot, today, income, small, essentials],
  );

  const pace = useMemo(() => {
    if (!stats.cycleSpends.length) return null;
    return spendingPace({
      today, cycleStart, cycleEnd, plannedSpend: n(plannedSpend), spends: stats.cycleSpends, extraIncomes: stats.cycleSmallIncomes,
    });
  }, [today, cycleStart, cycleEnd, plannedSpend, stats]);

  const scenario = useMemo(
    () => simulateScenario({
      months: +months, income: n(income), smallIncome: n(small), essentials: n(essentials),
      dailySpend: n(daily), savingsRate: Math.min(100, n(rate)) / 100, monthlyInflation: REPERES_ABIDJAN.inflationAnnuelle / 12,
    }),
    [months, income, small, essentials, daily, rate],
  );
  const last = scenario.at(-1)!;
  const deficitMonths = scenario.filter((m) => m.balance < 0).length;

  return (
    <Screen>
      <Title>Mon budget</Title>
      <Button variant="secondaire" label="Cycle et enveloppes (plafonds, budget plaisir)" onPress={() => router.push('/enveloppes')} />
      <Card>
        <Label muted>Prérempli avec la moyenne de vos 3 derniers mois et les charges prévues sur 30 jours. Modifiez pour simuler.</Label>
        <AmountField label="Revenu principal par mois (F)" value={parseFcfa(income)} onChange={(v) => setIncome(v === null ? '' : String(v))} />
        <AmountField label="Petites sommes reçues par mois (environ)" value={parseFcfa(small)} onChange={(v) => setSmall(v === null ? '' : String(v))} />
        <AmountField label="Charges essentielles par mois (loyer, factures, transport, repas)" value={parseFcfa(essentials)} onChange={(v) => setEssentials(v === null ? '' : String(v))} />
        <Label muted>
          Repères Abidjan : woro-woro {REPERES_ABIDJAN.trajet.woroWoro.join('–')} F le trajet, repas local
          {' '}{formatFcfa(REPERES_ABIDJAN.repasLocal.yopougon)}–{formatFcfa(REPERES_ABIDJAN.repasLocal.cocody)}, studio Cocody/Riviera
          {' '}{REPERES_ABIDJAN.loyerStudio['Cocody/Riviera'].map((n) => formatFcfa(n, 'XOF')).join('–')}.
        </Label>
      </Card>

      <Card tone="ok">
        <Label muted>Épargne conseillée pour ces chiffres (simulation)</Label>
        <Title>{formatFcfa(advice.recommended)} / mois</Title>
        {real ? <Label>Avec vos vrais chiffres, ce mois-ci : {real.shortage ? 'rien (l’argent manque déjà pour vos factures)' : formatFcfa(real.goals.possible + real.save)}.</Label> : null}
        <Label>Minimum à tenir : {formatFcfa(advice.minimum)} · reste à vivre : {formatFcfa(advice.leftToLive)}</Label>
        <Status tone="attention">
          Règle des petites coupures : mettez {Math.round(advice.smallIncomeRule.rate * 100)} % de côté dès réception, soit ~{formatFcfa(advice.smallIncomeRule.monthly)} / mois.
        </Status>
        {advice.plans.map((p) => (
          <Label key={p.goal.id}>{p.goal.name} : {formatFcfa(p.goal.target)} avant le {formatDateFr(p.suggestedDate ?? p.goal.date)} → {formatFcfa(p.monthly)} / mois</Label>
        ))}
        {advice.notes.map((t) => <Label key={t} muted>{t}</Label>)}
      </Card>

      <Card tone={pace?.status === 'derapage' ? 'risque' : pace?.status === 'attention' ? 'attention' : undefined}>
        <Label muted>Mon rythme ce mois-ci ({formatDateFr(cycleStart)} → {formatDateFr(cycleEnd)})</Label>
        <AmountField label="Ce que je veux dépenser au quotidien ce mois-ci" value={parseFcfa(plannedSpend)} onChange={(v) => setPlannedSpend(v === null ? '' : String(v))} />
        {pace ? (
          <>
            <Label>Dépensé ce mois : {formatFcfa(pace.spent)} · revenu principal reçu : {formatFcfa(stats.cycleMain)}</Label>
            <Label>{pace.smallIncome.count} petites sommes reçues ce mois, soit {formatFcfa(pace.smallIncome.total)} au total.</Label>
            <Status tone={pace.status === 'dans_le_plan' ? 'ok' : pace.status === 'attention' ? 'attention' : 'risque'}>
              À ce rythme : {formatFcfa(pace.projectedSpend)} dépensés en fin de mois
              {pace.overrun ? `, soit ${formatFcfa(pace.overrun)} de plus que prévu.` : '.'}
            </Status>
            <Label>Pour tenir ce montant : {formatFcfa(pace.dailyAllowance)} par jour jusqu’à la fin du mois.</Label>
            {real ? <Label muted>Votre vraie limite aujourd’hui (factures, dettes et épargne gardées) : {formatFcfa(real.today)}.</Label> : null}
          </>
        ) : <Label muted>Enregistrez vos dépenses avec « Ajouter » pour voir votre projection de fin de mois.</Label>}
      </Card>

      <Card>
        <Label muted>Simulateur de scénario</Label>
        <Choice label="Durée" value={months} onChange={setMonths} options={[{ value: '6', label: '6 mois' }, { value: '12', label: '12 mois' }, { value: '24', label: '24 mois' }]} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}><AmountField label="Épargne (%)" value={parseFcfa(rate)} onChange={(v) => setRate(v === null ? '' : String(v))} /></View>
          <View style={{ flex: 1 }}><AmountField label="Dépenses par jour" value={parseFcfa(daily)} onChange={(v) => setDaily(v === null ? '' : String(v))} /></View>
        </View>
        <Title>{formatFcfa(last.cumulativeSavings)} épargnés en {months} mois</Title>
        {deficitMonths ? (
          <Status tone="risque">{deficitMonths} mois en découvert : {formatFcfa(-Math.min(...scenario.map((m) => m.balance)))} au pire.</Status>
        ) : <Status tone="ok">Aucun mois en découvert (inflation {REPERES_ABIDJAN.inflationAnnuelle * 100} %/an incluse).</Status>}
        {scenario.filter((m) => m.month % (+months / 6) === 0).map((m) => (
          <Label key={m.month}>Mois {m.month} · dépenses {formatFcfa(m.spend)} · solde {formatFcfa(m.balance)} · épargne {formatFcfa(m.cumulativeSavings)}</Label>
        ))}
      </Card>
    </Screen>
  );
}
