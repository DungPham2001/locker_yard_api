-- Quy ước: mọi bảng dữ liệu người dùng có account_id và khóa chính (account_id, id).
-- Khóa ngoại ghép (account_id, x_id) bảo đảm không thể trỏ sang dữ liệu của tài khoản khác.

CREATE TABLE accounts (
  id text PRIMARY KEY,
  email text NOT NULL,
  password_hash text NOT NULL,
  display_name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  language text NOT NULL DEFAULT 'vi',
  must_change_password boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX accounts_email_uq ON accounts (lower(email));

CREATE TABLE sessions (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  refresh_hash text NOT NULL,
  prev_refresh_hash text,
  device_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_active_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX sessions_account_idx ON sessions (account_id);

CREATE TABLE password_resets (
  account_id text PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts int NOT NULL DEFAULT 0
);

CREATE TABLE banks (code text PRIMARY KEY, name text NOT NULL, bin text NOT NULL);
INSERT INTO banks (code, name, bin) VALUES
 ('VCB','Vietcombank','970436'),('TCB','Techcombank','970407'),('MB','MB Bank','970422'),
 ('BIDV','BIDV','970418'),('CTG','VietinBank','970415'),('ACB','ACB','970416'),
 ('TPB','TPBank','970423'),('VPB','VPBank','970432'),('STB','Sacombank','970403'),
 ('VBA','Agribank','970405');

CREATE TABLE sites (
  account_id text PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  open_from text NOT NULL DEFAULT '07:00',
  open_to text NOT NULL DEFAULT '21:00',
  timezone text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  total_area_cm2 bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE site_rules (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  key text NOT NULL,
  value jsonb NOT NULL,
  PRIMARY KEY (account_id, key)
);

CREATE TABLE bank_info (
  account_id text PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  bank_code text NOT NULL REFERENCES banks(code),
  account_no text NOT NULL,
  holder_name text NOT NULL
);

CREATE TABLE policies (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  kind text NOT NULL,
  title text NOT NULL DEFAULT '',
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id)
);

CREATE TABLE closed_dates (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  date date NOT NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id),
  UNIQUE (account_id, date)
);

CREATE TABLE setup_checklist (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  step text NOT NULL,
  done boolean NOT NULL DEFAULT false,
  PRIMARY KEY (account_id, step)
);

CREATE TABLE zones (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  code text NOT NULL,
  name text NOT NULL,
  level text NOT NULL DEFAULT 'AISLE',
  sort int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id),
  UNIQUE (account_id, code)
);

CREATE TABLE unit_sizes (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  name text NOT NULL,
  length_cm int NOT NULL,
  width_cm int NOT NULL,
  height_cm int NOT NULL,
  list_price_month bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id)
);

CREATE TABLE units (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  code text NOT NULL,
  zone_id text NOT NULL,
  size_id text NOT NULL,
  position int NOT NULL,
  span int NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'VACANT',
  has_power boolean NOT NULL DEFAULT false,
  merged_count int NOT NULL DEFAULT 1,
  merged_from_json jsonb,
  note text NOT NULL DEFAULT '',
  status_since timestamptz NOT NULL DEFAULT now(),
  had_contract boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id),
  UNIQUE (account_id, code),
  FOREIGN KEY (account_id, zone_id) REFERENCES zones(account_id, id),
  FOREIGN KEY (account_id, size_id) REFERENCES unit_sizes(account_id, id)
);
CREATE INDEX units_zone_idx ON units (account_id, zone_id, position);
CREATE INDEX units_status_idx ON units (account_id, status);

CREATE TABLE unit_status_log (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  unit_id text NOT NULL,
  from_status text,
  to_status text NOT NULL,
  reason text NOT NULL DEFAULT '',
  ref text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX unit_status_log_idx ON unit_status_log (account_id, unit_id, seq);

CREATE TABLE tenants (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  name text NOT NULL,
  search text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  kind text NOT NULL DEFAULT 'INDIVIDUAL',
  goods_declaration text NOT NULL DEFAULT '',
  anonymized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id)
);
CREATE INDEX tenants_search_idx ON tenants (account_id, search);

