-- Phase 3: Core clinical, nursing, receipt snapshot, and service catalog schema updates

ALTER TABLE "hospital_settings"
  ADD COLUMN "working_hours_json" JSONB;

CREATE TABLE "hospital_services" (
  "id" UUID NOT NULL,
  "code" VARCHAR(30) NOT NULL,
  "name" VARCHAR(150) NOT NULL,
  "category" VARCHAR(60) NOT NULL,
  "charge" DECIMAL(12,2) NOT NULL,
  "description" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "hospital_services_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hospital_services_code_key" ON "hospital_services"("code");

ALTER TABLE "doctors"
  ALTER COLUMN "registration_number" DROP NOT NULL;

ALTER TABLE "beds"
  ADD COLUMN "room_number" VARCHAR(30),
  ADD COLUMN "bed_category" VARCHAR(40);

CREATE TABLE "vital_records" (
  "id" UUID NOT NULL,
  "admission_id" UUID NOT NULL,
  "recorded_by_id" UUID NOT NULL,
  "temperature" VARCHAR(20),
  "blood_pressure" VARCHAR(20),
  "pulse_rate" INTEGER,
  "resp_rate" INTEGER,
  "spo2" INTEGER,
  "notes" TEXT,
  "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "vital_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "vital_records_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "admissions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "vital_records_admission_id_recorded_at_idx" ON "vital_records"("admission_id", "recorded_at");

CREATE TABLE "nursing_notes" (
  "id" UUID NOT NULL,
  "admission_id" UUID NOT NULL,
  "recorded_by_id" UUID NOT NULL,
  "shift" VARCHAR(30),
  "note" TEXT NOT NULL,
  "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "nursing_notes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "nursing_notes_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "admissions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "nursing_notes_admission_id_recorded_at_idx" ON "nursing_notes"("admission_id", "recorded_at");

CREATE TABLE "medication_administrations" (
  "id" UUID NOT NULL,
  "admission_id" UUID NOT NULL,
  "administered_by_id" UUID NOT NULL,
  "medicine_name" VARCHAR(150) NOT NULL,
  "dosage" VARCHAR(80) NOT NULL,
  "route" VARCHAR(40),
  "notes" TEXT,
  "administered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "medication_administrations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "medication_administrations_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "admissions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "medication_administrations_admission_id_administered_at_idx" ON "medication_administrations"("admission_id", "administered_at");

ALTER TABLE "pharmacy_sales"
  ADD COLUMN "prescription_id" UUID,
  ADD CONSTRAINT "pharmacy_sales_prescription_id_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "payments"
  ADD COLUMN "appointment_id" UUID,
  ADD COLUMN "receipt_snapshot_json" JSONB,
  ADD CONSTRAINT "payments_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
