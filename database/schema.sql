-- Dhanis Pro Relational Database Schema (19 Core Entities - PRD v1.0 Bab 10)
-- Target DBMS: MariaDB 10.4+ / MySQL 8+ (InnoDB, utf8mb4_unicode_ci)

CREATE DATABASE IF NOT EXISTS `dhanis_pro`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `dhanis_pro`;

CREATE TABLE IF NOT EXISTS `roles` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(32) NOT NULL,
  `name` VARCHAR(80) NOT NULL,
  `permissions_json` LONGTEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_roles_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `users` (
  `id` CHAR(36) NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `phone` VARCHAR(32) NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `role_id` INT UNSIGNED NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `last_login_at` DATETIME NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_email` (`email`),
  KEY `idx_users_role` (`role_id`),
  CONSTRAINT `fk_users_role` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `customers` (
  `id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NULL,
  `full_name` VARCHAR(160) NOT NULL,
  `organization_name` VARCHAR(160) NULL,
  `whatsapp_number` VARCHAR(32) NOT NULL,
  `email` VARCHAR(191) NULL,
  `service_notes` TEXT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'Active',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  KEY `idx_customers_user` (`user_id`),
  CONSTRAINT `fk_customers_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `staff` (
  `id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `full_name` VARCHAR(160) NOT NULL,
  `job_function` VARCHAR(80) NOT NULL,
  `phone` VARCHAR(32) NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `deleted_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_staff_user` (`user_id`),
  CONSTRAINT `fk_staff_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `equipment_categories` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `slug` VARCHAR(64) NOT NULL,
  `code` VARCHAR(16) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_categories_slug` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `equipment` (
  `id` CHAR(36) NOT NULL,
  `slug` VARCHAR(96) NOT NULL,
  `sku` VARCHAR(64) NOT NULL,
  `category_id` INT UNSIGNED NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `brand` VARCHAR(160) NULL,
  `model` VARCHAR(160) NULL,
  `description` TEXT NULL,
  `specs_json` LONGTEXT NULL,
  `inclusions_json` LONGTEXT NULL,
  `ideal_for_json` LONGTEXT NULL,
  `unit_price` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `price_unit` VARCHAR(64) NOT NULL DEFAULT 'per event / hari',
  `show_price` TINYINT(1) NOT NULL DEFAULT 1,
  `total_units` INT UNSIGNED NOT NULL DEFAULT 0,
  `maintenance_units` INT UNSIGNED NOT NULL DEFAULT 0,
  `damaged_units` INT UNSIGNED NOT NULL DEFAULT 0,
  `buffer_units` INT UNSIGNED NOT NULL DEFAULT 0,
  `condition_summary` VARCHAR(64) NOT NULL DEFAULT 'Good',
  `publish_status` VARCHAR(32) NOT NULL DEFAULT 'Published',
  `image_urls_json` LONGTEXT NULL,
  `data_origin` VARCHAR(160) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_equipment_sku` (`sku`),
  UNIQUE KEY `uq_equipment_slug` (`slug`),
  KEY `idx_equipment_cat_pub` (`category_id`, `publish_status`),
  CONSTRAINT `fk_equipment_category` FOREIGN KEY (`category_id`) REFERENCES `equipment_categories` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `bookings` (
  `id` CHAR(36) NOT NULL,
  `booking_code` VARCHAR(32) NOT NULL,
  `customer_id` CHAR(36) NOT NULL,
  `assigned_staff_id` CHAR(36) NULL,
  `event_type` VARCHAR(100) NOT NULL,
  `event_name` VARCHAR(191) NOT NULL,
  `start_date` DATE NOT NULL,
  `end_date` DATE NOT NULL,
  `event_time` VARCHAR(64) NULL,
  `venue_address` TEXT NOT NULL,
  `venue_type` VARCHAR(32) NOT NULL DEFAULT 'Outdoor',
  `estimated_guests` INT UNSIGNED NOT NULL DEFAULT 0,
  `available_power_watt` INT UNSIGNED NOT NULL DEFAULT 0,
  `notes` TEXT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'Submitted',
  `rejection_or_cancel_reason` TEXT NULL,
  `source` VARCHAR(32) NOT NULL DEFAULT 'WebForm',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_bookings_code` (`booking_code`),
  KEY `idx_bookings_dates_status` (`start_date`, `end_date`, `status`),
  CONSTRAINT `fk_bookings_customer` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_bookings_staff` FOREIGN KEY (`assigned_staff_id`) REFERENCES `staff` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking_items` (
  `id` CHAR(36) NOT NULL,
  `booking_id` CHAR(36) NOT NULL,
  `equipment_id` CHAR(36) NULL,
  `custom_item_name` VARCHAR(191) NULL,
  `requested_qty` INT UNSIGNED NOT NULL DEFAULT 1,
  `duration_units` INT UNSIGNED NOT NULL DEFAULT 1,
  `notes` TEXT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_booking_items_bk` (`booking_id`),
  CONSTRAINT `fk_booking_items_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_booking_items_equipment` FOREIGN KEY (`equipment_id`) REFERENCES `equipment` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `quotations` (
  `id` CHAR(36) NOT NULL,
  `quotation_number` VARCHAR(32) NOT NULL,
  `booking_id` CHAR(36) NOT NULL,
  `customer_id` CHAR(36) NOT NULL,
  `version_no` INT UNSIGNED NOT NULL DEFAULT 1,
  `items_snapshot_json` LONGTEXT NOT NULL,
  `subtotal` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `additional_fees_json` LONGTEXT NULL,
  `discount_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `discount_reason` VARCHAR(255) NULL,
  `grand_total` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `dp_percentage` TINYINT UNSIGNED NOT NULL DEFAULT 40,
  `valid_until` DATE NOT NULL,
  `terms_text` TEXT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'Draft',
  `approved_at` DATETIME NULL,
  `created_by` CHAR(36) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_quotations_number` (`quotation_number`),
  CONSTRAINT `fk_quotations_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_quotations_customer` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_quotations_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `rental_orders` (
  `id` CHAR(36) NOT NULL,
  `order_number` VARCHAR(32) NOT NULL,
  `booking_id` CHAR(36) NOT NULL,
  `quotation_id` CHAR(36) NULL,
  `customer_id` CHAR(36) NOT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'Confirmed',
  `subtotal` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `additional_fees_total` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `discount_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `grand_total` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `confirmed_by` CHAR(36) NULL,
  `confirmed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `prep_checked_json` LONGTEXT NULL,
  `dispatched_at` DATETIME NULL,
  `returned_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_rental_orders_number` (`order_number`),
  UNIQUE KEY `uq_rental_orders_booking` (`booking_id`),
  CONSTRAINT `fk_ro_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_ro_quotation` FOREIGN KEY (`quotation_id`) REFERENCES `quotations` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_ro_customer` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_ro_confirmer` FOREIGN KEY (`confirmed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `rental_order_items` (
  `id` CHAR(36) NOT NULL,
  `rental_order_id` CHAR(36) NOT NULL,
  `equipment_id` CHAR(36) NOT NULL,
  `sku_snapshot` VARCHAR(64) NOT NULL,
  `name_snapshot` VARCHAR(191) NOT NULL,
  `specs_snapshot_json` LONGTEXT NULL,
  `qty` INT UNSIGNED NOT NULL DEFAULT 1,
  `duration_units` INT UNSIGNED NOT NULL DEFAULT 1,
  `unit_price_snapshot` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `line_subtotal` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `dispatched_qty` INT UNSIGNED NOT NULL DEFAULT 0,
  `returned_qty` INT UNSIGNED NOT NULL DEFAULT 0,
  `return_condition` VARCHAR(64) NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_roi_order` FOREIGN KEY (`rental_order_id`) REFERENCES `rental_orders` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_roi_equipment` FOREIGN KEY (`equipment_id`) REFERENCES `equipment` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `equipment_availability` (
  `id` CHAR(36) NOT NULL,
  `equipment_id` CHAR(36) NOT NULL,
  `rental_order_id` CHAR(36) NOT NULL,
  `start_date` DATE NOT NULL,
  `end_date` DATE NOT NULL,
  `allocated_qty` INT UNSIGNED NOT NULL,
  `allocation_status` VARCHAR(32) NOT NULL DEFAULT 'Locked',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_avail_equip_dates` (`equipment_id`, `start_date`, `end_date`, `allocation_status`),
  CONSTRAINT `fk_avail_equipment` FOREIGN KEY (`equipment_id`) REFERENCES `equipment` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_avail_order` FOREIGN KEY (`rental_order_id`) REFERENCES `rental_orders` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `invoices` (
  `id` CHAR(36) NOT NULL,
  `invoice_number` VARCHAR(32) NOT NULL,
  `rental_order_id` CHAR(36) NOT NULL,
  `customer_id` CHAR(36) NOT NULL,
  `invoice_type` VARCHAR(32) NOT NULL DEFAULT 'DP',
  `total_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `dp_required_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `verified_paid_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `remaining_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `payment_status` VARCHAR(32) NOT NULL DEFAULT 'Unpaid',
  `due_date` DATE NOT NULL,
  `issued_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `issued_by` CHAR(36) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_invoices_number` (`invoice_number`),
  CONSTRAINT `fk_inv_order` FOREIGN KEY (`rental_order_id`) REFERENCES `rental_orders` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_inv_customer` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_inv_issuer` FOREIGN KEY (`issued_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payments` (
  `id` CHAR(36) NOT NULL,
  `payment_code` VARCHAR(32) NOT NULL,
  `receipt_number` VARCHAR(32) NULL,
  `invoice_id` CHAR(36) NOT NULL,
  `payment_stage` VARCHAR(32) NOT NULL DEFAULT 'DP',
  `amount` DECIMAL(14,2) NOT NULL,
  `payment_date` DATE NOT NULL,
  `payment_method` VARCHAR(64) NOT NULL,
  `reference_no` VARCHAR(128) NOT NULL,
  `proof_file_url` VARCHAR(255) NULL,
  `verification_status` VARCHAR(32) NOT NULL DEFAULT 'Pending',
  `verified_by` CHAR(36) NULL,
  `verified_at` DATETIME NULL,
  `notes` TEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_payments_code` (`payment_code`),
  UNIQUE KEY `uq_payments_ref` (`reference_no`),
  CONSTRAINT `fk_pay_invoice` FOREIGN KEY (`invoice_id`) REFERENCES `invoices` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_pay_verifier` FOREIGN KEY (`verified_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `maintenance_records` (
  `id` CHAR(36) NOT NULL,
  `equipment_id` CHAR(36) NOT NULL,
  `rental_order_id` CHAR(36) NULL,
  `reported_by` CHAR(36) NULL,
  `affected_qty` INT UNSIGNED NOT NULL DEFAULT 1,
  `issue_description` TEXT NOT NULL,
  `maintenance_status` VARCHAR(32) NOT NULL DEFAULT 'Open',
  `started_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `resolved_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_mnt_equipment` FOREIGN KEY (`equipment_id`) REFERENCES `equipment` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_mnt_order` FOREIGN KEY (`rental_order_id`) REFERENCES `rental_orders` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_mnt_reporter` FOREIGN KEY (`reported_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `event_schedules` (
  `id` CHAR(36) NOT NULL,
  `rental_order_id` CHAR(36) NOT NULL,
  `schedule_type` VARCHAR(32) NOT NULL,
  `scheduled_at` DATETIME NOT NULL,
  `venue_address` TEXT NOT NULL,
  `lead_staff_id` CHAR(36) NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'Scheduled',
  `notes` TEXT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_sched_order` FOREIGN KEY (`rental_order_id`) REFERENCES `rental_orders` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_sched_staff` FOREIGN KEY (`lead_staff_id`) REFERENCES `staff` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `documents` (
  `id` CHAR(36) NOT NULL,
  `document_number` VARCHAR(48) NOT NULL,
  `document_type` VARCHAR(32) NOT NULL,
  `reference_entity_type` VARCHAR(48) NOT NULL,
  `reference_entity_id` CHAR(36) NOT NULL,
  `version_no` INT UNSIGNED NOT NULL DEFAULT 1,
  `payload_snapshot_json` LONGTEXT NOT NULL,
  `pdf_storage_path` VARCHAR(255) NULL,
  `sha256_hash` CHAR(64) NULL,
  `issued_by` CHAR(36) NULL,
  `issued_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_documents_number` (`document_number`),
  CONSTRAINT `fk_doc_issuer` FOREIGN KEY (`issued_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ai_conversation_logs` (
  `id` CHAR(36) NOT NULL,
  `session_id` VARCHAR(64) NOT NULL,
  `user_id` CHAR(36) NULL,
  `actor_role` VARCHAR(32) NOT NULL DEFAULT 'public',
  `channel` VARCHAR(32) NOT NULL DEFAULT 'CustomerAgent',
  `user_message_sanitized` TEXT NOT NULL,
  `assistant_response` TEXT NOT NULL,
  `retrieved_sources_json` LONGTEXT NULL,
  `tool_calls_json` LONGTEXT NULL,
  `latency_ms` INT UNSIGNED NULL,
  `escalated_to_staff` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ai_logs_session` (`session_id`, `created_at`),
  CONSTRAINT `fk_ai_logs_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `audit_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `actor_user_id` CHAR(36) NULL,
  `actor_role` VARCHAR(32) NOT NULL,
  `action` VARCHAR(64) NOT NULL,
  `entity_type` VARCHAR(64) NOT NULL,
  `entity_id` VARCHAR(64) NULL,
  `old_values_json` LONGTEXT NULL,
  `new_values_json` LONGTEXT NULL,
  `ip_address` VARCHAR(45) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_audit_entity` (`entity_type`, `entity_id`),
  CONSTRAINT `fk_audit_user` FOREIGN KEY (`actor_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `api_rate_limits` (
  `rate_key` VARCHAR(128) NOT NULL,
  `hit_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `window_reset_at` INT UNSIGNED NOT NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`rate_key`),
  KEY `idx_rate_limits_reset` (`window_reset_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
