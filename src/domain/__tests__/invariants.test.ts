/// <reference types="jest" />
import { advise, monthPlan, type RecurringRule, type Snapshot } from '..';

/**
 * Règles qui ne doivent jamais être violées, quel que soit le cas :
 * l'application ne conseille jamais d'épargner ou de dépenser de l'argent qui n'existe pas.
 */
const rule = (id: string, kind: 'sortie' | 'rentree', amount: number, day: number): RecurringRule => ({
  id, label: id, kind, amount, day, start: '2026-01-01', walletId: 'w', overrides: {}, settled: [],
});

function scenarios(): Snapshot[] {
  const out: Snapshot[] = [];
  for (const today of ['2026-11-03', '2026-11-16', '2026-11-29', '2026-11-30'])
    for (const balance of [0, 15_000, 60_000, 250_000])
      for (const salary of [0, 75_000, 150_000])
        for (const goalMonthly of [0, 60_000]) {
          out.push({
            today,
            wallets: [{ id: 'w', name: 'Wave', kind: 'wave', everyday: true, balance }, { id: 'e', name: 'Épargne', kind: 'epargne', everyday: false, balance: 0 }],
            planned: [],
            operations: Array.from({ length: 20 }, (_, i) => ({ id: `o${i}`, kind: 'sortie' as const, walletId: 'w', amount: 1_500, date: `2026-10-${String(10 + i).padStart(2, '0')}`, label: 'Repas' })),
            recurring: [
              rule('Loyer', 'sortie', 40_000, 5), rule('Transport', 'sortie', 20_000, 1),
              ...(salary ? [rule('Salaire', 'rentree', salary, 25)] : []),
            ],
            goals: goalMonthly ? [{ id: 'g', name: 'Coussin', target: goalMonthly * 12, date: '2027-11-30', pocketWalletId: 'e', fromWalletId: 'w', plannedDay: 28, status: 'actif' as const, movements: [] }] : [],
            debts: [{ id: 'd', direction: 'je_dois' as const, person: 'Awa', initial: 30_000, status: 'ouverte' as const, payments: [] }],
          });
        }
  return out;
}

describe('jamais de conseil impossible', () => {
  const all = scenarios();
  it.each(all.map((s, i) => [i, s] as const))('cas %i', (_, s) => {
    const p = monthPlan(s);
    const b = p.budget;
    // 1. Si l'argent manque : ni épargne, ni versement, ni dépense conseillée.
    if (b.shortage) {
      expect(b.save).toBe(0);
      expect(b.goals.possible).toBe(0);
      expect(b.today).toBe(0);
      expect(p.advice.steps.join(' ')).not.toMatch(/mettez en plus|Versez \d/);
    }
    // 2. Jamais plus d'épargne que ce que le budget permet.
    expect(b.save + b.goals.possible).toBeLessThanOrEqual(b.capacity + 1);
    expect(b.goals.possible).toBeLessThanOrEqual(b.goals.planned);
    // 3. Jamais de montant négatif proposé.
    expect(b.today).toBeGreaterThanOrEqual(0);
    for (const g of b.segments) expect(g.perDay).toBeGreaterThanOrEqual(0);
    // 4. Le conseiller ne propose ni placement ni remboursement anticipé quand l'argent manque, ni plus d'épargne que possible.
    const a = advise(s);
    if (b.shortage) expect(a.some((x) => x.id === 'placer' || x.id.startsWith('anticipe-'))).toBe(false);
    const epargne = a.find((x) => x.id === 'coupures')?.impact?.amount ?? 0;
    expect(epargne).toBeLessThanOrEqual(b.goals.possible + b.save);
  });
});
