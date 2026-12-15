-- Migration 003: Crew fleet vehicle column + lightweight CMS portfolio table
-- Target DBMS: MariaDB 10.4+ (idempotent)

ALTER TABLE `event_schedules`
  ADD COLUMN IF NOT EXISTS `fleet_vehicle` VARCHAR(120) NULL AFTER `lead_staff_id`;

CREATE TABLE IF NOT EXISTS `cms_portfolio_items` (
  `id` CHAR(36) NOT NULL,
  `title` VARCHAR(180) NOT NULL,
  `subtitle` VARCHAR(255) NOT NULL,
  `category` VARCHAR(60) NOT NULL DEFAULT 'konser',
  `image_url` VARCHAR(255) NOT NULL,
  `display_order` INT UNSIGNED NOT NULL DEFAULT 100,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_by` CHAR(36) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  KEY `idx_cms_portfolio_active` (`is_active`, `deleted_at`, `display_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
