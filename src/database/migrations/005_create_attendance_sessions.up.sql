-- Attendance sessions and their expected-student roster.
--
-- Foreign keys referenced by CHECK constraints deliberately have no
-- ON DELETE/ON UPDATE action: MySQL 8 rejects that combination.

CREATE TABLE attendance_sessions (
  id                 INT UNSIGNED      NOT NULL AUTO_INCREMENT,
  session_type       ENUM('class','examination','other') NOT NULL,
  title              VARCHAR(150)      NOT NULL,
  class_id           INT UNSIGNED      NULL,
  examination_id     INT UNSIGNED      NULL,
  starts_at          DATETIME          NOT NULL,
  ends_at            DATETIME          NOT NULL,
  checkin_opens_at   DATETIME          NOT NULL,
  checkin_closes_at  DATETIME          NOT NULL,
  late_after_minutes SMALLINT UNSIGNED NULL,
  status             ENUM('scheduled','open','closed','cancelled') NOT NULL DEFAULT 'scheduled',
  opened_at          DATETIME          NULL,
  closed_at          DATETIME          NULL,
  created_by         INT UNSIGNED      NOT NULL,
  created_at         DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sessions_window (status, checkin_opens_at, checkin_closes_at),
  KEY idx_sessions_starts (starts_at),
  KEY idx_sessions_class (class_id),
  KEY idx_sessions_examination (examination_id),
  CONSTRAINT fk_sessions_class       FOREIGN KEY (class_id)       REFERENCES classes (id),
  CONSTRAINT fk_sessions_examination FOREIGN KEY (examination_id) REFERENCES examinations (id),
  CONSTRAINT fk_sessions_creator     FOREIGN KEY (created_by)     REFERENCES users (id),
  CONSTRAINT chk_sessions_period         CHECK (ends_at > starts_at),
  CONSTRAINT chk_sessions_checkin_window CHECK (checkin_closes_at > checkin_opens_at),
  CONSTRAINT chk_sessions_class_ref      CHECK (session_type <> 'class' OR class_id IS NOT NULL),
  CONSTRAINT chk_sessions_exam_ref       CHECK (session_type <> 'examination' OR examination_id IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Snapshot of the students expected at a session, taken when it opens, so
-- later class changes do not rewrite historical attendance.
CREATE TABLE session_roster (
  session_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (session_id, student_id),
  KEY idx_session_roster_student (student_id),
  CONSTRAINT fk_session_roster_session FOREIGN KEY (session_id) REFERENCES attendance_sessions (id),
  CONSTRAINT fk_session_roster_student FOREIGN KEY (student_id) REFERENCES students (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE devices
  ADD KEY idx_devices_current_session (current_session_id),
  ADD CONSTRAINT fk_devices_current_session
    FOREIGN KEY (current_session_id) REFERENCES attendance_sessions (id) ON DELETE SET NULL;
