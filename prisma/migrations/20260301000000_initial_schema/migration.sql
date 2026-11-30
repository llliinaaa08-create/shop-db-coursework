-- Початкова схема = стан бази після лаб 2, 5 (3НФ) та 6 (таблиця review)

-- CreateEnum
CREATE TYPE "role_name" AS ENUM ('admin', 'courier', 'operator', 'manager');
CREATE TYPE "status_name" AS ENUM ('confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded');
CREATE TYPE "stock_status_name" AS ENUM ('in stock', 'out of stock', 'coming soon');
CREATE TYPE "methods" AS ENUM ('by card', 'online', 'by cash on delivery');
CREATE TYPE "payment_status_name" AS ENUM ('paid', 'not paid');

-- CreateTable
CREATE TABLE "client" (
    "client_id" SERIAL NOT NULL,
    "client_name" VARCHAR(32) NOT NULL,
    "last_name" VARCHAR(32) NOT NULL,
    "email" VARCHAR(32) NOT NULL,
    "phone_number" VARCHAR(20),

    CONSTRAINT "client_pkey" PRIMARY KEY ("client_id"),
    CONSTRAINT "chk_client_email" CHECK ("email" LIKE '%@%.%')
);

CREATE TABLE "postal_location" (
    "location_id" SERIAL NOT NULL,
    "country" VARCHAR(32) NOT NULL,
    "city" VARCHAR(32) NOT NULL,
    "postal_code" VARCHAR(32) NOT NULL,

    CONSTRAINT "postal_location_pkey" PRIMARY KEY ("location_id")
);

CREATE TABLE "address" (
    "address_id" SERIAL NOT NULL,
    "street" VARCHAR(32) NOT NULL,
    "location_id" INTEGER NOT NULL,
    "client_id" INTEGER NOT NULL,

    CONSTRAINT "address_pkey" PRIMARY KEY ("address_id")
);

CREATE TABLE "worker" (
    "worker_id" SERIAL NOT NULL,
    "worker_role" "role_name" NOT NULL,
    "first_name" VARCHAR(32) NOT NULL,
    "last_name" VARCHAR(32) NOT NULL,
    "phone_number" VARCHAR(13),

    CONSTRAINT "worker_pkey" PRIMARY KEY ("worker_id")
);

CREATE TABLE "category" (
    "category_id" SERIAL NOT NULL,
    "category_name" VARCHAR(32) NOT NULL,
    "description" VARCHAR(255) NOT NULL,

    CONSTRAINT "category_pkey" PRIMARY KEY ("category_id")
);

CREATE TABLE "product" (
    "product_id" SERIAL NOT NULL,
    "product_name" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "description" VARCHAR(255) NOT NULL,
    "stock_status" "stock_status_name" NOT NULL,
    "is_featured" BOOLEAN NOT NULL DEFAULT false,
    "category_id" INTEGER NOT NULL,

    CONSTRAINT "product_pkey" PRIMARY KEY ("product_id"),
    CONSTRAINT "chk_product_price" CHECK ("price" >= 0),
    CONSTRAINT "chk_product_quantity" CHECK ("quantity" >= 0),
    CONSTRAINT "chk_product_stock_consistency" CHECK ("stock_status" <> 'out of stock' OR "quantity" = 0)
);

CREATE TABLE "orders" (
    "order_id" SERIAL NOT NULL,
    "order_date" DATE NOT NULL DEFAULT CURRENT_DATE,
    "order_price" DECIMAL(10,2) NOT NULL,
    "status" "status_name" NOT NULL,
    "discount" INTEGER,
    "address_id" INTEGER NOT NULL,
    "worker_id" INTEGER NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("order_id"),
    CONSTRAINT "chk_orders_price" CHECK ("order_price" >= 0),
    CONSTRAINT "chk_orders_discount" CHECK ("discount" >= 0 AND "discount" <= 100)
);

CREATE TABLE "order_item" (
    "order_item_id" SERIAL NOT NULL,
    "quantity" INTEGER NOT NULL,
    "order_id" INTEGER NOT NULL,
    "product_id" INTEGER NOT NULL,

    CONSTRAINT "order_item_pkey" PRIMARY KEY ("order_item_id"),
    CONSTRAINT "chk_order_item_quantity" CHECK ("quantity" > 0)
);

CREATE TABLE "payment" (
    "payment_id" SERIAL NOT NULL,
    "payment_date" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "payment_method" "methods" NOT NULL,
    "payment_status" "payment_status_name" NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "order_id" INTEGER NOT NULL,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("payment_id"),
    CONSTRAINT "chk_payment_price" CHECK ("price" >= 0)
);

CREATE TABLE "carrier" (
    "carrier_id" SERIAL NOT NULL,
    "carrier_name" VARCHAR(64) NOT NULL,

    CONSTRAINT "carrier_pkey" PRIMARY KEY ("carrier_id")
);

CREATE TABLE "shipment" (
    "shipment_id" SERIAL NOT NULL,
    "tracking_number" TEXT,
    "shipment_status" VARCHAR(50) NOT NULL DEFAULT 'processing',
    "shipping_date" DATE,
    "carrier_id" INTEGER,
    "order_id" INTEGER NOT NULL,
    "worker_id" INTEGER,

    CONSTRAINT "shipment_pkey" PRIMARY KEY ("shipment_id"),
    CONSTRAINT "chk_shipment_status" CHECK ("shipment_status" IN ('processing', 'shipped', 'delivered', 'cancelled'))
);

CREATE TABLE "review" (
    "review_id" SERIAL NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "product_id" INTEGER NOT NULL,
    "client_id" INTEGER NOT NULL,

    CONSTRAINT "review_pkey" PRIMARY KEY ("review_id"),
    CONSTRAINT "chk_review_rating" CHECK ("rating" >= 1 AND "rating" <= 5)
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_postal_location" ON "postal_location"("country", "postal_code");
CREATE UNIQUE INDEX "worker_phone_number_key" ON "worker"("phone_number");
CREATE UNIQUE INDEX "unique_order_item" ON "order_item"("order_id", "product_id");
CREATE UNIQUE INDEX "carrier_carrier_name_key" ON "carrier"("carrier_name");
CREATE UNIQUE INDEX "shipment_tracking_number_key" ON "shipment"("tracking_number");

-- AddForeignKey
ALTER TABLE "address" ADD CONSTRAINT "address_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "postal_location"("location_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "address" ADD CONSTRAINT "address_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "client"("client_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product" ADD CONSTRAINT "product_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "category"("category_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_address_id_fkey" FOREIGN KEY ("address_id") REFERENCES "address"("address_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "worker"("worker_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "order_item" ADD CONSTRAINT "order_item_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("order_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "order_item" ADD CONSTRAINT "order_item_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("product_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment" ADD CONSTRAINT "payment_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("order_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "shipment" ADD CONSTRAINT "shipment_carrier_id_fkey" FOREIGN KEY ("carrier_id") REFERENCES "carrier"("carrier_id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "shipment" ADD CONSTRAINT "shipment_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("order_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "shipment" ADD CONSTRAINT "shipment_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "worker"("worker_id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "review" ADD CONSTRAINT "review_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("product_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "review" ADD CONSTRAINT "review_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "client"("client_id") ON DELETE CASCADE ON UPDATE CASCADE;
