import { segmentsOf } from './budget';
import { addDays, type CivilDate } from './dates';
import { forecast } from './forecast';
import { budgetReserves } from './plan-mois';
import { threshold, type Francs } from './money';
import { incomeStats } from './revenus';
import type { PlannedItem, Snapshot } from './types';

/**
 * « Mes projets » : pour chaque grosse dépense prévue (télévision, scolarité, voyage…), l'application regarde
 * l'argent qui arrivera d'ici là (rentrées sûres, factures et dettes déduites) et propose comment dépenser
 * jusqu'à cette date pour y arriver. Tout est recalculé à chaque saisie : une petite somme reçue réduit le manque.
 */
export interface ProjectPlan {
  item: PlannedItem;
  days: number;
  /** Ce qu'on pourra dépenser chaque jour d'ici là sans compromettre le projet (ni les factures). */
  perDay: Francs;
  /** Dépense quotidienne habituelle (moyenne des 30 derniers jours). */
  usualPerDay: Francs;
  /** Il manque cet argent même sans aucune dépense d'ici là. */
  missing: Francs;
  /** Petites sommes habituellement reçues d'ici la date (estimation). */
  expectedSmall: Francs;
  /** Première date où le projet passerait (si la date prévue ne va pas). */
  feasibleOn: CivilDate | null;
  status: 'ok' | 'serre' | 'manque';
}

const dayCount = (a: CivilDate, b: CivilDate) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;

/** Grosses dépenses prévues à la main dans les 3 prochains mois (hors factures de chaque mois). */
export function projectItems(snap: Snapshot, min: Francs = threshold(20_000)): PlannedItem[] {
  const last = addDays(snap.today, 95);
  return snap.planned
    .filter((p) => p.kind === 'sortie' && p.amount >= min && p.date >= snap.today && p.date <= last)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function projectPlan(snap: Snapshot, item: PlannedItem, reserves: PlannedItem[] = []): ProjectPlan {
  const horizon = dayCount(snap.today, item.date) + 1;
  // Mêmes réserves que l'accueil (dettes, sorties avant la paie…) : les deux disent toujours la même chose.
  const fc = forecast(snap, 'standard', reserves, Math.max(horizon, 2));
  const upTo = fc.events.filter((e) => e.date <= item.date);
  // Le plus bas d'ici la date du projet, sans aucune dépense du quotidien.
  const low = upTo.reduce((m, e) => Math.min(m, e.total), fc.start.total);
  const missing = Math.max(0, -low);
  const segs = missing > 0 ? [] : segmentsOf(fc, snap.today, item.date);
  const perDay = segs.length ? Math.min(...segs.map((g) => g.perDay)) : 0;

  const recent = (snap.operations ?? []).filter((o) => o.kind === 'sortie' && !o.debtId && !o.loanId && !o.recurring && !o.plannedItemId
    && o.date > addDays(snap.today, -30) && o.date <= snap.today);
  const usualPerDay = Math.round(recent.reduce((s, o) => s + o.amount, 0) / 30);
  const days = dayCount(snap.today, item.date);
  const expectedSmall = Math.round((incomeStats(snap.operations ?? [], snap.today, snap.today).smallMonthly / 30) * days);

  // Si la date ne va pas : premier jour (dans les 3 mois) où le projet passerait, rythme habituel compris.
  let feasibleOn: CivilDate | null = null;
  if (missing > 0 || perDay < usualPerDay) {
    const moved = { ...snap, planned: snap.planned.filter((p) => p.id !== item.id) };
    for (let d = addDays(item.date, 1); d <= addDays(snap.today, 95); d = addDays(d, 1)) {
      const f = forecast(moved, 'standard', [...reserves, { ...item, date: d }], dayCount(snap.today, d) + 1);
      const lo = f.events.filter((e) => e.date <= d).reduce((m, e) => Math.min(m, e.total), f.start.total);
      if (lo - usualPerDay * dayCount(snap.today, d) >= 0) {
        feasibleOn = d;
        break;
      }
    }
  }
  const status = missing > 0 ? 'manque' : perDay < usualPerDay ? 'serre' : 'ok';
  return { item, days, perDay, usualPerDay, missing, expectedSmall, feasibleOn, status };
}

export function projectPlans(snap: Snapshot): ProjectPlan[] {
  const items = projectItems(snap).slice(0, 3);
  if (!items.length) return [];
  const reserves = budgetReserves(snap);
  return items.map((p) => projectPlan(snap, p, reserves));
}

/** Le conseil, en phrases simples. */
export function projectAdvice(p: ProjectPlan, fmt: (n: Francs) => string): string[] {
  const jm = (d: CivilDate) => `${d.slice(8)}-${d.slice(5, 7)}`;
  const when = jm(p.item.date);
  if (p.status === 'ok')
    return [`Ça passe : jusqu’au ${when}, vous pouvez dépenser jusqu’à ${fmt(p.perDay)} par jour et payer « ${p.item.label} ».`];
  if (p.status === 'serre')
    return [
      `Ce sera serré : pour payer « ${p.item.label} » le ${when}, dépensez au plus ${fmt(p.perDay)} par jour d’ici là (d’habitude, vous dépensez environ ${fmt(p.usualPerDay)} par jour).`,
      p.feasibleOn ? `Sinon, à votre rythme habituel, ce serait possible à partir du ${jm(p.feasibleOn)}.` : 'Notez chaque petite somme reçue : elle vous donne de la marge.',
    ];
  const lines = [`Il manque ${fmt(p.missing)} pour payer « ${p.item.label} » le ${when}, même sans rien dépenser d’autre d’ici là.`];
  if (p.expectedSmall >= p.missing && p.expectedSmall > 0) {
    const pct = Math.min(100, Math.ceil((p.missing / p.expectedSmall) * 100));
    lines.push(`Vos petites sommes habituelles (environ ${fmt(p.expectedSmall)} d’ici le ${when}) peuvent combler le manque : gardez-en ${pct} % à chaque fois, et dépensez le moins possible.`);
  } else {
    lines.push(p.expectedSmall > 0
      ? `Vos petites sommes habituelles (environ ${fmt(p.expectedSmall)} d’ici là) ne suffiront pas à elles seules.`
      : 'Chaque petite somme reçue réduit le manque : notez-la tout de suite.');
    lines.push(p.feasibleOn
      ? `Le plus sûr : reporter l’achat au ${jm(p.feasibleOn)}, ou chercher moins cher, ou payer en plusieurs fois.`
      : 'Le plus sûr : chercher moins cher, payer en plusieurs fois, ou reporter l’achat.');
  }
  return lines;
}
