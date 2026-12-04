# Інтернет-магазин електроніки — курсова робота з баз даних

Backend-застосунок для інтернет-магазину електроніки на **PostgreSQL 16** і **Prisma ORM 7** (TypeScript, Node.js 22). Проєкт продовжує лабораторні роботи 1–6: ER-модель, схема в 3НФ, DML/OLAP-запити та міграції — тепер це працюючий сервіс із транзакційними сценаріями, аналітикою, тестами та Docker.

**Виконали:** Горбань А.О., Долгіх Д.М. (група ІМ-55) · **Дисципліна:** Бази даних

## Технологічний стек

| Компонент | Технологія |
|---|---|
| Мова програмування | TypeScript 5.9, Node.js 22 |
| База даних | PostgreSQL 16 |
| ORM / SQL builder | Prisma ORM 7 (`@prisma/adapter-pg`); аналітичні запити — `$queryRaw` з параметризованим `Prisma.sql` |
| HTTP | Express 5 |
| Тестування | Vitest 3 (модульні + інтеграційні тести) |
| Контейнеризація | Docker Compose (PostgreSQL + застосунок) |

## Що вміє застосунок

- **Сценарії з транзакціями:** оформлення замовлення з кількома товарами (склад, ціни, платіж), реєстрація клієнта з адресою, зміна статусу замовлення, зміна ціни з історією, видалення скасованого замовлення, деактивація клієнта.
- **Захист від гонок:** `SELECT ... FOR UPDATE` для залишків і цін, оптимістичне блокування замовлення за номером версії.
- **Запити:** 4 прості вибірки (фільтри, пагінація, JOIN) і 6 аналітичних (CTE, віконні функції, `GROUP BY` / `HAVING`).
- **Цілісність на рівні БД:** `PRIMARY KEY`, `FOREIGN KEY`, `UNIQUE`, `CHECK`, `ENUM`, часткові індекси.
- **Тести:** модульні (без БД) та інтеграційні (на справжньому PostgreSQL), включно з тестами конкурентного доступу та відкату транзакцій.

## Швидкий старт (Docker)

Потрібен лише Docker Desktop.

```bash
git clone https://github.com/llliinaaa08-create/shop-db-coursework.git
cd shop-db-coursework
cp .env.example .env            # Windows PowerShell: Copy-Item .env.example .env
docker compose up --build -d    # PostgreSQL + застосунок; міграції й тестові дані застосовуються автоматично
curl http://localhost:3000/health
```

Відповідь: `{"status":"ok"}`. API доступне на `http://localhost:3000`, приклади запитів — у [`docs/api.http`](docs/api.http).

Корисні команди:

```bash
docker compose logs -f app                 # логи застосунку
docker compose run --rm app npm test       # усі тести в контейнері
docker compose run --rm app npm run demo   # друк результатів усіх запитів таблицями
docker compose down                        # зупинити (дані зберігаються у volume)
docker compose down -v                     # зупинити і видалити дані
```

> База `shop_test` для тестів створюється скриптом `docker/initdb` лише під час першого створення volume. Якщо volume вже існував, виконайте: `docker compose exec db createdb -U shop shop_test`.

## Локальний запуск (без контейнера застосунку)

Потрібні Node.js ≥ 22 і запущений PostgreSQL (наприклад, `docker compose up -d db`).

```bash
git clone https://github.com/llliinaaa08-create/shop-db-coursework.git && cd shop-db-coursework
cp .env.example .env            # DATABASE_URL та TEST_DATABASE_URL вказують на localhost:5432
npm install                     # після першого запуску закомітьте package-lock.json
npm run db:generate             # генерація Prisma Client у generated/prisma (папка не в git)
npm run db:migrate              # застосувати міграції
npm run db:seed                 # завантажити тестові дані (лише якщо БД порожня)
npm start                       # API на http://localhost:3000
```

| Команда | Дія |
|---|---|
| `npm run db:reseed` | Очистити таблиці й завантажити тестові дані заново |
| `npm run demo` | Надрукувати результати простих і аналітичних запитів |
| `npm run typecheck` | Перевірка типів TypeScript |

## Тести

```bash
npm test                   # усі тести (міграції тестової БД застосовуються автоматично)
npm run test:unit          # лише модульні, ~1 с, база не потрібна
npm run test:integration   # лише інтеграційні
npm run test:coverage      # звіт про покриття коду

# конкретний тестовий файл:
npx vitest run test/integration/orderCreation.test.ts
# конкретний тест за назвою:
npx vitest run -t "паралельні замовлення"
# у Docker:
docker compose run --rm app npx vitest run test/integration/orderCreation.test.ts
```

Інтеграційні тести працюють у базі `shop_test` і **відмовляються запускатись** на базі, назва якої не закінчується на `_test`. Перед кожним тестом таблиці очищаються (`TRUNCATE ... RESTART IDENTITY`), тому тести незалежні.

