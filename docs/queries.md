# Запити до бази даних

Усі запити виконуються через Prisma `$queryRaw` з `Prisma.sql` (параметризовані: значення передаються окремо від тексту запиту, тож SQL-ін'єкція неможлива). Prisma Client не підтримує CTE та віконні функції, тому аналітика написана на чистому SQL. Код: `src/repositories/analytics/` (по одному файлу на запит) — SQL нижче взято звідти без змін (`$1`, `$2` — позиції параметрів).

Загальні правила звітності:

- у виручку **не входять** замовлення зі статусами `cancelled` і `refunded`;
- виручка рахується за `order_item.unit_price` (ціна на момент покупки), а не за поточною ціною товару;
- гроші та відсотки повертаються як `float8` лише для відображення (щоб у JSON не потрапляли `BigInt`/`Decimal`);
- приклади виводу — результати запитів на даних `prisma/seed.sql` (30 замовлень, червень–листопад 2026). Ви можете відтворити їх командою `npm run demo`.

## Зміст

| № | Запит | Автор | Основні техніки |
|---|---|---|---|
| S1 | Каталог товарів (`listProducts`) | Аліна | фільтри, сортування, пагінація, ILIKE |
| S2 | Замовлення за статусом (`listOrdersByStatus`) | Аліна | SQL JOIN, LIMIT/OFFSET |
| S3 | Активні клієнти (`listActiveClients`) | Дар'я | `deleted_at IS NULL`, фільтр за датою |
| S4 | Відправлення (`listShipments`) | Дар'я | фільтр по зв'язаній таблиці, `NULLS LAST` |
| Q1 | Виручка за категоріями та місяцями | Аліна | GROUP BY, HAVING, 4 JOIN |
| Q2 | Топ-N товарів у категорії | Аліна | CTE, ROW_NUMBER, PARTITION BY |
| Q3 | Цінність клієнтів | Дар'я | CTE, CASE, RANK |
| Q4 | Динаміка виручки | Аліна | CTE, LAG, накопичувальна SUM OVER |
| Q5 | Показники кур'єрів | Дар'я | FILTER, RANK, HAVING |
| Q6 | Товари, які купують разом | Дар'я | самоз'єднання, HAVING, підзапит |

## Прості SELECT-запити

Реалізовані через Prisma Client (S1, S3, S4) та SQL JOIN (S2). Усі приймають `page` / `pageSize` (за замовчуванням 1 / 20, максимум 100) і мають стабільне сортування (другий ключ — первинний ключ).

### S1. Каталог товарів — `listProducts` (Аліна)

**Питання:** які товари можна показати покупцю за заданими фільтрами?

Параметри: `categoryId`, `stockStatus` (`in_stock` / `out_of_stock` / `coming_soon`), `minPrice`, `maxPrice`, `search` (по назві й опису без урахування регістру), `sort` (`price_desc` за замовчуванням, `price_asc`, `name_asc`, `newest`).

```ts
prisma.product.findMany({
  where: { category_id, stock_status, price: { gte, lte }, OR: [{ product_name: { contains, mode: 'insensitive' } }, ...] },
  orderBy: [{ price: 'desc' }, { product_id: 'asc' }],
  skip: offset, take: pageSize,
})
```

Еквівалентний SQL: `SELECT ... FROM product WHERE category_id = $1 AND price BETWEEN $2 AND $3 AND (product_name ILIKE $4 OR description ILIKE $4) ORDER BY price DESC, product_id LIMIT $5 OFFSET $6`. Фільтр за категорією використовує індекс `idx_product_category_id`.

### S2. Замовлення за статусом — `listOrdersByStatus` (Аліна)

**Питання:** які замовлення зараз у певному статусі і хто їх замовив? Клієнт у 3НФ-схемі досяжний лише через адресу, тому потрібен JOIN трьох таблиць (плюс довідник міст).

```sql
SELECT o.order_id, o.order_date, o.status::text AS status, o.order_price::float8 AS order_price, o.discount,
       c.client_id, c.client_name || ' ' || c.last_name AS client_full_name, c.email, pl.city
FROM orders o
JOIN address a          ON a.address_id   = o.address_id
JOIN client c           ON c.client_id    = a.client_id
JOIN postal_location pl ON pl.location_id = a.location_id
WHERE o.status = $1::status_name
ORDER BY o.order_date DESC, o.order_id DESC
LIMIT $2::int OFFSET $3::int
```

Використовує складений індекс `idx_orders_status_order_date (status, order_date)`: і фільтр, і сортування виконуються за індексом.

### S3. Активні клієнти — `listActiveClients` (Дар'я)

**Питання:** які клієнти зареєструвалися після заданої дати і не деактивовані?

Параметри: `createdAfter` (ISO-дата), `search` (прізвище або email), пагінація. Умова `deleted_at IS NULL` покривається частковим індексом `idx_client_active_created`:

```sql
CREATE INDEX idx_client_active_created ON client (created_at) WHERE deleted_at IS NULL;
```

### S4. Відправлення — `listShipments` (Дар'я)

**Питання:** які відправлення виконує перевізник / кур'єр у заданому статусі?

Параметри: `status`, `carrier` (назва перевізника — фільтр по зв'язаній таблиці), `courierId`. Відправлення без дати йдуть в кінці: `ORDER BY shipping_date DESC NULLS LAST, shipment_id DESC`. Використовує індекс `idx_shipment_worker_status (worker_id, shipment_status)`.

## Аналітичні запити

### Q1. Виручка за категоріями та місяцями

**Функція:** `revenueByCategoryMonth` · **Файл:** `src/repositories/analytics/revenueByCategoryMonth.ts` · **Автор:** Аліна (Горбань А.О.)

**Бізнес-питання:** Яка чиста виручка (з урахуванням знижок) за кожною категорією товарів у кожному місяці? Які пари «категорія–місяць» перевищують заданий поріг?

**Техніки:**

- GROUP BY за двома виразами (категорія, місяць)
- HAVING з параметром-порогом
- 4 таблиці через INNER JOIN (`orders` → `order_item` → `product` → `category`)
- Агрегати `COUNT(DISTINCT)`, `SUM`, `ROUND`

**Параметри:** `minRevenue` — мінімальна виручка групи (за замовчуванням 0).

```sql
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
HAVING SUM(oi.quantity * oi.unit_price * (100 - o.discount) / 100.0) >= $1::numeric
ORDER BY sales_month DESC, net_revenue DESC, category

```

**Приклад виводу** (minRevenue = 5000):

| category | sales_month | order_count | units_sold | net_revenue |
|---|---|---|---|---|
| Смартфони | 2026-11 | 3 | 3 | 102997 |
| Ноутбуки | 2026-11 | 1 | 1 | 40500 |
| Смартфони | 2026-10 | 2 | 2 | 56598.05 |
| Ноутбуки | 2026-10 | 1 | 1 | 52999 |
| Комп'ютерна периферія | 2026-10 | 3 | 4 | 23000 |
| Ноутбуки | 2026-09 | 1 | 1 | 45049.15 |
| Смартфони | 2026-09 | 1 | 1 | 44999 |
| Комп'ютерна периферія | 2026-09 | 2 | 4 | 15515 |
| Смартфони | 2026-08 | 1 | 1 | 29999 |
| Аудіо | 2026-08 | 1 | 2 | 7220 |

_Показано 10 з 16 рядків._

**Примітки:** Виручка позиції = `quantity * unit_price` (ціна **на момент покупки**) з урахуванням знижки замовлення. Скасовані та повернені замовлення не враховуються.

### Q2. Топ-N товарів у кожній категорії

**Функція:** `topProductsPerCategory` · **Файл:** `src/repositories/analytics/topProductsPerCategory.ts` · **Автор:** Аліна (Горбань А.О.)

**Бізнес-питання:** Які товари найбільше приносять грошей у своїй категорії і яку частку категорії вони становлять?

**Техніки:**

- CTE (`WITH product_sales`, `ranked`)
- Віконна функція `ROW_NUMBER() OVER (PARTITION BY category ORDER BY revenue DESC)`
- Віконна сума `SUM(revenue) OVER (PARTITION BY category)` для частки
- Фільтр по результату віконної функції через зовнішній SELECT

**Параметри:** `topN` — скільки товарів показати в кожній категорії.

```sql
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
WHERE rank_in_category <= $1::int
ORDER BY category_name, rank_in_category

```

**Приклад виводу** (topN = 3):

| category_name | rank_in_category | product_name | units_sold | revenue | share_of_category_pct |
|---|---|---|---|---|---|
| Аксесуари | 1 | Зарядний пристрій 65W "PowerGo" | 7 | 7535 | 48.5 |
| Аксесуари | 2 | Чохол для смартфона "Shield" | 10 | 4500 | 29 |
| Аксесуари | 3 | Захисне скло "ClearGlass" | 14 | 3500 | 22.5 |
| Аудіо | 1 | Бездротові навушники "AirSounds" | 5 | 19420 | 100 |
| Комп'ютерна периферія | 1 | Монітор 27" "ViewMax" | 4 | 40600 | 65.5 |
| Комп'ютерна периферія | 2 | Бездротова клавіатура "KeyFlow" | 6 | 10925 | 17.6 |
| Комп'ютерна периферія | 3 | Ігрова миша "Strike" | 7 | 10425 | 16.8 |
| Ноутбуки | 1 | Ноутбук "MacBook Air M5" | 3 | 145747.25 | 63.6 |
| Ноутбуки | 2 | Ноутбук "ThinkPad X2" | 2 | 83250 | 36.4 |
| Смартфони | 1 | Смартфон "Galaxy S30" | 4 | 121996 | 41.4 |
| Смартфони | 2 | Смартфон "iPhone 17" | 2 | 89998 | 30.6 |
| Смартфони | 3 | Смартфон "Pixel 12" | 3 | 82597.05 | 28 |

**Примітки:** Прийом «top-N per group»: віконні функції не можна використати у `WHERE` напряму, тому ранжування виконується в CTE, а фільтрація — зовні.

### Q3. Цінність клієнтів і сегментація

**Функція:** `customerLifetimeValue` · **Файл:** `src/repositories/analytics/customerLifetimeValue.ts` · **Автор:** Дар'я (Долгіх Д.М.)

**Бізнес-питання:** Скільки замовлень і грошей принесли клієнти, який у них середній чек і до якого сегмента (VIP / Regular / Occasional) вони належать?

**Техніки:**

- CTE з агрегатами на рівні клієнта
- 4 таблиці: `client` → `address` → `orders` → `order_item`
- `CASE` для сегментації з параметризованими порогами
- `RANK() OVER (ORDER BY total_spent DESC)`
- Арифметика дат: `last_order - first_order` (тривалість «життя» клієнта в днях)

**Параметри:** `vipThreshold`, `regularThreshold` — межі сегментів за сумою витрат.

```sql
WITH customer_stats AS (
  SELECT c.client_id,
         c.client_name || ' ' || c.last_name AS client_full_name,
         (c.deleted_at IS NOT NULL)          AS is_deactivated,
         COUNT(DISTINCT o.order_id)          AS order_count,
         SUM(oi.quantity * oi.unit_price * (100 - o.discount) / 100.0) AS total_spent,
         MIN(o.order_date)                   AS first_order,
         MAX(o.order_date)                   AS last_order
  FROM client c
  JOIN address a     ON a.client_id  = c.client_id
  JOIN orders o      ON o.address_id = a.address_id
  JOIN order_item oi ON oi.order_id  = o.order_id
  WHERE o.status NOT IN ('cancelled', 'refunded')
  GROUP BY c.client_id, c.client_name, c.last_name, c.deleted_at
)
SELECT client_id,
       client_full_name,
       is_deactivated,
       order_count::int                              AS order_count,
       ROUND(total_spent, 2)::float8                 AS total_spent,
       ROUND(total_spent / order_count, 2)::float8   AS avg_order_value,
       (last_order - first_order)::int               AS customer_lifetime_days,
       CASE WHEN total_spent >= $1::numeric     THEN 'VIP'
            WHEN total_spent >= $2::numeric THEN 'Regular'
            ELSE 'Occasional' END                    AS customer_tier,
       RANK() OVER (ORDER BY total_spent DESC)::int  AS spend_rank
FROM customer_stats
ORDER BY total_spent DESC, client_id

```

**Приклад виводу** (vipThreshold = 100000, regularThreshold = 30000):

| client_id | client_full_name | is_deactivated | order_count | total_spent | avg_order_value | customer_lifetime_days | customer_tier | spend_rank |
|---|---|---|---|---|---|---|---|---|
| 1 | Ivan Petrenko | false | 6 | 200290.05 | 33381.67 | 165 | VIP | 1 |
| 2 | Olga Shevchenko | false | 5 | 134523 | 26904.6 | 169 | VIP | 2 |
| 5 | Peter Schmidt | false | 3 | 126052.25 | 42017.42 | 124 | VIP | 3 |
| 6 | Svitlana Stecenko | false | 3 | 66610 | 22203.33 | 117 | Regular | 4 |
| 3 | Maksym Bondar | false | 4 | 50819 | 12704.75 | 153 | Regular | 5 |
| 7 | Yulia Savchenko | false | 1 | 28449 | 28449 | 0 | Occasional | 6 |
| 4 | Anna Kowalska | false | 2 | 9500 | 4750 | 113 | Occasional | 7 |
| 8 | Bohdan Lysenko | true | 2 | 4250 | 2125 | 56 | Occasional | 8 |

**Примітки:** Деактивовані (soft delete) клієнти **залишаються в аналітиці** — саме для цього їх не видаляють фізично. Середній чек = загальна сума / кількість замовлень.

### Q4. Динаміка виручки за місяцями

**Функція:** `monthlyRevenueTrend` · **Файл:** `src/repositories/analytics/monthlyRevenueTrend.ts` · **Автор:** Аліна (Горбань А.О.)

**Бізнес-питання:** Як змінюється виручка від місяця до місяця, який тренд і чому дорівнює наростаючий підсумок?

**Техніки:**

- CTE `monthly` з агрегацією за місяцем
- `LAG(revenue) OVER w` — значення попереднього місяця
- Накопичувальна `SUM(revenue) OVER w`
- Іменоване вікно `WINDOW w AS (ORDER BY sales_month)`
- `NULLIF` для захисту від ділення на нуль
- `CASE` для тренду up / down / flat / n/a

**Параметри:** Параметрів немає.

```sql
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

```

**Приклад виводу** (без параметрів):

| sales_month | order_count | revenue | prev_month_revenue | growth_pct | cumulative_revenue | trend |
|---|---|---|---|---|---|---|
| 2026-06 | 4 | 87474 | NULL | NULL | 87474 | n/a |
| 2026-07 | 3 | 88138.1 | 87474 | 0.8 | 175612.1 | up |
| 2026-08 | 3 | 40769 | 88138.1 | -53.7 | 216381.1 | down |
| 2026-09 | 4 | 108963.15 | 40769 | 167.3 | 325344.25 | up |
| 2026-10 | 6 | 141042.05 | 108963.15 | 29.4 | 466386.3 | up |
| 2026-11 | 6 | 154107 | 141042.05 | 9.3 | 620493.3 | up |

**Примітки:** Приріст у відсотках = `(revenue - prev) / prev * 100`. Для першого місяця попереднього значення немає, тому `prev_month_revenue`, `growth_pct` = NULL, а `trend` = n/a.

### Q5. Показники роботи кур'єрів

**Функція:** `courierPerformance` · **Файл:** `src/repositories/analytics/courierPerformance.ts` · **Автор:** Дар'я (Долгіх Д.М.)

**Бізнес-питання:** Скільки відправлень обробив кожен кур'єр, яка частка доставлених, скільки днів у середньому минає від замовлення до відправки?

**Техніки:**

- 3 таблиці: `worker` → `shipment` → `orders`
- Умовні агрегати `COUNT(*) FILTER (WHERE ...)`
- `HAVING COUNT(*) >= N`
- `RANK()` за кількістю доставлених (однакові значення дають однаковий ранг)
- Різниця дат `shipping_date - order_date` усередині `AVG`

**Параметри:** `minShipments` — мінімальна кількість відправлень кур'єра.

```sql
SELECT w.worker_id,
       w.first_name || ' ' || w.last_name                                       AS courier,
       COUNT(*)::int                                                            AS shipments_total,
       COUNT(*) FILTER (WHERE s.shipment_status = 'delivered')::int             AS delivered,
       COUNT(*) FILTER (WHERE s.shipment_status IN ('processing', 'shipped'))::int AS in_progress,
       COUNT(*) FILTER (WHERE s.shipment_status = 'cancelled')::int             AS cancelled,
       ROUND(100.0 * COUNT(*) FILTER (WHERE s.shipment_status = 'delivered') / COUNT(*), 1)::float8 AS delivered_pct,
       ROUND(AVG(s.shipping_date - o.order_date), 1)::float8                    AS avg_days_to_ship,
       COUNT(DISTINCT s.carrier_id)::int                                        AS carriers_used,
       RANK() OVER (ORDER BY COUNT(*) FILTER (WHERE s.shipment_status = 'delivered') DESC)::int AS delivery_rank
FROM worker w
JOIN shipment s ON s.worker_id = w.worker_id
JOIN orders o   ON o.order_id  = s.order_id
WHERE w.worker_role = 'courier'
GROUP BY w.worker_id, w.first_name, w.last_name
HAVING COUNT(*) >= $1::int
ORDER BY delivery_rank, courier

```

**Приклад виводу** (minShipments = 1):

| worker_id | courier | shipments_total | delivered | in_progress | cancelled | delivered_pct | avg_days_to_ship | carriers_used | delivery_rank |
|---|---|---|---|---|---|---|---|---|---|
| 5 | Maria Lytvyn | 10 | 9 | 1 | 0 | 90 | 1.9 | 3 | 1 |
| 7 | Ihor Bondarenko | 9 | 8 | 0 | 1 | 88.9 | 2.1 | 3 | 2 |
| 4 | Serhii Tkachenko | 9 | 8 | 1 | 0 | 88.9 | 1.9 | 2 | 2 |

**Примітки:** Відправлення без дати (processing / cancelled) не впливають на середнє: `AVG` ігнорує NULL. Показник `delivered_pct` рахується від усіх відправлень кур'єра.

### Q6. Товари, які купують разом

**Функція:** `frequentlyBoughtTogether` · **Файл:** `src/repositories/analytics/frequentlyBoughtTogether.ts` · **Автор:** Дар'я (Долгіх Д.М.)

**Бізнес-питання:** Які пари товарів найчастіше потрапляють в одне замовлення і в якій частці замовлень?

**Техніки:**

- Самоз'єднання `order_item a JOIN order_item b ON a.order_id = b.order_id AND a.product_id < b.product_id` (умова `<` прибирає дзеркальні та однакові пари)
- 5 таблиць у запиті
- `HAVING COUNT(*) >= N`
- Скалярний підзапит у `SELECT` для знаменника відсотка

**Параметри:** `minPairs` — у скількох замовленнях пара має зустрітися, щоб потрапити у вибірку.

```sql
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
HAVING COUNT(*) >= $1::int
ORDER BY orders_together DESC, product_a, product_b

```

**Приклад виводу** (minPairs = 2):

| product_a | product_b | orders_together | pct_of_orders |
|---|---|---|---|
| Чохол для смартфона "Shield" | Захисне скло "ClearGlass" | 8 | 30.8 |
| Захисне скло "ClearGlass" | Зарядний пристрій 65W "PowerGo" | 4 | 15.4 |
| Смартфон "Galaxy S30" | Захисне скло "ClearGlass" | 4 | 15.4 |
| Смартфон "Galaxy S30" | Чохол для смартфона "Shield" | 4 | 15.4 |
| Бездротова клавіатура "KeyFlow" | Ігрова миша "Strike" | 3 | 11.5 |
| Бездротові навушники "AirSounds" | Ігрова миша "Strike" | 2 | 7.7 |
| Бездротові навушники "AirSounds" | Бездротова клавіатура "KeyFlow" | 2 | 7.7 |
| Смартфон "Pixel 12" | Чохол для смартфона "Shield" | 2 | 7.7 |

_Показано 8 з 11 рядків._

**Примітки:** Корисно для рекомендацій «з цим товаром купують» і формування комплектів.

## Як перевірити плани виконання

У `psql` або pgAdmin виконайте, наприклад:

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT o.order_id FROM orders o WHERE o.status = 'confirmed' ORDER BY o.order_date DESC LIMIT 20;
```

На маленьких даних seed планувальник може віддати перевагу `Seq Scan` — це нормально, бо читати 30 рядків послідовно дешевше за індекс. Щоб побачити роботу індексів, збільште обсяг даних або на час перевірки виконайте `SET enable_seqscan = off;`.