CREATE TABLE contracts (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  tenant_id text NOT NULL,
  unit_id text NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT',
  cycle text NOT NULL,
  price_per_cycle bigint NOT NULL,
  deposit bigint NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  goods_declaration jsonb,
  terms_accepted boolean NOT NULL DEFAULT false,
  policy_snapshot jsonb NOT NULL DEFAULT '[]',
  bank_snapshot jsonb,
  free_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz,
  ended_at timestamptz,
  PRIMARY KEY (account_id, id),
  FOREIGN KEY (account_id, tenant_id) REFERENCES tenants(account_id, id),
  FOREIGN KEY (account_id, unit_id) REFERENCES units(account_id, id)
);
-- Một ngăn chỉ có một hợp đồng ACTIVE hoặc GRACE.
CREATE UNIQUE INDEX contracts_one_live_per_unit ON contracts (account_id, unit_id) WHERE status IN ('ACTIVE','GRACE');
CREATE INDEX contracts_status_end_idx ON contracts (account_id, status, end_date);
CREATE INDEX contracts_tenant_idx ON contracts (account_id, tenant_id);

CREATE TABLE contract_periods (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  contract_id text NOT NULL,
  from_date date NOT NULL,
  to_date date NOT NULL,
  amount bigint NOT NULL,
  payment_id text,
  PRIMARY KEY (account_id, id),
  FOREIGN KEY (account_id, contract_id) REFERENCES contracts(account_id, id) ON DELETE CASCADE
);
CREATE INDEX contract_periods_idx ON contract_periods (account_id, contract_id, from_date);

CREATE TABLE contract_events (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contract_id text NOT NULL,
  kind text NOT NULL,
  text text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contract_events_idx ON contract_events (account_id, contract_id, seq);

CREATE TABLE bills (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  contract_id text,
  kind text NOT NULL DEFAULT 'OTHER',
  status text NOT NULL DEFAULT 'OPEN',
  subtotal bigint NOT NULL,
  discount bigint NOT NULL DEFAULT 0,
  late_fee bigint NOT NULL DEFAULT 0,
  total bigint NOT NULL,
  rounding_diff bigint NOT NULL DEFAULT 0,
  deposit_part bigint NOT NULL DEFAULT 0,
  note text NOT NULL DEFAULT '',
  policy_snapshot jsonb NOT NULL DEFAULT '[]',
  bank_snapshot jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  PRIMARY KEY (account_id, id)
);
CREATE INDEX bills_contract_idx ON bills (account_id, contract_id);

CREATE TABLE shifts (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  opened_at timestamptz NOT NULL DEFAULT now(),
  opened_by text NOT NULL DEFAULT '',
  open_cash bigint NOT NULL,
  closed_at timestamptz,
  expected_cash bigint,
  counted_cash bigint,
  difference bigint,
  result text,
  PRIMARY KEY (account_id, id)
);
CREATE UNIQUE INDEX shifts_one_open ON shifts (account_id) WHERE closed_at IS NULL;

CREATE TABLE payments (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  bill_id text NOT NULL,
  contract_id text,
  method text NOT NULL,
  amount bigint NOT NULL,
  deposit_part bigint NOT NULL DEFAULT 0,
  shift_id text,
  free_reason text,
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id),
  FOREIGN KEY (account_id, bill_id) REFERENCES bills(account_id, id)
);
CREATE INDEX payments_at_idx ON payments (account_id, at);
CREATE INDEX payments_bill_idx ON payments (account_id, bill_id);

CREATE TABLE cash_entries (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  shift_id text NOT NULL,
  kind text NOT NULL,
  amount bigint NOT NULL,
  note text NOT NULL DEFAULT '',
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id),
  FOREIGN KEY (account_id, shift_id) REFERENCES shifts(account_id, id)
);

CREATE TABLE deposit_entries (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  contract_id text NOT NULL,
  kind text NOT NULL,
  amount bigint NOT NULL,
  note text NOT NULL DEFAULT '',
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, id),
  FOREIGN KEY (account_id, contract_id) REFERENCES contracts(account_id, id)
);

CREATE TABLE idempotency_keys (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  key text NOT NULL,
  method text NOT NULL,
  path text NOT NULL,
  status int NOT NULL,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, key)
);

CREATE TABLE counters (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name text NOT NULL,
  value bigint NOT NULL,
  PRIMARY KEY (account_id, name)
);

CREATE TABLE admin_actions (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  old_value jsonb,
  new_value jsonb,
  at timestamptz NOT NULL DEFAULT now()
);
