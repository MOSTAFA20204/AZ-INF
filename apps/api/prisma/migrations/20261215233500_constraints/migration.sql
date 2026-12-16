-- Integrity rules Prisma cannot express. See docs/blueprint: "Integrity rules enforced in the database".
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Currency codes are three upper-case letters.
ALTER TABLE clients          ADD CONSTRAINT clients_currency_chk        CHECK (billing_currency ~ '^[A-Z]{3}$');
ALTER TABLE revenue_lines    ADD CONSTRAINT revenue_currency_chk        CHECK (currency ~ '^[A-Z]{3}$');
ALTER TABLE pricing_plans    ADD CONSTRAINT pricing_plans_currency_chk  CHECK (currency ~ '^[A-Z]{3}$');
ALTER TABLE cost_entries     ADD CONSTRAINT cost_entries_currency_chk   CHECK (currency ~ '^[A-Z]{3}$');

-- Dates and amounts.
ALTER TABLE clients          ADD CONSTRAINT clients_dates_chk   CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date);
ALTER TABLE revenue_lines    ADD CONSTRAINT revenue_amount_chk  CHECK (amount >= 0);
ALTER TABLE revenue_lines    ADD CONSTRAINT revenue_dates_chk   CHECK (period_end IS NULL OR period_end >= period_start);
ALTER TABLE infrastructure_resources ADD CONSTRAINT resources_dates_chk CHECK (active_to IS NULL OR active_to >= active_from);
ALTER TABLE pricing_history  ADD CONSTRAINT pricing_dates_chk   CHECK (effective_to IS NULL OR effective_to >= effective_from);
ALTER TABLE pricing_history  ADD CONSTRAINT pricing_values_chk  CHECK (unit_price >= 0 AND unit_size > 0 AND tax_rate >= 0 AND discount_rate BETWEEN 0 AND 1);
ALTER TABLE cost_entries     ADD CONSTRAINT cost_dates_chk      CHECK (period_end >= period_start);
ALTER TABLE cost_entries     ADD CONSTRAINT cost_fx_chk         CHECK (fx_rate > 0);
ALTER TABLE cost_entries     ADD CONSTRAINT cost_confidence_chk CHECK (confidence BETWEEN 0 AND 1);
ALTER TABLE allocation_rules ADD CONSTRAINT alloc_dates_chk     CHECK (effective_to IS NULL OR effective_to >= effective_from);
ALTER TABLE exchange_rates   ADD CONSTRAINT fx_positive_chk     CHECK (rate > 0);
ALTER TABLE billing_periods  ADD CONSTRAINT billing_month_chk   CHECK (month ~ '^\d{4}-\d{2}$');

-- No overlapping price versions per plan, no overlapping allocation rules per resource.
ALTER TABLE pricing_history ADD CONSTRAINT pricing_no_overlap
  EXCLUDE USING gist (pricing_plan_id WITH =, daterange(effective_from, effective_to, '[]') WITH &&);
ALTER TABLE allocation_rules ADD CONSTRAINT alloc_rules_no_overlap
  EXCLUDE USING gist (resource_id WITH =, daterange(effective_from, effective_to, '[]') WITH &&);

-- Reporting only ever reads live (not superseded) entries.
CREATE INDEX cost_entries_live_idx ON cost_entries (period_start, kind) WHERE superseded_by IS NULL;

-- Closed months: no inserts or edits of cost entries inside them, except adjustments.
CREATE OR REPLACE FUNCTION infraops_guard_closed_period() RETURNS trigger AS $$
DECLARE
  m text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    m := to_char(OLD.period_start, 'YYYY-MM');
    IF EXISTS (SELECT 1 FROM billing_periods WHERE month = m AND closed_at IS NOT NULL) THEN
      RAISE EXCEPTION 'Period % is closed; cost entries cannot be deleted', m USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  m := to_char(NEW.period_start, 'YYYY-MM');
  IF NOT NEW.is_adjustment AND EXISTS (SELECT 1 FROM billing_periods WHERE month = m AND closed_at IS NOT NULL) THEN
    -- Allow the one update reconciliation needs after close: marking an entry superseded by an adjustment.
    IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'superseded_by') = (to_jsonb(OLD) - 'superseded_by') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Period % is closed; record an adjustment instead', m USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER cost_entries_closed_period
  BEFORE INSERT OR UPDATE OR DELETE ON cost_entries
  FOR EACH ROW EXECUTE FUNCTION infraops_guard_closed_period();

-- Allocations must reconcile exactly to their cost entry within each run (checked at commit).
CREATE OR REPLACE FUNCTION infraops_check_allocation_sum() RETURNS trigger AS $$
DECLARE
  total numeric;
  expected numeric;
BEGIN
  SELECT COALESCE(SUM(amount_base), 0) INTO total
    FROM cost_allocations WHERE allocation_run_id = NEW.allocation_run_id AND cost_entry_id = NEW.cost_entry_id;
  SELECT amount_base INTO expected FROM cost_entries WHERE id = NEW.cost_entry_id;
  IF total <> expected THEN
    RAISE EXCEPTION 'Allocations for entry % in run % sum to %, expected %', NEW.cost_entry_id, NEW.allocation_run_id, total, expected
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER cost_allocations_reconcile
  AFTER INSERT OR UPDATE ON cost_allocations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION infraops_check_allocation_sum();

-- Audit log is append-only for everyone except the table owner (migrations).
CREATE OR REPLACE FUNCTION infraops_audit_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only' USING ERRCODE = 'insufficient_privilege';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION infraops_audit_append_only();
