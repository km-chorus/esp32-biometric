'use strict';

/**
 * Broadcast helpers used by services. Services must only call these after
 * their database transaction has committed. If Socket.IO is not running
 * (tests, scripts) broadcasts are silently skipped.
 */

let io = null;

function setSocketServer(server) {
  io = server;
}

function broadcast(room, eventName, payload) {
  if (!io) return false;
  io.to(room).emit(eventName, payload);
  return true;
}

module.exports = { setSocketServer, broadcast };
