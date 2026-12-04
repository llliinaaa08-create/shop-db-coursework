# Архітектура застосунку

## Шари

```
HTTP (Express)           src/api/app.ts          маршрути, перетворення помилок у HTTP-статуси
   │
Сервіси                  src/services/*          бізнес-сценарії в транзакціях (створення / оновлення / видалення)
Репозиторії              src/repositories/*      вибірки: прості (Prisma Client / SQL JOIN) та аналітичні (raw SQL)
   │
Чиста логіка             src/validators.ts       валідація вхідних даних
                         src/pricing.ts          суми в копійках
                         src/orderStateMachine.ts  допустимі переходи статусу замовлення
   │
Доступ до БД             src/db.ts               PrismaClient + адаптер pg, inTransaction()
                         prisma/schema.prisma    модель даних
                         prisma/migrations/*     DDL (CHECK, індекси, каскади)
```

Чиста логіка не залежить від БД, тому покривається швидкими модульними тестами (`test/unit`). Сервіси та репозиторії перевіряються інтеграційними тестами на справжній PostgreSQL (`test/integration`).

## Сценарії роботи з даними

| Сценарій | Тип | Функція | Автор |
|---|---|---|---|
| Оформлення замовлення з кількома товарами | Створення | `createOrder` | Аліна |
| Реєстрація клієнта з адресою | Створення | `registerClient` | Дар'я |
| Зміна статусу замовлення | Оновлення | `changeOrderStatus` | Аліна |
| Зміна ціни товару з історією | Оновлення | `changeProductPrice` | Дар'я |
| Видалення скасованого замовлення | Жорстке видалення | `deleteCancelledOrder` | Аліна |
| Деактивація клієнта | М'яке видалення | `deactivateClient` | Дар'я |

### Транзакції

Кожен сценарій виконується через `inTransaction()` (`prisma.$transaction`): якщо на будь-якому кроці кидається помилка — виконується `ROLLBACK`, і база повертається до стану до початку операції. Це підтверджено тестами, наприклад:

- замовлення з двох товарів, другого не вистачає → не створюється ні замовлення, ні платіж, залишок першого товару не змінюється;
- реєстрація з уже зайнятим email → новий запис `postal_location`, створений на попередньому кроці, відкочується.

### Конкурентний доступ

| Проблема | Рішення | Де |
|---|---|---|
| Два покупці одночасно замовляють останню одиницю товару | **Песимістичне блокування**: `SELECT ... FOR UPDATE` рядків товару, у порядку `product_id` (однаковий порядок усюди — немає взаємоблокувань). Другий покупець чекає, потім бачить залишок 0 і отримує `InsufficientStockError` | `createOrder`, повернення на склад у `changeOrderStatus` |
| Дві одночасні зміни ціни одного товару | `SELECT ... FOR UPDATE` → зміни виконуються по черзі, `old_price` наступного запису історії завжди дорівнює `new_price` попереднього | `changeProductPrice` |
| Два менеджери одночасно змінюють статус одного замовлення | **Оптимістичне блокування**: `UPDATE ... WHERE order_id = ? AND version = ? AND status = ?` + `version = version + 1`. Якщо оновлено 0 рядків — `ConcurrentModificationError`. Клієнт API може передати `expectedVersion` | `changeOrderStatus` |

Чому два різні підходи: для товарів конфлікти очікувані й дорогі (продаж неіснуючого товару), тому краще дочекатись черги; для статусу замовлення конфлікти рідкісні, і дешевше виявити їх постфактум без утримання блокувань.

## Обробка помилок

Усі очікувані помилки — нащадки `AppError` (`src/errors.ts`) з кодом і HTTP-статусом:

| Клас | HTTP | Коли |
|---|---|---|
| `ValidationError` | 400 | Некоректні вхідні дані, порушення `CHECK`/FK |
| `NotFoundError` | 404 | Сутність не знайдена |
| `DuplicateError` | 409 | Порушення `UNIQUE` (напр., email) |
| `InsufficientStockError` | 409 | Не вистачає товару (`details` — перелік позицій) |
| `InvalidTransitionError` | 409 | Недопустимий перехід статусу |
| `ConcurrentModificationError` | 409 | Запис змінила паралельна транзакція |
| `ConflictError` | 409 | Операція неможлива в поточному стані (видалення не скасованого замовлення, деактивація клієнта з активним замовленням) |

`mapPrismaError` (`src/prismaErrors.ts`) перетворює коди Prisma (`P2002` → `DuplicateError`, `P2003` → `ValidationError`, `P2025` → `NotFoundError`) та порушення `CHECK` (SQLSTATE `23514`) на доменні помилки. Невідомі помилки не маскуються — API віддає 500 без внутрішніх подробиць.

## Безпека запитів

- Усі значення передаються як **параметри** (Prisma Client або `Prisma.sql` у `$queryRaw`), конкатенації рядків із даними користувача в коді немає.
- Перед зверненням до БД дані проходять валідацію (`validators.ts`): типи, довжини, діапазони, формат email/телефону, whitelist для `sort`/`status`.
- Паролі та рядки підключення не зберігаються в репозиторії: `.env` в `.gitignore`, шаблон — `.env.example`.
- Тести відмовляються працювати з базою, назва якої не закінчується на `_test`.

## Стан замовлення

```
confirmed ──► processing ──► shipped ──► delivered ──► refunded
    │             │
    └─────────────┴──► cancelled
```

Побічні ефекти переходів (в одній транзакції зі зміною статусу):

| Перехід | Що ще змінюється |
|---|---|
| → `processing` | Призначається менеджер (`workerId`, роль `manager`) |
| → `shipped` | Відправлення `processing` → `shipped`, проставляється `shipping_date` |
| → `delivered` | Відправлення `shipped` → `delivered`; платежі «при отриманні» стають `paid` |
| → `cancelled` | Товари повертаються на склад (`out of stock` → `in stock`), відправлення `processing` → `cancelled` |

## HTTP API

| Метод і шлях | Дія |
|---|---|
| `GET /health` | Перевірка стану |
| `POST /clients` | Реєстрація клієнта з адресою |
| `GET /clients` | Активні клієнти (`createdAfter`, `search`, `page`, `pageSize`) |
| `DELETE /clients/:id` | Деактивація клієнта (soft delete) |
| `GET /products` | Каталог (`categoryId`, `stockStatus`, `minPrice`, `maxPrice`, `search`, `sort`, `page`, `pageSize`) |
| `PATCH /products/:id/price` | Зміна ціни `{ "price": 1200.50, "workerId": 2 }` |
| `POST /orders` | Створення замовлення |
| `GET /orders?status=...` | Замовлення за статусом |
| `PATCH /orders/:id/status` | Зміна статусу `{ "status": "processing", "workerId": 2, "expectedVersion": 0 }` |
| `DELETE /orders/:id` | Видалення скасованого замовлення |
| `GET /shipments` | Відправлення (`status`, `carrier`, `courierId`) |
| `GET /analytics/revenue-by-category?minRevenue=` | Q1 |
| `GET /analytics/top-products?topN=` | Q2 |
| `GET /analytics/customers?vipThreshold=&regularThreshold=` | Q3 |
| `GET /analytics/monthly-trend` | Q4 |
| `GET /analytics/couriers?minShipments=` | Q5 |
| `GET /analytics/product-pairs?minPairs=` | Q6 |

Готові приклади запитів — у файлі [`api.http`](api.http) (розширення REST Client для VS Code).
