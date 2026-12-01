import { addDays, type CivilDate } from './dates';
import { forecast } from './forecast';
import type { Francs } from './money';
import { monthPlan } from './plan-mois';
import type { PlannedItem, Snapshot } from './types';

/**
 * « Ma semaine » : jour par jour, ce qui est déjà prévu (transport, factures…), ce qu'on peut dépenser
 * en plus, et ce qui reste le soir. Si l'argent ne suit pas, le premier jour où il manque et combien.
 */
export interface WeekDay {
  date: CivilDate;
  /** Sorties prévues ce jour-là (hors réserves internes). */
  outs: PlannedItem[];
  ins: PlannedItem[];
  /** Dépense libre possible ce jour-là, en plus du prévu. */
  free: Francs;
  /** Ce qui reste le soir si l'on suit le plan (prévu + dépense libre). */
  evening: Francs;
}

export interface WeekPlan {
  start: Francs;
  days: WeekDay[];
  /** Premier jour où, même sans aucune dépense libre, l'argent ne suffit pas. */
  short: { date: CivilDate; amount: Francs; item?: PlannedItem } | null;
  /** Total prévu sur la semaine. */
  plannedOut: Francs;
}

export function weekPlan(snap: Snapshot, length = 7): WeekPlan {
  const b = monthPlan(snap).budget;
  const fc = forecast(snap, 'standard', b.items, length + 1);
  const days: WeekDay[] = [];
  let total = fc.start.total;
  let freeSpent = 0;
  let short: WeekPlan['short'] = null;
  let plannedOut = 0;
  for (let i = 0; i < length; i++) {
    const date = addDays(snap.today, i);
    const evs = fc.events.filter((e) => e.date === date);
    for (const e of evs) {
      total = e.total;
      if (!short && e.total < 0 && e.item.kind !== 'rentree') {
        short = { date, amount: -e.total, item: e.item.id.startsWith('reserve-') ? undefined : e.item };
      }
    }
    const visible = evs.map((e) => e.item).filter((it) => !it.id.startsWith('reserve-'));
    const outs = visible.filter((it) => it.kind !== 'rentree');
    plannedOut += outs.reduce((s, it) => s + it.amount, 0);
    const seg = b.segments.find((s) => s.from <= date && date <= s.until);
    const free = short ? 0 : (seg?.perDay ?? 0);
    freeSpent += free;
    days.push({ date, outs, ins: visible.filter((it) => it.kind === 'rentree'), free, evening: total - freeSpent });
  }
  return { start: fc.start.total, days, short, plannedOut };
}
