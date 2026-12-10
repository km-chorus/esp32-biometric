-- ESP32 devices. Online/offline is derived at read time from last_seen_at and
-- DEVICE_ONLINE_TIMEOUT_SECONDS; it is never stored as a self-reported flag.
-- current_session_id gets its foreign key in migration 005, once
-- attendance_sessions exists.

CREATE TABLE devices (
  id                  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  device_uid          VARCHAR(64)  NOT NULL,
  name                VARCHAR(100) NULL,
  location            VARCHAR(150) NULL,
  registration_status ENUM('unregistered','active','disabled') NOT NULL DEFAULT 'unregistered',
  token_hash          CHAR(64)     NULL,
  token_rotated_at    DATETIME     NULL,
  current_session_id  INT UNSIGNED NULL,
  is_simulated        TINYINT(1)   NOT NULL DEFAULT 0,
  firmware_version    VARCHAR(30)  NULL,
  last_seen_at        DATETIME     NULL,
  last_ip             VARCHAR(45)  NULL,
  last_error_at       DATETIME     NULL,
  last_error_message  VARCHAR(255) NULL,
  registered_at       DATETIME     NULL,
  created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_devices_uid (device_uid),
  KEY idx_devices_status (registration_status),
  CONSTRAINT chk_devices_active_has_token CHECK (registration_status <> 'active' OR token_hash IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
