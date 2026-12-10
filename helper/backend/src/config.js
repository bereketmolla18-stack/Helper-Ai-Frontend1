import 'dotenv/config';

export const config = {
  port: Number(process.env.PORT) || 4000,
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  trustProxy: Number(process.env.TRUST_PROXY) || 0,
  mongodbUri: process.env.MONGODB_URI,
  mongodbDatabase: process.env.MONGODB_DATABASE,
  sessionSecret: process.env.SESSION_SECRET,
  geminiKey: process.env.GEMINI_API_KEY,
  levels: {
    easy: { model: process.env.GEMINI_MODEL_EASY || 'gemini-3.5-flash-lite', thinking: 'minimal' },
    hard: { model: process.env.GEMINI_MODEL_HARD || 'gemini-3.8-flash', thinking: 'high' },
  },
};

export const LIMITS = { fileBytes: 10 * 1024 * 1024, filesPerMessage: 3, totalBytes: 14 * 1024 * 1024 };
