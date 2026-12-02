import { Prisma } from '../../../generated/prisma/client';
import { prisma } from '../../db';
import { parseNonNegativeNumber } from '../../validators';

export interface CategoryMonthRevenueRow {
  category: string;
  sales_month: string;
  order_count: number;
  units_sold: number;
  net_revenue: number;
}

export function revenueByCategoryMonth(minRevenue: unknown = 0): Promise<CategoryMonthRevenueRow[]> {
  const threshold = parseNonNegativeNumber(minRevenue, 'minRevenue', 0);
  return prisma.$queryRaw<CategoryMonthRevenueRow[]>(Prisma.sql`
    SELECT c.category_name                                       AS category,
           to_char(o.order_date, 'YYYY-MM')                      AS sales_month,
           COUNT(DISTINCT o.order_id)::int                       AS order_count,
           SUM(oi.quantity)::int                                 AS units_sold,
           ROUND(SUM(oi.quantity * oi.unit_price * (100 - o.discount) / 100.0), 2)::float8 AS net_revenue
    FROM orders o
    JOIN order_item oi ON oi.order_id   = o.order_id
    JOIN product p     ON p.product_id  = oi.product_id
    JOIN category c    ON c.category_id = p.category_id
    WHERE o.status NOT IN ('cancelled', 'refunded')
    GROUP BY c.category_name, to_char(o.order_date, 'YYYY-MM')
    HAVING SUM(oi.quantity * oi.unit_price * (100 - o.discount) / 100.0) >= ${threshold}::numeric
    ORDER BY sales_month DESC, net_revenue DESC, category
  `);
}