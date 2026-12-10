import { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api, store, listen, speak, Recognition, LANGUAGES, ACCEPT, MAX_MB } from '../lib.js';

const ACTIONS = [
  ['explain', '💡 Explain'], ['summary', '📝 Summary'], ['flashcards', '🃏 Flashcards'],
  ['quiz', '❓ Quiz'], ['tips', '🎯 Study tips'], ['advice', '🤝 Advice'],
];

export default function Chat({ chatId: startId, user, attach, setAttach, onSaved }) {
  const [chatId, setChatId] = useState(startId);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]); // new files for the next message
  const [mode, setMode] = useState('chat');
  const [level, setLevel] = useState('easy');
  const [language, setLanguage] = useState(() => (LANGUAGES.includes(store.get('helper_lang')) ? store.get('helper_lang') : 'English'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recording, setRecording] = useState(false);
  const [speaking, setSpeaking] = useState(null);
  const guestFiles = useRef([]); // guests: kept in memory only
  const recorder = useRef(null);
  const bottom = useRef(null);

  useEffect(() => {
    if (startId) api(`/chats/${startId}`).then(setMessages).catch((e) => setError(e.message));
    return () => { recorder.current?.abort(); window.speechSynthesis?.cancel(); };
  }, []);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, busy]);

  function addFiles(e) {
    const picked = [...e.target.files];
    e.target.value = '';
    if (picked.some((f) => f.size > MAX_MB * 1024 * 1024)) return setError(`Each file must be under ${MAX_MB} MB.`);
    if (files.length + attach.length + picked.length > 3) return setError('Maximum 3 files in one message.');
    setError('');
    setFiles([...files, ...picked]);
  }

  function toggleMic() {
    if (recording) return recorder.current.stop();
    try {
      recorder.current = listen(language, (said) => setText((t) => (t ? `${t} ${said}` : said)), () => setRecording(false));
      setRecording(true);
    } catch { setError('The microphone could not start.'); }
  }

  function toggleSpeak(i, content) {
    if (speaking === i) { window.speechSynthesis.cancel(); return setSpeaking(null); }
    if (speak(content, language, () => setSpeaking(null))) setSpeaking(i);
    else setError('Your browser cannot read aloud.');
  }

  async function send(e) {
    e.preventDefault();
    if (busy) return;
    // A study button alone works on the chat so far, e.g. "Quiz" after an explanation.
    const followUp = mode !== 'chat' && messages.length > 0;
    if (!text.trim() && !files.length && !attach.length && !followUp) return setError('Write a topic or add a file first.');
    recorder.current?.stop();
    const message = text.trim() || (ACTIONS.find(([id]) => id === mode)?.[1] ?? 'Help me with this file');
    const sent = { role: 'user', kind: 'text', content: message, attachments: [...files, ...attach].map((f) => ({ name: f.name })) };
    const form = new FormData();
    form.append('message', message);
    form.append('level', level);
    form.append('mode', mode);
    form.append('language', language);
    let upload = files;
    if (user) {
      if (chatId) form.append('chatId', chatId);
      form.append('fileIds', JSON.stringify(attach.map((f) => f.id)));
    } else {
      // Send earlier files again so follow-up questions work.
      upload = [...guestFiles.current, ...files].slice(-3);
      form.append('history', JSON.stringify(messages.map(({ role, content }) => ({ role, content }))));
    }
    upload.forEach((f) => form.append('files', f));

    const before = messages;
    setMessages([...before, sent]);
    setBusy(true); setError('');
    try {
      const data = await api('/chat', { method: 'POST', body: form });
      setMessages([...before, sent, { role: 'assistant', kind: data.kind, content: data.reply }]);
      guestFiles.current = user ? [] : upload;
      setChatId(data.chatId);
      setText(''); setFiles([]); setAttach([]); setMode('chat');
      onSaved(data.chatId);
    } catch (err) {
      setMessages(before); // keep the typed text so the student can retry
      setError(err.message);
    }
    setBusy(false);
  }

  const chips = [...files.map((f, i) => ({ name: f.name, drop: () => setFiles(files.filter((_, j) => j !== i)) })),
    ...attach.map((f) => ({ name: f.name, drop: () => setAttach(attach.filter((a) => a.id !== f.id)) }))];

  return (
    <div className="chat">
      <div className="messages">
        {!messages.length && !busy && (
          <div className="empty">
            <h2>What do you want to study today?</h2>
            <p>Upload a PDF or PowerPoint, add a picture, or just ask a question.</p>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`bubble ${m.role}`}>
            {m.attachments?.length > 0 && <div className="attached">{m.attachments.map((a, j) => <span key={j}>📎 {a.name}</span>)}</div>}
            {m.role === 'user' ? <p className="plain">{m.content}</p> : <Answer message={m} />}
            {m.role === 'assistant' && m.kind === 'text' && (
              <button className="link" onClick={() => toggleSpeak(i, m.content)}>{speaking === i ? '⏹ Stop' : '🔊 Listen'}</button>
            )}
          </div>
        ))}
        {busy && <div className="bubble assistant thinking">{level === 'hard' ? 'Thinking carefully… this can take a while' : 'Thinking…'}</div>}
        <div ref={bottom} />
      </div>

      <form className="composer" onSubmit={send}>
        {error && <p className="note" role="alert">{error}</p>}
        <div className="row actions">
          {ACTIONS.map(([id, label]) => (
            <button type="button" key={id} className={mode === id ? 'chip on' : 'chip'} onClick={() => setMode(mode === id ? 'chat' : id)}>{label}</button>
          ))}
        </div>
        {chips.length > 0 && (
          <div className="row">{chips.map((c, i) => <span key={i} className="chip">📎 {c.name} <button type="button" className="link" onClick={c.drop} aria-label="Remove">×</button></span>)}</div>
        )}
        <div className="box">
          <label className="attach-button" title="Add file or picture" aria-label="Add file or picture">
            +
            <input type="file" accept={`${ACCEPT},image/png,image/jpeg,image/webp`} multiple onChange={addFiles} />
          </label>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder="Ask Helper…" aria-label="Your question"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) send(e); }} />
          <div className="composer-controls">
            <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Thinking level">
              <option value="easy">Auto</option>
              <option value="hard">Deep</option>
            </select>
            <select className="language-select" value={language} onChange={(e) => { setLanguage(e.target.value); store.set('helper_lang', e.target.value); }} aria-label="Language">
              {LANGUAGES.map((l) => <option key={l}>{l}</option>)}
            </select>
            {Recognition && <button type="button" className={recording ? 'mic-button on' : 'mic-button'} onClick={toggleMic} aria-label={recording ? 'Stop recording' : 'Use microphone'}>🎤</button>}
            <button className="send-button" disabled={busy} aria-label="Send message">➤</button>
          </div>
        </div>
      </form>
    </div>
  );
}

