import { describe, expect, it } from 'vitest';
import { ORDER_STATUSES } from '../../src/domain';
import type { OrderStatus } from '../../src/domain';
import { InvalidTransitionError } from '../../src/errors';
import { allowedTransitions, assertTransition, canTransition } from '../../src/orderStateMachine';

describe('автомат статусів замовлення', () => {
  const allowed: [OrderStatus, OrderStatus][] = [
    ['confirmed', 'processing'],
    ['confirmed', 'cancelled'],
    ['processing', 'shipped'],
    ['processing', 'cancelled'],
    ['shipped', 'delivered'],
    ['delivered', 'refunded'],
  ];

  it.each(allowed)('дозволяє %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
    expect(() => assertTransition(from, to)).not.toThrow();
  });

  it('усі інші переходи заборонені (повний перебір 6x6)', () => {
    const allowedKeys = new Set(allowed.map(([a, b]) => `${a}>${b}`));
    for (const from of ORDER_STATUSES) {
      for (const to of ORDER_STATUSES) {
        expect(canTransition(from, to), `${from} -> ${to}`).toBe(allowedKeys.has(`${from}>${to}`));
      }
    }
  });

  it('кінцеві статуси не мають виходів', () => {
    expect(allowedTransitions('cancelled')).toEqual([]);
    expect(allowedTransitions('refunded')).toEqual([]);
  });

  it('відправлене замовлення скасувати не можна', () => {
    expect(() => assertTransition('shipped', 'cancelled')).toThrow(InvalidTransitionError);
  });

  it('повідомлення помилки містить обидва статуси', () => {
    expect(() => assertTransition('confirmed', 'delivered')).toThrow(/confirmed -> delivered/);
  });
});
