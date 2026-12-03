import { Prisma } from '../../../generated/prisma/client';
import { prisma } from '../../db';

export interface MonthlyTrendRow {
  sales_month: string;
  order_count: number;
  revenue: number;
  prev_month_revenue: number | null;
  growth_pct: number | null;
  cumulative_revenue: number;
  trend: string;
}

export function monthlyRevenueTrend(): Promise<MonthlyTrendRow[]> {
  return prisma.$queryRaw<MonthlyTrendRow[]>(Prisma.sql`
    WITH monthly AS (
      SELECT to_char(o.order_date, 'YYYY-MM') AS sales_month,
             COUNT(DISTINCT o.order_id)       AS order_count,
             SUM(oi.quantity * oi.unit_price * (100 - o.discount) / 100.0) AS revenue
      FROM orders o
      JOIN order_item oi ON oi.order_id = o.order_id
      WHERE o.status NOT IN ('cancelled', 'refunded')
      GROUP BY to_char(o.order_date, 'YYYY-MM')
    )
    SELECT sales_month,
           order_count::int                                         AS order_count,
           ROUND(revenue, 2)::float8                                AS revenue,
           ROUND(LAG(revenue) OVER w, 2)::float8                    AS prev_month_revenue,
           ROUND(100.0 * (revenue - LAG(revenue) OVER w) / NULLIF(LAG(revenue) OVER w, 0), 1)::float8 AS growth_pct,
           ROUND(SUM(revenue) OVER w, 2)::float8                    AS cumulative_revenue,
           CASE WHEN LAG(revenue) OVER w IS NULL    THEN 'n/a'
                WHEN revenue > LAG(revenue) OVER w  THEN 'up'
                WHEN revenue < LAG(revenue) OVER w  THEN 'down'
                ELSE 'flat' END                                     AS trend
    FROM monthly
    WINDOW w AS (ORDER BY sales_month)
    ORDER BY sales_month
  `);
}