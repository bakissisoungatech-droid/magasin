const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');

let io = null;

function buildStructureRoom(structureId) {
  return `structure:${structureId}`;
}

function buildCityRoom(structureId, ville) {
  return `structure:${structureId}:ville:${String(ville).trim().toLowerCase()}`;
}

function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.CLIENT_URL || 'http://localhost:5173',
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
      credentials: true,
    },
  });

  // Authentification et vérification du périmètre avant d'accepter le socket
  io.use((socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization?.replace(/^Bearer\s+/i, '');

      if (!token) {
        return next(new Error('Authentification socket requise'));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const requestedStructureId =
        socket.handshake.auth?.structureId || decoded.structure_id;

      // Un utilisateur hors PROPRIO ne peut pas cibler une autre structure
      if (
        decoded.role !== 'PROPRIO' &&
        requestedStructureId &&
        decoded.structure_id &&
        requestedStructureId !== decoded.structure_id
      ) {
        return next(new Error('Accès interdit à cette structure'));
      }

      socket.user = decoded;
      socket.activeStructureId = requestedStructureId || null;

      // Détermine la ville d'écoute : imposée pour un VENDEUR, optionnelle pour les autres rôles
      if (decoded.role === 'VENDEUR') {
        socket.activeVille = decoded.ville || socket.handshake.auth?.ville || null;
      } else {
        socket.activeVille = socket.handshake.auth?.ville || null;
      }

      next();
    } catch (err) {
      next(new Error('Jeton socket invalide ou expiré'));
    }
  });

  io.on('connection', (socket) => {
    const { activeStructureId, activeVille, user } = socket;

    if (activeStructureId) {
      socket.join(buildStructureRoom(activeStructureId));
    }

    if (activeStructureId && activeVille) {
      socket.join(buildCityRoom(activeStructureId, activeVille));
    }

    // Permet à un PROPRIO / ADMIN / APPROVISIONNEUR de changer de ville d'observation en direct
    socket.on('join:ville', (ville) => {
      if (!activeStructureId || !ville) return;
      if (user.role === 'VENDEUR' && user.ville && user.ville !== ville) {
        return;
      }
      socket.join(buildCityRoom(activeStructureId, ville));
    });

    socket.on('leave:ville', (ville) => {
      if (!activeStructureId || !ville) return;
      socket.leave(buildCityRoom(activeStructureId, ville));
    });
  });

  return io;
}

function getIO() {
  return io;
}

/**
 * Émet un événement temps réel à une structure et/ou à une ville précise.
 */
function emitRealtimeEvent(eventName, payload = {}) {
  if (!io) return;

  const { structureId, ville } = payload;

  if (structureId && ville) {
    io.to(buildCityRoom(structureId, ville)).emit(eventName, payload);
  }

  if (structureId) {
    io.to(buildStructureRoom(structureId)).emit(eventName, payload);
  } else {
    io.emit(eventName, payload);
  }
}

module.exports = {
  initSocket,
  getIO,
  emitRealtimeEvent,
  buildStructureRoom,
  buildCityRoom,
};