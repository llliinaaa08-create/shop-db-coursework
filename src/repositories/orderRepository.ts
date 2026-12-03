import { Prisma } from '../../generated/prisma/client';
import { prisma } from '../db';
import { parseOrderStatus, validatePagination } from '../validators';

export interface OrderListRow {
  order_id: number;
  order_date: Date;
  status: string;
  order_price: number;
  discount: number;
  client_id: number;
  client_full_name: string;
  email: string;
  city: string;
}

export async function listOrdersByStatus(query: Record<string, unknown> = {}): Promise<OrderListRow[]> {
  const status = parseOrderStatus(query.status);
  const { pageSize, offset } = validatePagination(query);

  return prisma.$queryRaw<OrderListRow[]>(Prisma.sql`
    SELECT o.order_id,
           o.order_date,
           o.status::text                       AS status,
           o.order_price::float8                AS order_price,
           o.discount,
           c.client_id,
           c.client_name || ' ' || c.last_name  AS client_full_name,
           c.email,
           pl.city
    FROM orders o
    JOIN address a          ON a.address_id  = o.address_id
    JOIN client c           ON c.client_id   = a.client_id
    JOIN postal_location pl ON pl.location_id = a.location_id
    WHERE o.status = ${status}::status_name
    ORDER BY o.order_date DESC, o.order_id DESC
    LIMIT ${pageSize}::int OFFSET ${offset}::int
  `);
}