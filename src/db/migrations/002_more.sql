-- Cột bổ sung cho bảng đã có
ALTER TABLE payments ADD COLUMN category text NOT NULL DEFAULT 'RENT';
ALTER TABLE payments ADD COLUMN late_fee_part bigint NOT NULL DEFAULT 0;
ALTER TABLE bills ADD COLUMN items jsonb;
ALTER TABLE contracts ADD COLUMN promotion_code text;
ALTER TABLE contracts ADD COLUMN staff_id text;
ALTER TABLE contracts ADD COLUMN lock_hold boolean NOT NULL DEFAULT false;
ALTER TABLE tenants ADD COLUMN group_id text;
CREATE INDEX payments_contract_idx ON payments (account_id, contract_id);

CREATE TABLE tenant_groups (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, name text NOT NULL, note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
);
ALTER TABLE tenants ADD FOREIGN KEY (account_id, group_id) REFERENCES tenant_groups(account_id, id);

CREATE TABLE emergency_contacts (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, tenant_id text NOT NULL, name text NOT NULL,
  phone text NOT NULL DEFAULT '', relation text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, tenant_id) REFERENCES tenants(account_id, id) ON DELETE CASCADE
);
CREATE TABLE authorized_persons (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, tenant_id text NOT NULL, name text NOT NULL,
  phone text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, tenant_id) REFERENCES tenants(account_id, id) ON DELETE CASCADE
);

CREATE TABLE staff (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, name text NOT NULL, phone text NOT NULL DEFAULT '',
  position text NOT NULL DEFAULT 'RECEPTION', created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
);
ALTER TABLE contracts ADD FOREIGN KEY (account_id, staff_id) REFERENCES staff(account_id, id);
CREATE TABLE staff_schedules (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, staff_id text NOT NULL, date date NOT NULL,
  from_time text NOT NULL, to_time text NOT NULL, zone_id text, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, staff_id) REFERENCES staff(account_id, id),
  FOREIGN KEY (account_id, zone_id) REFERENCES zones(account_id, id)
);
CREATE TABLE commission_rules (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, name text NOT NULL, rate_pct numeric NOT NULL,
  clawback_days int NOT NULL DEFAULT 30, active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
);
CREATE TABLE commission_entries (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, contract_id text NOT NULL, staff_id text NOT NULL,
  rule_id text, amount bigint NOT NULL, kind text NOT NULL DEFAULT 'EARN', at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, contract_id) REFERENCES contracts(account_id, id),
  FOREIGN KEY (account_id, staff_id) REFERENCES staff(account_id, id)
);

-- CRM
CREATE TABLE leads (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, name text NOT NULL, phone text NOT NULL DEFAULT '',
  need text NOT NULL DEFAULT '', source text NOT NULL DEFAULT 'OTHER', callback_at timestamptz,
  status text NOT NULL DEFAULT 'NEW', tenant_id text, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, tenant_id) REFERENCES tenants(account_id, id)
);
CREATE TABLE holds (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, unit_id text NOT NULL, lead_name text NOT NULL,
  fee bigint NOT NULL DEFAULT 0, days int NOT NULL, status text NOT NULL DEFAULT 'ACTIVE',
  expires_at timestamptz NOT NULL, contract_id text, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, unit_id) REFERENCES units(account_id, id),
  FOREIGN KEY (account_id, contract_id) REFERENCES contracts(account_id, id)
);
CREATE UNIQUE INDEX holds_one_active ON holds (account_id, unit_id) WHERE status = 'ACTIVE';
CREATE TABLE tours (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, lead_id text, unit_id text, staff_id text, start_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'PLANNED', note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, lead_id) REFERENCES leads(account_id, id),
  FOREIGN KEY (account_id, unit_id) REFERENCES units(account_id, id), FOREIGN KEY (account_id, staff_id) REFERENCES staff(account_id, id)
);
CREATE TABLE waitlist (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, size_id text NOT NULL, lead_id text NOT NULL,
  status text NOT NULL DEFAULT 'WAITING', created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, size_id) REFERENCES unit_sizes(account_id, id),
  FOREIGN KEY (account_id, lead_id) REFERENCES leads(account_id, id)
);

-- Quy trình ân hạn, hoàn tiền, chuyển ngăn
CREATE TABLE grace_steps (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, contract_id text NOT NULL, step text NOT NULL,
  note text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, contract_id) REFERENCES contracts(account_id, id)
);
CREATE TABLE contact_logs (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, contract_id text NOT NULL, channel text NOT NULL,
  result text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, contract_id) REFERENCES contracts(account_id, id)
);
CREATE TABLE inventories (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, contract_id text NOT NULL, witness_a_staff_id text, witness_b_staff_id text,
  items_text text NOT NULL DEFAULT '', final boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, contract_id) REFERENCES contracts(account_id, id),
  FOREIGN KEY (account_id, witness_a_staff_id) REFERENCES staff(account_id, id),
  FOREIGN KEY (account_id, witness_b_staff_id) REFERENCES staff(account_id, id)
);
CREATE TABLE refunds (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, contract_id text, bill_id text, method text NOT NULL,
  amount bigint NOT NULL, deposit_part bigint NOT NULL DEFAULT 0, shift_id text, reason text NOT NULL DEFAULT '',
  at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
);
CREATE INDEX refunds_at_idx ON refunds (account_id, at);
CREATE TABLE contract_moves (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, contract_id text NOT NULL, from_unit_id text NOT NULL, to_unit_id text NOT NULL,
  adjust_amount bigint NOT NULL, direction text NOT NULL, reason text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, contract_id) REFERENCES contracts(account_id, id)
);

