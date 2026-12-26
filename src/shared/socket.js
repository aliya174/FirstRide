import { io } from 'socket.io-client';

let sharedSocket = null;

export function getSocket() {
  if (typeof window === 'undefined') return null;
  if (!sharedSocket) {
    sharedSocket = io({
      autoConnect: true,
      reconnection: true,
      transports: ['websocket', 'polling']
    });
  }
  return sharedSocket;
}
