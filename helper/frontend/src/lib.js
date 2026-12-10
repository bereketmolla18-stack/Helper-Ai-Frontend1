// localStorage can fail in private browsing, so wrap it.
export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
  remove(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

export async function api(path, { method = 'GET', body, responseType } = {}) {
  const headers = {};
  const token = store.get('helper_token');
  const apiBase = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  let res;
  try { res = await fetch(`${apiBase}/api${path}`, { method, headers, body }); }
  catch { throw new Error('Cannot reach the server. Check your internet.'); }
  if (res.status === 204) return null;
  if (res.status === 401) store.remove('helper_token');
  if (responseType === 'blob' && res.ok) return res.blob();
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) throw new Error(data?.error || 'Something went wrong. Please try again.');
  return data;
}

export const ACCEPT = '.pdf,.pptx,.ppt';
export const MAX_MB = 10;

// ---------- Voice (built into the browser, free) ----------
const SPEECH_CODES = { English: 'en-US', Amharic: 'am-ET', 'Afaan Oromo': 'om-ET', Tigrinya: 'ti-ET', Arabic: 'ar-SA', French: 'fr-FR' };
export const LANGUAGES = Object.keys(SPEECH_CODES);

export const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export function listen(language, onText, onEnd) {
  const r = new Recognition();
  r.lang = SPEECH_CODES[language];
  r.continuous = true;
  r.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) onText(e.results[i][0].transcript.trim());
  };
  r.onend = onEnd;
  r.start();
  return r;
}

export function speak(text, language, onEnd) {
  const synth = window.speechSynthesis;
  if (!synth) return false;
  synth.cancel();
  const clean = text.replace(/```[\s\S]*?```/g, ' code block ').replace(/[#*_`>|]/g, '');
  // Short pieces: some browsers stop in the middle of long text.
  const pieces = clean.match(/[^.!?።\n]{1,200}[.!?።\n]*|\S+/g) || [];
  pieces.forEach((piece, i) => {
    const u = new SpeechSynthesisUtterance(piece);
    u.lang = SPEECH_CODES[language];
    if (i === pieces.length - 1) u.onend = onEnd;
    synth.speak(u);
  });
  return pieces.length > 0;
}

// ---------- Reminders ----------
export function nextTime(reminder) {
  const step = reminder.repeat === 'daily' ? 1 : 7;
  const d = new Date(reminder.remind_at);
  do d.setDate(d.getDate() + step); while (d <= new Date());
  return d.toISOString();
}

// A calendar file, so the phone can remind even when Helper is closed.
export function downloadCalendar(r) {
  const stamp = (d) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const title = r.title.replace(/[\;,]/g, '\\$&').replace(/\r?\n/g, ' ');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Helper//Study//EN', 'BEGIN:VEVENT',
    `UID:${r.id}@helper`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(r.remind_at)}`, 'DURATION:PT1H',
    r.repeat !== 'none' && `RRULE:FREQ=${r.repeat.toUpperCase()}`, `SUMMARY:${title}`,
    'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', `DESCRIPTION:${title}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.filter(Boolean).join('\r\n')], { type: 'text/calendar' }));
  a.download = 'study-reminder.ics';
  a.click();
  URL.revokeObjectURL(a.href);
}
