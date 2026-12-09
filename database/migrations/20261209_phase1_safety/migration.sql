-- DropForeignKey
ALTER TABLE "invoice_items" DROP CONSTRAINT "invoice_items_invoice_id_fkey";

-- DropForeignKey
ALTER TABLE "lab_order_items" DROP CONSTRAINT "lab_order_items_lab_order_id_fkey";

-- DropForeignKey
ALTER TABLE "lab_result_parameters" DROP CONSTRAINT "lab_result_parameters_lab_result_id_fkey";

-- DropForeignKey
ALTER TABLE "lab_test_parameters" DROP CONSTRAINT "lab_test_parameters_lab_test_id_fkey";

-- DropForeignKey
ALTER TABLE "medication_administrations" DROP CONSTRAINT "medication_administrations_admission_id_fkey";

-- DropForeignKey
ALTER TABLE "nursing_notes" DROP CONSTRAINT "nursing_notes_admission_id_fkey";

-- DropForeignKey
ALTER TABLE "pharmacy_sale_items" DROP CONSTRAINT "pharmacy_sale_items_pharmacy_sale_id_fkey";

-- DropForeignKey
ALTER TABLE "prescription_items" DROP CONSTRAINT "prescription_items_prescription_id_fkey";

-- DropForeignKey
ALTER TABLE "purchase_items" DROP CONSTRAINT "purchase_items_purchase_order_id_fkey";

-- DropForeignKey
ALTER TABLE "vital_records" DROP CONSTRAINT "vital_records_admission_id_fkey";

-- AlterTable
ALTER TABLE "admissions" ADD COLUMN     "deleted_at" TIMESTAMPTZ(6),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "encounters" ADD COLUMN     "deleted_at" TIMESTAMPTZ(6),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "deleted_at" TIMESTAMPTZ(6),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "lab_categories" ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "lab_orders" ADD COLUMN     "deleted_at" TIMESTAMPTZ(6),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "medicine_batches" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "prescriptions" ADD COLUMN     "deleted_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "route" VARCHAR(120) NOT NULL,
    "idempotency_key" VARCHAR(200) NOT NULL,
    "request_hash" VARCHAR(64) NOT NULL,
    "status_code" INTEGER,
    "response_body" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_keys_user_id_route_idempotency_key_key" ON "idempotency_keys"("user_id", "route", "idempotency_key");

-- CreateIndex
CREATE INDEX "invoice_items_invoice_id_idx" ON "invoice_items"("invoice_id");

-- CreateIndex
CREATE INDEX "lab_result_parameters_lab_result_id_idx" ON "lab_result_parameters"("lab_result_id");

-- CreateIndex
CREATE INDEX "lab_result_parameters_lab_test_parameter_id_idx" ON "lab_result_parameters"("lab_test_parameter_id");

-- CreateIndex
CREATE INDEX "lab_test_parameters_lab_test_id_idx" ON "lab_test_parameters"("lab_test_id");

-- CreateIndex
CREATE INDEX "lab_verifications_lab_result_id_idx" ON "lab_verifications"("lab_result_id");

-- CreateIndex
CREATE INDEX "pharmacy_sale_items_pharmacy_sale_id_idx" ON "pharmacy_sale_items"("pharmacy_sale_id");

-- CreateIndex
CREATE INDEX "prescription_items_prescription_id_idx" ON "prescription_items"("prescription_id");

-- CreateIndex
CREATE INDEX "purchase_items_purchase_order_id_idx" ON "purchase_items"("purchase_order_id");

-- CreateIndex
CREATE INDEX "refunds_invoice_id_idx" ON "refunds"("invoice_id");

-- CreateIndex
CREATE INDEX "sales_returns_pharmacy_sale_id_idx" ON "sales_returns"("pharmacy_sale_id");

-- CreateIndex
CREATE INDEX "stock_adjustments_batch_id_idx" ON "stock_adjustments"("batch_id");

-- AddForeignKey
ALTER TABLE "prescription_items" ADD CONSTRAINT "prescription_items_prescription_id_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vital_records" ADD CONSTRAINT "vital_records_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "admissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nursing_notes" ADD CONSTRAINT "nursing_notes_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "admissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medication_administrations" ADD CONSTRAINT "medication_administrations_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "admissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_test_parameters" ADD CONSTRAINT "lab_test_parameters_lab_test_id_fkey" FOREIGN KEY ("lab_test_id") REFERENCES "lab_tests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_order_items" ADD CONSTRAINT "lab_order_items_lab_order_id_fkey" FOREIGN KEY ("lab_order_id") REFERENCES "lab_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_result_parameters" ADD CONSTRAINT "lab_result_parameters_lab_result_id_fkey" FOREIGN KEY ("lab_result_id") REFERENCES "lab_results"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pharmacy_sale_items" ADD CONSTRAINT "pharmacy_sale_items_pharmacy_sale_id_fkey" FOREIGN KEY ("pharmacy_sale_id") REFERENCES "pharmacy_sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================================
-- APPENDIX (hand-reviewed, Phase 1): pre-existing schema drift fixes.
-- These objects already exist on the live DB (applied long ago via
-- `prisma db push`) but were missing from migration history, so a fresh
-- `migrate deploy` would NOT reproduce the schema. IF NOT EXISTS guards
-- make these statements no-ops where the objects already exist.
-- ============================================================================

-- CreateTable (drift fix)
CREATE TABLE IF NOT EXISTS "code_counters" (
    "prefix" VARCHAR(20) NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "code_counters_pkey" PRIMARY KEY ("prefix")
);

-- AlterTable (drift fix: Medicine pack fields)
ALTER TABLE "medicines" ADD COLUMN IF NOT EXISTS "base_unit" VARCHAR(30) NOT NULL DEFAULT 'Tablet';
ALTER TABLE "medicines" ADD COLUMN IF NOT EXISTS "pack_name" VARCHAR(30);
ALTER TABLE "medicines" ADD COLUMN IF NOT EXISTS "pack_size" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "medicines" ADD COLUMN IF NOT EXISTS "unit_price" DECIMAL(12,2);
ALTER TABLE "medicines" ADD COLUMN IF NOT EXISTS "pack_price" DECIMAL(12,2);

-- CreateIndex (drift fix)
CREATE INDEX IF NOT EXISTS "lab_orders_status_ordered_at_idx" ON "lab_orders"("status", "ordered_at");

-- Bed double-allocation guard: at most one current allocation per bed.
-- (Partial index cannot be expressed in Prisma schema; SQL-only by design.
--  Fails loudly if duplicate current allocations already exist.)
CREATE UNIQUE INDEX IF NOT EXISTS "bed_allocations_one_current_per_bed_key"
  ON "bed_allocations"("bed_id") WHERE "is_current" = true;

-- AlterTable (drift fix: logo_url VARCHAR(500) in init vs TEXT in schema;
-- no-op where db push already widened it)
ALTER TABLE "hospital_settings" ALTER COLUMN "logo_url" TYPE TEXT;

-- CreateIndex (drift fix: present in schema + live DB via db push, missing
-- from migration history)
CREATE INDEX IF NOT EXISTS "lab_order_items_lab_order_id_idx" ON "lab_order_items"("lab_order_id");
