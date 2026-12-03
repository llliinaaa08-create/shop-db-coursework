import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/db';
import { ValidationError } from '../../src/errors';
import { monthlyRevenueTrend } from '../../src/repositories/analytics/monthlyRevenueTrend';
import { revenueByCategoryMonth } from '../../src/repositories/analytics/revenueByCategoryMonth';
import { topProductsPerCategory } from '../../src/repositories/analytics/topProductsPerCategory';
import { seedAnalyticsFixture } from '../helpers/analyticsFixture';
import { truncateAll } from '../helpers/factories';

beforeEach(async () => {
  await truncateAll();
  await seedAnalyticsFixture();
});
afterAll(() => prisma.$disconnect());

describe('Q1 revenueByCategoryMonth (GROUP BY + HAVING + JOIN)', () => {
  it('рахує виручку за категоріями та місяцями без скасованих і повернених замовлень', async () => {
    const rows = await revenueByCategoryMonth(0);

    expect(rows.map((r) => [r.sales_month, r.category, r.order_count, r.units_sold, r.net_revenue])).toEqual([
      ['2026-03', 'Phones', 1, 1, 10000],
      ['2026-03', 'Accessories', 1, 2, 800],
      ['2026-02', 'Accessories', 1, 3, 1300],
      ['2026-01', 'Phones', 2, 2, 19000], // 10000 + 10000 * 0.9
      ['2026-01', 'Accessories', 1, 1, 500],
    ]);
  });

  it('HAVING відсікає групи з виручкою нижче порогу', async () => {
    const rows = await revenueByCategoryMonth(1000);
    expect(rows.map((r) => [r.sales_month, r.category])).toEqual([
      ['2026-03', 'Phones'],
      ['2026-02', 'Accessories'],
      ['2026-01', 'Phones'],
    ]);
  });

  it('відхиляє від\'ємний поріг', () => {
    expect(() => revenueByCategoryMonth(-1)).toThrow(ValidationError);
  });
});

describe('Q2 topProductsPerCategory (CTE + ROW_NUMBER + SUM OVER PARTITION)', () => {
  it('повертає лідера кожної категорії з часткою в категорії', async () => {
    const rows = await topProductsPerCategory(1);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ category_name: 'Accessories', rank_in_category: 1, product_name: 'Case', units_sold: 4 });
    expect(rows[0].revenue).toBeCloseTo(2000, 2);
    expect(rows[0].share_of_category_pct).toBeCloseTo(76.9, 1); // 2000 / 2600
    expect(rows[1]).toMatchObject({ category_name: 'Phones', product_name: 'Phone', units_sold: 3 });
    expect(rows[1].share_of_category_pct).toBeCloseTo(100, 1);
  });

  it('при topN = 2 додає друге місце в категорії', async () => {
    const rows = await topProductsPerCategory(2);
    const second = rows.find((r) => r.rank_in_category === 2);
    expect(second).toMatchObject({ category_name: 'Accessories', product_name: 'Glass', units_sold: 2 });
    expect(second?.share_of_category_pct).toBeCloseTo(23.1, 1); // 600 / 2600
  });
});

describe('Q4 monthlyRevenueTrend (LAG + накопичувальна SUM OVER)', () => {
  it('показує зміну до попереднього місяця, тренд і наростаючий підсумок', async () => {
    const rows = await monthlyRevenueTrend();

    expect(rows.map((r) => r.sales_month)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(rows.map((r) => r.revenue)).toEqual([19500, 1300, 10800]);
    expect(rows.map((r) => r.order_count)).toEqual([2, 1, 2]);
    expect(rows.map((r) => r.cumulative_revenue)).toEqual([19500, 20800, 31600]);
    expect(rows.map((r) => r.trend)).toEqual(['n/a', 'down', 'up']);

    expect(rows[0].prev_month_revenue).toBeNull();
    expect(rows[0].growth_pct).toBeNull();
    expect(rows[1].growth_pct).toBeCloseTo(-93.3, 1);
    expect(rows[2].growth_pct).toBeCloseTo(730.8, 1);
  });
});
