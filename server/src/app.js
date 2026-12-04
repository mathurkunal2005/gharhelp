const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');
const { HttpError } = require('./util');
const { setIO } = require('./notify');

// Tiny in-memory rate limiter (per IP) so a public deployment cannot be hammered on login / OTP endpoints.
function rateLimit({ windowMs, max }) {
  const hits = new Map();
  setInterval(() => hits.clear(), windowMs).unref();
  return (req, res, next) => {
    const n = (hits.get(req.ip) || 0) + 1;
    hits.set(req.ip, n);
    if (n > max) return next(new HttpError(429, 'Too many attempts. Please wait a minute and try again.'));
    next();
  };
}

function createApp() {
  const auth = require('./routes/auth');
  const app = express();
  app.set('trust proxy', 1); // behind a host's load balancer, so req.ip is the real client
  app.use(cors());
  app.use(express.json({ limit: '200kb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  app.use('/api/auth', rateLimit({ windowMs: 60_000, max: Number(process.env.AUTH_RATE_LIMIT || 40) }));
  app.use('/api', auth.router);
  app.use('/api', require('./routes/helpers').router);
  app.use('/api', require('./routes/bookings').router);
  app.use('/api', require('./routes/social').router);
  app.use('/api', require('./routes/push').router);
  app.use('/api', (req, res, next) => next(new HttpError(404, 'Not found')));

  // Serve the built React app (npm run build in /client) as a single-page app.
  const dist = path.join(__dirname, '..', '..', 'client', 'dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist));
    app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...err.extra });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    if (err.name === 'MulterError') return res.status(400).json({ error: err.message });
    console.error('[error]', err);
    res.status(500).json({ error: 'Something went wrong on the server' });
  });

  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: '*' } });
  io.use((socket, next) => {
    const payload = auth.verifyToken(socket.handshake.auth?.token);
    if (!payload) return next(new Error('unauthorized'));
    socket.data.userId = payload.id;
    next();
  });
  io.on('connection', (socket) => socket.join(`user:${socket.data.userId}`));
  setIO(io);
  return { app, server, io };
}

module.exports = { createApp };
