/// <reference types="jest" />
import { monthPlan } from '../plan-mois';
import { todayBudget } from '../jour';

const w = { id: 'w', name: 'Wave', kind: 'wave' as const, everyday: true, balance: 100_000 };
const sal = { id: 's', kind: 'rentree' as const, label: 'Salaire', amount: 200_000, date: '2026-12-28', walletId: 'w', certainty: 'attendue' as const };
const base = { today: '2026-12-23', wallets: [w], planned: [sal] };

it('le budget du jour diminue de ce que je dépense aujourd’hui, sans se recalculer sur le total', () => {
  const limit = monthPlan(base).budget.today;
  const after = { ...base, wallets: [{ ...w, balance: 100_000 - 3_000 }],
    operations: [{ id: 'o', kind: 'sortie' as const, walletId: 'w', amount: 3_000, date: '2026-12-23', label: 'Repas', category: 'Nourriture' }] };
  const t = todayBudget(after);
  expect(t.limit).toBe(limit);
  expect(t.spent).toBe(3_000);
  expect(t.left).toBe(limit - 3_000);
});

it('sans dépense aujourd’hui, tout le budget du jour reste', () => {
  const t = todayBudget(base);
  expect(t.left).toBe(t.limit);
});
