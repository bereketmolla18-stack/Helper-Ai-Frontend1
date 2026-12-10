// First screens: welcome, login/register (optional) and introduction.
import { useState } from 'react';
import { api } from '../lib.js';

export function Welcome({ returning, onStart }) {
  return (
    <div className="start dark">
      <img className="logo-image" src="/helper-logo.jpeg" alt="Helper - Study Assistant" />
      <h1>{returning ? 'Welcome back!' : 'Welcome!'}</h1>
      <p>Helper, your AI study assistant.</p>
      <button className="primary light" onClick={onStart}>{returning ? 'Continue' : 'Get started'}</button>
    </div>
  );
}

export function Intro({ returning, onContinue }) {
  return (
    <div className="start">
      <div className="card wide">
        <h1>{returning ? 'Welcome back!' : 'Welcome!'} 🎓</h1>
        <p>This website is developed by <strong>Bereket</strong> to make your learning easier and smarter. Upload your course materials (PDF or PPT) to get explanations, summaries, flashcards, study tips, and more. You can also organize your courses, manage your study files, and set study-time reminders. Everything you need to study and succeed in one place! ❤️</p>
        <p className="muted">AI can make mistakes, so check important facts with your books. Do not upload private or personal documents.</p>
        <button className="primary" onClick={onContinue}>Start studying</button>
      </div>
    </div>
  );
}

export function Auth({ onDone, onGuest }) {
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(action) {
    setNote(''); setBusy(true);
    try {
      onDone(await action());
    } catch (e) { setNote(e.message); }
    setBusy(false);
  }

  const submit = (e) => {
    e.preventDefault();
    run(() => api(register ? '/auth/register' : '/auth/login', {
      method: 'POST',
      body: { email, password },
    }));
  };

  return (
    <div className="start">
      <form className="card" onSubmit={submit}>
        <h1>{register ? 'Create account' : 'Log in'}</h1>
        <p className="muted">Optional. An account keeps your chats and files. Use at least 6 characters for your password.</p>
        <label>Email
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
        </label>
        <label>Password<input type="password" autoComplete={register ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} minLength={6} required /></label>
        {note && <p className="note" role="status">{note}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : register ? 'Register' : 'Log in'}</button>
        <button type="button" className="secondary guest-button" onClick={onGuest}>Skip and go to next step</button>
        <button type="button" className="link" onClick={() => { setRegister(!register); setNote(''); }}>
          {register ? 'I already have an account' : 'New here? Register'}
        </button>
        <hr />
      </form>
    </div>
  );
}
