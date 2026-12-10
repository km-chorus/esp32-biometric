-- Examinations and their eligible students. examination_classes records
-- which classes were used to populate examination_students.

CREATE TABLE examinations (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name       VARCHAR(150) NOT NULL,
  code       VARCHAR(30)  NULL,
  subject    VARCHAR(100) NULL,
  exam_date  DATE         NOT NULL,
  start_time TIME         NOT NULL,
  end_time   TIME         NOT NULL,
  venue      VARCHAR(150) NULL,
  status     ENUM('draft','scheduled','completed','cancelled') NOT NULL DEFAULT 'draft',
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_examinations_code (code),
  KEY idx_examinations_date (exam_date),
  CONSTRAINT fk_examinations_creator FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT chk_examinations_times CHECK (end_time > start_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE examination_classes (
  examination_id INT UNSIGNED NOT NULL,
  class_id       INT UNSIGNED NOT NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (examination_id, class_id),
  KEY idx_examination_classes_class (class_id),
  CONSTRAINT fk_examination_classes_exam  FOREIGN KEY (examination_id) REFERENCES examinations (id) ON DELETE CASCADE,
  CONSTRAINT fk_examination_classes_class FOREIGN KEY (class_id)       REFERENCES classes (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE examination_students (
  id                   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  examination_id       INT UNSIGNED NOT NULL,
  student_id           INT UNSIGNED NOT NULL,
  seat_number          VARCHAR(20)  NULL,
  eligibility          ENUM('eligible','ineligible') NOT NULL DEFAULT 'eligible',
  ineligibility_reason VARCHAR(255) NULL,
  created_at           DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_examination_students (examination_id, student_id),
  UNIQUE KEY uq_examination_students_seat (examination_id, seat_number),
  KEY idx_examination_students_student (student_id),
  CONSTRAINT fk_examination_students_exam    FOREIGN KEY (examination_id) REFERENCES examinations (id),
  CONSTRAINT fk_examination_students_student FOREIGN KEY (student_id)     REFERENCES students (id),
  CONSTRAINT chk_examination_students_reason CHECK (eligibility = 'eligible' OR ineligibility_reason IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
