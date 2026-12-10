import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { Router } from 'express';
import { config } from './config.js';
import { getDb, HttpError } from './db.js';

const scrypt = promisify(crypto.scrypt);
const TOKEN_LIFETIME = 30 * 24 * 60 * 60;

function requireSessionSecret() {
  if (!config.sessionSecret || config.sessionSecret.length < 32) {
    throw new HttpError(503, 'Login is not configured. Set SESSION_SECRET to at least 32 random characters.');
  }
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `${salt.toString('base64url')}.${hash.toString('base64url')}`;
}

export async function verifyPassword(password, stored) {
  const [saltText, hashText] = String(stored || '').split('.');
  if (!saltText || !hashText) return false;
  const salt = Buffer.from(saltText, 'base64url');
  const expected = Buffer.from(hashText, 'base64url');
  if (salt.length !== 16 || expected.length !== 64) return false;
  const actual = await scrypt(password, salt, expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export function createToken(userId) {
  requireSessionSecret();
  const payload = Buffer.from(JSON.stringify({
    sub: userId,
    exp: Math.floor(Date.now() / 1000) + TOKEN_LIFETIME,
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

export function readToken(token) {
  requireSessionSecret();
  const [payload, signature, extra] = String(token || '').split('.');
  if (!payload || !signature || extra) return null;
  const expected = crypto.createHmac('sha256', config.sessionSecret).update(payload).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (typeof data.sub !== 'string' || data.exp <= Math.floor(Date.now() / 1000)) return null;
    return data.sub;
  } catch {
    return null;
  }
}

export function publicUser(user) {
  return { id: user.id, email: user.email };
}

export const authRouter = Router();

authRouter.post('/register', async (req, res) => {
  const result = await authenticate(req.body.email, req.body.password, true);
  res.status(201).json(result);
});

authRouter.post('/login', async (req, res) => {
  res.json(await authenticate(req.body.email, req.body.password));
});

authRouter.get('/me', requireUser, (req, res) => res.json({ user: publicUser(req.user) }));

export async function authenticate(email, password, register = false) {
  requireSessionSecret();
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) throw new HttpError(400, 'Enter a valid email address.');
  if (typeof password !== 'string' || password.length < 6 || password.length > 200) {
    throw new HttpError(400, 'Password must be between 6 and 200 characters.');
  }
  const users = (await getDb()).collection('users');
  let user;
  if (register) {
    user = { id: crypto.randomUUID(), email: normalizedEmail, password_hash: await hashPassword(password), created_at: new Date().toISOString() };
    try {
      await users.insertOne(user);
    } catch (error) {
      if (error.code === 11000) throw new HttpError(409, 'An account with this email already exists.');
      throw error;
    }
  } else {
    user = await users.findOne({ email: normalizedEmail });
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      throw new HttpError(401, 'Email or password is incorrect.');
    }
  }
  return { user: publicUser(user), token: createToken(user.id) };
}

// Reads the login token if there is one. Guests have no token.
export async function optionalUser(req, res, next) {
  try {
    if (req.path === '/auth/register' || req.path === '/auth/login') return next();
    const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) return next();
    const userId = readToken(token);
    if (!userId) throw new HttpError(401, 'Your session ended. Please log in again.');
    const user = await (await getDb()).collection('users').findOne({ id: userId }, { projection: { _id: 0, id: 1, email: 1 } });
    if (!user) throw new HttpError(401, 'Your session ended. Please log in again.');
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireUser(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in to use this.'));
  next();
}
