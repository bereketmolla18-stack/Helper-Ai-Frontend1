import { MongoClient, GridFSBucket } from 'mongodb';
import { config } from './config.js';

let client;
let database;
let connection;

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function getDb() {
  if (!config.mongodbUri) throw new HttpError(503, 'MongoDB is not configured. Add MONGODB_URI to backend/.env.');
  if (database) return database;
  if (!connection) {
    connection = (async () => {
      client = new MongoClient(config.mongodbUri, { serverSelectionTimeoutMS: 5000 });
      await client.connect();
      const db = client.db(config.mongodbDatabase || undefined);
      await Promise.all([
        db.collection('users').createIndex({ email: 1 }, { unique: true }),
        db.collection('courses').createIndex({ user_id: 1, name: 1 }),
        db.collection('files').createIndex({ user_id: 1, created_at: -1 }),
        db.collection('chats').createIndex({ user_id: 1, updated_at: -1 }),
        db.collection('messages').createIndex({ user_id: 1, chat_id: 1, created_at: 1 }),
        db.collection('reminders').createIndex({ user_id: 1, remind_at: 1 }),
      ]);
      database = db;
      return db;
    })().catch((error) => {
      connection = null;
      client?.close().catch(() => {});
      client = null;
      throw error;
    });
  }
  return connection;
}

export async function getFileBucket() {
  return new GridFSBucket(await getDb(), { bucketName: 'study-files' });
}
