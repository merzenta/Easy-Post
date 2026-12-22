-- AlterTable
ALTER TABLE "merchant_subscriptions" ADD COLUMN     "billing_interval" TEXT,
ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'USD',
ADD COLUMN     "last_event_at" TIMESTAMP(3),
ADD COLUMN     "paid_through" TIMESTAMP(3),
ADD COLUMN     "payment_status" TEXT NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "pending_at" TIMESTAMP(3),
ADD COLUMN     "pending_plan" TEXT,
ADD COLUMN     "price_decimal" DECIMAL(18,6),
ADD COLUMN     "removed_at" TIMESTAMP(3),
ADD COLUMN     "verified_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "monthly_usages" ADD COLUMN     "cycle_end" TIMESTAMP(3),
ADD COLUMN     "cycle_start" TIMESTAMP(3),
ADD COLUMN     "reserved" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "test_labels" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "subscription_usage_logs" ADD COLUMN     "currency" TEXT,
ADD COLUMN     "cycle_key" TEXT,
ADD COLUMN     "environment" TEXT,
ADD COLUMN     "purchase_key" TEXT,
ADD COLUMN     "rate_decimal" DECIMAL(18,6);

-- CreateTable
CREATE TABLE "billing_event_receipts" (
    "id" TEXT NOT NULL,
    "instance_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "effective_at" TIMESTAMP(3) NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3),
    "details" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "retry_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,

    CONSTRAINT "billing_event_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_transitions" (
    "id" TEXT NOT NULL,
    "instance_id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_transitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_reservations" (
    "id" TEXT NOT NULL,
    "instance_id" TEXT NOT NULL,
    "purchase_key" TEXT NOT NULL,
    "shipment_id" TEXT NOT NULL,
    "cycle_key" TEXT NOT NULL,
    "plan_type" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RESERVED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "usage_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "billing_event_receipts_status_retry_at_idx" ON "billing_event_receipts"("status", "retry_at");

-- CreateIndex
CREATE INDEX "billing_event_receipts_instance_id_effective_at_idx" ON "billing_event_receipts"("instance_id", "effective_at");

-- CreateIndex
CREATE INDEX "subscription_transitions_instance_id_created_at_idx" ON "subscription_transitions"("instance_id", "created_at");

-- CreateIndex
CREATE INDEX "usage_reservations_status_updated_at_idx" ON "usage_reservations"("status", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "usage_reservations_instance_id_purchase_key_key" ON "usage_reservations"("instance_id", "purchase_key");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_usage_logs_instance_id_purchase_key_key" ON "subscription_usage_logs"("instance_id", "purchase_key");

