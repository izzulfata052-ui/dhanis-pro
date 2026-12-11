-- Dhanis Pro Migration 002: Operational Rental Order Columns & Persistent IP Rate Limits
-- Idempotent for MariaDB 10.4+

USE `dhanis_pro`;

CREATE TABLE IF NOT EXISTS `api_rate_limits` (
  `rate_key` VARCHAR(128) NOT NULL,
  `hit_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `window_reset_at` INT UNSIGNED NOT NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`rate_key`),
  KEY `idx_rate_limits_reset` (`window_reset_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `rental_orders`
  ADD COLUMN IF NOT EXISTS `prep_checked_json` LONGTEXT NULL AFTER `confirmed_at`,
  ADD COLUMN IF NOT EXISTS `dispatched_at` DATETIME NULL AFTER `prep_checked_json`,
  ADD COLUMN IF NOT EXISTS `returned_at` DATETIME NULL AFTER `dispatched_at`;
