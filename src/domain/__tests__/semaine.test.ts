/// <reference types="jest" />
import { weekPlan } from '../semaine';

const wave = { id: 'w', name: 'Wave', kind: 'wave' as const, everyday: true, balance: 9_100 };
const transport = (d: string) => ({ id: `t${d}`, kind: 'sortie' as const, label: 'Transport', amount: 2_000, date: d, walletId: 'w' });
const salaire = { id: 's', kind: 'rentree' as const, label: 'Salaire', amount: 75_000, date: '2026-12-30', walletId: 'w', certainty: 'attendue' as const };

describe('Ma semaine', () => {
  it('9 100 F et 2 000 F de transport par jour jusqu’au vendredi : ça passe, avec le reste du soir', () => {
    const snap = { today: '2026-12-01', wallets: [wave], planned: [salaire, ...['02', '03', '04'].map((d) => transport(`2026-12-${d}`))] };
    const w = weekPlan(snap);
    expect(w.short).toBeNull();
    expect(w.plannedOut).toBe(6_000);
    expect(w.days[1].outs[0].label).toBe('Transport');
    expect(w.days.every((d) => d.evening >= 0)).toBe(true);
  });
  it('si l’argent ne suit pas : le jour et le montant qui manque', () => {
    const snap = { today: '2026-12-01', wallets: [{ ...wave, balance: 5_000 }], planned: [salaire, ...['01', '02', '03', '04'].map((d) => transport(`2026-12-${d}`))] };
    const w = weekPlan(snap);
    expect(w.short).toMatchObject({ date: '2026-12-03', amount: 1_000 });
    expect(w.days.every((d) => d.free === 0 || d.date < '2026-12-03')).toBe(true);
  });
});
