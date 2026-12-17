// Shared rules for the media contacts list (the Contacts tab, for the media team): the workbook's
// columns, reading and writing a spreadsheet, the checks that mirror the database's
// (supabase/migrations/20261217000100_media_contacts.sql), and searching the list. The page and
// the demo both use these; in live mode the database has the final say.
//
// The list itself is never in this repository, which is public. It comes in through Import, from
// the chapter's workbook.
import { parseCsv } from '../directory/rules.js';

export { parseCsv };

// The playbook's priority tiers.
export const TIERS = [
  { key: 'A', label: 'Priority A' },
  { key: 'B', label: 'Priority B' },
  { key: 'C', label: 'Priority C' }
];

// How far a row was confirmed the last time someone checked it.
export const CONTACT_STATUSES = [
  { key: 'verified', label: 'Verified', desc: "Confirmed on the outlet's own site." },
  { key: 'partly', label: 'Partly verified', desc: 'Some details confirmed, or only a directory or an older page to go on.' },
  { key: 'unconfirmed', label: 'Not confirmed', desc: 'Checked, and no current contact page was found.' },
  { key: 'unchecked', label: 'Not checked', desc: 'No one has checked this row yet.' }
];
export const CONTACT_STATUS = Object.fromEntries(CONTACT_STATUSES.map((s) => [s.key, s]));

// Each field: its name on the page (key), in the database (db), and at the top of its column in the
// workbook (head), with other headings Import reads for it (also) and how long it may be (max).
export const FIELDS = [
  { key: 'outlet', db: 'outlet', head: 'Outlet', also: ['Outlet name', 'Name'], max: 120, what: "outlet's name" },
  { key: 'kind', db: 'kind', head: 'Ownership/Type', also: ['Type', 'Ownership'], max: 120, what: 'type' },
  { key: 'reach', db: 'reach', head: 'Borough/Reach', also: ['Borough', 'Reach'], max: 120, what: 'borough or reach' },
  { key: 'emails', db: 'emails', head: 'Email(s)', also: ['Email', 'Email address'], max: 300, what: 'email addresses' },
  { key: 'phone', db: 'phone', head: 'Phone', also: ['Phone number'], max: 60, what: 'phone number' },
  { key: 'website', db: 'website', head: 'Website', also: ['Site', 'URL'], link: true, what: 'website' },
  { key: 'pitchNotes', db: 'pitch_notes', head: 'Pitch Notes', also: ['Pitch'], max: 1000, what: 'pitch notes' },
  { key: 'tier', db: 'tier', head: 'Priority Tier', also: ['Tier', 'Priority'] },
  { key: 'blackOwned', db: 'black_owned', head: 'Black-Owned/Centric', also: ['Black-owned', 'Black-centric'] },
  { key: 'beats', db: 'beats', head: 'Beats', also: ['Beat'], max: 300, what: 'beats' },
  { key: 'x', db: 'x_url', head: 'X/Twitter', also: ['X', 'Twitter'], link: true, what: 'X link' },
  { key: 'instagram', db: 'instagram_url', head: 'Instagram', also: [], link: true, what: 'Instagram link' },
  { key: 'facebook', db: 'facebook_url', head: 'Facebook', also: [], link: true, what: 'Facebook link' },
  { key: 'status', db: 'status', head: 'Status', also: ['Verification status', 'Verification', 'Verified'] },
  { key: 'checkedOn', db: 'checked_on', head: 'Date Checked', also: ['Checked', 'Last checked', 'Checked on', 'Date verified'] },
  { key: 'checkNotes', db: 'check_notes', head: 'Notes', also: ['What changed', 'Changes', 'Check notes', 'Verification notes'], max: 2000, what: 'notes from the check' },
  { key: 'source', db: 'source', head: 'Source', also: ['Source page', 'Source URL', 'Sources'], max: 500, what: 'source' }
];
const FIELD = Object.fromEntries(FIELDS.map((f) => [f.key, f]));

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayISO = () => iso(new Date());
const tidy = (v) => String(v ?? '').replace(/[\u200B\u2060\uFEFF]/g, '').replace(/[\u00A0\u202F]/g, ' ').trim().replace(/\s+/g, ' ');
// A heading or a cell, down to its letters and digits: "Black-Owned/Centric" reads as blackownedcentric.
const bare = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const HEADS = Object.fromEntries(FIELDS.flatMap((f) => [f.head, ...f.also].map((h) => [bare(h), f.key])));
// A dash that stands for "none" in a spreadsheet: a hyphen, an en dash, or an em dash.
const isBlank = (v) => v === '' || /^[-\u2013\u2014]$/.test(v) || /^n\/a$/i.test(v);

