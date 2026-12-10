ALTER TABLE devices DROP FOREIGN KEY fk_devices_current_session;
ALTER TABLE devices DROP KEY idx_devices_current_session;
DROP TABLE IF EXISTS session_roster;
DROP TABLE IF EXISTS attendance_sessions;
