// src/services/socket.js
import { io } from 'socket.io-client';
import { readSessionToken } from '../storage/authStorage';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';

let socketInstance = null;

export function getSocketClient() {
  const token = readSessionToken();

  if (!socketInstance) {
    socketInstance = io(SOCKET_URL, {
      autoConnect: false,
      transports: ['websocket', 'polling'],
      auth: { token },
    });
  } else {
    socketInstance.auth = { token };
  }

  if (token && !socketInstance.connected) {
    socketInstance.connect();
  }

  return socketInstance;
}

export function disconnectSocketClient() {
  if (socketInstance) {
    socketInstance.disconnect();
  }
}