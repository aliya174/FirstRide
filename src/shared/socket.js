import { io } from 'socket.io-client';

let sharedSocket = null;

/**
 * Connects to Socket.IO using WebSocket transport per Vercel Fluid Compute docs,
 * with automatic infinite reconnection so connections recover cleanly after
 * serverless function duration resets (e.g., 5-6+ minutes).
 */
export function getSocket() {
  if (typeof window === 'undefined') return null;
  if (!sharedSocket) {
    sharedSocket = io({
      transports: ['websocket'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 10000
    });
  }
  return sharedSocket;
}