// A blank contact, the shape the page and both back ends pass around.
export const blankContact = () => ({
  id: '', outlet: '', kind: '', reach: '', emails: '', phone: '', website: '', pitchNotes: '', tier: '', blackOwned: false,
  beats: '', x: '', instagram: '', facebook: '', status: 'unchecked', checkedOn: '', checkNotes: '', source: '', updatedAt: ''
});

// ------------------------------------------------------------ reading cells

// A link as the database keeps it: a bare address such as example.org gets https:// in front.
// Returns '' for an empty cell and null for something that is not a link.
export function readLink(v) {
  let s = tidy(v);
  if (isBlank(s)) return '';
  if (!/^https?:\/\//i.test(s) && /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/\S*)?$/i.test(s)) s = `https://${s}`;
  if (!/^https?:\/\/\S+$/i.test(s) || s.length > 300) return null;
  try { const u = new URL(s); return u.protocol === 'https:' || u.protocol === 'http:' ? s : null; } catch { return null; }
}

// 'A', 'B', 'C', or '' from "A", "Tier B", or "Priority C". null for anything else.
export function readTier(v) {
  const s = tidy(v).toUpperCase();
  if (isBlank(s)) return '';
  const m = /^(?:PRIORITY|TIER)?\s*([ABC])$/.exec(s);
  return m ? m[1] : null;
}

export const readBool = (v) => /^(true|t|yes|y|1|x)$/i.test(tidy(v));

// A status key from the words a workbook uses. An empty cell is "not checked"; null means the
// words were not understood.
export function readStatus(v) {
  const s = bare(v);
  if (!s) return 'unchecked';
  if (/^(notconfirmed|unconfirmed|couldnotconfirm|notfound)/.test(s)) return 'unconfirmed';
  if (/^(partly|partial)/.test(s)) return 'partly';
  if (/^(notchecked|notrechecked|unchecked|notverified|pending)/.test(s)) return 'unchecked';
  if (/^(verified|confirmed)/.test(s)) return 'verified';
  return null;
}

// A date as 2026-11-19, read from that, from 11/19/2026, from "Nov 19, 2026", or from the number a
// spreadsheet stores a date as. Returns '' for an empty cell and null for something unreadable.
export function readDate(v) {
  const s = tidy(v);
  if (isBlank(s)) return '';
  const real = (y, m, d) => { const x = new Date(y, m - 1, d); return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d ? iso(x) : null; };
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return real(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s);
  if (m) return real(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1], +m[2]);
  if (/^\d{5}$/.test(s)) { const d = new Date(1899, 11, 30); d.setDate(d.getDate() + +s); return iso(d); }
  if (/^[A-Za-z]{3,9}\.? \d{1,2},? \d{4}$/.test(s)) { const d = new Date(s.replace('.', '')); return Number.isNaN(d.getTime()) ? null : iso(d); }
  return null;
}

// ------------------------------------------------------------ checks

// What is wrong with a contact, in the words the database uses, or '' when it can be saved.
// Returns [message, field key].
export function checkContact(c, today = todayISO()) {
  const outlet = tidy(c.outlet);
  if (outlet.length < 2) return ['Give the outlet a name.', 'outlet'];
  if (outlet.length > 120) return ["Keep the outlet's name to 120 characters.", 'outlet'];
  for (const f of FIELDS) {
    if (f.key === 'outlet' || c[f.key] === undefined) continue;
    if (f.max && tidy(c[f.key]).length > f.max) return [`Keep the ${f.what} to ${f.max.toLocaleString('en-US')} characters.`, f.key];
    if (f.link && readLink(c[f.key]) === null) return [`The ${f.what} must be a link, like https://example.org.`, f.key];
  }
  if (c.tier !== undefined && readTier(c.tier) === null) return ['The tier is A, B, or C.', 'tier'];
  if (c.status !== undefined && !CONTACT_STATUS[c.status || 'unchecked']) return ['Choose a status from the list.', 'status'];
  if (c.checkedOn) {
    const d = readDate(c.checkedOn);
    if (!d || d !== c.checkedOn) return ['Write the date checked as 2026-11-19.', 'checkedOn'];
    const next = new Date(`${today}T12:00:00`); next.setDate(next.getDate() + 1);
    if (d > iso(next)) return ['The date checked is in the future.', 'checkedOn'];
  }
  return ['', ''];
}

