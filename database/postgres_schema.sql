-- Dhanis Pro PostgreSQL Schema (Neon Postgres on Vercel)
-- Mirrors database/schema.sql + migration 003 + uploaded_files BYTEA storage

CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  permissions_json TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(191) NOT NULL UNIQUE,
  phone VARCHAR(32) NULL,
  password_hash VARCHAR(255) NOT NULL,
  role_id INT NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  is_active SMALLINT NOT NULL DEFAULT 1,
  last_login_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role_id);

CREATE TABLE IF NOT EXISTS customers (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NULL REFERENCES users(id) ON DELETE SET NULL,
  full_name VARCHAR(160) NOT NULL,
  organization_name VARCHAR(160) NULL,
  whatsapp_number VARCHAR(32) NOT NULL,
  email VARCHAR(191) NULL,
  service_notes TEXT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'Active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_customers_user ON customers(user_id);

CREATE TABLE IF NOT EXISTS staff (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  full_name VARCHAR(160) NOT NULL,
  job_function VARCHAR(80) NOT NULL,
  phone VARCHAR(32) NULL,
  is_active SMALLINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS equipment_categories (
  id SERIAL PRIMARY KEY,
  slug VARCHAR(64) NOT NULL UNIQUE,
  code VARCHAR(16) NOT NULL,
  name VARCHAR(120) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_active SMALLINT NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS equipment (
  id CHAR(36) PRIMARY KEY,
  slug VARCHAR(96) NOT NULL UNIQUE,
  sku VARCHAR(64) NOT NULL UNIQUE,
  category_id INT NOT NULL REFERENCES equipment_categories(id) ON DELETE RESTRICT,
  name VARCHAR(191) NOT NULL,
  brand VARCHAR(160) NULL,
  model VARCHAR(160) NULL,
  description TEXT NULL,
  specs_json TEXT NULL,
  inclusions_json TEXT NULL,
  ideal_for_json TEXT NULL,
  unit_price NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  price_unit VARCHAR(64) NOT NULL DEFAULT 'per event / hari',
  show_price SMALLINT NOT NULL DEFAULT 1,
  total_units INT NOT NULL DEFAULT 0,
  maintenance_units INT NOT NULL DEFAULT 0,
  damaged_units INT NOT NULL DEFAULT 0,
  buffer_units INT NOT NULL DEFAULT 0,
  condition_summary VARCHAR(64) NOT NULL DEFAULT 'Good',
  publish_status VARCHAR(32) NOT NULL DEFAULT 'Published',
  image_urls_json TEXT NULL,
  data_origin VARCHAR(160) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_equipment_cat_pub ON equipment(category_id, publish_status);

CREATE TABLE IF NOT EXISTS bookings (
  id CHAR(36) PRIMARY KEY,
  booking_code VARCHAR(32) NOT NULL UNIQUE,
  customer_id CHAR(36) NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  assigned_staff_id CHAR(36) NULL REFERENCES staff(id) ON DELETE SET NULL,
  event_type VARCHAR(100) NOT NULL,
  event_name VARCHAR(191) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  event_time VARCHAR(64) NULL,
  venue_address TEXT NOT NULL,
  venue_type VARCHAR(32) NOT NULL DEFAULT 'Outdoor',
  estimated_guests INT NOT NULL DEFAULT 0,
  available_power_watt INT NOT NULL DEFAULT 0,
  notes TEXT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'Submitted',
  rejection_or_cancel_reason TEXT NULL,
  source VARCHAR(32) NOT NULL DEFAULT 'WebForm',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_bookings_dates_status ON bookings(start_date, end_date, status);

CREATE TABLE IF NOT EXISTS booking_items (
  id CHAR(36) PRIMARY KEY,
  booking_id CHAR(36) NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  equipment_id CHAR(36) NULL REFERENCES equipment(id) ON DELETE SET NULL,
  custom_item_name VARCHAR(191) NULL,
  requested_qty INT NOT NULL DEFAULT 1,
  duration_units INT NOT NULL DEFAULT 1,
  notes TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_booking_items_bk ON booking_items(booking_id);

CREATE TABLE IF NOT EXISTS quotations (
  id CHAR(36) PRIMARY KEY,
  quotation_number VARCHAR(32) NOT NULL UNIQUE,
  booking_id CHAR(36) NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  customer_id CHAR(36) NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  version_no INT NOT NULL DEFAULT 1,
  items_snapshot_json TEXT NOT NULL,
  subtotal NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  additional_fees_json TEXT NULL,
  discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  discount_reason VARCHAR(255) NULL,
  grand_total NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  dp_percentage SMALLINT NOT NULL DEFAULT 40,
  valid_until DATE NOT NULL,
  terms_text TEXT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'Draft',
  approved_at TIMESTAMPTZ NULL,
  created_by CHAR(36) NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rental_orders (
  id CHAR(36) PRIMARY KEY,
  order_number VARCHAR(32) NOT NULL UNIQUE,
  booking_id CHAR(36) NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE RESTRICT,
  quotation_id CHAR(36) NULL REFERENCES quotations(id) ON DELETE SET NULL,
  customer_id CHAR(36) NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  status VARCHAR(32) NOT NULL DEFAULT 'Confirmed',
  subtotal NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  additional_fees_total NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  grand_total NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  confirmed_by CHAR(36) NULL REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  prep_checked_json TEXT NULL,
  dispatched_at TIMESTAMPTZ NULL,
  returned_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS rental_order_items (
  id CHAR(36) PRIMARY KEY,
  rental_order_id CHAR(36) NOT NULL REFERENCES rental_orders(id) ON DELETE RESTRICT,
  equipment_id CHAR(36) NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
  sku_snapshot VARCHAR(64) NOT NULL,
  name_snapshot VARCHAR(191) NOT NULL,
  specs_snapshot_json TEXT NULL,
  qty INT NOT NULL DEFAULT 1,
  duration_units INT NOT NULL DEFAULT 1,
  unit_price_snapshot NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  line_subtotal NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  dispatched_qty INT NOT NULL DEFAULT 0,
  returned_qty INT NOT NULL DEFAULT 0,
  return_condition VARCHAR(64) NULL
);

CREATE TABLE IF NOT EXISTS equipment_availability (
  id CHAR(36) PRIMARY KEY,
  equipment_id CHAR(36) NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
  rental_order_id CHAR(36) NOT NULL REFERENCES rental_orders(id) ON DELETE RESTRICT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  allocated_qty INT NOT NULL,
  allocation_status VARCHAR(32) NOT NULL DEFAULT 'Locked',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_avail_equip_dates ON equipment_availability(equipment_id, start_date, end_date, allocation_status);

CREATE TABLE IF NOT EXISTS invoices (
  id CHAR(36) PRIMARY KEY,
  invoice_number VARCHAR(32) NOT NULL UNIQUE,
  rental_order_id CHAR(36) NOT NULL REFERENCES rental_orders(id) ON DELETE RESTRICT,
  customer_id CHAR(36) NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  invoice_type VARCHAR(32) NOT NULL DEFAULT 'DP',
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  dp_required_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  verified_paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  remaining_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  payment_status VARCHAR(32) NOT NULL DEFAULT 'Unpaid',
  due_date DATE NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  issued_by CHAR(36) NULL REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id CHAR(36) PRIMARY KEY,
  payment_code VARCHAR(32) NOT NULL UNIQUE,
  receipt_number VARCHAR(32) NULL,
  invoice_id CHAR(36) NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  payment_stage VARCHAR(32) NOT NULL DEFAULT 'DP',
  amount NUMERIC(14,2) NOT NULL,
  payment_date DATE NOT NULL,
  payment_method VARCHAR(64) NOT NULL,
  reference_no VARCHAR(128) NOT NULL UNIQUE,
  proof_file_url VARCHAR(255) NULL,
  verification_status VARCHAR(32) NOT NULL DEFAULT 'Pending',
  verified_by CHAR(36) NULL REFERENCES users(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ NULL,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS maintenance_records (
  id CHAR(36) PRIMARY KEY,
  equipment_id CHAR(36) NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
  rental_order_id CHAR(36) NULL REFERENCES rental_orders(id) ON DELETE SET NULL,
  reported_by CHAR(36) NULL REFERENCES users(id) ON DELETE SET NULL,
  affected_qty INT NOT NULL DEFAULT 1,
  issue_description TEXT NOT NULL,
  maintenance_status VARCHAR(32) NOT NULL DEFAULT 'Open',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS event_schedules (
  id CHAR(36) PRIMARY KEY,
  rental_order_id CHAR(36) NOT NULL REFERENCES rental_orders(id) ON DELETE RESTRICT,
  schedule_type VARCHAR(32) NOT NULL,
  scheduled_at TIMESTAMPTZ NOT NULL,
  venue_address TEXT NOT NULL,
  lead_staff_id CHAR(36) NULL REFERENCES staff(id) ON DELETE SET NULL,
  fleet_vehicle VARCHAR(120) NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'Scheduled',
  notes TEXT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id CHAR(36) PRIMARY KEY,
  document_number VARCHAR(48) NOT NULL UNIQUE,
  document_type VARCHAR(32) NOT NULL,
  reference_entity_type VARCHAR(48) NOT NULL,
  reference_entity_id CHAR(36) NOT NULL,
  version_no INT NOT NULL DEFAULT 1,
  payload_snapshot_json TEXT NOT NULL,
  pdf_storage_path VARCHAR(255) NULL,
  sha256_hash CHAR(64) NULL,
  issued_by CHAR(36) NULL REFERENCES users(id) ON DELETE SET NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_conversation_logs (
  id CHAR(36) PRIMARY KEY,
  session_id VARCHAR(64) NOT NULL,
  user_id CHAR(36) NULL REFERENCES users(id) ON DELETE SET NULL,
  actor_role VARCHAR(32) NOT NULL DEFAULT 'public',
  channel VARCHAR(32) NOT NULL DEFAULT 'CustomerAgent',
  user_message_sanitized TEXT NOT NULL,
  assistant_response TEXT NOT NULL,
  retrieved_sources_json TEXT NULL,
  tool_calls_json TEXT NULL,
  latency_ms INT NULL,
  escalated_to_staff SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_logs_session ON ai_conversation_logs(session_id, created_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id CHAR(36) NULL REFERENCES users(id) ON DELETE SET NULL,
  actor_role VARCHAR(32) NOT NULL,
  action VARCHAR(64) NOT NULL,
  entity_type VARCHAR(64) NOT NULL,
  entity_id VARCHAR(64) NULL,
  old_values_json TEXT NULL,
  new_values_json TEXT NULL,
  ip_address VARCHAR(45) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS api_rate_limits (
  rate_key VARCHAR(128) PRIMARY KEY,
  hit_count INT NOT NULL DEFAULT 0,
  window_reset_at INT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_reset ON api_rate_limits(window_reset_at);

CREATE TABLE IF NOT EXISTS cms_portfolio_items (
  id CHAR(36) PRIMARY KEY,
  title VARCHAR(180) NOT NULL,
  subtitle VARCHAR(255) NOT NULL,
  category VARCHAR(60) NOT NULL DEFAULT 'konser',
  image_url VARCHAR(255) NOT NULL,
  display_order INT NOT NULL DEFAULT 100,
  is_active SMALLINT NOT NULL DEFAULT 1,
  created_by CHAR(36) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_cms_portfolio_active ON cms_portfolio_items(is_active, deleted_at, display_order);

CREATE TABLE IF NOT EXISTS uploaded_files (
  id TEXT PRIMARY KEY,
  bucket VARCHAR(32) NOT NULL,
  mime_type VARCHAR(80) NOT NULL,
  filename VARCHAR(180) NOT NULL,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
