-- Audit trail of administrative and device actions.
CREATE TABLE audit_logs (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_type  ENUM('user','device','system') NOT NULL,
  user_id     INT UNSIGNED    NULL,
  device_id   INT UNSIGNED    NULL,
  action      VARCHAR(80)     NOT NULL,
  entity_type VARCHAR(50)     NOT NULL,
  entity_id   VARCHAR(64)     NULL,
  before_data JSON            NULL,
  after_data  JSON            NULL,
  ip          VARCHAR(45)     NULL,
  user_agent  VARCHAR(255)    NULL,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_entity (entity_type, entity_id),
  KEY idx_audit_created (created_at),
  KEY idx_audit_user (user_id),
  KEY idx_audit_device (device_id),
  CONSTRAINT fk_audit_user   FOREIGN KEY (user_id)   REFERENCES users (id),
  CONSTRAINT fk_audit_device FOREIGN KEY (device_id) REFERENCES devices (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Staff login sessions (used by express-mysql-session; see src/config/session.js).
CREATE TABLE http_sessions (
  session_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  expires    INT UNSIGNED NOT NULL,
  data       MEDIUMTEXT   CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  PRIMARY KEY (session_id),
  KEY idx_http_sessions_expires (expires)
) ENGINE=InnoDB;
