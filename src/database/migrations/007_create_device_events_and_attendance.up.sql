-- Device events (the idempotency and audit log for every scan submission),
-- attendance records and authorised corrections.

-- Every scan, whatever its outcome, is recorded once. The unique key on
-- (reported_device_uid, event_uid) makes resubmitting the same event safe:
-- a duplicate insert fails and the original outcome is returned instead.
-- reported_device_uid is kept even when device_id is NULL (unknown device).
CREATE TABLE device_events (
  id                  BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  event_uid           CHAR(36)          NOT NULL,
  reported_device_uid VARCHAR(64)       NOT NULL,
  device_id           INT UNSIGNED      NULL,
  event_type          ENUM('attendance_scan','error') NOT NULL,
  is_simulated        TINYINT(1)        NOT NULL DEFAULT 0,
  sensor_template_id  SMALLINT UNSIGNED NULL,
  match_score         SMALLINT UNSIGNED NULL,
  scanned_at          DATETIME          NULL,
  received_at         DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  effective_at        DATETIME          NULL,
  outcome             ENUM('processing','recorded','duplicate_event','already_recorded',
                           'unknown_fingerprint','inactive_student','no_active_session',
                           'not_eligible','outside_window','ambiguous_session',
                           'unknown_device','device_disabled','invalid_payload','error')
                                        NOT NULL DEFAULT 'processing',
  outcome_detail      VARCHAR(255)      NULL,
  student_id          INT UNSIGNED      NULL,
  session_id          INT UNSIGNED      NULL,
  payload             JSON              NULL,
  created_at          DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_device_events_uid (reported_device_uid, event_uid),
  KEY idx_device_events_received (received_at),
  KEY idx_device_events_outcome (outcome, received_at),
  KEY idx_device_events_device (device_id, received_at),
  KEY idx_device_events_student (student_id),
  KEY idx_device_events_session (session_id),
  CONSTRAINT fk_device_events_device  FOREIGN KEY (device_id)  REFERENCES devices (id),
  CONSTRAINT fk_device_events_student FOREIGN KEY (student_id) REFERENCES students (id),
  CONSTRAINT fk_device_events_session FOREIGN KEY (session_id) REFERENCES attendance_sessions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One record per (session, student): the database itself enforces that a
-- student cannot be counted twice in the same session. Corrections update
-- this row and are logged in attendance_adjustments.
CREATE TABLE attendance_records (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  session_id      INT UNSIGNED    NOT NULL,
  student_id      INT UNSIGNED    NOT NULL,
  status          ENUM('present','late','absent') NOT NULL,
  recorded_at     DATETIME        NOT NULL,
  source          ENUM('device','simulation','manual','system') NOT NULL,
  device_id       INT UNSIGNED    NULL,
  device_event_id BIGINT UNSIGNED NULL,
  recorded_by     INT UNSIGNED    NULL,
  created_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_session_student (session_id, student_id),
  UNIQUE KEY uq_attendance_device_event (device_event_id),
  KEY idx_attendance_student_time (student_id, recorded_at),
  KEY idx_attendance_recorded_at (recorded_at),
  KEY idx_attendance_status (session_id, status),
  CONSTRAINT fk_attendance_session FOREIGN KEY (session_id)      REFERENCES attendance_sessions (id),
  CONSTRAINT fk_attendance_student FOREIGN KEY (student_id)      REFERENCES students (id),
  CONSTRAINT fk_attendance_device  FOREIGN KEY (device_id)       REFERENCES devices (id),
  CONSTRAINT fk_attendance_event   FOREIGN KEY (device_event_id) REFERENCES device_events (id),
  CONSTRAINT fk_attendance_user    FOREIGN KEY (recorded_by)     REFERENCES users (id),
  CONSTRAINT chk_attendance_scan_has_event
    CHECK (source NOT IN ('device','simulation') OR device_event_id IS NOT NULL),
  CONSTRAINT chk_attendance_manual_has_user
    CHECK (source <> 'manual' OR recorded_by IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE attendance_adjustments (
  id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  attendance_record_id BIGINT UNSIGNED NOT NULL,
  previous_status      ENUM('present','late','absent') NOT NULL,
  new_status           ENUM('present','late','absent') NOT NULL,
  reason               VARCHAR(255)    NOT NULL,
  adjusted_by          INT UNSIGNED    NOT NULL,
  created_at           DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_adjustments_record (attendance_record_id),
  CONSTRAINT fk_adjustments_record FOREIGN KEY (attendance_record_id) REFERENCES attendance_records (id),
  CONSTRAINT fk_adjustments_user   FOREIGN KEY (adjusted_by)          REFERENCES users (id),
  CONSTRAINT chk_adjustments_changes CHECK (previous_status <> new_status),
  CONSTRAINT chk_adjustments_reason  CHECK (CHAR_LENGTH(TRIM(reason)) >= 3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
