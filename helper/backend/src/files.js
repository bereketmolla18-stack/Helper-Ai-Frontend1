import JSZip from 'jszip';
import { HttpError } from './db.js';

const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

// Check the real file content, not only the name.
export function detectType(buffer, name = '') {
  const hex = buffer.subarray(0, 12).toString('hex');
  if (buffer.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (hex.startsWith('89504e47')) return 'image/png';
  if (hex.startsWith('ffd8ff')) return 'image/jpeg';
  if (hex.startsWith('52494646') && buffer.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (hex.startsWith('504b0304') && /\.pptx$/i.test(name)) return PPTX;
  if (/\.ppt$/i.test(name)) throw new HttpError(400, 'Old .ppt files are not supported. Save it as .pptx or PDF and upload again.');
  throw new HttpError(400, 'Only PDF, PPTX, PNG, JPG and WEBP files are supported.');
}

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export async function pptxToText(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const num = (n) => Number(n.match(/(\d+)\.xml$/)[1]);
  const slides = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => num(a) - num(b))
    .slice(0, 300);
  let out = '';
  for (const [i, name] of slides.entries()) {
    const entry = zip.file(name);
    if ((entry._data?.uncompressedSize || 0) > 5_000_000) continue; // skip abnormal slides
    const xml = await entry.async('string');
    const paragraphs = xml.split('</a:p>')
      .map((p) => [...p.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>/g)].map((m) => decode(m[1])).join(''))
      .filter(Boolean);
    out += `\n--- Slide ${i + 1} ---\n${paragraphs.join('\n')}`;
    if (out.length > 300_000) break;
  }
  if (!out.replace(/--- Slide \d+ ---/g, '').trim()) throw new HttpError(400, 'No text found in this PowerPoint. Save it as PDF and upload that.');
  return out;
}

// Turn a file into the form the AI understands.
export async function toPart({ buffer, mimeType, name }) {
  if (mimeType === PPTX) return { text: `Content of "${name}":\n${await pptxToText(buffer)}` };
  return { inlineData: { mimeType, data: buffer.toString('base64') } };
}
