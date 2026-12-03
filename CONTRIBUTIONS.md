# Внесок учасників

Група ІМ-55. Роботу виконано в парі: кожна реалізувала власні сценарії разом із тестами, а проєктування схеми й інфраструктура розподілені нижче. Усі зміни потрапляли в `main` через pull request із обов'язковим схваленням напарниці (історія видна в розділі Pull requests).

## Горбань А.О. (гілка `alina`)

| Категорія | Реалізація | Файли |
|---|---|---|
| Основа | Схема Prisma, міграції `initial_schema` і `coursework_extensions`, тестові дані, ER-діаграма, `docs/schema.md`, конфігурація проєкту, розрахунок сум у копійках | `prisma/`, `docs/schema.md`, `docs/er-diagram.*`, `package.json`, `src/pricing.ts` |
| Створення | Оформлення замовлення з кількома товарами (транзакція, `FOR UPDATE`, фіксація ціни, списання складу) | `src/services/createOrder.ts` |
| Оновлення | Зміна статусу замовлення (оптимістичне блокування, автомат статусів, побічні ефекти) | `src/services/changeOrderStatus.ts`, `src/orderStateMachine.ts` |
| Видалення | Жорстке видалення скасованого замовлення (каскад, перевірки) | `src/services/deleteOrder.ts` |
| Прості SELECT | S1 каталог товарів; S2 замовлення за статусом (JOIN) | `productRepository.ts`, `orderRepository.ts` |
| Аналітика | Q1 виручка за категоріями й місяцями; Q2 топ-N товарів у категорії; Q4 динаміка виручки | `src/repositories/analytics/` |
| API | Маршрути каталогу й замовлень, збирання застосунку, точка входу, демо | `src/api/ordersRoutes.ts`, `src/api/app.ts`, `src/index.ts`, `src/demo.ts` |
| Тести | `orderCreation`, `orderStatusUpdate`, `orderDeletion`, `dbConstraints`, `productOrderQueries`, `analyticsSales`, `orderStateMachine`, `pricing` | `test/` |

## Долгіх Д.М. (гілка `dasha`)

| Категорія | Реалізація | Файли |
|---|---|---|
| Основа | Docker Compose, Dockerfile, доменні помилки, валідація, доступ до БД, тестова інфраструктура | `docker/`, `Dockerfile`, `docker-compose.yml`, `src/errors.ts`, `src/validators.ts`, `src/db.ts`, `test/helpers/` |
| Створення | Реєстрація клієнта з адресою (upsert довідника міст, перевірка email, відкат) | `src/services/registerClient.ts` |
| Оновлення | Зміна ціни товару з історією цін (`FOR UPDATE`) | `src/services/changeProductPrice.ts` |
| Видалення | М'яке видалення: деактивація клієнта | `src/services/deactivateClient.ts` |
| Прості SELECT | S3 активні клієнти; S4 відправлення з фільтром по зв'язаній таблиці | `clientRepository.ts`, `shipmentRepository.ts` |
| Аналітика | Q3 цінність клієнтів і сегментація; Q5 показники кур'єрів; Q6 товари, які купують разом | `src/repositories/analytics/` |
| API | Маршрути клієнтів, цін, відправлень та аналітики клієнтів | `src/api/clientsRoutes.ts` |
| Документація | `README.md`, `docs/architecture.md`, `docs/queries.md`, `docs/api.http` | `README.md`, `docs/` |
| Тести | `clientRegistration`, `productPriceUpdate`, `clientDeactivation`, `clientShipmentQueries`, `analyticsCustomers`, `validators` | `test/` |

## Взаємне рев'ю

Кожен pull request схвалювала напарниця. Рев'ю виконувалось і для розділів, які вона не писала, щоб обидві могли пояснити весь проєкт на захисті.
