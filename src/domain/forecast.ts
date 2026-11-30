import { addDays, type CivilDate } from './dates';
import type { Francs } from './money';
import { loanToPlanned } from './credit';
import { debtShares, debtsToPlanned } from './dettes';
import { goalsToPlanned } from './objectifs';
import { recurringToPlanned } from './recurrence';
import type { ForecastView, PlannedItem, Snapshot, Wallet } from './types';

/** Toutes les échéances : saisies, dépenses mensuelles, dettes datées et versements d'épargne prévus. */
export function allPlanned(snap: Snapshot): PlannedItem[] {
  return [
    ...snap.planned,
    ...recurringToPlanned(snap.recurring ?? [], snap.today, addDays(snap.today, PLAN_DAYS - 1)),
    ...debtsToPlanned(snap.debts ?? [], snap.wallets.find((w) => w.everyday)?.id),
    ...(snap.loans ?? []).filter((l) => l.status === 'en_cours').flatMap((l) => loanToPlanned(l, l.paid, l.extras)),
    ...goalsToPlanned(snap.goals ?? [], snap.today),
  ];
}

export const HORIZON_DAYS = 60;
/** Échéances calculées sur un peu plus de 3 mois : on peut planifier le mois en cours et les deux suivants. */
export const PLAN_DAYS = 100;

export interface ForecastEvent {
  item: PlannedItem;
  /** Date effective (une sortie échue non réglée est ramenée à aujourd'hui). */
  date: CivilDate;
  overdue: boolean;
  balances: Record<string, Francs>;
  total: Francs;
}

export interface Forecast {
  view: ForecastView;
  from: CivilDate;
  to: CivilDate;
  start: { balances: Record<string, Francs>; total: Francs };
  events: ForecastEvent[];
  /** Rentrées en retard, sorties de la projection jusqu'à confirmation ou replanification. */
  lateIncomes: PlannedItem[];
  /** Rentrées écartées de cette vue (incertaines, ou toutes en vue prudente). */
  excludedIncomes: PlannedItem[];
}

export function totalOf(wallets: Wallet[], balances: Record<string, Francs>): Francs {
  return wallets.filter((w) => w.everyday).reduce((s, w) => s + (balances[w.id] ?? 0), 0);
}

const isOutflow = (i: PlannedItem) => i.kind === 'sortie' || i.kind === 'transfert';

/**
 * Projection sur `horizon` jours à partir de l'état réel.
 * Règles : une rentrée future ne touche jamais le réel ; le même jour, les sorties passent avant
 * les rentrées, sauf sortie explicitement financée par une rentrée du jour en vue standard.
 */
// Mémoire des prévisions sans ajout (les plus demandées), pour un même état des données.
const fcCache = new WeakMap<Snapshot, Map<string, Forecast>>();

export function forecast(
  snap: Snapshot,
  view: ForecastView = 'standard',
  extra: PlannedItem[] = [],
  horizon: number = HORIZON_DAYS,
): Forecast {
  if (extra.length) return computeForecast(snap, view, extra, horizon);
  let m = fcCache.get(snap);
  if (!m) fcCache.set(snap, (m = new Map()));
  const key = `${view}|${horizon}`;
  const hit = m.get(key);
  if (hit) return hit;
  const f = computeForecast(snap, view, extra, horizon);
  m.set(key, f);
  return f;
}