| Файл | Що перевіряє |
|---|---|
| `test/unit/*` | Валідація, розрахунок сум у копійках, автомат статусів (повний перебір 6×6) |
| `clientRegistration` | Створення клієнта+адреси, повторне використання довідника міст, відкат при дублікаті email |
| `orderCreation` | Суми зі знижкою, фіксація ціни, списання складу, відкат при нестачі товару, гонка за останню одиницю |
| `orderStatusUpdate` | Життєвий цикл, побічні ефекти, повернення на склад, оптимістичне блокування, паралельні зміни |
| `productPriceUpdate` | Історія цін, валідація, ролі, паралельні зміни (ланцюжок історії) |
| `orderDeletion` | Жорстке видалення, каскад, заборони (не скасоване, є оплата) |
| `clientDeactivation` | М'яке видалення, видимість у списках і в аналітиці, заборона при активних замовленнях |
| `productOrderQueries`, `clientShipmentQueries` | Фільтри, сортування, пагінація, JOIN простих запитів |
| `analyticsSales`, `analyticsCustomers` | Усі 6 аналітичних запитів на наборі даних із вручну порахованими результатами |
| `dbConstraints` | `CHECK`, `UNIQUE`, `FOREIGN KEY`, `ON DELETE`, наявність індексів |

## Структура проєкту

Структуру адаптовано до Prisma: роль `src/models` виконує `prisma/schema.prisma`, а каталог `migrations/` розташований у `prisma/migrations/` (так вимагає Prisma Migrate).

```
├── docker-compose.yml        # PostgreSQL + застосунок
├── Dockerfile
├── prisma/
│   ├── schema.prisma         # модель даних
│   ├── migrations/           # SQL-міграції (initial_schema, coursework_extensions)
│   └── seed.sql / seed.ts    # тестові дані (30 замовлень, 8 клієнтів, 14 товарів)
├── src/
│   ├── api/                  # app.ts + ordersRoutes.ts + clientsRoutes.ts
│   ├── services/             # по одному файлу на сценарій: createOrder, changeOrderStatus, deleteOrder,
│   │                         #   registerClient, deactivateClient, changeProductPrice
│   ├── repositories/         # прості вибірки (S1–S4)
│   │   └── analytics/        # аналітичні запити Q1–Q6, по одному файлу на запит
│   ├── validators.ts, pricing.ts, orderStateMachine.ts, errors.ts, domain.ts
│   └── db.ts                 # PrismaClient, inTransaction()
├── test/
│   ├── unit/                 # модульні тести (без БД)
│   ├── integration/          # інтеграційні тести (PostgreSQL)
│   └── helpers/              # фабрики даних, набір даних для аналітики, globalSetup
└── docs/
    ├── schema.md             # схема БД, нормалізація, обмеження, індекси
    ├── queries.md            # опис і приклади всіх запитів
    ├── architecture.md       # шари, транзакції, блокування, помилки, API
    ├── er-diagram.png / .mmd # ER-діаграма
    └── api.http              # приклади HTTP-запитів
```

## Приклади використання API

```bash
# Каталог: смартфони в наявності від дорогих до дешевих
curl "http://localhost:3000/products?categoryId=1&stockStatus=in_stock&sort=price_desc"

# Оформлення замовлення
curl -X POST http://localhost:3000/orders -H "Content-Type: application/json" -d '{
  "clientId": 1, "addressId": 1, "paymentMethod": "by_card", "discount": 5,
  "items": [{"productId": 1, "quantity": 1}, {"productId": 8, "quantity": 2}]
}'

# Не вистачає товару — 409 і перелік дефіцитних позицій
curl -X POST http://localhost:3000/orders -H "Content-Type: application/json" -d '{
  "clientId": 1, "addressId": 1, "paymentMethod": "online",
  "items": [{"productId": 3, "quantity": 9999}]
}'

# Аналітика: динаміка виручки
curl http://localhost:3000/analytics/monthly-trend
```

> У PowerShell використовуйте `curl.exe` та файл із тілом запиту (`-d "@body.json"`) або скористайтесь [`docs/api.http`](docs/api.http).

Помилки повертаються в єдиному форматі: `{ "error": { "code": "INSUFFICIENT_STOCK", "message": "...", "details": [...] } }`.

## Відповідність вимогам курсової

| Вимога | Де реалізовано |
|---|---|
| Схема в 3НФ, 5–7+ таблиць, PK/FK/CHECK, індекси | 13 таблиць — [`docs/schema.md`](docs/schema.md), `prisma/migrations/` |
| ER-діаграма | [`docs/er-diagram.png`](docs/er-diagram.png) |
| Створення складної сутності в транзакції | `createOrder`, `registerClient` |
| Оновлення з блокуванням | `changeOrderStatus` (оптимістичне), `changeProductPrice` (`FOR UPDATE`) |
| Видалення | `deleteCancelledOrder` (hard, каскад), `deactivateClient` (soft) |
| 2 прості SELECT на учасника | S1–S4 — [`docs/queries.md`](docs/queries.md) |
| Аналітичний запит (CTE / віконні / HAVING) на учасника | Q1–Q6 — [`docs/queries.md`](docs/queries.md) |
| Тести, відкат транзакцій, помилки | `test/`, розділ «Тести» |
| Docker Compose | `docker-compose.yml`, `Dockerfile` |
| Документація | `README.md`, `docs/*` |
| Внесок учасників | [`CONTRIBUTIONS.md`](CONTRIBUTIONS.md) |

## Можливі проблеми

| Симптом | Що робити |
|---|---|
| `database "shop_test" does not exist` | `docker compose exec db createdb -U shop shop_test` |
| `Cannot find module '../generated/prisma/client'` | `npm run db:generate` |
| `port is already allocated` | Змініть `DB_PORT` / `APP_PORT` у `.env` |
| `exec ... no such file or directory` у контейнері на Windows | Файли мають закінчення рядків LF; у репозиторії є `.gitattributes`, перекопіюйте проєкт після `git clone` |
| `БД вже містить дані — seed пропущено` | Це нормально. Щоб завантажити дані заново: `npm run db:reseed` |
