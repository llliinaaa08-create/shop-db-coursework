-- Розширення схеми для курсової роботи

-- client: email, мітки часу, soft delete
ALTER TABLE "client" DROP CONSTRAINT "chk_client_email";
ALTER TABLE "client" ALTER COLUMN "email" TYPE VARCHAR(255);
ALTER TABLE "client" ADD CONSTRAINT "chk_client_email"
    CHECK ("email" ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$');

ALTER TABLE "client"
    ADD COLUMN "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "deleted_at" TIMESTAMPTZ(6);

CREATE UNIQUE INDEX "client_email_key" ON "client"("email");

-- address і category
ALTER TABLE "address" ALTER COLUMN "street" TYPE VARCHAR(64);
CREATE UNIQUE INDEX "category_category_name_key" ON "category"("category_name");

-- product: перевірка ціни і мітки часу
ALTER TABLE "product" DROP CONSTRAINT "chk_product_price";
ALTER TABLE "product" ADD CONSTRAINT "chk_product_price" CHECK ("price" > 0);

ALTER TABLE "product"
    ADD COLUMN "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- orders: дефолти, необов'язковий менеджер, version
UPDATE "orders" SET "discount" = 0 WHERE "discount" IS NULL;

ALTER TABLE "orders"
    ALTER COLUMN "discount" SET DEFAULT 0,
    ALTER COLUMN "discount" SET NOT NULL,
    ALTER COLUMN "status" SET DEFAULT 'confirmed',
    ALTER COLUMN "worker_id" DROP NOT NULL,
    ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "orders" ADD CONSTRAINT "chk_orders_version" CHECK ("version" >= 0);

ALTER TABLE "orders" DROP CONSTRAINT "orders_worker_id_fkey";
ALTER TABLE "orders" ADD CONSTRAINT "orders_worker_id_fkey"
    FOREIGN KEY ("worker_id") REFERENCES "worker"("worker_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- order_item: фіксація ціни на момент покупки (з 1 лаби)
ALTER TABLE "order_item" ADD COLUMN "unit_price" DECIMAL(10,2);

UPDATE "order_item" oi
SET "unit_price" = p."price"
FROM "product" p
WHERE p."product_id" = oi."product_id";

ALTER TABLE "order_item" ALTER COLUMN "unit_price" SET NOT NULL;
ALTER TABLE "order_item" ADD CONSTRAINT "chk_order_item_unit_price" CHECK ("unit_price" > 0);

ALTER TABLE "order_item" DROP CONSTRAINT "order_item_order_id_fkey";
ALTER TABLE "order_item" ADD CONSTRAINT "order_item_order_id_fkey"
    FOREIGN KEY ("order_id") REFERENCES "orders"("order_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- shipment: дата відправки обов'язкова для shipped/delivered
ALTER TABLE "shipment" ADD CONSTRAINT "chk_shipment_shipping_date"
    CHECK ("shipment_status" NOT IN ('shipped', 'delivered') OR "shipping_date" IS NOT NULL);

-- review: один відгук на товар від клієнта
CREATE UNIQUE INDEX "uq_review_product_client" ON "review"("product_id", "client_id");

-- історія зміни цін
CREATE TABLE "product_price_history" (
    "history_id" SERIAL NOT NULL,
    "old_price" DECIMAL(10,2) NOT NULL,
    "new_price" DECIMAL(10,2) NOT NULL,
    "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "product_id" INTEGER NOT NULL,
    "changed_by" INTEGER,

    CONSTRAINT "product_price_history_pkey" PRIMARY KEY ("history_id"),
    CONSTRAINT "chk_price_history_prices" CHECK ("old_price" > 0 AND "new_price" > 0 AND "old_price" <> "new_price")
);

ALTER TABLE "product_price_history" ADD CONSTRAINT "product_price_history_product_id_fkey"
    FOREIGN KEY ("product_id") REFERENCES "product"("product_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_price_history" ADD CONSTRAINT "product_price_history_changed_by_fkey"
    FOREIGN KEY ("changed_by") REFERENCES "worker"("worker_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- індекси
CREATE INDEX "idx_address_client_id" ON "address"("client_id");
CREATE INDEX "idx_product_category_id" ON "product"("category_id");
CREATE INDEX "idx_orders_status_order_date" ON "orders"("status", "order_date");
CREATE INDEX "idx_orders_address_id" ON "orders"("address_id");
CREATE INDEX "idx_order_item_product_id" ON "order_item"("product_id");
CREATE INDEX "idx_payment_order_id" ON "payment"("order_id");
CREATE INDEX "idx_shipment_order_id" ON "shipment"("order_id");
CREATE INDEX "idx_shipment_worker_status" ON "shipment"("worker_id", "shipment_status");
CREATE INDEX "idx_price_history_product" ON "product_price_history"("product_id", "changed_at");

-- частковий індекс (активні клієнти)
CREATE INDEX "idx_client_active_created" ON "client"("created_at") WHERE "deleted_at" IS NULL;