function Answer({ message }) {
  if (message.kind === 'flashcards' || message.kind === 'quiz') {
    let items = null;
    try { items = JSON.parse(message.content); } catch { /* show as text */ }
    if (Array.isArray(items)) return message.kind === 'quiz' ? <Quiz items={items} /> : <Flashcards cards={items} />;
  }
  return <Markdown remarkPlugins={[remarkGfm]}>{message.content}</Markdown>;
}

function Flashcards({ cards }) {
  const [flipped, setFlipped] = useState({});
  return (
    <div>
      <p><b>Flashcards</b> (tap a card to turn it)</p>
      <div className="cards">
        {cards.map((c, i) => (
          <button key={i} className={flipped[i] ? 'flash back' : 'flash'} onClick={() => setFlipped({ ...flipped, [i]: !flipped[i] })}>
            {flipped[i] ? c.back : c.front}
          </button>
        ))}
      </div>
    </div>
  );
}

function Quiz({ items }) {
  const [picked, setPicked] = useState({});
  const done = Object.keys(picked).length;
  const score = items.filter((q, i) => picked[i] === q.answer).length;
  return (
    <div>
      {items.map((q, i) => (
        <fieldset key={i} className="quiz">
          <legend>{i + 1}. {q.question}</legend>
          {q.options.map((option, j) => {
            const show = picked[i] !== undefined;
            const cls = show && j === q.answer ? 'right' : show && j === picked[i] ? 'wrong' : '';
            return <button key={j} className={`option ${cls}`} disabled={show} onClick={() => setPicked({ ...picked, [i]: j })}>{show && j === q.answer ? '✓ ' : cls === 'wrong' ? '✗ ' : ''}{option}</button>;
          })}
          {picked[i] !== undefined && <p className="muted">{q.why}</p>}
        </fieldset>
      ))}
      {done === items.length && <p><b>Your score: {score} / {items.length}</b></p>}
    </div>
  );
}
