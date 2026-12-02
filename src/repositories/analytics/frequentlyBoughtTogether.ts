/**
 * Аналітичний запит. Виконується через $queryRaw + Prisma.sql: значення `${...}` передаються серверу
 * окремими параметрами, а не вклеюються в текст запиту, тому SQL-ін'єкція неможлива.
 * У виручку не входять замовлення cancelled та refunded; виручка рахується за order_item.unit_price
 * (ціна на момент покупки) з урахуванням знижки замовлення. Гроші й відсотки повертаються як float8
 * лише для відображення (щоб у JSON не потрапляли BigInt/Decimal).
 */
import { Prisma } from '../../../generated/prisma/client';
import { prisma } from '../../db';
import { parseId } from '../../validators';

export interface ProductPairRow {
  product_a: string;
  product_b: string;
  orders_together: number;
  pct_of_orders: number;
}

/** Q6 (Дар'я). Товари, які купують разом. Самоз'єднання order_item + HAVING + підзапит у SELECT. */
export function frequentlyBoughtTogether(minPairs: unknown = 2): Promise<ProductPairRow[]> {
  const min = minPairs === undefined ? 2 : parseId(minPairs, 'minPairs');
  return prisma.$queryRaw<ProductPairRow[]>(Prisma.sql`
    SELECT p1.product_name AS product_a,
           p2.product_name AS product_b,
           COUNT(*)::int   AS orders_together,
           ROUND(100.0 * COUNT(*) /
                 (SELECT COUNT(*) FROM orders WHERE status NOT IN ('cancelled', 'refunded')), 1)::float8 AS pct_of_orders
    FROM order_item a
    JOIN order_item b ON b.order_id = a.order_id AND a.product_id < b.product_id
    JOIN orders o     ON o.order_id = a.order_id
    JOIN product p1   ON p1.product_id = a.product_id
    JOIN product p2   ON p2.product_id = b.product_id
    WHERE o.status NOT IN ('cancelled', 'refunded')
    GROUP BY p1.product_id, p1.product_name, p2.product_id, p2.product_name
    HAVING COUNT(*) >= ${min}::int
    ORDER BY orders_together DESC, product_a, product_b
  `);
}
