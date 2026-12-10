// Recent chats, courses, study files and reminders (logged-in students only).
import { Router } from 'express';
import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { getDb, getFileBucket, HttpError } from './db.js';
import { requireUser } from './auth.js';
import { upload, readUpload, saveFile, UUID } from './chat.js';

export const dataRouter = Router();
dataRouter.use(requireUser);
dataRouter.param('id', (req, res, next, id) => next(UUID.test(id) ? undefined : new HttpError(400, 'Bad id.')));

const owned = (collection, req, id) => collection.findOne({ id, user_id: req.user.id });
const rows = async (collection, filter, sort, limit) => {
  const cursor = collection.find(filter, { projection: { _id: 0, data: 0, file_id: 0 } });
  if (sort) cursor.sort(sort);
  if (limit) cursor.limit(limit);
  return cursor.toArray();
};

async function ownCourse(req, id) {
  if (!id) return null;
  const found = UUID.test(id) && await owned((await getDb()).collection('courses'), req, id);
  if (!found) throw new HttpError(404, 'Course not found.');
  return id;
}

dataRouter.get('/chats', async (req, res) => {
  const collection = (await getDb()).collection('chats');
  res.json(await rows(collection, { user_id: req.user.id }, { updated_at: -1 }, 50));
});
dataRouter.get('/chats/:id', async (req, res) => {
  const db = await getDb();
  if (!await owned(db.collection('chats'), req, req.params.id)) throw new HttpError(404, 'Chat not found.');
  res.json(await rows(db.collection('messages'), { chat_id: req.params.id, user_id: req.user.id }, { created_at: 1 }));
});
dataRouter.delete('/chats/:id', async (req, res) => {
  const db = await getDb();
  await db.collection('messages').deleteMany({ chat_id: req.params.id, user_id: req.user.id });
  await db.collection('chats').deleteOne({ id: req.params.id, user_id: req.user.id });
  res.sendStatus(204);
});

dataRouter.get('/courses', async (req, res) => {
  res.json(await rows((await getDb()).collection('courses'), { user_id: req.user.id }, { name: 1 }));
});
dataRouter.post('/courses', async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 100);
  if (!name) throw new HttpError(400, 'Write the course name.');
  const course = { id: crypto.randomUUID(), user_id: req.user.id, name, created_at: new Date().toISOString() };
  await (await getDb()).collection('courses').insertOne(course);
  res.status(201).json(course);
});
dataRouter.delete('/courses/:id', async (req, res) => {
  const db = await getDb();
  await db.collection('courses').deleteOne({ id: req.params.id, user_id: req.user.id });
  await db.collection('files').updateMany({ course_id: req.params.id, user_id: req.user.id }, { $set: { course_id: null } });
  res.sendStatus(204);
});

dataRouter.get('/files', async (req, res) => {
  res.json(await rows((await getDb()).collection('files'), { user_id: req.user.id }, { created_at: -1 }));
});
dataRouter.post('/files', upload.single('file'), async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose a file.');
  const courseId = await ownCourse(req, req.body.courseId);
  res.status(201).json(await saveFile(req.user.id, readUpload(req.file), courseId));
});
dataRouter.patch('/files/:id', async (req, res) => {
  const course_id = await ownCourse(req, req.body.courseId);
  const result = await (await getDb()).collection('files').updateOne(
    { id: req.params.id, user_id: req.user.id },
    { $set: { course_id } },
  );
  if (!result.matchedCount) throw new HttpError(404, 'File not found.');
  res.sendStatus(204);
});
dataRouter.get('/files/:id/download', async (req, res) => {
  const file = await owned((await getDb()).collection('files'), req, req.params.id);
  if (!file) throw new HttpError(404, 'File not found.');
  res.setHeader('Content-Type', file.mime_type);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`);
  const bucket = await getFileBucket();
  const stream = bucket.openDownloadStream(new ObjectId(file.file_id));
  stream.on('error', (error) => {
    if (!res.headersSent) res.status(500).json({ error: 'Could not open the file.' });
    else res.destroy(error);
  });
  stream.pipe(res);
});
dataRouter.delete('/files/:id', async (req, res) => {
  const db = await getDb();
  const file = await owned(db.collection('files'), req, req.params.id);
  if (file) {
    await (await getFileBucket()).delete(new ObjectId(file.file_id));
    await db.collection('files').deleteOne({ id: file.id, user_id: req.user.id });
  }
  res.sendStatus(204);
});

function reminderFields(body) {
  const title = String(body.title || '').trim().slice(0, 150);
  const at = new Date(body.remind_at);
  if (!title || Number.isNaN(at.getTime())) throw new HttpError(400, 'Add a title and a time.');
  const repeat = ['daily', 'weekly'].includes(body.repeat) ? body.repeat : 'none';
  return { title, remind_at: at.toISOString(), repeat, done: Boolean(body.done) };
}
dataRouter.get('/reminders', async (req, res) => {
  res.json(await rows((await getDb()).collection('reminders'), { user_id: req.user.id }, { remind_at: 1 }));
});
dataRouter.post('/reminders', async (req, res) => {
  const reminder = { id: crypto.randomUUID(), user_id: req.user.id, ...reminderFields(req.body) };
  await (await getDb()).collection('reminders').insertOne(reminder);
  res.status(201).json(reminder);
});
dataRouter.put('/reminders/:id', async (req, res) => {
  const result = await (await getDb()).collection('reminders').updateOne(
    { id: req.params.id, user_id: req.user.id },
    { $set: reminderFields(req.body) },
  );
  if (!result.matchedCount) throw new HttpError(404, 'Reminder not found.');
  res.sendStatus(204);
});
dataRouter.delete('/reminders/:id', async (req, res) => {
  await (await getDb()).collection('reminders').deleteOne({ id: req.params.id, user_id: req.user.id });
  res.sendStatus(204);
});