-- Ra vào, an toàn, cơ sở vật chất
CREATE TABLE access_logs (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, unit_id text NOT NULL, person_name text NOT NULL, authorized_id text,
  in_at timestamptz NOT NULL DEFAULT now(), out_at timestamptz, after_hours boolean NOT NULL DEFAULT false,
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, unit_id) REFERENCES units(account_id, id),
  FOREIGN KEY (account_id, authorized_id) REFERENCES authorized_persons(account_id, id)
);
CREATE INDEX access_unit_idx ON access_logs (account_id, unit_id, in_at);
CREATE TABLE incidents (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, unit_id text, kind text NOT NULL, description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'OPEN', resolution text, resolved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, unit_id) REFERENCES units(account_id, id)
);
CREATE TABLE complaints (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, tenant_id text, subject text NOT NULL, description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'OPEN', resolution text, resolved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, tenant_id) REFERENCES tenants(account_id, id)
);
CREATE TABLE inspections (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, unit_id text, title text NOT NULL, due_date date NOT NULL,
  done_at timestamptz, note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, unit_id) REFERENCES units(account_id, id)
);
CREATE TABLE checklist_runs (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, kind text NOT NULL, items jsonb NOT NULL DEFAULT '[]',
  note text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
);
CREATE TABLE vendors (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, name text NOT NULL, phone text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
);
CREATE TABLE facilities (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, name text NOT NULL, category text NOT NULL DEFAULT '',
  next_due_date date, interval_days int, vendor_id text, note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id),
  FOREIGN KEY (account_id, vendor_id) REFERENCES vendors(account_id, id)
);
CREATE TABLE facility_logs (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, facility_id text NOT NULL, text text NOT NULL, cost bigint NOT NULL DEFAULT 0,
  at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id),
  FOREIGN KEY (account_id, facility_id) REFERENCES facilities(account_id, id)
);
CREATE TABLE utility_readings (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, kind text NOT NULL, reading numeric NOT NULL, at date NOT NULL,
  note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
);
CREATE TABLE security_devices (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, name text NOT NULL, kind text NOT NULL DEFAULT '', location text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
);
CREATE TABLE security_checks (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, device_id text NOT NULL, checked_by text NOT NULL DEFAULT '',
  result text NOT NULL DEFAULT 'OK', note text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, device_id) REFERENCES security_devices(account_id, id)
);

-- Ưu đãi, voucher, dịch vụ, kho, bán hàng
CREATE TABLE promotions (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, code text NOT NULL, name text NOT NULL DEFAULT '', kind text NOT NULL,
  value numeric NOT NULL, min_periods int NOT NULL DEFAULT 1, valid_from date, valid_to date, max_uses int,
  used_count int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), UNIQUE (account_id, code)
);
CREATE TABLE vouchers (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, code text NOT NULL, value bigint NOT NULL, one_time boolean NOT NULL DEFAULT true,
  used_at timestamptz, used_bill_id text, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), UNIQUE (account_id, code)
);
CREATE TABLE services (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, name text NOT NULL, price bigint NOT NULL, unit_label text NOT NULL DEFAULT 'lần',
  active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
);
CREATE TABLE suppliers (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, name text NOT NULL, phone text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
);
CREATE TABLE stock_items (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, name text NOT NULL, price bigint NOT NULL, min_qty int NOT NULL DEFAULT 0,
  unit_label text NOT NULL DEFAULT 'cái', created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
);
CREATE TABLE stock_movements (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, item_id text NOT NULL, kind text NOT NULL, qty int NOT NULL,
  unit_cost bigint, supplier_id text, ref text, note text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, item_id) REFERENCES stock_items(account_id, id),
  FOREIGN KEY (account_id, supplier_id) REFERENCES suppliers(account_id, id)
);
CREATE INDEX stock_mov_idx ON stock_movements (account_id, item_id);
CREATE TABLE loans (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, item_name text NOT NULL, tenant_id text, borrowed_at timestamptz NOT NULL DEFAULT now(),
  returned_at timestamptz, note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, tenant_id) REFERENCES tenants(account_id, id)
);

-- Chi phí, việc cần làm, thông báo, xuất dữ liệu
CREATE TABLE expenses (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, title text NOT NULL, category text NOT NULL DEFAULT 'OTHER', amount bigint NOT NULL,
  at date NOT NULL, recurring_rule jsonb, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
);
CREATE TABLE sales_targets (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, month text NOT NULL, amount bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id), UNIQUE (account_id, month)
);
CREATE TABLE todos (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, title text NOT NULL, due_at timestamptz, repeat_rule text,
  done_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
);
CREATE TABLE notes (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, text text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
);
CREATE TABLE alert_state (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, key text NOT NULL, seen_at timestamptz,
  snoozed_until timestamptz, snooze_count int NOT NULL DEFAULT 0, done_at timestamptz, PRIMARY KEY (account_id, key)
);
CREATE TABLE alert_prefs (account_id text PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, prefs jsonb NOT NULL);
CREATE TABLE exports (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY, kind text NOT NULL, format text NOT NULL, status text NOT NULL DEFAULT 'PENDING',
  content text, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (account_id, id)
)
