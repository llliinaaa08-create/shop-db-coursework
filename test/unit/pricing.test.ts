import { describe, expect, it } from 'vitest';
import { calculateOrderTotals, centsToDecimalString, decimalToCents } from '../../src/pricing';

describe('calculateOrderTotals', () => {
  it('рахує суму без знижки', () => {
    const totals = calculateOrderTotals(
      [
        { unitPriceCents: 100_000, quantity: 2 },
        { unitPriceCents: 25_050, quantity: 1 },
      ],
      0,
    );
    expect(totals).toEqual({ subtotalCents: 225_050, discountCents: 0, totalCents: 225_050 });
  });

  it('застосовує відсоток знижки з округленням до копійки', () => {
    const totals = calculateOrderTotals(
      [
        { unitPriceCents: 100_000, quantity: 2 },
        { unitPriceCents: 25_050, quantity: 1 },
      ],
      10,
    );
    expect(totals.discountCents).toBe(22_505);
    expect(totals.totalCents).toBe(202_545);
  });

  it('знижка 100% дає нульову суму', () => {
    expect(calculateOrderTotals([{ unitPriceCents: 999, quantity: 3 }], 100).totalCents).toBe(0);
  });

  it('порожній список позицій дає нуль', () => {
    expect(calculateOrderTotals([], 20)).toEqual({ subtotalCents: 0, discountCents: 0, totalCents: 0 });
  });

  it('не має похибок float (0.1 + 0.2)', () => {
    const totals = calculateOrderTotals(
      [
        { unitPriceCents: 10, quantity: 1 },
        { unitPriceCents: 20, quantity: 1 },
      ],
      0,
    );
    expect(totals.totalCents).toBe(30);
  });

  it.each([-1, 101, 5.5, Number.NaN])('відхиляє некоректну знижку %s', (discount) => {
    expect(() => calculateOrderTotals([{ unitPriceCents: 100, quantity: 1 }], discount)).toThrow(RangeError);
  });
});

describe('centsToDecimalString / decimalToCents', () => {
  it.each([
    [0, '0.00'],
    [5, '0.05'],
    [100, '1.00'],
    [202_545, '2025.45'],
    [9_999_999_999, '99999999.99'],
  ])('%i копійок -> "%s"', (cents, expected) => {
    expect(centsToDecimalString(cents)).toBe(expected);
  });

  it('відхиляє від\'ємні та дробові значення', () => {
    expect(() => centsToDecimalString(-1)).toThrow(RangeError);
    expect(() => centsToDecimalString(1.5)).toThrow(RangeError);
  });

  it('перетворення в обидва боки узгоджене', () => {
    expect(decimalToCents('2025.45')).toBe(202_545);
    expect(decimalToCents(19.99)).toBe(1999);
    expect(centsToDecimalString(decimalToCents('123.40'))).toBe('123.40');
  });
});
