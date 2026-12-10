import { Router } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { getDb, getFileBucket, HttpError } from './db.js';
import { LIMITS } from './config.js';
import { detectType, toPart } from './files.js';
import { askAI, MODES } from './ai.js';

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITS.fileBytes, files: LIMITS.filesPerMessage, fieldSize: 500_000 },
});

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LANGUAGES = ['English', 'Amharic', 'Afaan Oromo', 'Tigrinya', 'Arabic', 'French'];

function parseList(value) {
  try { const x = JSON.parse(value || '[]'); return Array.isArray(x) ? x : []; }
  catch { throw new HttpError(400, 'Bad request.'); }
}

export function readUpload(f) {
  const name = Buffer.from(f.originalname, 'latin1').toString('utf8').slice(0, 150);
  return { buffer: f.buffer, name, mimeType: detectType(f.buffer, name), size: f.size };
}

export async function saveFile(userId, file, courseId = null) {
  const db = await getDb();
  const bucket = await getFileBucket();
  const uploadStream = bucket.openUploadStream(file.name, { contentType: file.mimeType });
  try {
    await new Promise((resolve, reject) => {
      uploadStream.once('finish', resolve);
      uploadStream.once('error', reject);
      uploadStream.end(file.buffer);
    });
    const saved = {
      id: crypto.randomUUID(),
      user_id: userId,
      course_id: courseId,
      name: file.name,
      mime_type: file.mimeType,
      size: file.size,
      file_id: uploadStream.id.toString(),
      created_at: new Date().toISOString(),
    };
    await db.collection('files').insertOne(saved);
    const { id, name, mime_type, size, course_id, created_at } = saved;
    return { id, name, mime_type, size, course_id, created_at };
  } catch (error) {
    console.error(error);
    if (uploadStream.id) await bucket.delete(uploadStream.id).catch(() => {});
    throw new HttpError(500, 'Could not save the file.');
  }
}

async function loadSaved(userId, ids) {
  const valid = ids.filter((id) => UUID.test(id));
  if (!valid.length) return [];
  const db = await getDb();
  const rows = await db.collection('files').find({ user_id: userId, id: { $in: valid } }).toArray();
  const bucket = await getFileBucket();
  return Promise.all(rows.map(async (row) => {
    try {
      const stream = bucket.openDownloadStream(new ObjectId(row.file_id));
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      return { id: row.id, name: row.name, mimeType: row.mime_type, size: row.size, buffer: Buffer.concat(chunks) };
    } catch {
      throw new HttpError(500, `Could not open "${row.name}".`);
    }
  }));
}

export const chatRouter = Router();

chatRouter.post('/', upload.array('files', LIMITS.filesPerMessage), async (req, res) => {
  req.body ??= {};
  const message = String(req.body.message || '').trim().slice(0, 8000);
  const level = req.body.level === 'hard' ? 'hard' : 'easy';
  const mode = Object.hasOwn(MODES, req.body.mode) ? req.body.mode : 'chat';
  const language = LANGUAGES.includes(req.body.language) ? req.body.language : 'English';
  const fresh = (req.files || []).map(readUpload);
  const pickedIds = parseList(req.body.fileIds).slice(0, LIMITS.filesPerMessage);
  if (!message && !fresh.length && !pickedIds.length) throw new HttpError(400, 'Write a question or add a file.');

  const user = req.user;
  let chatId = null;
  let history = [];
  let earlierIds = [];

  if (user) {
    const db = await getDb();
    if (req.body.chatId) {
      if (!UUID.test(req.body.chatId)) throw new HttpError(400, 'Bad chat.');
      const chat = await db.collection('chats').findOne({ id: req.body.chatId, user_id: user.id });
      if (!chat) throw new HttpError(404, 'Chat not found.');
      chatId = chat.id;
      history = (await db.collection('messages')
        .find({ chat_id: chatId, user_id: user.id }, { projection: { _id: 0, role: 1, content: 1, attachments: 1 } })
        .sort({ created_at: -1 }).limit(20).toArray()).reverse();
      // Remember the newest files of this chat for follow-up questions.
      earlierIds = history.flatMap((m) => m.attachments || []).map((a) => a.id).filter(Boolean);
    }
  } else {
    // Guests: the browser sends the history; nothing is stored.
    history = parseList(req.body.history).slice(-20)
      .filter((m) => m && typeof m.content === 'string')
      .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content.slice(0, 12000) }));
  }

  let saved = [];
  if (user) {
    const room = LIMITS.filesPerMessage - fresh.length - pickedIds.length;
    const remembered = room > 0 ? [...new Set(earlierIds)].filter((id) => !pickedIds.includes(id)).slice(-room) : [];
    saved = await loadSaved(user.id, [...pickedIds, ...remembered]);
  }

  const all = [...fresh, ...saved];
  if (all.reduce((sum, f) => sum + f.size, 0) > LIMITS.totalBytes) throw new HttpError(413, 'These files are too big together. Keep them under 14 MB.');

  const question = message || 'Please help me with the attached material.';
  const parts = [...await Promise.all(all.map(toPart)), { text: question }];
  const reply = await askAI({ history, parts, level, mode, language });
  const kind = mode === 'flashcards' || mode === 'quiz' ? mode : 'text';

  if (!user) return res.json({ reply, kind, chatId: null });

  const stored = await Promise.all(fresh.map((f) => saveFile(user.id, f)));
  const attachments = [...stored, ...saved.filter((f) => pickedIds.includes(f.id))].map((f) => ({ id: f.id, name: f.name }));
  const db = await getDb();
  if (!chatId) {
    const title = (message || attachments[0]?.name || 'New chat').slice(0, 60);
    chatId = crypto.randomUUID();
    const now = new Date().toISOString();
    await db.collection('chats').insertOne({ id: chatId, user_id: user.id, title, updated_at: now });
  }
  const now = Date.now();
  await db.collection('messages').insertMany([
    { id: crypto.randomUUID(), chat_id: chatId, user_id: user.id, role: 'user', kind: 'text', content: question, attachments, created_at: new Date(now).toISOString() },
    { id: crypto.randomUUID(), chat_id: chatId, user_id: user.id, role: 'assistant', kind, content: reply, attachments: [], created_at: new Date(now + 1).toISOString() },
  ]);
  await db.collection('chats').updateOne({ id: chatId, user_id: user.id }, { $set: { updated_at: new Date().toISOString() } });
  res.json({ reply, kind, chatId });
});
