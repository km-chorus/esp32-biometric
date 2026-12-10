-- Classes, students and the class-assignment history.

CREATE TABLE classes (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code          VARCHAR(30)  NOT NULL,
  name          VARCHAR(100) NOT NULL,
  academic_year VARCHAR(9)   NOT NULL,
  description   VARCHAR(255) NULL,
  is_active     TINYINT(1)   NOT NULL DEFAULT 1,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_classes_code (code),
  UNIQUE KEY uq_classes_name_year (name, academic_year)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE students (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  admission_number VARCHAR(30)  NOT NULL,
  first_name       VARCHAR(80)  NOT NULL,
  last_name        VARCHAR(80)  NOT NULL,
  other_names      VARCHAR(120) NULL,
  gender           ENUM('male','female','other') NULL,
  date_of_birth    DATE         NULL,
  email            VARCHAR(190) NULL,
  phone            VARCHAR(30)  NULL,
  guardian_name    VARCHAR(150) NULL,
  guardian_phone   VARCHAR(30)  NULL,
  status           ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_students_admission_number (admission_number),
  KEY idx_students_name (last_name, first_name),
  KEY idx_students_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per assignment. Ending an assignment sets ended_at and keeps the
-- row as history. current_flag is 1 for the open assignment and NULL
-- otherwise; because NULLs never collide in a unique index, the unique key
-- allows at most ONE current class per student while keeping any amount of history.
CREATE TABLE student_classes (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id   INT UNSIGNED NOT NULL,
  class_id     INT UNSIGNED NOT NULL,
  assigned_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ended_at     DATETIME     NULL,
  assigned_by  INT UNSIGNED NULL,
  current_flag TINYINT AS (IF(ended_at IS NULL, 1, NULL)) STORED,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_student_classes_current (student_id, current_flag),
  KEY idx_student_classes_class (class_id, ended_at),
  CONSTRAINT fk_student_classes_student FOREIGN KEY (student_id) REFERENCES students (id),
  CONSTRAINT fk_student_classes_class   FOREIGN KEY (class_id)   REFERENCES classes (id),
  CONSTRAINT fk_student_classes_user    FOREIGN KEY (assigned_by) REFERENCES users (id),
  CONSTRAINT chk_student_classes_period CHECK (ended_at IS NULL OR ended_at >= assigned_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