function computeForecast(snap: Snapshot, view: ForecastView, extra: PlannedItem[], horizon: number): Forecast {
  const from = snap.today;
  const to = addDays(from, horizon - 1);
  const balances: Record<string, Francs> = {};
  for (const w of snap.wallets) balances[w.id] = w.balance;

  const lateIncomes: PlannedItem[] = [];
  const excludedIncomes: PlannedItem[] = [];
  const kept: { item: PlannedItem; date: CivilDate; overdue: boolean; idx: number }[] = [];

  [...allPlanned(snap), ...extra].forEach((item, idx) => {
    if (item.kind === 'rentree') {
      if (item.date < from) return void lateIncomes.push(item);
      if (view === 'prudente' || item.certainty === 'incertaine') return void excludedIncomes.push(item);
      if (item.date > to) return;
      kept.push({ item, date: item.date, overdue: false, idx });
      return;
    }
    const overdue = item.date < from;
    const date = overdue ? from : item.date;
    if (date > to) return;
    kept.push({ item, date, overdue, idx });
  });

  const includedIncomes = new Set(kept.filter((k) => k.item.kind === 'rentree').map((k) => k.item.id));
  const rank = (k: (typeof kept)[number]) => {
    if (!isOutflow(k.item)) return 1;
    const f = k.item.fundedByIncomeId;
    if (view === 'standard' && f && includedIncomes.has(f)) {
      const inc = kept.find((x) => x.item.id === f);
      if (inc && inc.date === k.date) return 2;
    }
    return 0;
  };
  kept.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : rank(a) - rank(b) || a.idx - b.idx));

  const start = { balances: { ...balances }, total: totalOf(snap.wallets, balances) };
  const events: ForecastEvent[] = kept.map(({ item, date, overdue }) => {
    if (item.kind === 'rentree') balances[item.walletId] = (balances[item.walletId] ?? 0) + item.amount;
    else {
      balances[item.walletId] = (balances[item.walletId] ?? 0) - item.amount;
      if (item.kind === 'transfert' && item.toWalletId)
        balances[item.toWalletId] = (balances[item.toWalletId] ?? 0) + item.amount;
    }
    return { item, date, overdue, balances: { ...balances }, total: totalOf(snap.wallets, balances) };
  });

  return { view, from, to, start, events, lateIncomes, excludedIncomes };
}

/** Solde minimal atteint chaque jour (intra-journalier), pour un portefeuille ou le total ('*'). */
export function dailyMinimum(fc: Forecast, key: string): Map<CivilDate, Francs> {
  const pick = (b: Record<string, Francs>, t: Francs) => (key === '*' ? t : b[key] ?? 0);
  const out = new Map<CivilDate, Francs>();
  let current = pick(fc.start.balances, fc.start.total);
  let ei = 0;
  for (let d = fc.from; d <= fc.to; d = addDays(d, 1)) {
    let min = current;
    while (ei < fc.events.length && fc.events[ei].date === d) {
      current = pick(fc.events[ei].balances, fc.events[ei].total);
      min = Math.min(min, current);
      ei++;
    }
    out.set(d, min);
  }
  return out;
}

export interface Margin {
  /** Plus bas total disponible prévu avant la prochaine rentrée datée (ou sur tout l'horizon). */
  amount: Francs;
  nextIncome: PlannedItem | null;
  /** Vrai si aucune rentrée datée et attendue n'est connue. */
  missingIncomeDate: boolean;
}

/**
 * La « paie » qui borne le calcul du jour : le prochain revenu de chaque mois (salaire), sinon la prochaine rentrée.
 * Les autres rentrées sûres d'ici là (argent attendu « oui, à cette date ») comptent dans le calcul, à leur date.
 */
function mainIncomeIndex(fc: Forecast): number {
  // Une rentrée qui arrive aujourd'hui compte déjà comme fonds : la borne est la suivante.
  const after = (e: ForecastEvent) => e.item.kind === 'rentree' && e.date > fc.from;
  const salary = fc.events.findIndex((e) => after(e) && !!e.item.recurring);
  return salary !== -1 ? salary : fc.events.findIndex(after);
}

/** Marge affichée sur « Aujourd'hui » : jusqu'à la prochaine rentrée datée (vue standard). */
export function marginUntilNextIncome(snap: Snapshot): Margin {
  const fc = forecast(snap, 'standard');
  const idx = mainIncomeIndex(fc);
  const scope = idx === -1 ? fc.events : fc.events.slice(0, idx);
  const amount = scope.reduce((m, e) => Math.min(m, e.total), fc.start.total);
  return {
    amount,
    nextIncome: idx === -1 ? null : fc.events[idx].item,
    missingIncomeDate: idx === -1,
  };
}

