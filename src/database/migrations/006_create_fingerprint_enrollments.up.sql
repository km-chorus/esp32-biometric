-- Links a student to a template SLOT number on a specific device's sensor.
-- No fingerprint image or biometric template is stored here: matching happens
-- on the sensor, which reports only the slot number.
--
-- Slot numbers are local to each sensor, so uniqueness is per device.
-- active_flag is 1 for active enrollments and NULL otherwise, so revoked and
-- pending rows never block a slot or finger from being re-enrolled.

CREATE TABLE fingerprint_enrollments (
  id                 INT UNSIGNED      NOT NULL AUTO_INCREMENT,
  student_id         INT UNSIGNED      NOT NULL,
  device_id          INT UNSIGNED      NOT NULL,
  sensor_template_id SMALLINT UNSIGNED NOT NULL,
  finger             ENUM('right_thumb','right_index','right_middle','right_ring','right_little',
                          'left_thumb','left_index','left_middle','left_ring','left_little') NOT NULL,
  status             ENUM('pending','active','revoked') NOT NULL DEFAULT 'pending',
  is_simulated       TINYINT(1)        NOT NULL DEFAULT 0,
  enrolled_by        INT UNSIGNED      NULL,
  enrolled_at        DATETIME          NULL,
  revoked_at         DATETIME          NULL,
  active_flag        TINYINT AS (IF(status = 'active', 1, NULL)) STORED,
  created_at         DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_enrollments_device_slot (device_id, sensor_template_id, active_flag),
  UNIQUE KEY uq_enrollments_student_finger (student_id, device_id, finger, active_flag),
  KEY idx_enrollments_student (student_id),
  CONSTRAINT fk_enrollments_student FOREIGN KEY (student_id)  REFERENCES students (id),
  CONSTRAINT fk_enrollments_device  FOREIGN KEY (device_id)   REFERENCES devices (id),
  CONSTRAINT fk_enrollments_user    FOREIGN KEY (enrolled_by) REFERENCES users (id),
  CONSTRAINT chk_enrollments_active_date  CHECK (status <> 'active'  OR enrolled_at IS NOT NULL),
  CONSTRAINT chk_enrollments_revoked_date CHECK (status <> 'revoked' OR revoked_at IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
