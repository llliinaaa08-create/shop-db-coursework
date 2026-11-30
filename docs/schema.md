# Схема бази даних

Предметна область - **інтернет-магазин електроніки** (лабораторні роботи 1–6): клієнти замовляють товари з каталогу, менеджери обробляють замовлення, кур'єри доставляють, клієнти оплачують і залишають відгуки

СУБД: PostgreSQL 16. Схема описана в `prisma/schema.prisma`, а DDL — у SQL-міграціях `prisma/migrations/`

## ER-діаграма

![ER-діаграма](er-diagram.png)

Те саме у форматі Mermaid (відображається на GitHub): [`er-diagram.mmd`](er-diagram.mmd)

## Таблиці

| Таблиця | Призначення | Первинний ключ | Зовнішні ключі |
|---|---|---|---|
| `client` | Покупці. Має `deleted_at` для м'якого видалення | `client_id` | — |
| `postal_location` | Довідник «країна + поштовий індекс → місто» | `location_id` | — |
| `address` | Адреси доставки клієнта (1 клієнт — багато адрес) | `address_id` | `location_id`, `client_id` |
| `worker` | Працівники: admin / manager / operator / courier | `worker_id` | — |
| `category` | Категорії товарів | `category_id` | — |
| `product` | Каталог товарів | `product_id` | `category_id` |
| `orders` | Замовлення (`order` — зарезервоване слово SQL) | `order_id` | `address_id`, `worker_id` (необов'язковий) |
| `order_item` | Позиції замовлення, зв'язок M:N між `orders` і `product` | `order_item_id` | `order_id`, `product_id` |
| `payment` | Платежі за замовлення (кілька — оплата частинами) | `payment_id` | `order_id` |
| `carrier` | Перевізники (Нова Пошта, УкрПошта, ...) | `carrier_id` | — |
| `shipment` | Відправлення замовлення (кілька — доставка партіями) | `shipment_id` | `order_id`, `carrier_id`, `worker_id` (кур'єр) |
| `review` | Відгуки клієнтів про товари | `review_id` | `product_id`, `client_id` |
| `product_price_history` | Історія змін цін | `history_id` | `product_id`, `changed_by` |

Типи `ENUM`: `role_name`, `status_name` (статуси замовлення), `stock_status_name`, `methods` (способи оплати), `payment_status_name`

### Зв'язки та кардинальність

| Зв'язок | Кардинальність | Коментар |
|---|---|---|
| `client` — `address` | 1 : N | У клієнта кілька адрес (дім, робота) |
| `postal_location` — `address` | 1 : N | Один індекс — багато адрес |
| `address` — `orders` | 1 : N | Замовлення прив'язане до адреси; клієнт визначається через адресу |
| `worker` — `orders` | 0..1 : N | Менеджера призначають під час обробки |
| `orders` — `order_item` — `product` | M : N | Через асоціативну таблицю з кількістю й ціною на момент покупки |
| `category` — `product` | 1 : N | Товар належить рівно одній категорії |
| `orders` — `payment` | 1 : N | Оплата частинами |
| `orders` — `shipment` | 1 : N | Доставка партіями |
| `carrier` — `shipment`, `worker` — `shipment` | 0..1 : N | Перевізник і кур'єр можуть бути ще не призначені |
| `product` — `review` — `client` | M : N | Один відгук клієнта на товар |

## Нормалізація

Схема перебуває в **3НФ** (результат лабораторної роботи 5). Основні кроки:

| Проблема у вихідній схемі | Рішення |
|---|---|
| У `address` зберігалися `country`, `city`, `postal_code`. Залежність `(country, postal_code) → city` не залежить від ключа `address_id` — **транзитивна залежність** (порушення 3НФ), місто дублювалося б у кожній адресі | Окрема таблиця `postal_location` з унікальністю `(country, postal_code)` |
| Назва перевізника в `shipment` текстом — дублювання та помилки написання | Таблиця `carrier` і зовнішній ключ `shipment.carrier_id` |
| Адреса доставки текстом у `shipment` дублює адресу замовлення | Видалено: адреса береться з `orders.address_id` |
| Клієнт був пов'язаний із замовленням напряму й через адресу (надлишковий зв'язок) | Лишився шлях `client → address → orders` |

### Свідомі відхилення (денормалізація)

| Поле | Чому зберігаємо | Як гарантується узгодженість |
|---|---|---|
| `order_item.unit_price` | Ціна на момент покупки не повинна змінюватися разом із каталогом (вимога з лаб. 1) | Заповнюється сервісом `createOrder` у момент створення, потім не змінюється; історія змін цін — у `product_price_history` |
| `orders.order_price` | Фіксує підсумок зі знижкою на момент замовлення | Рахується в одному місці — `calculateOrderTotals` (цілі копійки); тести порівнюють з сумою позицій |
| `product.stock_status` | Швидка фільтрація каталогу | `CHECK`: `out of stock` можливий лише при `quantity = 0`; сервіси змінюють статус разом із залишком |

## Обмеження цілісності

| Таблиця | Обмеження |
|---|---|
| `client` | `UNIQUE(email)`; `CHECK` формату email (регулярний вираз); `deleted_at` — ознака деактивації |
| `postal_location` | `UNIQUE(country, postal_code)` |
| `worker` | `UNIQUE(phone_number)` |
| `category` | `UNIQUE(category_name)` |
| `product` | `CHECK(price > 0)`; `CHECK(quantity >= 0)`; `CHECK(stock_status <> 'out of stock' OR quantity = 0)` |
| `orders` | `CHECK(order_price >= 0)`; `CHECK(discount BETWEEN 0 AND 100)`; `CHECK(version >= 0)`; `discount NOT NULL DEFAULT 0` |
| `order_item` | `CHECK(quantity > 0)`; `CHECK(unit_price > 0)`; `UNIQUE(order_id, product_id)` — товар не дублюється в замовленні |
| `payment` | `CHECK(price >= 0)` |
| `shipment` | `UNIQUE(tracking_number)`; `CHECK(shipment_status IN (processing, shipped, delivered, cancelled))`; `CHECK`: статус shipped / delivered вимагає `shipping_date` |
| `review` | `CHECK(rating BETWEEN 1 AND 5)`; `UNIQUE(product_id, client_id)` |
| `product_price_history` | `CHECK(old_price > 0 AND new_price > 0 AND old_price <> new_price)` |

Prisma не вміє описувати `CHECK` у `schema.prisma`, тому вони створюються в SQL-міграціях (так само було в лаб. 6) і перевіряються інтеграційними тестами `test/integration/dbConstraints.test.ts`.

### Поведінка при видаленні (`ON DELETE`)

| Зв'язок | Дія | Обґрунтування |
|---|---|---|
| `order_item.order_id → orders` | **CASCADE** | Позиція не існує без замовлення |
| `review → product`, `review → client` | **CASCADE** | Відгук не має сенсу без товару / автора |
| `product_price_history.product_id → product` | **CASCADE** | Історія належить товару |
| `payment → orders`, `shipment → orders` | **RESTRICT** | Фінансові та логістичні записи не повинні зникати непомітно; сервіс видаляє їх явно й лише для скасованих замовлень без оплат |
| `order_item.product_id → product`, `product.category_id → category`, `address.* → ...`, `orders.address_id → address` | **RESTRICT** | Не можна видалити те, на що посилаються |
| `orders.worker_id`, `shipment.worker_id`, `shipment.carrier_id`, `product_price_history.changed_by` | **SET NULL** | Звільнення працівника не повинно ламати історію |

## Індекси

| Індекс | Таблиця (стовпці) | Для чого |
|---|---|---|
| `idx_orders_status_order_date` | `orders (status, order_date)` | Список замовлень за статусом із сортуванням за датою (S2); фільтр `status` у звітах |
| `idx_orders_address_id` | `orders (address_id)` | JOIN з адресою; пошук замовлень клієнта через адресу |
| `idx_order_item_product_id` | `order_item (product_id)` | Продажі за товаром (Q2, Q6); перевірка FK при видаленні товару |
| `idx_product_category_id` | `product (category_id)` | Фільтр каталогу за категорією (S1), JOIN у Q1, Q2 |
| `idx_address_client_id` | `address (client_id)` | Адреси клієнта, JOIN у Q3 |
| `idx_payment_order_id` | `payment (order_id)` | Платежі замовлення |
| `idx_shipment_order_id` | `shipment (order_id)` | Відправлення замовлення |
| `idx_shipment_worker_status` | `shipment (worker_id, shipment_status)` | Показники кур'єрів (Q5), фільтр S4 |
| `idx_price_history_product` | `product_price_history (product_id, changed_at)` | Історія цін товару у хронологічному порядку |
| `idx_client_active_created` | `client (created_at) WHERE deleted_at IS NULL` | **Частковий індекс**: список активних клієнтів (S3) — деактивовані в індекс не потрапляють |
| `client_email_key`, `uq_postal_location`, `unique_order_item`, `uq_review_product_client` | унікальні | Цілісність і швидкий пошук (реєстрація, upsert довідника) |

## Міграції

| Міграція | Зміст |
|---|---|
| `20260301000000_initial_schema` | Стан БД після лаб. 2, 5 та 6: 12 таблиць у 3НФ, 5 типів ENUM, базові `CHECK` і зовнішні ключі |
| `20260315000000_coursework_extensions` | Зміни для курсової (нижче) |

Що саме змінила друга міграція і чому:

| Зміна | Причина |
|---|---|
| `order_item.unit_price` (backfill із `product.price`, потім `NOT NULL`) | У лаб. 1 було вимогу фіксації ціни, але в схемі лаб. 2 колонки не було — без неї виручка рахувалась би за поточними цінами |
| `orders.worker_id` стає необов'язковим | За ER-діаграмою менеджера ще не призначено під час створення замовлення |
| `orders.version` | Оптимістичне блокування при зміні статусу |
| `client.deleted_at`, `created_at`, `updated_at` (+ `orders`, `product`) | М'яке видалення й аудит |
| `client.email` → `VARCHAR(255)`, `UNIQUE`, суворіший `CHECK` | 32 символи замало для реальних адрес; дублікати email неприпустимі |
| `product_price_history` | Історія цін (сценарій оновлення ціни) |
| `order_item → orders` стає `ON DELETE CASCADE` | Сценарій видалення скасованого замовлення |
| `UNIQUE(product_id, client_id)` у `review` | Один відгук клієнта на товар |
| Індекси, `CHECK(price > 0)`, `CHECK` дати відправки | Продуктивність і цілісність |

## Відомі компроміси

- **Email деактивованого клієнта залишається зайнятим.** `UNIQUE(email)` діє і на «видалених» клієнтів, тому повторна реєстрація з тим самим email неможлива. Альтернатива - частковий унікальний індекс `WHERE deleted_at IS NULL` - не описується в `schema.prisma`, тож Prisma Client не зміг би шукати за ним через `findUnique`.
- **Знижка - відсоток на все замовлення**, а не на позицію.
- **Звітні суми повертаються як `float8`** - для відображення цього достатньо; у розрахунках застосунок працює з цілими копійками.
- **Статус `refunded` не повертає товар на склад**: неможливо знати, чи повернув покупець товар цілим.
