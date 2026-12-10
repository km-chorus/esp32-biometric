'use strict';

/**
 * SQL for the devices table. Callers pass the pool or a transaction
 * connection as `executor`.
 */

async function findByUid(executor, deviceUid) {
  const [rows] = await executor.query(
    `SELECT id, device_uid, name, location, registration_status, token_hash,
            current_session_id, is_simulated, firmware_version, last_seen_at
       FROM devices
      WHERE device_uid = ?`,
    [deviceUid]
  );
  return rows[0] || null;
}

/** A heartbeat: the device is alive; remember where it is and what it runs. */
async function recordHeartbeat(executor, deviceId, { seenAt, ip, firmwareVersion }) {
  await executor.query(
    `UPDATE devices
        SET last_seen_at = ?, last_ip = ?, firmware_version = COALESCE(?, firmware_version)
      WHERE id = ?`,
    [seenAt, ip, firmwareVersion ?? null, deviceId]
  );
}

/** Any authenticated request also proves the device is online. */
async function markSeen(executor, deviceId, { seenAt, ip, firmwareVersion }) {
  await recordHeartbeat(executor, deviceId, { seenAt, ip, firmwareVersion });
}

/**
 * Creates the device, or re-activates it with a new credential. The old
 * token stops working immediately because only one hash is stored.
 */
async function saveRegistration(executor, { deviceUid, name, location, isSimulated, tokenHash, at }) {
  await executor.query(
    `INSERT INTO devices
       (device_uid, name, location, registration_status, token_hash, token_rotated_at, is_simulated, registered_at)
     VALUES (?, ?, ?, 'active', ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       name                = COALESCE(VALUES(name), name),
       location            = COALESCE(VALUES(location), location),
       registration_status = 'active',
       token_hash          = VALUES(token_hash),
       token_rotated_at    = VALUES(token_rotated_at),
       is_simulated        = VALUES(is_simulated),
       registered_at       = COALESCE(registered_at, VALUES(registered_at))`,
    [deviceUid, name ?? null, location ?? null, tokenHash, at, isSimulated ? 1 : 0, at]
  );
  return findByUid(executor, deviceUid);
}

async function setStatus(executor, deviceId, status) {
  await executor.query('UPDATE devices SET registration_status = ? WHERE id = ?', [status, deviceId]);
}

module.exports = { findByUid, recordHeartbeat, markSeen, saveRegistration, setStatus };
