import { io, Socket } from 'socket.io-client';
import { tokenStorage } from './axiosInstance';

/* =========================================================
   SOCKET BASE URL

   Expo / React Native env:
   EXPO_PUBLIC_API_URL=http://192.168.1.5:4000/api/v1

   Socket.IO को /api/v1 नहीं चाहिए,
   इसलिए API prefix remove किया जा रहा है.
========================================================= */

const API_URL =
  process.env.EXPO_PUBLIC_API_URL?.trim();

const SOCKET_URL = API_URL
  ? API_URL.replace(/\/api\/v1\/?$/, '')
  : 'http://localhost:4000';

/* =========================================================
   SOCKET INSTANCE
========================================================= */

const socket: Socket = io(SOCKET_URL, {
  transports: ['websocket', 'polling'],

  autoConnect: false,

  reconnection: true,
  reconnectionAttempts: 10,
  reconnectionDelay: 500,
  reconnectionDelayMax: 5000,

  timeout: 10000,

  auth: async (cb) => {
    try {
      const accessToken =
        await tokenStorage.getAccessToken();

      cb({
        token: accessToken || null,
      });
    } catch (error) {
      console.error(
        'Socket auth token error:',
        error
      );

      cb({
        token: null,
      });
    }
  },
});

/* =========================================================
   CONNECT SOCKET
========================================================= */

export function connectSocket(): void {
  if (socket.connected || socket.active) {
    return;
  }

  socket.connect();
}

/* =========================================================
   DISCONNECT SOCKET
========================================================= */

export function disconnectSocket(): void {
  if (!socket.connected && !socket.active) {
    return;
  }

  socket.disconnect();
}

/* =========================================================
   RECONNECT WITH FRESH TOKEN
========================================================= */

export function reconnectSocketWithFreshAuth(): void {
  if (socket.connected || socket.active) {
    socket.disconnect();
  }

  socket.connect();
}

/* =========================================================
   SOCKET STATUS
========================================================= */

export function isSocketConnected(): boolean {
  return socket.connected;
}

export default socket;