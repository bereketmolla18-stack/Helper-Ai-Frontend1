import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { authRouter, optionalUser } from './auth.js';
import { chatRouter } from './chat.js';
import { dataRouter } from './data.js';

export const app = express();
app.set('trust proxy', config.trustProxy);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: config.clientOrigin }));
app.use(express.json({ limit: '100kb' }));

app.use((req, res, next) => { req.body ??= {}; next(); });

app.get('/api/health', (req, res) => res.json({ ok: true, databaseConfigured: Boolean(config.mongodbUri) }));

// Protect the server and your free AI quota.
app.use('/api', rateLimit({ windowMs: 15 * 60_000, limit: 300 }));
app.use('/api', optionalUser);
app.use('/api/auth', authRouter);
app.use('/api/chat', rateLimit({
  windowMs: 15 * 60_000,
  limit: (req) => (req.user ? 60 : 15),
  message: { error: 'Too many questions. Please wait a few minutes.' },
}), chatRouter);
app.use('/api', dataRouter);

// In production, the same server also serves the built React website.
const dist = fileURLToPath(new URL('../../frontend/dist', import.meta.url));
if (fs.existsSync(dist)) app.use(express.static(dist));

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) return res.status(413).json({ error: 'Maximum 3 files, 10 MB each.' });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.status ? err.message : 'Something went wrong.' });
});