// A contact as the database functions take it: only the fields it carries, under their database
// names, so a spreadsheet without a column leaves that field as it was.
export function contactPayload(c) {
  const out = {};
  for (const f of FIELDS) {
    if (c[f.key] === undefined) continue;
    out[f.db] = f.key === 'blackOwned' ? !!c.blackOwned : (c[f.key] ?? '');
  }
  return out;
}

// A row from the database, as the page keeps it.
export function rowToContact(r) {
  const c = blankContact();
  c.id = r.id;
  for (const f of FIELDS) c[f.key] = f.key === 'blackOwned' ? !!r[f.db] : (r[f.db] ?? '');
  c.status = CONTACT_STATUS[c.status] ? c.status : 'unchecked';
  c.checkedOn = String(c.checkedOn || '').slice(0, 10);
  c.updatedAt = r.updated_at || '';
  return c;
}

// ------------------------------------------------------------ spreadsheet import and download

// The text of a spreadsheet file, from its bytes. A CSV from Google Sheets, Numbers, or Excel's
// "CSV UTF-8" is UTF-8. Excel's plain "CSV" is in the Windows character set, where a dash or an
// accent read as UTF-8 comes out as a question mark in a box, so a file that is not valid UTF-8 is
// read as Windows text. Returns {text, windows}: windows says the file was read that way, so the
// page can say so, because a file in some third character set would come out wrong.
export function sheetText(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), windows: false }; } catch { return { text: new TextDecoder('windows-1252').decode(b), windows: true }; }
}

