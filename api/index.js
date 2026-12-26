import { createApp } from '../server/index.js';

// Vercel Fluid Compute Node.js entrypoint exporting the HTTP server
// with Express routes (/api/*) and Socket.IO WebSocket upgrade (/socket.io/*).
const { httpServer } = createApp({ serveStatic: false });

export default httpServer;
