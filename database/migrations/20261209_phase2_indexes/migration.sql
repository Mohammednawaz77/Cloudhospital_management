-- Phase 2 (DATA-9 closeout): indexes for remaining unindexed FKs.
-- Additive only (CREATE INDEX IF NOT EXISTS); no table/column/data changes.
-- Phase 1 already added: prescription_items.prescription_id,
-- lab_test_parameters.lab_test_id, lab_result_parameters.*, lab_verifications,
-- purchase_items, stock_adjustments, pharmacy_sale_items, sales_returns,
-- invoice_items, refunds. LabCategory has no outgoing FK (incoming
-- lab_tests.category_id already indexed). MedicineBatch.medicineId is the
-- leading column of its unique (medicineId, batchNumber) index.

-- Encounter -> Appointment (appointment-arrival queue lookup)
CREATE INDEX IF NOT EXISTS "encounters_appointment_id_idx" ON "encounters"("appointment_id");

-- Consultation -> Encounter (encounter detail loads consultations)
CREATE INDEX IF NOT EXISTS "consultations_encounter_id_idx" ON "consultations"("encounter_id");

-- Payment FKs (invoice detail payments list; appointment/payment-method reports)
CREATE INDEX IF NOT EXISTS "payments_invoice_id_idx" ON "payments"("invoice_id");
CREATE INDEX IF NOT EXISTS "payments_appointment_id_idx" ON "payments"("appointment_id");
CREATE INDEX IF NOT EXISTS "payments_payment_method_id_idx" ON "payments"("payment_method_id");

-- Expense (recorded-by audit queries; incurred-date report ranges)
CREATE INDEX IF NOT EXISTS "expenses_recorded_by_id_idx" ON "expenses"("recorded_by_id");
CREATE INDEX IF NOT EXISTS "expenses_incurred_at_idx" ON "expenses"("incurred_at");
