import { Prisma } from '../../../generated/prisma/client';
import { prisma } from '../../db';
import { parseId } from '../../validators';

export interface TopProductRow {
  category_name: string;
  rank_in_category: number;
  product_name: string;
  units_sold: number;
  revenue: number;
  share_of_category_pct: number;
}

export function topProductsPerCategory(topN: unknown = 3): Promise<TopProductRow[]> {
  const limit = topN === undefined ? 3 : parseId(topN, 'topN');
  return prisma.$queryRaw<TopProductRow[]>(Prisma.sql`
    WITH product_sales AS (
      SELECT p.product_id,
             p.product_name,
             p.category_id,
             SUM(oi.quantity) AS units_sold,
             SUM(oi.quantity * oi.unit_price * (100 - o.discount) / 100.0) AS revenue
      FROM product p
      JOIN order_item oi ON oi.product_id = p.product_id
      JOIN orders o      ON o.order_id    = oi.order_id
      WHERE o.status NOT IN ('cancelled', 'refunded')
      GROUP BY p.product_id, p.product_name, p.category_id
    ),
    ranked AS (
      SELECT ps.product_id,
             ps.product_name,
             ps.units_sold,
             ps.revenue,
             c.category_name,
             ROW_NUMBER() OVER (PARTITION BY ps.category_id ORDER BY ps.revenue DESC, ps.product_id) AS rank_in_category,
             100.0 * ps.revenue / SUM(ps.revenue) OVER (PARTITION BY ps.category_id) AS share_of_category_pct
      FROM product_sales ps
      JOIN category c ON c.category_id = ps.category_id
    )
    SELECT category_name,
           rank_in_category::int                  AS rank_in_category,
           product_name,
           units_sold::int                        AS units_sold,
           ROUND(revenue, 2)::float8              AS revenue,
           ROUND(share_of_category_pct, 1)::float8 AS share_of_category_pct
    FROM ranked
    WHERE rank_in_category <= ${limit}::int
    ORDER BY category_name, rank_in_category
  `);
}