/** Charges des 30 prochains jours (sorties prévues hors épargne) : estimation des charges essentielles du mois. */
export function upcomingEssentials(snap: Snapshot): Francs {
  const end = addDays(snap.today, 29);
  return allPlanned(snap)
    .filter((p) => p.kind === 'sortie' && p.source !== 'achat' && p.date <= end)
    .reduce((s, p) => s + p.amount, 0);
}

export interface SafeToSpend {
  /** Ce qu'on peut dépenser par jour d'ici la prochaine paie sans compromettre aucune facture. */
  perDay: Francs;
  /** Reste après toutes les sorties prévues avant la prochaine paie (négatif = il manque de l'argent). */
  afterBills: Francs;
  /** Part des dettes mise de côté d'ici la paie (dettes sans date, sans compte, ou dues plus tard). */
  debtReserve: Francs;
  /** Tout ce qui part en dettes d'ici la paie : remboursements datés du calendrier + part réservée. */
  debtTotal: Francs;
  /** Jours couverts (aujourd'hui inclus) jusqu'à la veille de la prochaine paie, ou fin de l'horizon. */
  days: number;
  until: CivilDate;
  nextIncome: PlannedItem | null;
}

/**
 * « Je peux dépenser aujourd'hui » : le plus bas solde prévu avant la prochaine rentrée datée
 * (factures, crédits, épargne prévue déjà retirés), réparti sur les jours restants.
 */
export function safeToSpend(snap: Snapshot, fallbackEnd?: CivilDate): SafeToSpend {
  const m = marginUntilNextIncome(snap);
  const until = m.nextIncome ? addDays(m.nextIncome.date, -1) : fallbackEnd ?? addDays(snap.today, 29);
  const days = Math.max(1, Math.round((Date.parse(until) - Date.parse(snap.today)) / 86_400_000) + 1);
  // Dettes déjà dans la prévision avant la paie (datées, avec un compte) : déjà retirées de la marge.
  const debtReserve = debtShares(snap.debts ?? [], snap.today, until, (d) => !!(d.dueDate && (d.walletId || snap.wallets.some((w) => w.everyday)) && d.dueDate <= until))
    .reduce((s, d) => s + d.thisMonth, 0);
  const afterBills = m.amount - debtReserve;
  // Par jour : la somme qu'on peut dépenser chaque jour sans qu'aucune facture d'ici la paie ne manque.
  // L'argent attendu sûr ne sert qu'à partir de sa date : avant, on ne compte que ce qu'on a.
  const fc = forecast(snap, 'standard');
  const dayCount = (d: CivilDate) => Math.max(1, Math.round((Date.parse(d) - Date.parse(snap.today)) / 86_400_000) + 1);
  let perDay = Infinity;
  let last = fc.start.total;
  for (const e of fc.events) {
    if (e.date > until) break;
    // Dépenses du quotidien jusqu'à la veille de l'événement si c'est une rentrée (elle arrive dans la journée), le jour même sinon.
    const before = e.item.kind === 'rentree' ? dayCount(e.date) - 1 : dayCount(e.date);
    // Avant une rentrée, il faut tenir avec ce qu'on avait ; après une sortie, avec ce qui reste.
    const funds = e.item.kind === 'rentree' ? last : e.total;
    if (before > 0) perDay = Math.min(perDay, (funds - debtReserve) / before);
    last = e.total;
  }
  perDay = Math.min(perDay, (last - debtReserve) / days);
  const debtDated = fc.events.filter((e) => e.date <= until && e.item.kind === 'sortie' && e.item.source === 'dette').reduce((s, e) => s + e.item.amount, 0);
  return { perDay: Math.max(0, Math.floor(perDay)), afterBills, debtReserve, debtTotal: debtDated + debtReserve, days, until, nextIncome: m.nextIncome };
}
