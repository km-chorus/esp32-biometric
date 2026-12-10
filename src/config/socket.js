'use strict';

/**
 * Socket.IO server. Connections reuse the staff HTTP session, so only
 * logged-in staff can subscribe to live updates. Live events are signals
 * only; browsers re-fetch authoritative data over the HTTP API.
 */

const { Server } = require('socket.io');
const { setSocketServer } = require('../sockets/emitters');
const logger = require('../utils/logger');

function createSocketServer(httpServer, sessionMiddleware) {
  const io = new Server(httpServer, {
    serveClient: true,
    cors: { origin: false },
  });

  io.engine.use(sessionMiddleware);

  io.use((socket, next) => {
    const user = socket.request.session && socket.request.session.user;
    if (!user) {
      return next(new Error('unauthorized'));
    }
    socket.data.user = user;
    return next();
  });

  io.on('connection', (socket) => {
    socket.join('dashboard');
    logger.debug('Socket connected', { userId: socket.data.user.id });
  });

  setSocketServer(io);
  return io;
}

module.exports = { createSocketServer };
