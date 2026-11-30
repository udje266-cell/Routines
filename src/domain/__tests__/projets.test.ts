/// <reference types="jest" />
import { formatFcfa, projectAdvice, projectPlan, type Snapshot } from '..';

// Exemple : télévision 195 000 F le 13-12, 150 000 F attendus le 05-12, 30 000 F aujourd'hui.
const base = (balance: number, small = 0): Snapshot => ({
  today: '2026-11-30',
  wallets: [{ id: 'w', name: 'Wave', kind: 'wave', everyday: true, balance }],
  planned: [
    { id: 'tv', kind: 'sortie', label: 'Télévision', amount: 195_000, date: '2026-12-13', walletId: 'w' },
    { id: 'in', kind: 'rentree', label: 'Client', amount: 150_000, date: '2026-12-05', walletId: 'w', certainty: 'attendue' },
  ],
  operations: [
    ...Array.from({ length: 30 }, (_, i) => ({ id: `d${i}`, kind: 'sortie' as const, walletId: 'w', amount: 1_000, date: `2026-11-${String(i + 1).padStart(2, '0')}`, label: 'Repas' })),
    ...(small ? Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, kind: 'rentree' as const, walletId: 'w', amount: small, date: `2026-11-${String(i * 4 + 2).padStart(2, '0')}`, label: 'Petite somme', incomeType: 'petite' as const })) : []),
  ],
});

it('il manque : le dire, et proposer comment s’en sortir', () => {
  const p = projectPlan(base(30_000), base(30_000).planned[0]);
  expect(p.status).toBe('manque');
  expect(p.missing).toBe(15_000);
  expect(projectAdvice(p, formatFcfa).join(' ')).toMatch(/Il manque 15.000.F/);
});

it('les petites sommes peuvent combler : quelle part garder', () => {
  const s = base(30_000, 8_000);
  const p = projectPlan(s, s.planned[0]);
  expect(p.expectedSmall).toBeGreaterThan(15_000);
  expect(projectAdvice(p, formatFcfa)[1]).toMatch(/gardez-en \d+ %/);
});

it('serré : limite par jour jusqu’à l’achat', () => {
  const p = projectPlan(base(55_000), base(55_000).planned[0]);
  expect(p.status).toBe('serre');
  expect(p.perDay).toBe(Math.floor(10_000 / 14));
});

it('ça passe', () => {
  const p = projectPlan(base(120_000), base(120_000).planned[0]);
  expect(p.status).toBe('ok');
});
