import { prisma } from './db';
import { listActiveClients } from './repositories/clientRepository';
import { listOrdersByStatus } from './repositories/orderRepository';
import { listProducts } from './repositories/productRepository';
import { listShipments } from './repositories/shipmentRepository';
import { courierPerformance } from './repositories/analytics/courierPerformance';
import { customerLifetimeValue } from './repositories/analytics/customerLifetimeValue';
import { frequentlyBoughtTogether } from './repositories/analytics/frequentlyBoughtTogether';
import { monthlyRevenueTrend } from './repositories/analytics/monthlyRevenueTrend';
import { revenueByCategoryMonth } from './repositories/analytics/revenueByCategoryMonth';
import { topProductsPerCategory } from './repositories/analytics/topProductsPerCategory';

function show(title: string, rows: unknown[]) {
  console.log(`\n=== ${title} (${rows.length} рядків) ===`);
  console.table(rows);
}

async function main() {
  const products = await listProducts({ stockStatus: 'in_stock', sort: 'price_desc', pageSize: 5 });
  show('S1. Найдорожчі товари в наявності', products.items.map((p) => ({ id: p.product_id, name: p.product_name, price: p.price.toString(), category: p.category.category_name })));

  show('S2. Замовлення у статусі shipped (JOIN)', await listOrdersByStatus({ status: 'shipped' }));

  const clients = await listActiveClients({ pageSize: 5 });
  show('S3. Активні клієнти', clients.items.map((c) => ({ id: c.client_id, name: `${c.client_name} ${c.last_name}`, email: c.email, created: c.created_at.toISOString().slice(0, 10) })));

  const shipments = await listShipments({ status: 'delivered', carrier: 'Нова Пошта', pageSize: 5 });
  show('S4. Доставлені відправлення Нової Пошти', shipments.items.map((s) => ({ id: s.shipment_id, tracking: s.tracking_number, courier: `${s.worker?.first_name} ${s.worker?.last_name}`, order: s.order_id })));

  show('Q1. Виручка за категоріями та місяцями (>= 5000)', await revenueByCategoryMonth(5000));
  show('Q2. Топ-3 товари в категорії', await topProductsPerCategory(3));
  show('Q3. Цінність клієнтів', await customerLifetimeValue());
  show('Q4. Динаміка виручки', await monthlyRevenueTrend());
  show('Q5. Показники кур\'єрів', await courierPerformance(1));
  show('Q6. Товари, які купують разом', await frequentlyBoughtTogether(2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
