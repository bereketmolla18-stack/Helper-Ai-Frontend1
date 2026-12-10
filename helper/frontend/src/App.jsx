import { useEffect, useRef, useState } from 'react';
import { store, api, nextTime } from './lib.js';
import { Welcome, Auth, Intro } from './pages/Start.jsx';
import Chat from './pages/Chat.jsx';
import { Courses, Files, Reminders } from './pages/Study.jsx';

export default function App() {
  const [screen, setScreen] = useState('welcome');
  const [returning] = useState(() => store.get('helper_visited') === 'yes');
  const [user, setUser] = useState(null);
  const [dark, setDark] = useState(() => store.get('helper_theme') === 'dark');

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    store.set('helper_theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    if (!store.get('helper_token')) return;
    api('/auth/me').then(({ user: current }) => setUser(current)).catch(() => setUser(null));
  }, []);

  const themeButton = (
    <button
      type="button"
      className="theme-toggle"
      onClick={() => setDark((current) => !current)}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={dark ? 'Light mode' : 'Dark mode'}
    >
      {dark ? '☀️' : '🌙'}
    </button>
  );

  if (screen === 'welcome') {
    return <><Welcome returning={returning || !!user} onStart={() => setScreen(user ? 'intro' : 'auth')} />{themeButton}</>;
  }
  if (screen === 'auth' && !user) {
    return <><Auth onGuest={() => setScreen('intro')} onDone={({ token, user: signedIn }) => {
      store.set('helper_token', token);
      setUser(signedIn);
      setScreen('intro');
    }} />{themeButton}</>;
  }
  if (screen === 'intro' || screen === 'auth') {
    return <><Intro returning={returning} onContinue={() => { store.set('helper_visited', 'yes'); setScreen('app'); }} />{themeButton}</>;
  }
  return <><Main key={user?.id ?? 'guest'} user={user} onLogin={() => setScreen('auth')} onLogout={() => {
    store.remove('helper_token');
    setUser(null);
    setScreen('welcome');
  }} />{themeButton}</>;
}

const TABS = [['chat', '💬 Study chat'], ['courses', '📚 Courses'], ['files', '📁 My files'], ['reminders', '⏰ Reminders']];

function Main({ user, onLogin, onLogout }) {
  const [tab, setTab] = useState('chat');
  const [menu, setMenu] = useState(false);
  const [chats, setChats] = useState([]);
  const [open, setOpen] = useState({ id: null, n: 0 }); // which chat is shown
  const [attach, setAttach] = useState([]); // saved files sent to the chat
  const [alert, setAlert] = useState(null);

  const current = useRef(null); // id of the chat on screen
  const loadChats = () => user && api('/chats').then(setChats).catch(() => {});
  const saved = (id) => { current.current = id; loadChats(); };
  useEffect(() => { loadChats(); }, [user]);

  // Check study reminders every 30 seconds while Helper is open.
  useEffect(() => {
    if (!user) return;
    let busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        for (const r of await api('/reminders')) {
          if (r.done || new Date(r.remind_at) > new Date()) continue;
          setAlert(r.title);
          try { if (window.Notification?.permission === 'granted') new Notification('Helper: study time ⏰', { body: r.title }); } catch { /* some phones block this */ }
          const change = r.repeat === 'none' ? { done: true } : { remind_at: nextTime(r) };
          await api(`/reminders/${r.id}`, { method: 'PUT', body: { ...r, ...change } });
        }
      } catch { /* try again next time */ }
      busy = false;
    };
    check();
    const timer = setInterval(check, 30_000);
    return () => clearInterval(timer);
  }, [user]);

  const go = (name) => { setTab(name); setMenu(false); };
  const openChat = (id) => { current.current = id; setOpen((o) => ({ id, n: o.n + 1 })); go('chat'); };

  async function deleteChat(chat) {
    if (!window.confirm(`Delete "${chat.title}"?`)) return;
    await api(`/chats/${chat.id}`, { method: 'DELETE' }).catch((e) => window.alert(e.message));
    if (current.current === chat.id) openChat(null);
    loadChats();
  }

  return (
    <div className="layout">
      <header className="topbar">
        <button className="ghost" onClick={() => setMenu(!menu)} aria-label="Menu">☰</button>
        <img className="topbar-logo" src="/helper-logo.jpeg" alt="Helper" />
      </header>
      {menu && <div className="shade" onClick={() => setMenu(false)} />}
      <aside className={menu ? 'side open' : 'side'}>
        <img className="brand-logo" src="/helper-logo.jpeg" alt="Helper - Study Assistant" />
        <button className="primary light" onClick={() => openChat(null)}>＋ New chat</button>
        <nav>
          {TABS.map(([id, label]) => <button key={id} className={tab === id ? 'nav active' : 'nav'} onClick={() => go(id)}>{label}</button>)}
        </nav>
        <div className="recent">
          <h2>Recent chats</h2>
          {!user && <p className="muted">Log in to keep your chats and files.</p>}
          {chats.map((c) => (
            <div key={c.id} className="recent-row">
              <button className="nav" onClick={() => openChat(c.id)}>{c.title}</button>
              <button className="nav x" onClick={() => deleteChat(c)} aria-label={`Delete ${c.title}`}>×</button>
            </div>
          ))}
        </div>
        {user ? (
          <div className="account">
            <span>{user.email || user.phone}</span>
            <button className="nav" onClick={onLogout}>Log out</button>
          </div>
        ) : <button className="primary light" onClick={onLogin}>Log in / Register</button>}
      </aside>
      <main className="content">
        {alert && <div className="toast" role="alert">⏰ Study time: <b>{alert}</b><button className="ghost" onClick={() => setAlert(null)}>OK</button></div>}
        {/* Chat stays mounted so a guest does not lose it when changing pages. */}
        <div className="page" hidden={tab !== 'chat'}>
          <Chat key={open.n} chatId={open.id} user={user} attach={attach} setAttach={setAttach} onSaved={saved} />
        </div>
        {tab !== 'chat' && !user && (
          <div className="page pad center-text">
            <h2>Log in to use this</h2>
            <p>Courses, saved files and reminders need a free account.</p>
            <button className="primary" onClick={onLogin}>Log in / Register</button>
          </div>
        )}
        {user && tab === 'courses' && <Courses onOpenFiles={() => go('files')} />}
        {user && tab === 'files' && <Files onStudy={(f) => { setAttach([f]); go('chat'); }} />}
        {user && tab === 'reminders' && <Reminders />}
      </main>
    </div>
  );
}
