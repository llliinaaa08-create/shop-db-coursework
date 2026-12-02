import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/db';
import { courierPerformance } from '../../src/repositories/analytics/courierPerformance';
import { customerLifetimeValue } from '../../src/repositories/analytics/customerLifetimeValue';
import { frequentlyBoughtTogether } from '../../src/repositories/analytics/frequentlyBoughtTogether';
import { seedAnalyticsFixture } from '../helpers/analyticsFixture';
import { truncateAll } from '../helpers/factories';

// Набір даних і вручну порахований очікуваний результат — див. test/helpers/analyticsFixture.ts
let ctx: Awaited<ReturnType<typeof seedAnalyticsFixture>>;

beforeEach(async () => {
  await truncateAll();
  ctx = await seedAnalyticsFixture();
});
afterAll(() => prisma.$disconnect());

describe('Q3 customerLifetimeValue (CTE + CASE + RANK)', () => {
  it('сегментує клієнтів і рахує показники; клієнт лише з поверненим замовленням не потрапляє у вибірку', async () => {
    const rows = await customerLifetimeValue(10000, 2000);

    expect(rows.map((r) => r.client_id)).toEqual([ctx.x.client.client_id, ctx.y.client.client_id]);

    const [x, y] = rows;
    expect(x).toMatchObject({ order_count: 3, customer_tier: 'VIP', spend_rank: 1, customer_lifetime_days: 69 });
    expect(x.total_spent).toBeCloseTo(21800, 2); // 10500 + 1300 + 10000
    expect(x.avg_order_value).toBeCloseTo(7266.67, 2);

    expect(y).toMatchObject({ order_count: 2, customer_tier: 'Regular', spend_rank: 2, customer_lifetime_days: 42 });
    expect(y.total_spent).toBeCloseTo(9800, 2); // 9000 + 800
    expect(y.is_deactivated).toBe(false);
  });

  it('пороги сегментів параметризуються', async () => {
    const rows = await customerLifetimeValue(50000, 20000);
    expect(rows.map((r) => r.customer_tier)).toEqual(['Regular', 'Occasional']);
  });
});

describe('Q5 courierPerformance (JOIN + FILTER + RANK + HAVING)', () => {
  it('рахує показники кур\'єрів і ранжує за кількістю доставлених', async () => {
    const rows = await courierPerformance(1);
    expect(rows.map((r) => r.worker_id)).toEqual([ctx.k1.worker_id, ctx.k2.worker_id]);

    const [k1, k2] = rows;
    expect(k1).toMatchObject({ shipments_total: 3, delivered: 2, in_progress: 1, cancelled: 0, carriers_used: 1, delivery_rank: 1 });
    expect(k1.delivered_pct).toBeCloseTo(66.7, 1);
    expect(k1.avg_days_to_ship).toBeCloseTo(1.3, 1); // (1 + 2 + 1) / 3

    expect(k2).toMatchObject({ shipments_total: 2, delivered: 0, in_progress: 1, cancelled: 1, carriers_used: 2, delivery_rank: 2 });
    expect(k2.delivered_pct).toBe(0);
    expect(k2.avg_days_to_ship).toBeNull(); // у відправлень немає дати
  });

  it('HAVING відсікає кур\'єрів з малою кількістю відправлень', async () => {
    const rows = await courierPerformance(3);
    expect(rows.map((r) => r.worker_id)).toEqual([ctx.k1.worker_id]);
  });
});

describe('Q6 frequentlyBoughtTogether (самоз\'єднання + HAVING + підзапит)', () => {
  it('знаходить пари товарів, куплені разом щонайменше у двох замовленнях', async () => {
    const rows = await frequentlyBoughtTogether(2);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ product_a: 'Case', product_b: 'Glass', orders_together: 2 });
    expect(rows[0].pct_of_orders).toBeCloseTo(40, 1); // 2 із 5 врахованих замовлень
  });

  it('при мінімумі 1 повертає і рідкісні пари', async () => {
    const rows = await frequentlyBoughtTogether(1);
    expect(rows.map((r) => [r.product_a, r.product_b, r.orders_together])).toEqual([
      ['Case', 'Glass', 2],
      ['Phone', 'Case', 1],
    ]);
  });
});
