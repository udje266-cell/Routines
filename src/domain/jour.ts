import type { Francs } from './money';
import { monthPlan } from './plan-mois';
import type { Operation } from './revenus';
import type { Snapshot } from './types';

/**
 * Le budget du jour se fixe le matin et se consomme dans la journée.
 * « Il me reste aujourd'hui » = limite du jour calculée comme si rien n'avait été dépensé aujourd'hui,
 * moins les dépenses du quotidien déjà notées aujourd'hui (pas les factures prévues, dettes, crédits ou épargne).
 */
export interface TodayBudget {
  /** Limite du jour, fixée en début de journée. */
  limit: Francs;
  /** Dépenses du quotidien notées aujourd'hui. */
  spent: Francs;
  /** Ce qui reste à dépenser aujourd'hui (négatif = dépassement). */
  left: Francs;
}

export const isDailySpend = (o: Operation) =>
  o.kind === 'sortie' && !o.debtId && !o.loanId && !o.goalId && !o.recurring && !o.plannedItemId;

export function todayBudget(snap: Snapshot): TodayBudget {
  const ops = snap.operations ?? [];
  const todays = ops.filter((o) => o.date === snap.today && isDailySpend(o));
  const spent = todays.reduce((s, o) => s + o.amount + (o.fee ?? 0), 0);
  if (!todays.length) {
    const limit = monthPlan(snap).budget.today;
    return { limit, spent: 0, left: limit };
  }
  // État du matin : ces dépenses rendues aux comptes et retirées de l'historique.
  const back: Record<string, Francs> = {};
  for (const o of todays) back[o.walletId] = (back[o.walletId] ?? 0) + o.amount + (o.fee ?? 0);
  const ids = new Set(todays.map((o) => o.id));
  const morning: Snapshot = {
    ...snap,
    wallets: snap.wallets.map((w) => ({ ...w, balance: w.balance + (back[w.id] ?? 0) })),
    operations: ops.filter((o) => !ids.has(o.id)),
  };
  const limit = monthPlan(morning).budget.today;
  return { limit, spent, left: limit - spent };
}
