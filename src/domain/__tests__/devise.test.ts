/// <reference types="jest" />
import { formatFcfa, formatMoneyLong, parseFcfa, setCurrency } from '..';

afterEach(() => setCurrency('XOF'));

it('montants dans la devise du compte', () => {
  expect(formatFcfa(30_000)).toBe('30 000 F');
  expect(formatMoneyLong(15_000)).toBe('15 000 F CFA');
  setCurrency('EUR');
  expect(formatFcfa(1_250)).toBe('1 250 €');
  setCurrency('NGN');
  expect(formatMoneyLong(-500)).toBe('−500 ₦');
  expect(parseFcfa('2 500 ₦')).toBe(2_500);
  expect(parseFcfa('30 000 F CFA')).toBe(30_000);
});
