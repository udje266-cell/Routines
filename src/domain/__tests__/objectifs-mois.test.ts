/// <reference types="jest" />
import { goalSchedule } from '../objectifs';

it('versement du mois déjà fait : le suivant passe au mois prochain', () => {
  const g = { id: 'g', name: 'Coussin', target: 180_000, date: '2027-01-31', plannedDay: 30, status: 'actif',
    pocketWalletId: 'ep', movements: [{ id: 'm', amount: 60_000, date: '2026-11-30' }] } as never;
  const s = goalSchedule(g, '2026-11-30');
  expect(s.installments[0].date).toBe('2026-12-30');
  expect(s.installments.reduce((t, i) => t + i.amount, 0)).toBe(120_000);
});
