const path = require('node:path');
const express = require('express');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const helmet = require('helmet');
const apiRoutes = require('./routes');

const rootPath = path.resolve(__dirname, '..');
const mongoUri = process.env.MONGODB_URI;

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"]
      }
    }
  }));
  app.use(express.json({ limit: '2mb' }));
  const developmentOrigins = process.env.NODE_ENV === 'production' ? [] : [
    'http://localhost:5500',
    'http://127.0.0.1:5500'
  ];
  const configuredOrigins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);
  const allowedOrigins = new Set([...developmentOrigins, ...configuredOrigins]);
  app.use('/api', (req, res, next) => {
    const origin = req.get('Origin');
    const sameOrigin = origin === `${req.protocol}://${req.get('host')}`;
    if (origin && !sameOrigin && !allowedOrigins.has(origin)) return res.sendStatus(403);
    if (origin && (sameOrigin || allowedOrigins.has(origin))) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Access-Control-Allow-Credentials', 'true');
      res.set('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      res.vary('Origin');
    }
    if (req.method === 'OPTIONS') {
      return origin && (sameOrigin || allowedOrigins.has(origin)) ? res.sendStatus(204) : res.sendStatus(403);
    }
    return next();
  });
  const sessionStore = MongoStore.create({
    mongoUrl: mongoUri,
    collectionName: 'sessions',
    ttl: 7 * 24 * 60 * 60,
    touchAfter: 24 * 60 * 60
  });
  app.use(session({
    name: 'nexora.sid',
    secret: process.env.SESSION_SECRET,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 7 * 24 * 60 * 60 * 1000
    }
  }));
  app.locals.sessionStore = sessionStore;
  app.use('/api', apiRoutes);
  app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));
  app.get('/admin.html', (req, res) => res.redirect(301, '/admin/'));
  app.use((req, res, next) => {
    const filePath = decodeURIComponent(req.path);
    if (filePath.split('/').some(part => part.startsWith('.')) ||
        filePath.startsWith('/server') || filePath.startsWith('/node_modules') ||
        filePath === '/package.json' || filePath.startsWith('/package-lock')) {
      return res.sendStatus(404);
    }
    const allowedExtensions = new Set([
      '.html', '.css', '.js', '.jpg', '.jpeg', '.png', '.webp', '.svg', '.ico',
      '.woff', '.woff2', '.ttf', '.otf'
    ]);
    if (filePath !== '/' && !filePath.endsWith('/') && !allowedExtensions.has(path.extname(filePath).toLowerCase())) {
      return res.sendStatus(404);
    }
    return next();
  });
  app.use(express.static(rootPath, { dotfiles: 'deny', index: 'index.html' }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    console.error('Request failed:', error);
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'The submitted data is too large.' });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request contains invalid JSON.' });
    return res.status(500).json({ error: 'The server could not complete that request.' });
  });
  return app;
}

module.exports = { createApp };
