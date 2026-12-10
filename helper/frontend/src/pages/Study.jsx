// Courses, study files and reminders (logged-in students).
import { useEffect, useState } from 'react';
import { api, downloadCalendar, ACCEPT } from '../lib.js';

function useList(path) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const load = () => api(path).then(setItems).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [path]);
  // Run a change, then reload the list.
  const run = async (fn) => {
    setError('');
    try { await fn(); await load(); return true; } catch (e) { setError(e.message); return false; }
  };
  return { items, error, run };
}

export function Courses({ onOpenFiles }) {
  const courses = useList('/courses');
  const files = useList('/files');
  const [name, setName] = useState('');
  async function add(e) {
    e.preventDefault();
    if (await courses.run(() => api('/courses', { method: 'POST', body: { name } }))) setName('');
  }
  return (
    <section className="page pad">
      <h2>My courses</h2>
      <form className="row" onSubmit={add}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Course name, e.g. Biology" required />
        <button className="primary">Add course</button>
      </form>
      {courses.error && <p className="note">{courses.error}</p>}
      {courses.items?.length === 0 && <p className="muted">No courses yet. Add your first one above.</p>}
      <ul className="list">
        {courses.items?.map((c) => (
          <li key={c.id}>
            <div><b>{c.name}</b><br /><span className="muted">{files.items?.filter((f) => f.course_id === c.id).map((f) => f.name).join(', ') || 'No files yet'}</span></div>
            <div className="row">
              <button className="secondary" onClick={onOpenFiles}>Files</button>
              <button className="secondary" onClick={() => window.confirm(`Delete ${c.name}? Its files are kept.`) && courses.run(() => api(`/courses/${c.id}`, { method: 'DELETE' }))}>Delete</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Files({ onStudy }) {
  const files = useList('/files');
  const courses = useList('/courses');
  const [courseId, setCourseId] = useState('');
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);

  async function add(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const form = new FormData();
    form.append('courseId', courseId);
    form.append('file', file);
    setBusy(true);
    await files.run(() => api('/files', { method: 'POST', body: form }));
    setBusy(false);
  }
  const download = (file) => files.run(async () => {
    const blob = await api(`/files/${file.id}/download`, { responseType: 'blob' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  const options = courses.items?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>);
  const shown = files.items?.filter((f) => !filter || f.course_id === filter);

  return (
    <section className="page pad">
      <h2>My study files</h2>
      <div className="row">
        <select value={courseId} onChange={(e) => setCourseId(e.target.value)} aria-label="Course for upload"><option value="">No course</option>{options}</select>
        <label className="primary">{busy ? 'Uploading…' : 'Upload file'}<input type="file" accept={`${ACCEPT},image/png,image/jpeg,image/webp`} onChange={add} disabled={busy} hidden /></label>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Show course"><option value="">Show all</option>{options}</select>
      </div>
      {files.error && <p className="note">{files.error}</p>}
      {shown?.length === 0 && <p className="muted">No files here yet.</p>}
      <ul className="list">
        {shown?.map((f) => (
          <li key={f.id}>
            <div><b>{f.name}</b><br /><span className="muted">{(f.size / 1024 / 1024).toFixed(2)} MB</span></div>
            <div className="row">
              <select value={f.course_id || ''} aria-label="Move to course" onChange={(e) => files.run(() => api(`/files/${f.id}`, { method: 'PATCH', body: { courseId: e.target.value } }))}>
                <option value="">No course</option>{options}
              </select>
              <button className="primary" onClick={() => onStudy(f)}>Study</button>
              <button className="secondary" onClick={() => download(f)}>Download</button>
              <button className="secondary" onClick={() => window.confirm(`Delete ${f.name}?`) && files.run(() => api(`/files/${f.id}`, { method: 'DELETE' }))}>Delete</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Reminders() {
  const list = useList('/reminders');
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('');
  const [repeat, setRepeat] = useState('none');

  async function add(e) {
    e.preventDefault();
    try { await window.Notification?.requestPermission(); } catch { /* not supported */ }
    const body = { title, repeat, remind_at: new Date(time).toISOString() };
    if (await list.run(() => api('/reminders', { method: 'POST', body }))) { setTitle(''); setTime(''); }
  }

  return (
    <section className="page pad">
      <h2>Study reminders</h2>
      <form className="row" onSubmit={add}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What to study" required />
        <input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} aria-label="When" required />
        <select value={repeat} onChange={(e) => setRepeat(e.target.value)} aria-label="Repeat">
          <option value="none">Once</option><option value="daily">Every day</option><option value="weekly">Every week</option>
        </select>
        <button className="primary">Add reminder</button>
      </form>
      <p className="muted">Helper alerts you while it is open. Press “Calendar” to also get the reminder from your phone when Helper is closed.</p>
      {list.error && <p className="note">{list.error}</p>}
      <ul className="list">
        {list.items?.map((r) => (
          <li key={r.id}>
            <div><b>{r.done ? '✓ ' : ''}{r.title}</b><br /><span className="muted">{new Date(r.remind_at).toLocaleString()}{r.repeat !== 'none' && ` · ${r.repeat}`}</span></div>
            <div className="row">
              <button className="secondary" onClick={() => downloadCalendar(r)}>Calendar</button>
              <button className="secondary" onClick={() => list.run(() => api(`/reminders/${r.id}`, { method: 'DELETE' }))}>Delete</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
