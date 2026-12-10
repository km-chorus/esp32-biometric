'use strict';

/** Values that must stay in step with ENUMs and seed data in the migrations. */

const ROLES = Object.freeze({
  ADMINISTRATOR: 'administrator',
  ATTENDANCE_OPERATOR: 'attendance_operator',
});

const ROLE_LABELS = Object.freeze({
  [ROLES.ADMINISTRATOR]: 'Administrator',
  [ROLES.ATTENDANCE_OPERATOR]: 'Attendance operator',
});

module.exports = { ROLES, ROLE_LABELS };