// A cell that starts with =, +, -, or @ gets a single quote in front in a download, the calendar's
// own rule for its exports (app.js), so a spreadsheet shows what was typed and does not run it as
// a formula. Reading a sheet takes that quote off again.
const guard = (s) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
const unguard = (s) => s.replace(/^'(?=[=+\-@])/, '');

// Turns spreadsheet rows (the first row is the headings) into contacts ready to import.
// Returns {rows, notes: [[outlet, note]], unknown: [headings not used], error}.
// A row carries only the columns the sheet has. A cell that cannot be read is left out of its row,
// with a note, so the import never guesses.
export function readContactSheet(table) {
  const out = { rows: [], notes: [], unknown: [], error: '' };
  if (!table || table.length < 2) { out.error = 'That file has no rows to import.'; return out; }
  const heads = table[0].map((h) => HEADS[bare(h)] || '');
  if (!heads.includes('outlet')) { out.error = "That file has no Outlet column. Save the workbook's Contacts sheet as a CSV and import that."; return out; }
  if (heads.filter((h) => h === 'outlet').length > 1) { out.error = 'That file has more than one Outlet column.'; return out; }
  // Two columns for one field, such as Notes and Verification Notes: the first is read, and the
  // second is named with the columns not used.
  heads.forEach((key, i) => { if (key && heads.indexOf(key) < i) heads[i] = ''; });
  out.unknown = table[0].map(tidy).filter((h, i) => h && !heads[i]);
  const seen = new Set();
  for (const cells of table.slice(1)) {
    const row = {};
    heads.forEach((key, i) => { if (key) row[key] = unguard(tidy(cells[i])); });
    const name = row.outlet;
    if (!name) continue;
    const note = (text) => out.notes.push([name, text]);
    if (seen.has(name.toLowerCase())) { note('listed twice in the file; the first row is used'); continue; }
    seen.add(name.toLowerCase());
    for (const f of FIELDS) {
      const v = row[f.key];
      if (v === undefined) continue;
      if (f.link) {
        const link = readLink(v);
        if (link === null) { note(`${f.what} "${v}" is not a link, so it is left out`); delete row[f.key]; } else row[f.key] = link;
      } else if (f.key === 'tier') {
        const tier = readTier(v);
        if (tier === null) { note(`tier "${v}" is not A, B, or C, so it is left out`); delete row.tier; } else row.tier = tier;
      } else if (f.key === 'blackOwned') row.blackOwned = readBool(v);
      else if (f.key === 'status') {
        const status = readStatus(v);
        if (status === null) { note(`status "${v}" was not understood, so it is left out`); delete row.status; } else row.status = status;
      } else if (f.key === 'checkedOn') {
        const date = readDate(v);
        if (date === null) { note(`date checked "${v}" could not be read, so it is left out`); delete row.checkedOn; } else row.checkedOn = date;
      } else if (isBlank(v)) row[f.key] = '';
      else if (f.max && v.length > f.max) { note(`${f.what} is longer than ${f.max.toLocaleString('en-US')} characters, so it is cut short`); row[f.key] = v.slice(0, f.max).trim(); }
    }
    out.rows.push(row);
  }
  if (!out.rows.length) out.error = 'That file has no outlets to import.';
  return out;
}

// The fields an imported row would change on the contact the list already has, by the workbook's
// headings. The outlet's name is never one of them: the names matched, and the list keeps its own
// spelling. A field the row does not carry is left alone, so it is not a change either.
export function contactChanges(cur, row) {
  const differs = (f) => (f.key === 'blackOwned' ? !!cur.blackOwned !== !!row.blackOwned : tidy(cur[f.key]) !== tidy(row[f.key]));
  return FIELDS.filter((f) => f.key !== 'outlet' && row[f.key] !== undefined && differs(f)).map((f) => f.head);
}

// The list as a CSV with the workbook's headings, so it opens in a spreadsheet and imports again.
export function contactsCsv(rows) {
  const cell = (v) => { const s = guard(v == null ? '' : String(v)); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const value = (c, f) => {
    if (f.key === 'blackOwned') return c.blackOwned ? 'TRUE' : 'FALSE';
    if (f.key === 'status') return (CONTACT_STATUS[c.status] || CONTACT_STATUS.unchecked).label;
    return c[f.key];
  };
  return [FIELDS.map((f) => cell(f.head)).join(','), ...rows.map((c) => FIELDS.map((f) => cell(value(c, f))).join(','))].join('\r\n');
}

// ------------------------------------------------------------ showing and searching

// The addresses in an Email(s) cell, which may hold several and a few words besides.
export const emailsIn = (text) => String(text || '').match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];

// A phone number as a tel: link, or '' when the cell has no number to dial.
export function telHref(phone) {
  const digits = String(phone || '').replace(/(ext\.?|x)\s*\d+\s*$/i, '').replace(/\D/g, '');
  if (digits.length === 10) return `tel:+1${digits}`;
  if (digits.length === 11 && digits[0] === '1') return `tel:+${digits}`;
  return '';
}

// The separate beats in a Beats cell: "Metro, Community" is two.
export const beatsIn = (text) => String(text || '').split(/[,;]/).map(tidy).filter(Boolean);

// Where an outlet reaches, for the filter. An outlet counts under each place its cell names.
export const PLACES = ['Brooklyn', 'Queens', 'Bronx', 'Manhattan', 'Staten Island', 'Citywide', 'National'];
export const placesIn = (reach) => PLACES.filter((p) => String(reach || '').toLowerCase().includes(p.toLowerCase()));

// True when a contact passes the filters: {q, tier, place, beat, status, black}.
export function contactMatches(c, f = {}) {
  if (f.tier && c.tier !== f.tier) return false;
  if (f.status && c.status !== f.status) return false;
  if (f.black && !c.blackOwned) return false;
  if (f.place && !placesIn(c.reach).includes(f.place)) return false;
  if (f.beat && !beatsIn(c.beats).some((b) => b.toLowerCase() === f.beat.toLowerCase())) return false;
  const words = tidy(f.q).toLowerCase().split(' ').filter(Boolean);
  if (!words.length) return true;
  const hay = [c.outlet, c.kind, c.reach, c.beats, c.pitchNotes, c.emails, c.phone, c.checkNotes].join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

// Tier A first, then B, C, and the rest, each by name.
export function sortContacts(rows) {
  const rank = (c) => ({ A: 0, B: 1, C: 2 }[c.tier] ?? 3);
  return [...rows].sort((a, b) => rank(a) - rank(b) || a.outlet.localeCompare(b.outlet, 'en', { sensitivity: 'base' }));
}

// What a field is called in a message: the form uses these to point at the right box.
export const fieldOf = (key) => FIELD[key] || null;
