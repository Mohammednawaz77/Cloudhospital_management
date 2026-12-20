-- Phase 5: credit notes for immutable invoices + ledger balance.
-- Invoices are never edited or deleted after issue; refunds/credit notes are
-- the only ways to reduce an outstanding balance. credited_amount on the
-- invoice keeps the outstanding calculation cheap and consistent with the
-- credit_notes ledger (service layer updates both atomically).
CREATE TABLE "credit_notes" (
  "id" UUID NOT NULL,
  "credit_note_number" VARCHAR(30) NOT NULL,
  "invoice_id" UUID NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "reason" TEXT NOT NULL,
  "approved_by_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "credit_notes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "credit_notes_credit_note_number_key" ON "credit_notes"("credit_note_number");

CREATE INDEX "credit_notes_invoice_id_idx" ON "credit_notes"("invoice_id");

CREATE INDEX "credit_notes_created_at_idx" ON "credit_notes"("created_at");

ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "invoices" ADD COLUMN "credited_amount" DECIMAL(12,2) NOT NULL DEFAULT 0;