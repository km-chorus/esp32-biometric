'use strict';

/**
 * Append-only audit trail. Callers inside a transaction pass their
 * connection so the audit row commits (or rolls back) with the change.
 */

const MAX_USER_AGENT = 255;

/**
 * @param {*} executor pool or transaction connection
 * @param {{ actorType: 'user'|'device'|'system', userId?: number, deviceId?: number,
 *           action: string, entityType: string, entityId?: string|number,
 *           before?: unknown, after?: unknown, ip?: string, userAgent?: string }} entry
 */
async function record(executor, entry) {
  await executor.query(
    `INSERT INTO audit_logs
       (actor_type, user_id, device_id, action, entity_type, entity_id, before_data, after_data, ip, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.actorType,
      entry.userId ?? null,
      entry.deviceId ?? null,
      entry.action,
      entry.entityType,
      entry.entityId === undefined || entry.entityId === null ? null : String(entry.entityId),
      entry.before === undefined ? null : JSON.stringify(entry.before),
      entry.after === undefined ? null : JSON.stringify(entry.after),
      entry.ip ?? null,
      entry.userAgent ? String(entry.userAgent).slice(0, MAX_USER_AGENT) : null,
    ]
  );
}

/** Request metadata worth keeping with an audit entry. */
function requestContext(req) {
  return { ip: req.ip || null, userAgent: req.get('user-agent') || null };
}

module.exports = { record, requestContext };
