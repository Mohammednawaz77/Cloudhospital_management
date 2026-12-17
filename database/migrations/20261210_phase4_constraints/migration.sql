-- Phase 4 backend-quality DB constraints (additive only).
-- Live data verified clean before applying (2026-12-10):
--   0 medicine_batches with quantity_on_hand < 0
--   0 duplicate current (is_current) bed allocations per bed/admission
-- Mirrors service-level invariants at the DB layer (defense in depth):
--   * stock >= 0                     (service: FEFO/insufficient checks)
--   * one current bed per admission  (service: admit/transfer checks)
--   * verified lab results immutable (service: 'Finalized verified results...')
--   * discharged admissions read-only(service: ADMITTED-only charting guards)
-- Expired-not-dispensable cannot be a CHECK (time-based); enforced in the
-- pharmacy FEFO sale flow (expiryDate >= today IST) and covered by tests.
-- NOTE: Prisma schema cannot express CHECK / partial-unique / triggers, so
-- these live here only (same precedent as Phase 3 append-only trigger).
-- `prisma migrate dev` will report drift for these objects; do not drop them.

ALTER TABLE medicine_batches
  ADD CONSTRAINT medicine_batches_quantity_on_hand_nonnegative
  CHECK (quantity_on_hand >= 0);

CREATE UNIQUE INDEX bed_allocations_one_current_per_bed
  ON bed_allocations (bed_id) WHERE is_current;

CREATE UNIQUE INDEX bed_allocations_one_current_per_admission
  ON bed_allocations (admission_id) WHERE is_current;

-- Verified lab results: parameters immutable while parent is VERIFIED;
-- a VERIFIED result cannot be deleted, and its status may only move to
-- AMENDED (the amendment path creates a new version; direct value edits
-- stay blocked, matching laboratory.service guards).
CREATE OR REPLACE FUNCTION lab_verified_immutable() RETURNS trigger AS $$
DECLARE
  parent_status text;
BEGIN
  IF TG_TABLE_NAME = 'lab_result_parameters' THEN
    SELECT status INTO parent_status
      FROM lab_results
     WHERE id = COALESCE(NEW.lab_result_id, OLD.lab_result_id);
    IF parent_status = 'VERIFIED' THEN
      RAISE EXCEPTION 'Verified lab results are finalized; amend via a new result version';
    END IF;
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' AND OLD.status = 'VERIFIED' THEN
    RAISE EXCEPTION 'Verified lab results cannot be deleted';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'VERIFIED'
     AND NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status <> 'AMENDED' THEN
    RAISE EXCEPTION 'Verified lab results are finalized; amend via a new result version';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER lab_result_parameters_verified_guard
  BEFORE UPDATE OR DELETE ON lab_result_parameters
  FOR EACH ROW EXECUTE FUNCTION lab_verified_immutable();

CREATE TRIGGER lab_results_verified_guard
  BEFORE UPDATE OR DELETE ON lab_results
  FOR EACH ROW EXECUTE FUNCTION lab_verified_immutable();

-- Discharged admissions: no new charting rows, no clinical-notes edits.
-- (The discharge transition itself is unaffected: OLD.status is ADMITTED.)
CREATE OR REPLACE FUNCTION discharged_admission_readonly() RETURNS trigger AS $$
DECLARE
  adm_status text;
BEGIN
  IF TG_TABLE_NAME = 'admissions' THEN
    IF OLD.status = 'DISCHARGED'
       AND NEW.clinical_notes IS DISTINCT FROM OLD.clinical_notes THEN
      RAISE EXCEPTION 'Patient already discharged; clinical notes are read-only';
    END IF;
    RETURN NEW;
  END IF;
  SELECT status INTO adm_status FROM admissions WHERE id = NEW.admission_id;
  IF adm_status = 'DISCHARGED' THEN
    RAISE EXCEPTION 'Patient already discharged; charting is read-only';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vital_records_discharged_guard
  BEFORE INSERT ON vital_records
  FOR EACH ROW EXECUTE FUNCTION discharged_admission_readonly();

CREATE TRIGGER nursing_notes_discharged_guard
  BEFORE INSERT ON nursing_notes
  FOR EACH ROW EXECUTE FUNCTION discharged_admission_readonly();

CREATE TRIGGER medication_administrations_discharged_guard
  BEFORE INSERT ON medication_administrations
  FOR EACH ROW EXECUTE FUNCTION discharged_admission_readonly();

CREATE TRIGGER admissions_discharged_notes_guard
  BEFORE UPDATE ON admissions
  FOR EACH ROW EXECUTE FUNCTION discharged_admission_readonly();
