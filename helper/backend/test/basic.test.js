import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';

process.env.GEMINI_API_KEY = 'test-key';
process.env.MONGODB_URI = '';
process.env.SESSION_SECRET = 'test-session-secret-that-is-long-enough';
const { app } = await import('../src/app.js');
const { detectType, pptxToText } = await import('../src/files.js');
const { createToken, hashPassword, readToken, verifyPassword } = await import('../src/auth.js');

const realFetch = globalThis.fetch;
let sent;
let aiResponse;
globalThis.fetch = (url, options) => {
  if (!String(url).includes('googleapis')) return realFetch(url, options);
  sent = { url: String(url), body: JSON.parse(options.body) };
  if (aiResponse) return Promise.resolve(aiResponse);
  return Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: 'Answer' }] } }] }));
};

const server = app.listen(0);
test.after(() => server.close());
const url = (path) => `http://localhost:${server.address().port}/api${path}`;
const ask = (fields, file) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  if (file) form.append('files', new Blob([file.data]), file.name);
  return realFetch(url('/chat'), { method: 'POST', body: form });
};

test('guest can ask with a PDF on Easy', async () => {
  const res = await ask({ message: 'Explain', level: 'easy' }, { data: '%PDF-1.4 x', name: 'a.pdf' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { reply: 'Answer', kind: 'text', chatId: null });
  assert.match(sent.url, /flash-lite/);
  assert.equal(sent.body.contents[0].parts[0].inlineData.mimeType, 'application/pdf');
});

test('Hard uses the stronger model and flashcards ask for JSON', async () => {
  await ask({ message: 'Cells', level: 'hard', mode: 'flashcards' });
  assert.match(sent.url, /gemini-3\.8-flash:/);
  assert.equal(sent.body.generationConfig.thinkingConfig.thinkingLevel, 'high');
  assert.equal(sent.body.generationConfig.responseMimeType, 'application/json');
});

test('Gemini invalid API key errors explain how to fix access', async () => {
  aiResponse = Response.json({ error: { message: 'API key invalid' } }, { status: 400 });
  try {
    const res = await ask({ message: 'Hello', level: 'easy' });
    assert.equal(res.status, 503);
    assert.match((await res.json()).error, /API key.*project verification/);
  } finally {
    aiResponse = null;
  }
});

test('Gemini model errors identify the backend model settings', async () => {
  aiResponse = Response.json({ error: { message: 'Model not found' } }, { status: 404 });
  try {
    const res = await ask({ message: 'Hello', level: 'easy' });
    assert.equal(res.status, 503);
    assert.match((await res.json()).error, /GEMINI_MODEL_EASY.*GEMINI_MODEL_HARD/);
  } finally {
    aiResponse = null;
  }
});

test('bad input is refused', async () => {
  assert.equal((await ask({ message: '' })).status, 400);
  assert.equal((await ask({ message: 'x' }, { data: 'MZ', name: 'a.pdf' })).status, 400);
  assert.equal((await ask({ message: 'x' }, { data: Buffer.alloc(11 * 1024 * 1024), name: 'big.pdf' })).status, 413);
  assert.equal((await realFetch(url('/chat'), { method: 'POST' })).status, 400);
});

test('guests cannot reach saved data', async () => {
  for (const path of ['/chats', '/files', '/courses', '/reminders']) assert.equal((await realFetch(url(path))).status, 401);
});

test('accounts require MongoDB configuration', async () => {
  const res = await realFetch(url('/auth/register'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'student@example.com', password: 'pass123' }),
  });
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /MONGODB_URI/);
});

test('password hashes verify without storing the original password', async () => {
  const hash = await hashPassword('a-private-password');
  assert.notEqual(hash, 'a-private-password');
  assert.equal(await verifyPassword('a-private-password', hash), true);
  assert.equal(await verifyPassword('wrong-password', hash), false);
});

test('session tokens reject tampering', () => {
  const token = createToken('user-id');
  assert.equal(readToken(token), 'user-id');
  assert.equal(readToken(`${token}x`), null);
});

test('PowerPoint text is read in slide order', async () => {
  const zip = new JSZip();
  zip.file('ppt/slides/slide10.xml', '<a:p><a:r><a:t>Ten</a:t></a:r></a:p>');
  zip.file('ppt/slides/slide2.xml', '<a:p><a:r><a:t>Two &amp; more</a:t></a:r></a:p>');
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  assert.match(detectType(buffer, 'l.pptx'), /presentationml/);
  const text = await pptxToText(buffer);
  assert.ok(text.indexOf('Two & more') < text.indexOf('Ten'));
  assert.throws(() => detectType(buffer, 'old.ppt'), /\.ppt/);
});
