// GIL content calendar: the page behind calendar.html.
// Renders the month board, agenda, requests, results, the media team's playbook and contacts, and
// guide, plus the drawers for posts, events, requests, platform posts, contacts, sign-in, and
// managing access. The calendar holds two kinds of entry:
// posts (what goes out on @gil1906) and events (what the chapter is doing, added by committee chairs
// and the media team, with a way to ask the media committee to shoot them). Posts and event coverage
// can be assigned to people on the media committee. With Supabase settings in config.js it runs live
// (api-live.js); without them it runs the demo (api-demo.js), which keeps everything in this browser.
import {
  LEAD_DAYS, CONTACT, CATS, PROGRAMS, FORMATS, PLATFORMS, STATUSES, REQ_STATUS, COMMITTEES, MILESTONES, FILES, COVERAGE,
  CAT, PROG, FMT, PLAT, STAT, COV, CAT_ORDER, PLAYBOOK, oneLine, eventDateOk
} from './data.js';
import { LiveApi } from './api-live.js';
import { DemoApi } from './api-demo.js';
import { chartHTML, barsHTML, drawCharts, initCharts, resetCharts, fmtNum, fmtCompact } from './charts.js';
import { syncHealth } from './sync-health.js';
import {
  TIERS, CONTACT_STATUSES, CONTACT_STATUS, PLACES, placesIn, beatsIn, blankContact, checkContact, contactMatches, sortContacts,
  readContactSheet, parseCsv, sheetText, contactChanges, contactsCsv, telHref
} from './contacts.js';

const config = window.GIL_CALENDAR_CONFIG || {};
const api = config.supabaseUrl && config.supabaseKey ? new LiveApi(config) : new DemoApi();
const DEMO = api.mode === 'demo';

const ICON = {
  prev: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  down: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19.5h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  clip: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M20.5 11.5l-8.2 8.2a5 5 0 01-7.1-7.1l8.6-8.6a3.4 3.4 0 014.8 4.8l-8.6 8.6a1.7 1.7 0 01-2.4-2.4l7.9-7.9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // A camera: on an event that asked the media committee to shoot it.
  cam: '<svg class="cam" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M4 8h3.2l1.6-2.5h6.4L16.8 8H20a1 1 0 011 1v9.5a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="13.5" r="3.3" fill="none" stroke="currentColor" stroke-width="2"/></svg>'
};

// ---------------------------------------------------------------- helpers
const $ = (s, root = document) => root.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
const todayISO = () => iso(new Date());
const daysBetween = (a, b) => { const x = parse(a), y = parse(b); return x && y ? Math.round((y - x) / 86400000) : NaN; };
const fmt = (s, o) => { const d = parse(s); return d ? d.toLocaleDateString('en-US', o) : ''; };
const longDate = (s) => fmt(s, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const shortDate = (s) => fmt(s, { weekday: 'short', month: 'short', day: 'numeric' });
const localDateOf = (ts) => { const d = new Date(ts); return ts && !isNaN(d) ? iso(d) : ''; };
const safeUrl = (u) => { try { const x = new URL(String(u || '').trim()); return (x.protocol === 'https:' || x.protocol === 'http:') ? x.href : ''; } catch { return ''; } };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// Times of day are kept as 'HH:MM' and shown as 7:00 PM, or 7 PM where space is tight.
const fmtTime = (t) => { const m = /^(\d{2}):(\d{2})/.exec(String(t || '')); if (!m) return ''; const h = +m[1]; return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`; };
const shortTime = (t) => fmtTime(t).replace(':00', '');
// "2 posts and 1 event", for labels and messages that used to count posts alone.
const countText = (posts, events) => [posts || !events ? plural(posts, 'post') : '', events ? plural(events, 'event') : ''].filter(Boolean).join(' and ');
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
const fileKind = (f) => (/^image\//.test(f.type) ? 'image' : /^video\//.test(f.type) ? 'video' : /pdf/.test(f.type) ? 'pdf' : 'file');
const KIND_LABEL = { image: 'Photo', video: 'Video', pdf: 'PDF', file: 'File' };
// Some phones and computers leave a file's type blank; fill it in from the name so the bucket accepts it.
const TYPE_BY_EXT = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic',
  heif: 'image/heif', mov: 'video/quicktime', mp4: 'video/mp4', m4v: 'video/x-m4v', pdf: 'application/pdf'
};
const typeOf = (file) => file.type || TYPE_BY_EXT[(String(file.name).split('.').pop() || '').toLowerCase()] || '';
const allowedType = (t) => /^(image|video)\//.test(t) || t === 'application/pdf';
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const store = {
  get(k, d) { try { const v = localStorage.getItem('gilcal:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('gilcal:' + k, JSON.stringify(v)); } catch { /* private window */ } },
  del(k) { try { localStorage.removeItem('gilcal:' + k); } catch { /* private window */ } }
};

// ---------------------------------------------------------------- state
const now = new Date();
const narrow = () => window.matchMedia('(max-width: 760px)').matches;
const VIEWS = ['calendar', 'agenda', 'requests', 'results', 'playbook', 'contacts', 'guide'];
// The address names the view, as in calendar.html#agenda. "#signin" is not a view: the site's
// Sign in menu sends it from every page to ask for the sign-in drawer (see signinFromHash).
const hashView = (location.hash || '').replace('#', '');
// Connecting Instagram or Threads comes back as calendar.html?connected=instagram#results, or with
// ?connect_error=... when it didn't work.
const backFromConnect = (() => {
  const q = new URLSearchParams(location.search);
  return q.has('connected') || q.has('connect_error') ? { platform: q.get('connected') || '', error: q.get('connect_error') || '' } : null;
})();

// Results: the platforms the calendar connects to, each in the color it keeps in every chart.
const SOCIAL = [
  { key: 'instagram', label: 'Instagram', color: 'var(--viz-ig)', talk: 'Comments' },
  { key: 'threads', label: 'Threads', color: 'var(--viz-th)', talk: 'Replies' }
];
const SOC = Object.fromEntries(SOCIAL.map((s) => [s.key, s]));
const RESULT_PERIODS = ['30', '90', 'cal', 'all'];
const freshResults = () => {
  const period = store.get('r-period', '90'), platform = store.get('r-platform', 'all');
  return {
    loaded: false, error: '', accounts: [], posts: [], followers: [],
    period: RESULT_PERIODS.includes(period) ? period : '90',
    platform: ['all', 'instagram', 'threads'].includes(platform) ? platform : 'all',
    measure: store.get('r-measure', 'views') === 'interactions' ? 'interactions' : 'views',
    topAll: false, unmatchedAll: false, tables: new Set(), confirm: '', notice: null
  };
};
// The media playbook: the file the tab shows, the link that opens it (good for an hour), and what
// an upload is doing.
const freshPlaybook = () => ({ loaded: false, loading: false, error: '', file: null, url: '', urlAt: 0, busy: false, problem: '' });
// The media contacts: the rows, the filters above them, and a spreadsheet waiting to be imported.
const freshContacts = () => ({ loaded: false, loading: false, error: '', rows: [], f: { q: '', tier: '', place: '', beat: '', status: '', black: false }, importing: null });
const storedView = store.get('view', '');
const savedCats = store.get('cats', null);
const storedCats = [].concat(savedCats || []).filter((k) => CAT[k]);
// The Events toggle is saved on its own, so category choices saved before the calendar had events
// don't hide them. Every category off with events on means events only.
const storedEvents = store.get('events', true) !== false;
const eventsOnly = Array.isArray(savedCats) && !savedCats.length && storedEvents;
const S = {
  role: 'loading', // loading | visitor | member | chair | staff
  me: null, account: null, bootError: '',
  settings: { ready: true },
  posts: [], postsById: new Map(), requests: [], reqById: new Map(),
  // Events are their own collection, never mixed into posts. assignBy maps 'post:<id>' and
  // 'event:<id>' to the people assigned. team is everyone the media team can assign to, loaded once.
  // eventsOff is true while the database has no events tables yet: the page then shows posts only.
  events: [], eventsById: new Map(), assignments: [], assignBy: new Map(), team: null, eventsOff: false,
  loaded: { posts: false, requests: false, events: false }, loadError: '',
  view: VIEWS.includes(hashView) ? hashView : (VIEWS.includes(storedView) ? storedView : (narrow() ? 'agenda' : 'calendar')),
  ym: { y: now.getFullYear(), m: now.getMonth() },
  sel: todayISO(),
  // cover and mine are the two work lists: events that still need someone, and what is assigned to
  // the person signed in. While one is on it replaces the category, program, and status filters.
  f: { cats: new Set(eventsOnly ? [] : (storedCats.length ? storedCats : CATS.map((c) => c.key))), events: storedEvents, program: '', status: '', q: '', past: false, cover: false, mine: false },
  reqTab: 'new',
  drawer: null, lastTrigger: null,
  signin: { mode: store.get('last-name', '') ? 'rejoin' : 'join', note: '', done: '' },
  access: { members: null, staff: null, error: '', pending: null },
  results: freshResults(),
  playbook: freshPlaybook(),
  contacts: freshContacts(),
  refreshing: false
};
// Roles: visitors see nothing; brothers (member) view; committee chairs also request and add events;
// the media team runs it. The media committee is the media team plus the Brothers it marks in Manage
// access (me.media): they can be assigned posts and coverage, and get no media team powers.
const isStaff = () => S.role === 'staff';
const isChair = () => S.role === 'chair';
const isMember = () => S.role === 'member';
const signedIn = () => isStaff() || isChair() || isMember();
const canRequest = () => isStaff() || isChair();
const eventsOn = () => !S.eventsOff;
const canAddEvent = () => eventsOn() && (isStaff() || isChair());
const onMediaCommittee = () => isStaff() || (signedIn() && !!S.me && S.me.media === true);
// The playbook is the media team's alone: a Brother on the media committee doesn't get it.
const canPlaybook = () => isStaff() && typeof api.playbook === 'function';
// So are the media contacts, which hold other people's details.
const canContacts = () => isStaff() && typeof api.contacts === 'function';

// ---------------------------------------------------------------- data shaping
function normPost(d) {
  d = d || {};
  return {
    id: String(d.id || ''), date: parse(d.date) ? d.date : '', title: d.title || 'Untitled post',
    category: CAT[d.category] ? d.category : 'chapter', program: PROG[d.program] ? d.program : '',
    format: FMT[d.format] ? d.format : 'graphic',
    platforms: Array.isArray(d.platforms) ? d.platforms.filter((k) => PLAT[k]) : [],
    status: STAT[d.status] ? d.status : 'planned', committee: d.committee || '',
    concept: d.concept || '', notes: d.notes || '', eventDate: parse(d.eventDate) ? d.eventDate : '',
    link: d.link || '', assetLink: d.assetLink || '', caption: d.caption || '', source: d.source || '',
    requestId: d.requestId || '', createdAt: d.createdAt || '', updatedAt: d.updatedAt || ''
  };
}
function normReq(d) {
  d = d || {};
  return {
    id: String(d.id || ''), title: d.title || 'Untitled request', contactName: d.contactName || '', committee: d.committee || '',
    postDate: parse(d.postDate) ? d.postDate : '', eventDate: parse(d.eventDate) ? d.eventDate : '',
    about: d.about || '', format: FMT[d.format] ? d.format : 'graphic',
    platforms: Array.isArray(d.platforms) ? d.platforms.filter((k) => PLAT[k]) : [],
    program: PROG[d.program] ? d.program : '', assetLink: d.assetLink || '', caption: d.caption || '', link: d.link || '',
    youth: !!d.youth, releases: !!d.releases,
    status: REQ_STATUS[d.status] ? d.status : 'new', reviewNote: d.reviewNote || '', postId: d.postId || '',
    memberId: d.memberId || '', files: Array.isArray(d.files) ? d.files.filter((f) => f && f.path) : [],
    createdAt: d.createdAt || '', updatedAt: d.updatedAt || ''
  };
}
function normEvent(d) {
  d = d || {};
  const time = (v) => (/^\d{2}:\d{2}/.test(String(v || '')) ? String(v).slice(0, 5) : '');
  const startTime = time(d.startTime), coverage = !!d.coverage;
  return {
    id: String(d.id || ''), date: parse(d.date) ? d.date : '', startTime, endTime: startTime ? time(d.endTime) : '',
    title: d.title || 'Untitled event', location: d.location || '', committee: d.committee || '', details: d.details || '',
    link: d.link || '', coverage, coverageKinds: coverage && Array.isArray(d.coverageKinds) ? COVERAGE.filter((c) => d.coverageKinds.includes(c.key)).map((c) => c.key) : [],
    coverageNote: coverage ? d.coverageNote || '' : '', contactName: d.contactName || '', memberId: d.memberId || '',
    createdAt: d.createdAt || '', updatedAt: d.updatedAt || ''
  };
}
function normAssign(d) {
  d = d || {};
  return {
    id: String(d.id || ''), postId: d.postId ? String(d.postId) : '', eventId: d.eventId ? String(d.eventId) : '',
    memberId: d.memberId || '', staffId: d.staffId || '', name: d.name || 'Someone', note: d.note || '',
    assignedByName: d.assignedByName || '', createdAt: d.createdAt || ''
  };
}
const cmpPost = (a, b) => a.date.localeCompare(b.date) || (CAT_ORDER[a.category] - CAT_ORDER[b.category]) || a.title.localeCompare(b.title);
// Events in a day: the ones with no time first, then by start time.
const cmpEvent = (a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title);
const isMine = (r) => isChair() && !!S.me && !!r.memberId && r.memberId === S.me.member_id;
// A chair changes the events he added; the media team changes any.
const canEditEvent = (e) => eventsOn() && (isStaff() || isMine(e));

// Who has a post or an event, oldest assignment first.
const assignedTo = (kind, id) => S.assignBy.get(`${kind}:${id}`) || [];
// Mine: assigned to the Brother signed in, or to this media team login.
const isMyAssignment = (a) => (!!a.memberId && !!S.me && a.memberId === S.me.member_id) || (!!a.staffId && !!S.account && a.staffId === S.account.id);
const myAssignments = () => S.assignments.filter(isMyAssignment);
const assignedToMe = (kind, id) => assignedTo(kind, id).some(isMyAssignment);
// An event's coverage: 'covered' once someone has it, and 'needs' while it is still to come, asked,
// and no one does. An event that is over and went uncovered no longer asks for anything.
const coverState = (e) => (assignedTo('event', e.id).length ? 'covered' : e.coverage && e.date >= todayISO() ? 'needs' : '');
// The Needs coverage list: events still to come that asked and have no one yet.
const needsCover = (e) => coverState(e) === 'needs';
const kindsText = (keys) => { const l = keys.filter((k) => COV[k]).map((k) => COV[k].label); return l.length > 1 ? `${l[0]} and ${l.slice(1).join(' and ').toLowerCase()}` : l[0] || ''; };
const timeRange = (e) => (e.startTime ? `${fmtTime(e.startTime)}${e.endTime ? ` to ${fmtTime(e.endTime)}` : ''}` : '');

function setPosts(rows, loaded = true) {
  S.posts = rows.map(normPost).filter((p) => p.id && p.date).sort(cmpPost);
  S.postsById = new Map(S.posts.map((p) => [p.id, p]));
  S.loaded.posts = loaded;
}
function setRequests(rows, loaded = true) {
  S.requests = rows.map(normReq).filter((r) => r.id);
  S.reqById = new Map(S.requests.map((r) => [r.id, r]));
  S.loaded.requests = loaded;
}
function setEvents(rows, loaded = true) {
  S.events = rows.map(normEvent).filter((e) => e.id && e.date).sort(cmpEvent);
  S.eventsById = new Map(S.events.map((e) => [e.id, e]));
  S.loaded.events = loaded;
}
function setAssignments(rows) {
  S.assignments = rows.map(normAssign).filter((a) => a.id && (a.postId || a.eventId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.name.localeCompare(b.name));
  S.assignBy = new Map();
  for (const a of S.assignments) {
    const k = a.postId ? `post:${a.postId}` : `event:${a.eventId}`;
    S.assignBy.set(k, [...(S.assignBy.get(k) || []), a]);
  }
}
function upsertEvent(row) {
  const e = normEvent(row);
  setEvents([...S.events.filter((x) => x.id !== e.id), e]);
  return e;
}
function upsertPost(row) {
  const p = normPost(row);
  setPosts([...S.posts.filter((x) => x.id !== p.id), p]);
  return p;
}
function upsertRequest(row) {
  const r = normReq(row);
  setRequests([...S.requests.filter((x) => x.id !== r.id), r]);
  return r;
}

// A work list (Needs coverage, Assigned to me) replaces the category, program, and status filters,
// so nothing assigned to someone hides behind a filter he set earlier. The search still applies.
const working = () => S.f.cover || S.f.mine;
function visiblePosts() {
  if (S.f.cover) return [];
  const q = S.f.q.trim().toLowerCase();
  return S.posts.filter((p) =>
    (S.f.mine ? assignedToMe('post', p.id)
      : S.f.cats.has(p.category) && (!S.f.program || p.program === S.f.program) && (!S.f.status || p.status === S.f.status)) &&
    (!q || `${p.title} ${p.concept} ${p.notes} ${p.committee} ${p.caption}`.toLowerCase().includes(q)));
}
// The program and status selects describe posts, so events are hidden while either is set.
const eventsShown = () => eventsOn() && (working() || (S.f.events && !S.f.program && !S.f.status));
function visibleEvents() {
  if (!eventsShown()) return [];
  const q = S.f.q.trim().toLowerCase();
  return S.events.filter((e) =>
    (S.f.cover ? needsCover(e) : !S.f.mine || assignedToMe('event', e.id)) &&
    (!q || `${e.title} ${e.details} ${e.location} ${e.committee} ${e.coverageNote}`.toLowerCase().includes(q)));
}
// Posts and events together, by date, a day's events ahead of its posts. Each entry is
// {kind: 'post' | 'event', date, x}: an event must never reach a post renderer, or the other way.
function visibleItems() {
  return [...visibleEvents().map((x) => ({ kind: 'event', date: x.date, x })), ...visiblePosts().map((x) => ({ kind: 'post', date: x.date, x }))]
    .sort((a, b) => a.date.localeCompare(b.date));
}
// The three chips a day shows on the month grid. Events sort ahead of posts, so on a crowded day
// the last place goes to the other kind when there is one: neither hides behind "+2 more".
function dayChips(list) {
  const shown = list.slice(0, 3);
  if (list.length > 3 && shown.every((it) => it.kind === shown[0].kind)) {
    const other = list.find((it) => it.kind !== shown[0].kind);
    if (other) shown[2] = other;
  }
  return shown;
}
const countItems = (list) => countText(list.filter((it) => it.kind === 'post').length, list.filter((it) => it.kind === 'event').length);
const filtersActive = () => working() || S.f.cats.size !== CATS.length || (eventsOn() && !S.f.events) || S.f.program || S.f.status || S.f.q.trim();

// ---------------------------------------------------------------- small renderers
const catTag = (p) => `<span class="tag k-${p.category}"><i class="dot"></i>${esc(CAT[p.category].label)}</span>`;
const progTag = (key) => key && PROG[key] ? `<span class="prog">${esc(PROG[key].short)}</span>` : '';
const pill = (key) => `<span class="pill s-${esc(key)}">${esc((STAT[key] || {}).label || key)}</span>`;
const reqPill = (key) => `<span class="pill s-${esc(key)}">${esc((REQ_STATUS[key] || {}).label || key)}</span>`;
const platList = (keys) => keys.filter((k) => PLAT[k]).map((k) => PLAT[k].label).join(', ');
// Events carry a diamond where a post carries its category dot. Color already means category, and
// gold already means today and selected, so the shape is what says "event".
const EVENT_TAG = '<span class="tag"><i class="mark"></i>Event</span>';
const coverPill = (e) => ({ needs: '<span class="pill s-needs-info">Needs coverage</span>', covered: '<span class="pill s-ready">Covered</span>' }[coverState(e)] || '');
// Who has it, for a row's last line: "Assigned to you", or the names.
function assignedMeta(kind, id) {
  const list = assignedTo(kind, id);
  if (!list.length) return '';
  if (list.some(isMyAssignment)) return '<span class="yours">Assigned to you</span>';
  return `<span>Assigned to ${esc(list[0].name)}${list.length > 1 ? ` and ${list.length - 1} more` : ''}</span>`;
}

function leadNote(fromISO, postISO) {
  const n = daysBetween(fromISO, postISO);
  if (isNaN(n)) return '';
  if (n < 0) return '<span class="lead short">Date has passed</span>';
  return n < LEAD_DAYS ? `<span class="lead short">Short notice: ${plural(n, 'day')}</span>` : `<span class="lead">${plural(n, 'day')}' notice</span>`;
}

function countdownHTML() {
  const t = todayISO();
  for (const m of MILESTONES) {
    const n = daysBetween(t, m.date);
    if (n > 0) return `<span class="countdown"><b>${plural(n, 'day')}</b> to ${esc(m.label)}, ${esc(m.detail)}</span>`;
    if (n === 0) return `<span class="countdown"><b>Today</b> ${esc(m.label)}, ${esc(m.detail)}</span>`;
  }
  return '';
}

function rowHTML(p) {
  const d = parse(p.date), today = p.date === todayISO();
  return `<button class="row${today ? ' today' : ''}" data-act="post" data-id="${esc(p.id)}">
    <span class="when"><span class="wd">${esc(d.toLocaleDateString('en-US', { weekday: 'short' }))}</span><span class="dn">${d.getDate()}</span></span>
    <span class="what"><span class="ttl">${esc(p.title)}</span>${p.concept ? `<span class="cpt">${esc(p.concept)}</span>` : ''}
      <span class="meta">${catTag(p)}${progTag(p.program)}<span>${esc(FMT[p.format].label)}</span>${p.committee ? `<span>${esc(p.committee)}</span>` : ''}${assignedMeta('post', p.id)}</span></span>
    ${pill(p.status)}
  </button>`;
}

// An event in the agenda and the day panel: the same row, marked Event, with its time and place.
function eventRowHTML(e) {
  const d = parse(e.date), today = e.date === todayISO();
  return `<button class="row${today ? ' today' : ''}" data-act="event" data-id="${esc(e.id)}">
    <span class="when"><span class="wd">${esc(d.toLocaleDateString('en-US', { weekday: 'short' }))}</span><span class="dn">${d.getDate()}</span></span>
    <span class="what"><span class="ttl">${esc(e.title)}</span>${e.details ? `<span class="cpt">${esc(e.details)}</span>` : ''}
      <span class="meta">${EVENT_TAG}${e.startTime ? `<span>${esc(timeRange(e))}</span>` : ''}${e.location ? `<span>${esc(e.location)}</span>` : ''}${e.committee ? `<span>${esc(e.committee)}</span>` : ''}${assignedMeta('event', e.id)}</span></span>
    ${coverPill(e)}
  </button>`;
}
const itemRowHTML = (it) => (it.kind === 'event' ? eventRowHTML(it.x) : rowHTML(it.x));

// The month grid's chip for a post or an event, and the pip that stands for it on a phone.
function chipHTML(it) {
  if (it.kind === 'event') {
    const e = it.x, state = coverState(e);
    const title = `Event: ${e.title}${e.startTime ? `, ${timeRange(e)}` : ''}${state === 'needs' ? '. Needs coverage' : state === 'covered' ? '. Covered' : ''}`;
    return `<button class="chip ev${state === 'needs' ? ' needs' : ''}" data-act="event" data-id="${esc(e.id)}" title="${esc(title)}"><i class="mark"></i><span class="t"><span class="tm">${e.startTime ? esc(shortTime(e.startTime)) : 'Event'}</span> <span class="tt">${esc(e.title)}</span></span>${e.coverage ? ICON.cam : ''}</button>`;
  }
  const p = it.x;
  return `<button class="chip k-${p.category}${p.status === 'posted' ? ' done' : ''}${p.format === 'story' ? ' story' : ''}" data-act="post" data-id="${esc(p.id)}" title="${esc(p.title)}"><i class="dot"></i><span class="t">${esc(p.title)}</span></button>`;
}
const pipHTML = (it) => (it.kind === 'event' ? '<i class="ev"></i>' : `<i class="k-${it.x.category}"></i>`);

function emptyHTML(eyebrow, title, body, extra = '') {
  return `<div class="empty"><p class="eyebrow">${esc(eyebrow)}</p><h2>${esc(title)}</h2><p>${body}</p>${extra}</div>`;
}

// ---------------------------------------------------------------- shell
const el = {
  demo: $('#gc-demo'), actions: $('#gc-actions'), countdown: $('#gc-countdown'), tabs: $('#gc-tabs'), badge: $('#gc-req-badge'),
  q: $('#gc-q'), search: $('#gc-search'), filters: $('#gc-filters'), cats: $('#gc-cats'), fProgram: $('#gc-f-program'),
  fStatus: $('#gc-f-status'), work: $('#gc-work'), layout: $('#gc-layout'), view: $('#gc-view'), rail: $('#gc-rail'),
  drawer: $('#gc-drawer'), scrim: $('#gc-scrim'), toast: $('#gc-toast'), bar: $('#gc-bar')
};

function buildFilters() {
  el.fProgram.innerHTML = '<option value="">All programs</option>' + PROGRAMS.map((p) => `<option value="${p.key}">${esc(p.short)}</option>`).join('');
  el.fStatus.innerHTML = '<option value="">Any status</option>' + STATUSES.map((s) => `<option value="${s.key}">${esc(s.label)}</option>`).join('');
}

function renderDemoBar() {
  if (!DEMO) { el.demo.hidden = true; return; }
  el.demo.hidden = false;
  const roles = [['staff', 'Media team'], ['chair', 'Chair'], ['media', 'Media committee'], ['member', 'Brother'], ['visitor', 'Visitor']];
  el.demo.innerHTML = `<div class="wrap demo-row">
    <p><b>Demo</b>Sample data. Your changes stay in this browser.</p>
    <div class="demo-ctl" role="group" aria-label="View the demo as"><span>View as</span>
      ${roles.map(([k, l]) => `<button class="seg" data-act="demo-role" data-role="${k}" aria-pressed="${api.role === k}">${l}</button>`).join('')}
      <button class="btn small quiet" data-act="demo-reset">Reset demo</button>
    </div></div>`;
}

function renderShell() {
  el.countdown.innerHTML = countdownHTML();
  renderDemoBar();
  let a = '';
  const addEvent = canAddEvent() ? `<button class="btn" data-act="add-event">${ICON.plus}Add event</button>` : '';
  if (isStaff()) {
    a = `<button class="btn primary" data-act="add-post">${ICON.plus}Add post</button>${addEvent}<button class="btn" data-act="access">Manage access</button>`;
  } else if (isChair()) {
    a = `<button class="btn primary" data-act="request-new">${ICON.plus}Request a post</button>${addEvent}`;
  } else if (S.role === 'visitor' && S.account && !S.account.anonymous) {
    // Signed in with an email login that hasn't joined the media team yet.
    a = `<button class="btn primary" data-act="signin" data-mode="staff">Finish media team sign-in</button>
      <span class="who">Signed in as <b>${esc(S.account.email)}</b><button class="btn link small" data-act="signout">Sign out</button></span>`;
  } else if (S.role === 'visitor') {
    a = '<button class="btn primary" data-act="signin">Sign in</button>';
  }
  // One sign-in covers the calendar and the directory, so each links to the other.
  if (signedIn()) a += `<a class="btn" href="directory.html">Brother directory</a><span class="who">Signed in as <b>${esc(S.me.name)}</b><button class="btn link small" data-act="signout">Sign out</button></span>`;
  el.actions.innerHTML = a;

  // Visitors get no toolbar at all; brothers get no Requests tab.
  el.bar.hidden = !signedIn() || !!S.bootError;
  for (const b of el.tabs.querySelectorAll('.tab')) {
    b.setAttribute('aria-selected', String(b.dataset.view === S.view));
    if (b.dataset.view === 'requests') b.hidden = !canRequest();
    if (b.dataset.view === 'results') b.hidden = !isStaff();
    if (b.dataset.view === 'playbook') b.hidden = !canPlaybook();
    if (b.dataset.view === 'contacts') b.hidden = !canContacts();
  }
  let badge = 0;
  if (isStaff()) badge = S.requests.filter((r) => r.status === 'new').length;
  else if (isChair()) badge = S.requests.filter((r) => isMine(r) && r.status === 'needs-info').length;
  el.badge.hidden = !badge;
  el.badge.textContent = badge || '';
  el.badge.setAttribute('aria-label', badge ? (isStaff() ? `${badge} new` : `${badge} need your answer`) : '');

  const showFilters = (S.view === 'calendar' || S.view === 'agenda') && signedIn() && !S.bootError;
  // The search box and the filter group name events only while the page has them.
  const searchWords = eventsOn() ? 'Search posts and events' : 'Search posts';
  el.q.placeholder = searchWords;
  const searchLabel = el.search.querySelector('label');
  if (searchLabel) searchLabel.textContent = searchWords;
  el.cats.setAttribute('aria-label', eventsOn() ? 'Show categories and events' : 'Show categories');
  el.filters.hidden = !showFilters;
  el.search.hidden = !showFilters;
  el.layout.classList.toggle('solo', !showFilters);
  // The work lists: Needs coverage for the media committee, Assigned to me for the media committee
  // and anyone who has something. A list its reader can no longer see turns itself off.
  const mine = eventsOn() && signedIn() ? myAssignments().length : 0;
  const showCover = eventsOn() && onMediaCommittee(), showMine = eventsOn() && (onMediaCommittee() || mine > 0);
  if (!showCover) S.f.cover = false;
  if (!showMine) S.f.mine = false;
  const waiting = showCover ? S.events.filter(needsCover).length : 0;
  el.work.hidden = !showCover && !showMine;
  el.work.innerHTML = `${showCover ? `<button class="seg mini" data-act="work" data-work="cover" aria-pressed="${S.f.cover}">Needs coverage${S.loaded.events ? ` <span class="num">${waiting}</span>` : ''}</button>` : ''}${showMine ? `<button class="seg mini" data-act="work" data-work="mine" aria-pressed="${S.f.mine}">Assigned to me${S.loaded.events ? ` <span class="num">${mine}</span>` : ''}</button>` : ''}`;
  // While a work list is on, the categories, program, and status don't apply, so they are set aside.
  const off = working() ? ' disabled' : '';
  const counts = {};
  for (const p of S.posts) counts[p.category] = (counts[p.category] || 0) + 1;
  el.cats.innerHTML = CATS.map((c) => `<button class="cat-toggle k-${c.key}" data-act="cat" data-cat="${c.key}" aria-pressed="${S.f.cats.has(c.key)}"${off}><i class="dot"></i>${esc(c.label)}${S.loaded.posts ? ` <span class="n">${counts[c.key] || 0}</span>` : ''}</button>`).join('') +
    // An event has no program and no status, so events step aside while either filter is set.
    (eventsOn() ? `<button class="cat-toggle ev" data-act="cat" data-cat="event" aria-pressed="${S.f.events}"${off || (S.f.program || S.f.status ? ' disabled title="Events have no program or status. Clear those two filters to see events."' : '')}><i class="mark"></i>Events${S.loaded.events ? ` <span class="n">${S.events.length}</span>` : ''}</button>` : '');
  el.fProgram.value = S.f.program;
  el.fStatus.value = S.f.status;
  el.fProgram.disabled = el.fStatus.disabled = working();
}

function render() {
  // Only chairs and the media team have a Requests view, and only the media team has Results, the
  // Playbook, and Contacts.
  if (S.view === 'requests' && S.role !== 'loading' && signedIn() && !canRequest()) S.view = narrow() ? 'agenda' : 'calendar';
  if (S.view === 'results' && S.role !== 'loading' && signedIn() && !isStaff()) S.view = narrow() ? 'agenda' : 'calendar';
  if (S.view === 'playbook' && S.role !== 'loading' && signedIn() && !canPlaybook()) S.view = narrow() ? 'agenda' : 'calendar';
  if (S.view === 'contacts' && S.role !== 'loading' && signedIn() && !canContacts()) S.view = narrow() ? 'agenda' : 'calendar';
  renderShell(); renderMain(); renderRail();
}

function renderMain() {
  resetCharts();
  if (S.bootError) {
    el.view.innerHTML = emptyHTML('Connection', "The calendar couldn't connect", `${esc(S.bootError)} Reload to try again. If it keeps happening, tell ${esc(CONTACT)}.`, '<div class="btns"><button class="btn" data-act="reload">Reload</button></div>');
    return;
  }
  if (S.role === 'loading') {
    el.view.innerHTML = emptyHTML('Loading', 'Opening the 2026-2027 calendar', "Holidays, Divine Nine Founders' Days, national program posts, and chapter events load here in a moment.");
    return;
  }
  if (!signedIn()) {
    el.view.innerHTML = emptyHTML('Brothers only', 'Sign in to see the calendar',
      `The content calendar is for brothers of Gamma Iota Lambda. Sign in with the chapter code the first time, then with your name and PIN. Committee chairs sign in the same way, and the media team turns on requests for them. Ask ${esc(CONTACT)} for the code.`,
      '<div class="btns"><button class="btn primary" data-act="signin">Sign in</button></div>');
    return;
  }
  if (S.view === 'guide') return renderGuide();
  if (S.view === 'requests') return renderRequests();
  if (S.view === 'playbook') return renderPlaybook();
  if (S.view === 'contacts') return renderContacts();
  if (S.loadError) {
    el.view.innerHTML = emptyHTML('Connection', 'The calendar could not load', `${esc(S.loadError)} Reload the page to try again.`, '<div class="btns"><button class="btn" data-act="reload">Reload</button></div>');
    return;
  }
  if (!S.loaded.posts) {
    el.view.innerHTML = emptyHTML('Loading', 'Opening the 2026-2027 calendar', 'Posts load here in a moment.');
    return;
  }
  if (S.view === 'agenda') return renderAgenda();
  if (S.view === 'results') return renderResults();
  renderCalendar();
}

// ---------------------------------------------------------------- calendar
function renderCalendar() {
  const { y, m } = S.ym;
  const first = new Date(y, m, 1), last = new Date(y, m + 1, 0);
  const start = addDays(first, -first.getDay()), end = addDays(last, 6 - last.getDay());
  const vis = visibleItems();
  const byDate = new Map();
  for (const it of vis) { if (!byDate.has(it.date)) byDate.set(it.date, []); byDate.get(it.date).push(it); }
  const today = todayISO();
  const total = Math.round((end - start) / 86400000) + 1;
  let cells = '', i = 0;
  for (let d = new Date(start); d <= end; d = addDays(d, 1), i++) {
    const ds = iso(d), list = byDate.get(ds) || [];
    const cls = ['cell', d.getMonth() !== m && 'out', ds === today && 'today', ds === S.sel && 'sel', i >= total - 7 && 'lastrow'].filter(Boolean).join(' ');
    const label = `${fmt(ds, { weekday: 'long', month: 'long', day: 'numeric' })}${list.length ? `, ${countItems(list)}` : ''}`;
    const chips = dayChips(list).map(chipHTML).join('') +
      (list.length > 3 ? `<button class="more" data-act="day" data-date="${ds}">+${list.length - 3} more</button>` : '');
    const pips = list.slice(0, 6).map(pipHTML).join('');
    cells += `<div class="${cls}">
      <button class="daynum" data-act="day" data-date="${ds}" aria-label="${esc(label)}">${d.getDate()}</button>
      <button class="cellhit" data-act="day" data-date="${ds}" aria-label="${esc(label)}"><span class="n">${d.getDate()}</span><span class="pips">${pips}</span></button>
      <div class="chips">${chips}</div></div>`;
  }
  const monthLabel = first.toLocaleDateString('en-US', { month: 'long' });
  const selList = vis.filter((it) => it.date === S.sel);
  // A chair cannot add an event on a day that has passed, so his button waits for today or later.
  const dayButtons = `${isStaff() ? `<button class="btn small" data-act="add-post" data-date="${S.sel}">${ICON.plus}Add a post on this day</button>` : ''}${canAddEvent() && (isStaff() || S.sel >= today) ? `<button class="btn small" data-act="add-event" data-date="${S.sel}">${ICON.plus}Add an event on this day</button>` : ''}`;
  el.view.innerHTML = `
    <div class="monthbar">
      <h2>${esc(monthLabel)} <span>${y}</span></h2>
      <div class="monthnav">
        <button class="btn small" data-act="today">Today</button>
        <button class="iconbtn" data-act="prev" aria-label="Previous month">${ICON.prev}</button>
        <button class="iconbtn" data-act="next" aria-label="Next month">${ICON.next}</button>
      </div>
    </div>
    <div class="board">
      <div class="dow" aria-hidden="true">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w) => `<span>${narrow() ? w[0] : w}</span>`).join('')}</div>
      <div class="days">${cells}</div>
    </div>
    <div class="daypanel" id="gc-daypanel" role="region" aria-label="Selected day">
      <div class="sectionhead"><h3>${esc(fmt(S.sel, { weekday: 'long', month: 'long', day: 'numeric' }))}</h3>
        ${dayButtons ? `<div class="btnrow">${dayButtons}</div>` : ''}</div>
      ${selList.length ? `<div class="list">${selList.map(itemRowHTML).join('')}</div>`
        : `<p class="muted m0">${S.f.cover ? 'No event on this day is waiting on coverage.' : S.f.mine ? 'Nothing on this day is assigned to you.' : filtersActive() ? 'Nothing on this day matches the current filters.' : 'Nothing scheduled for this day.'}</p>`}
    </div>`;
}

// ---------------------------------------------------------------- agenda
// What the agenda lists: everything the filters leave, from today on unless earlier dates are shown.
// The exports use the same list, so a download always matches the screen.
function agendaList() { const t = todayISO(); return visibleItems().filter((it) => S.f.past || it.date >= t); }
// The agenda's words say what is in it: posts, events, or both.
const agendaNoun = () => (!eventsShown() ? 'posts' : S.f.cover || (!working() && !S.f.cats.size) ? 'events' : 'posts and events');

function renderAgenda() {
  const list = agendaList();
  const groups = new Map();
  for (const it of list) { const k = it.date.slice(0, 7); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
  let body = '';
  for (const [k, arr] of groups) {
    const [yy, mm] = k.split('-').map(Number);
    body += `<h3 class="mhead">${esc(new Date(yy, mm - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }))}</h3><div class="list">${arr.map(itemRowHTML).join('')}</div>`;
  }
  const clear = '<div class="btns"><button class="btn" data-act="clear-filters">Clear filters</button></div>';
  if (!list.length) {
    if (S.f.cover) {
      body = S.f.q.trim() ? emptyHTML('Agenda', 'No events match', 'No event that needs coverage matches the search.', clear)
        : emptyHTML('Agenda', 'Nothing needs coverage', 'Every upcoming event that asked for the media committee has someone on it.', clear);
    } else if (S.f.mine) {
      body = S.f.q.trim() ? emptyHTML('Agenda', 'Nothing matches', 'Nothing assigned to you matches the search.', clear)
        : emptyHTML('Agenda', S.f.past ? 'Nothing is assigned to you' : 'Nothing coming up is assigned to you', `When the media team assigns you a post or an event, it shows here.${S.f.past ? '' : ' Tick Show earlier posts and events to see what has passed.'}`, clear);
    } else {
      body = S.posts.length || S.events.length
        ? emptyHTML('Agenda', `No ${agendaNoun().replace(' and ', ' or ')} match`, 'Try another category, program, or status, or clear the search.', clear)
        : emptyHTML('Agenda', 'Nothing on the calendar yet', isStaff() ? 'Add the first post with Add post.' : 'Posts and events appear here as they are added.');
    }
  }
  const heading = S.f.cover ? 'Needs coverage' : S.f.mine ? (S.f.past ? 'Everything assigned to you' : 'Assigned to you') : S.f.past ? `All ${agendaNoun()}` : 'Coming up';
  el.view.innerHTML = `
    <div class="agendabar">
      <h2>${heading}</h2>
      <div class="agenda-actions">
        ${S.f.cover ? '' : `<label class="toggle"><input type="checkbox" id="gc-past" data-act="past"${S.f.past ? ' checked' : ''}>Show earlier ${agendaNoun()}</label>`}
        ${list.length ? `<button class="btn small" data-act="export" data-kind="csv">${ICON.down}Spreadsheet</button><button class="btn small" data-act="export" data-kind="ics">${ICON.down}Calendar file</button>` : ''}
      </div>
    </div>${body}`;
}

// ---------------------------------------------------------------- requests
function renderRequests() {
  if (!canRequest()) {
    el.view.innerHTML = emptyHTML('Requests', 'Requests come from committee chairs', `To get something posted, talk to your committee chair. Chairs who can't send requests yet can ask ${esc(CONTACT)}.`);
    return;
  }
  if (S.loadError && !S.loaded.requests) {
    el.view.innerHTML = emptyHTML('Connection', 'Requests could not load', `${esc(S.loadError)} Reload the page to try again.`, '<div class="btns"><button class="btn" data-act="reload">Reload</button></div>');
    return;
  }
  if (!S.loaded.requests) { el.view.innerHTML = emptyHTML('Requests', 'Loading requests', 'Requests load here in a moment.'); return; }
  const sorted = [...S.requests].sort((a, b) => (a.postDate || '9').localeCompare(b.postDate || '9') || a.createdAt.localeCompare(b.createdAt));
  if (isStaff()) {
    const counts = {};
    for (const r of S.requests) counts[r.status] = (counts[r.status] || 0) + 1;
    const segs = Object.keys(REQ_STATUS).map((k) => `<button class="seg" data-act="req-tab" data-tab="${k}" aria-pressed="${S.reqTab === k}">${esc(REQ_STATUS[k].label)} <span class="num">${counts[k] || 0}</span></button>`).join('');
    const list = sorted.filter((r) => r.status === S.reqTab);
    el.view.innerHTML = `
      <div class="reqhead"><div><p class="eyebrow">Review inbox</p><h2>Requests</h2></div>
        <button class="btn" data-act="request-new">${ICON.plus}New request</button></div>
      <div class="segs" role="group" aria-label="Request status">${segs}</div>
      ${list.length ? `<div class="reqs">${list.map(reqCard).join('')}</div>`
        : emptyHTML('Inbox', S.reqTab === 'new' ? 'No new requests' : `Nothing marked ${REQ_STATUS[S.reqTab].label.toLowerCase()}`, S.reqTab === 'new' ? 'When a chair sends a request, it lands here for review.' : 'Requests move here as you review them.')}`;
    return;
  }
  const mine = sorted.filter(isMine), others = sorted.filter((r) => !isMine(r) && r.status !== 'declined');
  el.view.innerHTML = `
    <div class="reqhead"><div><p class="eyebrow">Committee requests</p><h2>Requests</h2></div>
      <button class="btn primary" data-act="request-new">${ICON.plus}Request a post</button></div>
    <h3 class="mhead">Your requests</h3>
    ${mine.length ? `<div class="reqs">${mine.map(reqCard).join('')}</div>`
      : emptyHTML('Your requests', 'Nothing sent yet', 'Send a request at least three weeks before the date you want it posted. You can follow its status here.')}
    <h3 class="mhead">In the queue from other committees</h3>
    ${others.length ? `<div class="list">${others.map((r) => `<button class="row" data-act="req" data-id="${esc(r.id)}">
        <span class="when"><span class="wd">${esc(r.postDate ? fmt(r.postDate, { month: 'short' }) : '')}</span><span class="dn">${r.postDate ? parse(r.postDate).getDate() : ''}</span></span>
        <span class="what"><span class="ttl">${esc(r.title)}</span><span class="meta"><span>${esc(r.committee)}</span>${progTag(r.program)}</span></span>
        ${reqPill(r.status)}</button>`).join('')}</div>`
      : '<p class="muted m0">No other requests right now.</p>'}`;
}

function reqCard(r) {
  const mine = isMine(r);
  return `<article class="req">
    <div class="req-top"><div>${mine ? '<span class="yours">Yours</span>' : `<p class="eyebrow">${esc(r.committee || 'Committee')}</p>`}<h3>${esc(r.title)}</h3></div>${reqPill(r.status)}</div>
    <dl class="kv">
      <dt>Post date</dt><dd>${r.postDate ? `${esc(shortDate(r.postDate))} ${leadNote(localDateOf(r.createdAt) || todayISO(), r.postDate)}` : 'Not set'}</dd>
      ${r.eventDate ? `<dt>Event</dt><dd>${esc(shortDate(r.eventDate))}</dd>` : ''}
      <dt>From</dt><dd>${esc(r.contactName || 'Not given')}</dd>
      <dt>Format</dt><dd>${esc(FMT[r.format].label)}${r.platforms.length ? ` on ${esc(platList(r.platforms))}` : ''}</dd>
      ${r.files.length ? `<dt>Files</dt><dd>${plural(r.files.length, 'file')} attached</dd>` : ''}
    </dl>
    ${r.reviewNote ? `<p class="note"><b>Media team:</b> ${esc(r.reviewNote)}</p>` : ''}
    <div class="req-actions">
      <button class="btn small" data-act="req" data-id="${esc(r.id)}">Open</button>
      ${isStaff() && (r.status !== 'approved' || !r.postId) && r.status !== 'declined' ? `<button class="btn small primary" data-act="approve" data-id="${esc(r.id)}">Add to calendar</button>` : ''}
      ${mine && (r.status === 'new' || r.status === 'needs-info') ? `<button class="btn small" data-act="edit-request" data-id="${esc(r.id)}">Edit</button>` : ''}
      ${r.status === 'approved' && r.postId && S.postsById.has(r.postId) ? `<button class="btn small quiet" data-act="post" data-id="${esc(r.postId)}">See the post</button>` : ''}
    </div>
  </article>`;
}

// ---------------------------------------------------------------- results (media team)
const NY_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
const nyDay = (ts) => { const d = new Date(ts); return ts && !isNaN(d) ? NY_DAY.format(d) : ''; };
const nyTime = (ts, o) => new Date(ts).toLocaleString('en-US', { timeZone: 'America/New_York', ...o });
const postedText = (ts) => nyTime(ts, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
// Syncs are shown in New York time, so "today" is New York's today wherever the page is read.
const nyToday = () => nyDay(Date.now());
function syncText(ts) {
  const day = nyDay(ts), time = nyTime(ts, { hour: 'numeric', minute: '2-digit' });
  if (day === nyToday()) return `today at ${time}`;
  if (day === iso(addDays(parse(nyToday()), -1))) return `yesterday at ${time}`;
  return `${fmt(day, { month: 'short', day: 'numeric' })} at ${time}`;
}
// A day with how long ago it was, for numbers that have stopped coming in: "Oct 19 (26 days ago)".
function sinceText(ts) {
  const day = nyDay(ts), ago = daysBetween(day, nyToday());
  if (!(ago > 1)) return syncText(ts);
  return `${fmt(day, { month: 'short', day: 'numeric', ...(day.slice(0, 4) === nyToday().slice(0, 4) ? {} : { year: 'numeric' }) })} (${ago} days ago)`;
}
const monthLabel = (ym, o) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-US', o); };
const total = (arr, f) => arr.reduce((n, x) => n + (f(x) ?? 0), 0);
const known = (arr, f) => arr.filter((x) => f(x) !== null && f(x) !== undefined);
const socialKey = (s) => `${s.platform}:${s.mediaId}`;
const measureOf = (s) => (S.results.measure === 'views' ? s.views : s.interactions);
const measureWord = () => (S.results.measure === 'views' ? 'views' : 'interactions');

function normSocial(d) {
  const n = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  return {
    platform: SOC[d.platform] ? d.platform : 'instagram', mediaId: String(d.mediaId || ''), postedAt: d.postedAt || '',
    day: nyDay(d.postedAt), permalink: safeUrl(d.permalink), mediaType: d.mediaType || '', caption: d.caption || '',
    postId: d.postId || '', matchSource: ['date', 'manual', 'none'].includes(d.matchSource) ? d.matchSource : '',
    views: n(d.views), reach: n(d.reach), likes: n(d.likes), comments: n(d.comments), saves: n(d.saves), shares: n(d.shares),
    replies: n(d.replies), reposts: n(d.reposts), quotes: n(d.quotes), interactions: n(d.interactions)
  };
}

// Results load on their own: if they can't (for example, before their database setup), the rest of
// the calendar still works.
async function loadResults() {
  if (!isStaff() || !api.socialResults) return;
  const R = S.results;
  try {
    const r = await api.socialResults();
    R.accounts = (r.accounts || []).filter((a) => SOC[a.platform]);
    R.posts = (r.posts || []).map(normSocial).filter((p) => p.mediaId && p.day);
    R.followers = (r.followers || []).filter((f) => SOC[f.platform] && parse(f.day) && f.followers !== null && Number.isFinite(Number(f.followers)))
      .map((f) => ({ platform: f.platform, day: f.day, followers: Number(f.followers) }))
      .sort((a, b) => a.day.localeCompare(b.day));
    R.error = '';
  } catch (e) {
    R.error = e.message || 'Results could not load.';
  }
  R.loaded = true;
}

let resultsTimers = [];
function reloadResultsSoon(delays) {
  resultsTimers.forEach(clearTimeout);
  resultsTimers = delays.map((ms) => setTimeout(async () => {
    if (!isStaff()) return;
    await loadResults();
    if (S.view === 'results') renderMain();
    refreshDrawer();
  }, ms));
}

const calendarStart = () => (S.posts.length ? S.posts[0].date : todayISO());
function resultsRange() {
  const t = todayISO(), p = S.results.period;
  if (p === '30') return { from: iso(addDays(new Date(), -29)), to: t, days: 30 };
  if (p === '90') return { from: iso(addDays(new Date(), -89)), to: t, days: 90 };
  if (p === 'cal') { const s = calendarStart(); return { from: s < t ? s : t, to: t, days: 0 }; }
  return { from: S.results.posts.reduce((m, x) => (x.day < m ? x.day : m), t), to: t, days: 0 };
}
const resultsPlatforms = () => (S.results.platform === 'all' ? ['instagram', 'threads'] : [S.results.platform]);
const postsIn = (from, to, plats) => S.results.posts.filter((s) => plats.includes(s.platform) && s.day >= from && s.day <= to);
const barColor = (plats) => (plats.length === 1 ? SOC[plats[0]].color : 'var(--viz-all)');
const lineKey = (key) => `<span class="ptag"><i class="lk" style="--sw:${SOC[key].color}"></i>${esc(SOC[key].label)}</span>`;
const seg = (act, attr, value, label, current) => `<button class="seg" data-act="${act}" data-${attr}="${esc(value)}" aria-pressed="${current === value}">${esc(label)}</button>`;
const tableToggle = (id) => `<button class="btn small quiet" data-act="r-table" data-chart="${id}" aria-pressed="${S.results.tables.has(id)}">${S.results.tables.has(id) ? 'Show chart' : 'Show table'}</button>`;
const tableHTML = (caption, head, rows, tall = false) => `<div class="rtable-wrap${tall ? ' tall' : ''}"><table class="rtable"><caption>${esc(caption)}</caption><thead><tr>${head.map((h) => `<th scope="col"${h.n ? ' class="n"' : ''}>${esc(h.label)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${head[i].n ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

function kpiHTML(label, value, notes) {
  return `<div class="kpi"><span class="kpi-l">${esc(label)}</span><b class="kpi-v">${esc(value)}</b>${notes.filter(Boolean).map((d) =>
    `<span class="kpi-d${d.dir ? ` trend-${d.dir}` : ''}">${d.dir === 'up' ? '<span aria-hidden="true">▲</span>&nbsp;' : d.dir === 'down' ? '<span aria-hidden="true">▼</span>&nbsp;' : ''}${esc(d.text)}</span>`).join('')}</div>`;
}
function changeNote(now, before, days) {
  if (!days || !before) return null;
  const pct = Math.round(((now - before) / before) * 100);
  if (!pct) return { text: `Even with the previous ${days} days` };
  return { dir: pct > 0 ? 'up' : 'down', text: `${pct > 0 ? 'Up' : 'Down'} ${Math.abs(pct)}% on the previous ${days} days` };
}

function accountHTML(sp) {
  const R = S.results;
  const a = R.accounts.find((x) => x.platform === sp.key);
  const head = (status) => `<div class="acct-top"><span class="acct-name"><i class="lk" style="--sw:${sp.color}"></i>${esc(sp.label)}</span>${status}</div>`;
  const h = a ? syncHealth(a) : null;
  if (a && R.confirm === sp.key) {
    return `<div class="acct">${head('')}<p>${h.state === 'stuck'
      ? `Disconnect ${esc(sp.label)}? That won't bring the numbers back, and connecting again may not work while the problem lasts. Left connected, the sync picks up on its own once it clears. The numbers saved so far stay either way.`
      : `Disconnect ${esc(sp.label)}? The numbers saved so far stay on this tab.`}</p>
      <div class="btnrow"><button class="btn small quiet" data-act="r-disconnect-cancel">Cancel</button><button class="btn small danger" data-act="r-disconnect-confirm" data-platform="${sp.key}">Disconnect</button></div></div>`;
  }
  if (!a) {
    return `<div class="acct">${head('<span class="pill s-skipped">Not connected</span>')}<p>Connect @gil1906 to bring in its ${esc(sp.label)} posts and numbers every night.</p>
      <div class="btnrow"><button class="btn small primary" data-act="r-connect" data-platform="${sp.key}">Connect ${esc(sp.label)}</button></div></div>`;
  }
  const reconnect = h.state === 'reconnect';
  const pill = reconnect ? '<span class="pill s-needs-info">Needs attention</span>'
    : h.state === 'stuck' ? '<span class="pill s-needs-info">Not updating</span>' : '<span class="pill s-ready">Connected</span>';
  const line = h.state === 'ok'
    ? (!a.lastSyncAt ? 'The first sync is on its way.' : h.waiting ? 'New numbers are on their way.' : `Last sync ${esc(syncText(a.lastSyncAt))}.`)
    : `${a.lastSyncAt ? `Numbers last updated ${esc(sinceText(a.lastSyncAt))}.` : 'No numbers have come in yet.'}${h.failed && a.lastErrorAt ? ` Last try ${esc(syncText(a.lastErrorAt))}.` : ''}`;
  const left = h.expires - Date.now();
  const until = () => fmt(nyDay(a.tokenExpiresAt), { month: 'long', day: 'numeric' });
  const notes = [];
  if (h.expired) notes.push(['warn', 'The connection expired. Choose Reconnect and sign in again.']);
  else {
    if (a.lastError) notes.push([h.failed || reconnect ? 'warn' : '', a.lastError]);
    if (h.silent) notes.push(['warn', 'Nothing has been tried since, so the nightly sync may have stopped running as well. Whoever looks after the website should check it.']);
    if (h.quiet) notes.push(['warn', "The nightly sync hasn't brought in new numbers, and no error was recorded. Choose Refresh now. If nothing changes in a few minutes, the sync isn't reaching the calendar, and whoever looks after the website should check it."]);
    // A sign-in renews every week, so one with under a month left hasn't been renewing.
    if (h.state === 'stuck' && left < 30 * 86400000) notes.push(['', `The saved sign-in lasts until ${until()}. After that, choose Reconnect, once the problem has cleared.`]);
    else if (!a.lastError && left < 10 * 86400000) notes.push(['', `The sign-in renews each week. Reconnect by ${until()} if it hasn't.`]);
  }
  return `<div class="acct">${head(pill)}
    <p>${a.username ? `@${esc(a.username)}. ` : ''}${line}</p>
    ${notes.map(([tone, text]) => `<p class="hint${tone ? ` ${tone}` : ''}">${esc(text)}</p>`).join('')}
    <div class="btnrow">${reconnect ? `<button class="btn small primary" data-act="r-connect" data-platform="${sp.key}">Reconnect</button>` : ''}<button class="btn small quiet" data-act="r-disconnect" data-platform="${sp.key}">Disconnect</button></div></div>`;
}

// Says so across the top once an account's numbers are two or more days old.
function behindHTML() {
  const days = new Map();
  for (const sp of SOCIAL) {
    const a = S.results.accounts.find((x) => x.platform === sp.key);
    if (!a || !a.lastSyncAt) continue;
    const h = syncHealth(a);
    if (!(h.failed || h.quiet) || !(daysBetween(nyDay(a.lastSyncAt), nyToday()) > 1)) continue;
    const since = sinceText(a.lastSyncAt);
    days.set(since, [...(days.get(since) || []), sp.label]);
  }
  if (!days.size) return '';
  const text = [...days].map(([since, labels]) => `${labels.join(' and ')} ${labels.length > 1 ? "haven't" : "hasn't"} sent new numbers since ${since}.`).join(' ');
  return `<div class="note rnote" role="status"><p>${esc(text)} What's below is from then. Each account's card says why.</p></div>`;
}

function followersCard(rg, plats) {
  const R = S.results;
  const series = SOCIAL.filter((sp) => plats.includes(sp.key)).map((sp) => ({ sp, pts: R.followers.filter((f) => f.platform === sp.key && f.day >= rg.from && f.day <= rg.to) }));
  const table = R.tables.has('followers');
  let body;
  if (!series.some((s) => s.pts.length)) body = '<p class="empty-line">Follower counts start with the first nightly sync.</p>';
  else if (table) {
    const days = [...new Set(series.flatMap((s) => s.pts.map((p) => p.day)))].sort().reverse();
    const at = (s, d) => { const p = s.pts.find((x) => x.day === d); return p ? fmtNum(p.followers) : ''; };
    body = tableHTML('Followers each night', [{ label: 'Date' }, ...series.map((s) => ({ label: s.sp.label, n: true }))],
      days.map((d) => [esc(fmt(d, { month: 'short', day: 'numeric', year: 'numeric' })), ...series.map((s) => at(s, d))]), true);
  } else {
    body = `<div class="multiples">${series.map(({ sp, pts }) => {
      if (!pts.length) return `<div class="multiple"><div class="multiple-head">${lineKey(sp.key)}</div><p class="empty-line">No follower counts yet.</p></div>`;
      const first = pts[0], last = pts.at(-1), change = last.followers - first.followers;
      const since = fmt(first.day, { month: 'short', day: 'numeric' });
      const note = pts.length < 2 ? '' : change ? `<span class="kpi-d trend-${change > 0 ? 'up' : 'down'}">${change > 0 ? 'Up' : 'Down'} ${esc(fmtNum(Math.abs(change)))} since ${esc(since)}</span>` : `<span class="kpi-d">No change since ${esc(since)}</span>`;
      const chart = pts.length < 2 ? '<p class="empty-line">The trend line starts after the second nightly sync.</p>'
        : chartHTML({
          id: `followers-${sp.key}`, type: 'line', height: 150, unit: 'followers', from: first.day, to: last.day,
          label: `${sp.label} followers`, summary: `${sp.label} followers: ${fmtNum(first.followers)} on ${since}, ${fmtNum(last.followers)} on ${fmt(last.day, { month: 'short', day: 'numeric' })}.`,
          series: [{ label: sp.label, color: sp.color, points: pts.map((p) => ({ x: p.day, y: p.followers })) }]
        });
      return `<div class="multiple"><div class="multiple-head">${lineKey(sp.key)}<b>${esc(fmtNum(last.followers))}</b>${note}</div>${chart}</div>`;
    }).join('')}</div>`;
  }
  return `<section class="card"><div class="card-head"><div><h3>Followers</h3><p class="csub">The count each night.</p></div>${series.some((s) => s.pts.length) ? tableToggle('followers') : ''}</div>${body}</section>`;
}

function monthsCard(rg, plats) {
  const R = S.results;
  const months = [];
  for (let d = parse(rg.from.slice(0, 7) + '-01'); iso(d) <= rg.to; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(iso(d).slice(0, 7));
  const inMonth = (day, m) => day.startsWith(m) && day >= rg.from && day <= rg.to;
  const planned = months.map((m) => S.posts.filter((p) => inMonth(p.date, m) && p.status !== 'skipped' && p.format !== 'story')
    .reduce((n, p) => n + p.platforms.filter((k) => plats.includes(k)).length, 0));
  const went = SOCIAL.filter((sp) => plats.includes(sp.key)).map((sp) => ({ label: sp.label, color: sp.color, values: months.map((m) => R.posts.filter((s) => s.platform === sp.key && inMonth(s.day, m)).length) }));
  const out = postsIn(rg.from, rg.to, plats);
  const matched = out.filter((s) => s.postId).length;
  const table = R.tables.has('months');
  const body = table
    ? tableHTML('Planned and posted by month', [{ label: 'Month' }, { label: 'Planned', n: true }, ...went.map((w) => ({ label: w.label, n: true }))],
      months.map((m, i) => [esc(monthLabel(m, { month: 'long', year: 'numeric' })), fmtNum(planned[i]), ...went.map((w) => fmtNum(w.values[i]))]))
    : `<ul class="legend-row"><li><i class="sw" style="--sw:var(--viz-context)"></i>Planned</li>${went.map((w) => `<li><i class="sw" style="--sw:${w.color}"></i>${esc(w.label)}</li>`).join('')}</ul>` +
      chartHTML({
        id: 'months', type: 'columns', height: 210, label: 'Planned and posted by month',
        summary: `Planned and posted by month. ${plural(out.length, 'post')} went out; ${plural(planned.reduce((a, b) => a + b, 0), 'post')} were planned.`,
        categories: months.map((m) => ({ label: monthLabel(m, { month: 'long', year: 'numeric' }), short: monthLabel(m, { month: 'short' }) })),
        columns: [{ label: 'Planned', parts: [{ label: 'Planned', color: 'var(--viz-context)', values: planned }] }, { label: 'Went out', parts: went }]
      });
  return `<section class="card"><div class="card-head"><div><h3>Planned and posted</h3><p class="csub">${out.length ? `${matched} of ${plural(out.length, 'post')} that went out match the calendar.` : 'Nothing went out in this period.'} Planned counts each platform a calendar post lists, leaving out stories.</p></div>${tableToggle('months')}</div>${body}</section>`;
}

// Average results by calendar category, format, and national program, for matched posts at least a
// week old (newer ones are still gaining views).
function performCards(rg, plats) {
  const R = S.results;
  const settledBy = iso(addDays(new Date(), -7));
  const done = postsIn(rg.from, rg.to, plats).filter((s) => s.postId && S.postsById.has(s.postId) && s.day <= settledBy && measureOf(s) !== null);
  const word = measureWord();
  const groups = (keyOf, labelOf, htmlOf) => {
    const g = new Map();
    for (const s of done) {
      const k = keyOf(S.postsById.get(s.postId));
      if (k) g.set(k, [...(g.get(k) || []), s]);
    }
    return [...g].map(([k, list]) => {
      const avg = total(list, measureOf) / list.length;
      const best = list.reduce((b, x) => (measureOf(x) > measureOf(b) ? x : b));
      return {
        label: labelOf(k), labelHTML: htmlOf ? htmlOf(k) : '', value: avg, valueLabel: fmtCompact(avg), note: plural(list.length, 'post'),
        tip: [{ value: fmtNum(avg), label: `average ${word}` }, { value: fmtNum(measureOf(best)), label: `best: ${S.postsById.get(best.postId).title}` }]
      };
    }).sort((a, b) => b.value - a.value);
  };
  const sets = [
    ['cat', 'By category', groups((p) => p.category, (k) => CAT[k].label, (k) => `<span class="tag k-${k}"><i class="dot"></i>${esc(CAT[k].label)}</span>`)],
    ['fmt', 'By format', groups((p) => p.format, (k) => FMT[k].label)],
    ['prog', 'By national program', groups((p) => p.program, (k) => PROG[k].short)]
  ];
  const card = ([id, title, rows]) => {
    const table = R.tables.has(id);
    const body = !rows.length ? `<p class="empty-line">${id === 'prog' ? 'No matched national program posts in this period yet.' : 'No matched posts in this period yet.'}</p>`
      : table ? tableHTML(`${title}, average ${word} per post`, [{ label: title.replace('By ', '').replace(/^./, (c) => c.toUpperCase()) }, { label: `Average ${word}`, n: true }, { label: 'Posts', n: true }],
        rows.map((r) => [esc(r.label), fmtNum(r.value), r.note.split(' ')[0]]))
        : barsHTML({ id: `perform-${id}`, color: barColor(plats), rows });
    return `<section class="card"><div class="card-head"><h3>${esc(title)}</h3>${rows.length ? tableToggle(id) : ''}</div>${body}</section>`;
  };
  return `<div class="rsection"><h3>What performs</h3><p class="csub">Average ${esc(word)} per post that matches the calendar. Posts from the last week are left out while their numbers settle.</p>
    <div class="cards three">${sets.map(card).join('')}</div></div>`;
}

function socialTitle(s) {
  const cal = s.postId && S.postsById.get(s.postId);
  if (cal) return cal.title;
  const text = s.caption.replace(/\s+/g, ' ').trim();
  return text ? (text.length > 90 ? `${text.slice(0, 89)}…` : text) : `${SOC[s.platform].label} post`;
}
function matchTag(s) {
  const cal = s.postId && S.postsById.get(s.postId);
  if (cal) return catTag(cal);
  if (s.matchSource === 'none') return '<span>Not on the calendar</span>';
  return '<span>Not matched yet</span>';
}

function topCard(rg, plats) {
  const R = S.results;
  const list = known(postsIn(rg.from, rg.to, plats), measureOf).sort((a, b) => measureOf(b) - measureOf(a) || b.postedAt.localeCompare(a.postedAt));
  const shown = R.topAll ? list : list.slice(0, 10);
  const cell = (v) => (v === null || v === undefined ? '' : esc(fmtNum(v)));
  const rows = shown.map((s) => [
    `<span class="when-c">${esc(fmt(s.day, { month: 'short', day: 'numeric' }))}</span>`,
    `<button type="button" class="postbtn" data-act="social" data-id="${esc(socialKey(s))}"><span class="ttl">${esc(socialTitle(s))}</span><span class="meta">${lineKey(s.platform)}${matchTag(s)}</span></button>`,
    cell(s.views), cell(s.interactions), cell(s.likes), cell(s.platform === 'threads' ? s.replies : s.comments), cell(s.shares), cell(s.saves)
  ]);
  // On phones: the date, the post, and the number it's ranked by.
  const colClass = (i) => [i >= 2 ? 'n' : '', i >= 4 || (i === 2 && R.measure !== 'views') || (i === 3 && R.measure !== 'interactions') ? 'opt' : '', i === 1 ? 'post-c' : ''].filter(Boolean).join(' ');
  const head = [{ label: 'Date' }, { label: 'Post' }, { label: 'Views', n: true }, { label: 'Interactions', n: true }, { label: 'Likes', n: true }, { label: 'Comments', n: true }, { label: 'Shares', n: true }, { label: 'Saves', n: true }];
  const table = list.length ? `<div class="rtable-wrap"><table class="rtable"><caption class="sr">Top posts by ${esc(measureWord())}</caption><thead><tr>${head.map((h, i) => `<th scope="col" class="${colClass(i)}">${esc(h.label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${colClass(i)}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    : '<p class="empty-line">No posts in this period.</p>';
  return `<section class="card wide"><div class="card-head"><div><h3>Top posts</h3><p class="csub">By ${esc(measureWord())}. Open a post to see all its numbers or fix its match.</p></div></div>${table}
    ${list.length > 10 ? `<div class="card-foot"><span class="muted">${R.topAll ? `All ${list.length} posts` : `10 of ${list.length} posts`}</span><button class="btn small" data-act="r-top-all">${R.topAll ? 'Show the top 10' : `Show all ${list.length}`}</button></div>` : ''}</section>`;
}

function unmatchedCard(plats) {
  const R = S.results;
  const start = calendarStart();
  const list = R.posts.filter((s) => !s.matchSource && plats.includes(s.platform) && s.day >= start).sort((a, b) => b.postedAt.localeCompare(a.postedAt));
  const shown = R.unmatchedAll ? list : list.slice(0, 6);
  const rows = shown.map((s) => {
    const d = parse(s.day);
    return `<button class="row" data-act="social" data-id="${esc(socialKey(s))}">
      <span class="when"><span class="wd">${esc(d.toLocaleDateString('en-US', { month: 'short' }))}</span><span class="dn">${d.getDate()}</span></span>
      <span class="what"><span class="ttl">${esc(socialTitle(s))}</span><span class="meta">${lineKey(s.platform)}<span>${esc(nyTime(s.postedAt, { hour: 'numeric', minute: '2-digit' }))}</span>${s.views !== null ? `<span>${esc(fmtNum(s.views))} views</span>` : ''}</span></span>
      <span class="pill s-needs-info">Match</span></button>`;
  }).join('');
  return `<section class="card wide"><div class="card-head"><div><h3>Not matched yet</h3><p class="csub">${list.length
    ? `Posts since ${esc(fmt(start, { month: 'short', day: 'numeric' }))} that the calendar couldn't match by date. Open one to pick its calendar post, or mark it as not on the calendar.`
    : `Every post since ${esc(fmt(start, { month: 'short', day: 'numeric' }))} matches a calendar post or is marked as not on the calendar.`}</p></div></div>
    ${list.length ? `<div class="list">${rows}</div>` : ''}
    ${list.length > 6 ? `<div class="card-foot"><span class="muted">${R.unmatchedAll ? `All ${list.length}` : `6 of ${list.length}`}</span><button class="btn small" data-act="r-unmatched-all">${R.unmatchedAll ? 'Show fewer' : `Show all ${list.length}`}</button></div>` : ''}</section>`;
}

function renderResults() {
  const R = S.results;
  if (!R.loaded) { el.view.innerHTML = emptyHTML('Results', 'Loading results', 'Numbers from Instagram and Threads load here in a moment.'); return; }
  if (R.error) {
    el.view.innerHTML = /could not find the table|does not exist|schema cache/i.test(R.error)
      ? emptyHTML('Results', 'Results need their database setup', 'Run supabase/migrations/20261018000100_social_results.sql in the Supabase SQL Editor, then reload this page. supabase/README.md walks through connecting Instagram and Threads.')
      : emptyHTML('Connection', 'Results could not load', `${esc(R.error)} Reload the page to try again.`, '<div class="btns"><button class="btn" data-act="reload">Reload</button></div>');
    return;
  }
  const rg = resultsRange();
  const plats = resultsPlatforms();
  const start = calendarStart();
  const head = `<div class="rhead"><div><p class="eyebrow">Instagram and Threads</p><h2>Results</h2><p class="csub">Numbers come in every night and match posts to the calendar by date.</p></div>
    ${R.accounts.length ? '<button class="btn" data-act="r-refresh">Refresh now</button>' : ''}</div>`;
  const notice = R.notice ? `<div class="${R.notice.ok ? 'ok' : 'note'} rnote" role="status"><p>${esc(R.notice.text)}</p><button class="btn small quiet" data-act="r-notice-close">Dismiss</button></div>` : '';
  const accounts = `${behindHTML()}<div class="accts">${SOCIAL.map(accountHTML).join('')}</div>`;
  if (!R.posts.length) {
    el.view.innerHTML = `<div class="results">${head}${notice}${accounts}${R.accounts.length
      ? (R.accounts.some((a) => syncHealth(a).state !== 'ok')
        ? emptyHTML('Results', 'No numbers have come in yet', 'The account cards above say why.')
        : emptyHTML('Results', 'The first sync is on its way', 'Posts and their numbers show up here in a minute or two. Reload the page to check.', '<div class="btns"><button class="btn" data-act="reload">Reload</button></div>'))
      : emptyHTML('Results', "Connect the chapter's accounts", 'Choose Connect for Instagram and Threads and sign in as @gil1906. Every night the calendar brings in each post with its views, likes, comments, shares, and saves, plus the follower count, and matches posts to the calendar by date.')}</div>`;
    return;
  }
  const filters = `<div class="rfilters">
    <div class="fgroup" role="group" aria-label="Period"><span>Period</span>${[['30', '30 days'], ['90', '90 days'], ['cal', `Since ${fmt(start, { month: 'short', day: 'numeric' })}`], ['all', 'All']].map(([v, l]) => seg('r-period', 'period', v, l, R.period)).join('')}</div>
    <div class="fgroup" role="group" aria-label="Platform"><span>Platform</span>${[['all', 'Both'], ['instagram', 'Instagram'], ['threads', 'Threads']].map(([v, l]) => seg('r-platform', 'platform', v, l, R.platform)).join('')}</div>
    <div class="fgroup" role="group" aria-label="Rank by"><span>Rank by</span>${[['views', 'Views'], ['interactions', 'Interactions']].map(([v, l]) => seg('r-measure', 'measure', v, l, R.measure)).join('')}</div>
  </div>`;
  const list = postsIn(rg.from, rg.to, plats);
  const prev = rg.days ? postsIn(iso(addDays(parse(rg.from), -rg.days)), iso(addDays(parse(rg.from), -1)), plats) : [];
  const views = total(list, (s) => s.views), viewed = known(list, (s) => s.views).length;
  const acts = total(list, (s) => s.interactions);
  const latest = plats.map((k) => R.followers.filter((f) => f.platform === k && f.day <= rg.to).at(-1)).filter(Boolean);
  const firsts = plats.map((k) => R.followers.find((f) => f.platform === k && f.day >= rg.from)).filter(Boolean);
  const fNow = total(latest, (f) => f.followers), fThen = total(firsts, (f) => f.followers);
  const kpis = `<div class="kpis">
    ${kpiHTML('Posts', fmtNum(list.length), [{ text: `${fmtNum(list.filter((s) => s.postId).length)} on the calendar` }])}
    ${kpiHTML('Views', fmtCompact(views), [prev.length ? changeNote(views, total(prev, (s) => s.views), rg.days) : null])}
    ${kpiHTML('Average views', viewed ? fmtCompact(views / viewed) : '0', [{ text: 'per post' }])}
    ${kpiHTML('Interactions', fmtCompact(acts), [prev.length ? changeNote(acts, total(prev, (s) => s.interactions), rg.days) : null])}
    ${kpiHTML('Followers', latest.length ? fmtCompact(fNow) : 'None yet', [latest.length && firsts.length && fNow !== fThen
      ? { dir: fNow > fThen ? 'up' : 'down', text: `${fNow > fThen ? 'Up' : 'Down'} ${fmtNum(Math.abs(fNow - fThen))} since ${fmt(firsts[0].day, { month: 'short', day: 'numeric' })}` } : null])}
  </div>`;
  const body = list.length
    ? `${kpis}<div class="cards">${followersCard(rg, plats)}${monthsCard(rg, plats)}</div>${performCards(rg, plats)}<div class="cards">${topCard(rg, plats)}${unmatchedCard(plats)}</div>`
    : `${emptyHTML('Results', 'No posts in this period', 'Try a longer period or the other platform.')}<div class="cards">${unmatchedCard(plats)}</div>`;
  el.view.innerHTML = `<div class="results">${head}${notice}${accounts}${filters}${body}</div>`;
  drawCharts(el.view);
}

// The calendar posts a platform post could belong to: two weeks either side, nearest first.
function matchChoices(s) {
  const day = parse(s.day);
  const near = S.posts.filter((p) => Math.abs(daysBetween(s.day, p.date)) <= 14)
    .sort((a, b) => Math.abs(daysBetween(s.day, a.date)) - Math.abs(daysBetween(s.day, b.date)) || a.date.localeCompare(b.date));
  const cur = s.postId && S.postsById.get(s.postId);
  if (cur && !near.includes(cur)) near.unshift(cur);
  return { day, near };
}

function socialView(key) {
  const s = S.results.posts.find((x) => socialKey(x) === key);
  if (!s) return '';
  const sp = SOC[s.platform];
  const cal = s.postId && S.postsById.get(s.postId);
  const status = cal ? (s.matchSource === 'manual' ? 'Matched by hand to' : 'Matched by date to')
    : s.matchSource === 'none' ? 'Marked as not on the calendar.' : 'Not matched to a calendar post yet.';
  const metric = (label, v) => (v === null || v === undefined ? '' : `<div><dt>${esc(label)}</dt><dd>${esc(fmtNum(v))}</dd></div>`);
  const { near } = matchChoices(s);
  const options = `<option value="">Choose a calendar post</option>${near.map((p) => `<option value="${esc(p.id)}"${p.id === s.postId ? ' selected' : ''}>${esc(`${fmt(p.date, { month: 'short', day: 'numeric' })}: ${p.title}${p.platforms.includes(s.platform) ? '' : ` (not set for ${sp.label})`}`)}</option>`).join('')}`;
  return `${drawerHead(esc(`${sp.label} · ${postedText(s.postedAt)}`), cal ? cal.title : `${sp.label} post`)}
  <div class="dbody">
    ${s.caption ? `<div class="block"><h4>${s.platform === 'threads' ? 'Text' : 'Caption'}</h4><div class="caption">${esc(s.caption)}</div></div>` : ''}
    ${s.permalink ? `<p class="m0"><a href="${esc(s.permalink)}" target="_blank" rel="noopener">Open on ${esc(sp.label)}</a></p>` : ''}
    <dl class="metrics">${metric('Views', s.views)}${metric('Reach', s.reach)}${metric('Likes', s.likes)}${metric(sp.talk, s.platform === 'threads' ? s.replies : s.comments)}${metric('Shares', s.shares)}${metric('Saves', s.saves)}${metric('Reposts', s.reposts)}${metric('Quotes', s.quotes)}${metric('Interactions', s.interactions)}</dl>
    <div class="block"><h4>Calendar post</h4>
      <div class="resline">${esc(status)}${cal ? ` <button type="button" class="btn small link" data-act="post" data-id="${esc(cal.id)}">${esc(cal.title)}</button>` : ''}</div>
      ${fieldHTML('gc-social-post', 'Match it to', `<select id="gc-social-post" name="gc-social-post">${options}</select>`, `Calendar posts from two weeks either side of ${esc(fmt(s.day, { month: 'short', day: 'numeric' }))}.`)}
      <div class="btnrow"><button type="button" class="btn small primary" data-act="social-save" data-id="${esc(key)}">Save match</button>
        ${s.matchSource !== 'none' ? `<button type="button" class="btn small" data-act="social-none" data-id="${esc(key)}">Not on the calendar</button>` : ''}
        ${s.matchSource === 'manual' || s.matchSource === 'none' ? `<button type="button" class="btn small quiet" data-act="social-auto" data-id="${esc(key)}">Match by date instead</button>` : ''}</div>
    </div>
  </div>
  <div class="dfoot"><button type="button" class="btn" data-act="close">Close</button></div>`;
}

// What a calendar post did on Instagram and Threads, inside its drawer, for the media team.
function postResultsBlock(p) {
  if (!isStaff() || !S.results.loaded) return '';
  const matched = S.results.posts.filter((s) => s.postId === p.id);
  if (!matched.length) return '';
  return `<div class="block"><h4>Results</h4>${matched.map((s) => `<div class="resline">${lineKey(s.platform)}${s.views !== null ? `<span><b>${esc(fmtNum(s.views))}</b> views</span>` : ''}${s.interactions !== null ? `<span><b>${esc(fmtNum(s.interactions))}</b> interactions</span>` : ''}<button type="button" class="btn small link" data-act="social" data-id="${esc(socialKey(s))}">Details</button></div>`).join('')}</div>`;
}

async function connectSocial(platform, button) {
  if (!SOC[platform]) return;
  if (button) button.disabled = true;
  try {
    const res = await api.socialConnect(platform, location.origin + location.pathname);
    if (res && res.url) { location.assign(res.url); return; }
    S.results.notice = { ok: true, text: `${SOC[platform].label} is connected (demo).` };
    S.results.confirm = '';
    await loadResults();
    renderMain();
  } catch (e) {
    toast(e.message);
    if (button) button.disabled = false;
  }
}
async function disconnectSocial(platform) {
  try { await api.socialDisconnect(platform); } catch (e) { toast(e.message); return; }
  S.results.confirm = '';
  toast(`${SOC[platform].label} disconnected. Its numbers so far stay.`);
  await loadResults();
  renderMain();
}
async function syncNow(button) {
  if (button) button.disabled = true;
  let res;
  try { res = await api.socialSyncNow(); } catch (e) { toast(e.message); if (button) button.disabled = false; return; }
  toast(res.message);
  if (button) button.disabled = false;
  if (res.ok) reloadResultsSoon([20000, 60000]);
}
async function saveMatch(key, mode) {
  const s = S.results.posts.find((x) => socialKey(x) === key);
  if (!s) return;
  let postId = null;
  if (mode === 'manual') {
    const pick = $('#gc-social-post', el.drawer);
    postId = pick ? pick.value : '';
    if (!postId) { toast('Choose the calendar post it belongs to.'); if (pick) pick.focus(); return; }
  }
  try { await api.socialSetMatch(s.platform, s.mediaId, postId, mode === 'auto'); } catch (e) { toast(e.message); return; }
  await loadResults();
  renderMain();
  if (S.drawer) drawDrawer(false);
  toast(mode === 'manual' ? `Matched to ${S.postsById.get(postId)?.title || 'the calendar post'}` : mode === 'none' ? 'Marked as not on the calendar' : 'Matching by date again');
}
function resultsControl(prop, value, storeKey) {
  S.results[prop] = value;
  if (storeKey) store.set(storeKey, value);
  renderMain();
  const again = el.view.querySelector(`[data-act="r-${prop}"][data-${prop}="${CSS.escape(value)}"]`);
  if (again) again.focus();
}

// ---------------------------------------------------------------- media playbook (media team)
// One PDF, kept in the private calendar-files bucket under docs/ and opened through a link that
// lasts an hour. The bucket's rules let only the media team reach it, so chairs and Brothers get
// neither the tab nor the file. The media team adds the file here and replaces it the same way.
const LINK_MS = 50 * 60 * 1000;
const playbookAdded = (ts) => { const d = new Date(ts); return ts && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : ''; };
const redrawPlaybook = () => { if (S.view === 'playbook') renderMain(); };

// Finds the newest playbook file and makes the link that opens it. A second call while one is
// under way gets the same answer.
let playbookLoading = null;
function loadPlaybook() {
  const P = S.playbook;
  if (!canPlaybook()) return Promise.resolve();
  if (P.loading && playbookLoading) return playbookLoading;
  P.loading = true;
  playbookLoading = (async () => {
    try {
      const file = await api.playbook();
      let url = '';
      if (file) url = (await api.fileUrls([file.path]))[file.path] || '';
      P.file = file;
      P.url = url;
      P.urlAt = Date.now();
      P.error = file && !url ? 'The playbook is in storage, but the link to open it could not be made.' : '';
    } catch (e) {
      P.error = e.message || 'The playbook could not load.';
    }
    P.loaded = true;
    P.loading = false;
  })();
  return playbookLoading;
}

// The file picker stays outside the view: the view is redrawn on every background refresh, and a
// picker redrawn while someone is choosing a file would lose the file.
const playbookPick = document.createElement('input');
playbookPick.type = 'file';
playbookPick.accept = 'application/pdf,.pdf';
playbookPick.id = 'gc-playbook-file';
playbookPick.hidden = true;
playbookPick.tabIndex = -1;
playbookPick.setAttribute('aria-hidden', 'true');
playbookPick.addEventListener('change', () => {
  const [picked] = playbookPick.files;
  playbookPick.value = '';
  if (picked) savePlaybook(picked);
});
(el.view.closest('.gc') || document.body).appendChild(playbookPick);

async function savePlaybook(picked) {
  const P = S.playbook;
  if (!canPlaybook() || P.busy) return;
  const type = typeOf(picked);
  const refuse = (why) => { P.problem = why; redrawPlaybook(); };
  if (type !== 'application/pdf') return refuse(`${picked.name} isn't a PDF. Save the playbook as a PDF and add that.`);
  if (picked.size > PLAYBOOK.maxBytes) return refuse(`${picked.name} is over 50 MB. Save a smaller PDF and add that.`);
  const replacing = !!P.file;
  P.busy = true;
  P.problem = '';
  redrawPlaybook();
  try {
    await api.playbookUpload(type === picked.type ? picked : new File([picked], picked.name, { type }));
    // A load that began before the upload would still show the earlier file, so let it finish first.
    if (P.loading && playbookLoading) await playbookLoading;
    await loadPlaybook();
    toast(replacing ? 'Playbook replaced. The media team sees the new file now.' : 'Playbook added. The media team can open it from this tab.');
  } catch (e) {
    P.problem = e.message || 'The playbook could not upload. Try again.';
  }
  // A different person may have signed in on this page while the file was on its way.
  if (S.playbook !== P) return;
  P.busy = false;
  redrawPlaybook();
  const again = el.view.querySelector('[data-act="playbook-pick"]');
  if (again && S.view === 'playbook') again.focus();
}

function renderPlaybook() {
  const P = S.playbook;
  if (!P.loaded) {
    el.view.innerHTML = emptyHTML('Media playbook', 'Getting the playbook', 'The file shows here in a moment.');
    if (!P.loading && canPlaybook()) loadPlaybook().then(redrawPlaybook);
    return;
  }
  const head = `<div class="rhead"><div><p class="eyebrow">Media team only</p><h2>Media playbook</h2>
    <p class="csub">How the chapter plans, pitches, and tracks its press coverage. Chairs and Brothers don't see this tab or the file.</p></div></div>`;
  const problem = P.problem ? `<p class="hint bad" role="alert">${esc(P.problem)}</p>` : '';
  const pick = (label, primary) => `<button class="btn${primary ? ' primary' : ''}" data-act="playbook-pick"${P.busy ? ' disabled' : ''}>${P.busy ? 'Uploading' : label}</button>`;
  if (P.error) {
    el.view.innerHTML = `<div class="results pbook">${head}${emptyHTML('Connection', 'The playbook could not load', esc(P.error), '<div class="btns"><button class="btn" data-act="playbook-retry">Try again</button></div>')}</div>`;
    return;
  }
  if (!P.file) {
    el.view.innerHTML = `<div class="results pbook">${head}${emptyHTML('Media playbook', 'No playbook here yet', 'Add the PDF, and everyone on the media team can open it from this tab.', `<div class="btns">${pick('Add the PDF', true)}</div>${problem}`)}</div>`;
    return;
  }
  const added = playbookAdded(P.file.addedAt);
  // A link from storage takes the name to save the file under; the demo's link is a blob.
  const save = P.url.startsWith('blob:') ? P.url : `${P.url}${P.url.includes('?') ? '&' : '?'}download=${encodeURIComponent(PLAYBOOK.download)}`;
  el.view.innerHTML = `<div class="results pbook">${head}
    <div class="card pbook-file">
      <div class="pbook-top"><span class="filekind">PDF</span>
        <div><h3>${esc(PLAYBOOK.title)}</h3><p class="csub">${esc(fmtSize(P.file.size))}${added ? ` · Added ${esc(added)}` : ''}</p></div></div>
      <div class="btns">
        <a class="btn primary" href="${esc(P.url)}" target="_blank" rel="noopener">Open the playbook</a>
        <a class="btn" href="${esc(save)}" download="${esc(PLAYBOOK.download)}">${ICON.down}Download</a>
        ${pick('Replace the file', false)}
      </div>
      ${problem}
      <p class="hint">The file stays in the calendar's private storage. Replacing it removes the earlier file.</p>
    </div>
  </div>`;
  // The link runs out after an hour. A redraw past 50 minutes makes a new one.
  if (!P.loading && !P.busy && Date.now() - P.urlAt > LINK_MS) loadPlaybook().then(redrawPlaybook);
}

// ---------------------------------------------------------------- media contacts (media team)
// The outlets the chapter pitches: a table only the media team can read, written through database
// functions. The list comes in through Import, from the chapter's workbook, and is never in this
// repository. Chairs and Brothers get neither the tab nor the rows.
const redrawContacts = () => { if (S.view === 'contacts') renderMain(); };
const longDay = (d) => fmt(d, { month: 'long', day: 'numeric', year: 'numeric' });
const CONTACTS_SETUP = 'Run supabase/migrations/20261217000100_media_contacts.sql in the Supabase SQL Editor, then reload this page.';

// A second call while one is under way gets the same answer.
let contactsLoading = null;
function loadContacts() {
  const K = S.contacts;
  if (!canContacts()) return Promise.resolve();
  if (K.loading && contactsLoading) return contactsLoading;
  K.loading = true;
  contactsLoading = (async () => {
    try {
      K.rows = sortContacts(await api.contacts());
      K.error = '';
    } catch (e) {
      // A refresh that fails leaves the list on the page as it is. Only a first load shows the reason.
      if (!K.loaded) K.error = e.message || 'The contacts could not load.';
    }
    K.loaded = true;
    K.loading = false;
  })();
  return contactsLoading;
}

const contactsShown = () => S.contacts.rows.filter((c) => contactMatches(c, S.contacts.f));
const contactFiltersOn = () => { const f = S.contacts.f; return !!(f.q || f.tier || f.place || f.beat || f.status || f.black); };

function contactCardHTML(c) {
  const st = CONTACT_STATUS[c.status] || CONTACT_STATUS.unchecked;
  // Each address in the cell becomes a link; the words around them stay as they are.
  const mail = String(c.emails || '').split(/([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/gi).map((p, i) => (i % 2 ? `<a href="mailto:${esc(p)}">${esc(p)}</a>` : esc(p))).join('');
  const tel = telHref(c.phone);
  const site = safeUrl(c.website);
  const socials = [['X', c.x], ['Instagram', c.instagram], ['Facebook', c.facebook]].map(([label, u]) => [label, safeUrl(u)]).filter(([, u]) => u);
  const way = (label, html) => (html ? `<dt>${label}</dt><dd>${html}</dd>` : '');
  const checked = c.checkedOn ? `Checked ${esc(longDay(c.checkedOn))}.` : '';
  const src = safeUrl(c.source);
  const source = src ? ` <a href="${esc(src)}" target="_blank" rel="noopener">Source</a>` : (c.source ? ` Source: ${esc(c.source)}` : '');
  return `<li class="card contact" data-contact="${esc(c.id)}">
    <div class="contact-head"><h3>${esc(c.outlet)}</h3><button class="btn small quiet" data-act="contact-edit" data-id="${esc(c.id)}" aria-label="Edit ${esc(c.outlet)}">Edit</button></div>
    <div class="tags">${c.tier ? `<span class="tier">Tier ${esc(c.tier)}</span>` : ''}<span class="pill cs-${esc(c.status)}">${esc(st.label)}</span>${c.blackOwned ? '<span class="tag">Black-owned or centric</span>' : ''}</div>
    ${c.kind || c.reach ? `<p class="csub">${esc([c.kind, c.reach].filter(Boolean).join(' · '))}</p>` : ''}
    <dl class="ways">
      ${way('Email', mail)}
      ${way('Phone', c.phone ? (tel ? `<a href="${esc(tel)}">${esc(c.phone)}</a>` : esc(c.phone)) : '')}
      ${way('Web', site ? `<a href="${esc(site)}" target="_blank" rel="noopener">${esc(site.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').slice(0, 48))}</a>` : '')}
      ${way('Social', socials.map(([label, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${label}</a>`).join(' · '))}
      ${way('Beats', esc(c.beats))}
    </dl>
    ${c.pitchNotes ? `<p class="pitch">${esc(c.pitchNotes)}</p>` : ''}
    ${checked || c.checkNotes || source ? `<p class="hint">${checked}${c.checkNotes ? ` ${esc(c.checkNotes)}` : ''}${source}</p>` : ''}
  </li>`;
}

// The count and the cards. Typing in the search box redraws only this part, so the box keeps its place.
function contactListHTML() {
  const K = S.contacts, shown = contactsShown();
  const count = contactFiltersOn() ? `Showing ${shown.length} of ${plural(K.rows.length, 'outlet')}.` : `${plural(K.rows.length, 'outlet')}, Tier A first.`;
  const list = shown.length
    ? `<ul class="clist">${shown.map(contactCardHTML).join('')}</ul>`
    : emptyHTML('Media contacts', 'No outlet matches', 'Change the search or the filters to see more.', '<div class="btns"><button class="btn" data-act="c-clear">Clear the filters</button></div>');
  return `<p class="csub" id="gc-ccount" role="status">${esc(count)}</p>${list}`;
}
// The page then matches what a full redraw would draw, so the next one has nothing to do.
function drawContactList() {
  const box = $('#gc-cresults', el.view);
  if (!box) return;
  box.innerHTML = contactListHTML();
  contactsDrew = contactsHTML();
}

// How much of the list is confirmed, and when the playbook's quarterly re-check falls due.
function contactSummaryHTML() {
  const rows = S.contacts.rows;
  const parts = CONTACT_STATUSES.map((s) => [rows.filter((c) => c.status === s.key).length, s.label.toLowerCase()]).filter(([n]) => n).map(([n, l]) => `${n} ${l}`);
  const dates = rows.map((c) => c.checkedOn).filter((d) => parse(d)).sort();
  let check = 'No outlet has a check on record yet. The playbook calls for a re-check every quarter.', late = false;
  if (dates.length) {
    const due = parse(dates[0]);
    due.setMonth(due.getMonth() + 3);
    late = iso(due) < todayISO();
    check = `The oldest check on the list is from ${longDay(dates[0])}. The playbook calls for a re-check every quarter, so ${late ? 'one is due now' : `the next is due by ${longDay(iso(due))}`}.`;
  }
  return `<p class="${late ? 'note' : 'csum'}" id="gc-csum"><b>${esc(plural(rows.length, 'outlet'))}:</b> ${esc(parts.join(', '))}. ${esc(check)}</p>`;
}

function contactFiltersHTML() {
  const K = S.contacts, f = K.f;
  const places = PLACES.filter((p) => K.rows.some((c) => placesIn(c.reach).includes(p)));
  const beats = [...new Map(K.rows.flatMap((c) => beatsIn(c.beats)).map((b) => [b.toLowerCase(), b])).values()].sort((a, b) => a.localeCompare(b));
  // A filter whose choice left the list, after an edit or an import, lets go.
  if (f.place && !places.includes(f.place)) f.place = '';
  if (f.beat && !beats.some((b) => b.toLowerCase() === f.beat.toLowerCase())) f.beat = '';
  const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
  return `<div class="rfilters cfilters">
    <div class="search"><label class="sr" for="gc-cq">Search contacts</label><input id="gc-cq" type="search" placeholder="Search outlets, beats, and notes" autocomplete="off" value="${esc(f.q)}"></div>
    <div class="fgroup" role="group" aria-label="Tier"><span>Tier</span>${[['', 'All'], ...TIERS.map((t) => [t.key, t.key])].map(([v, l]) => seg('c-tier', 'tier', v, l, f.tier)).join('')}</div>
    <div class="selects">
      <label class="sr" for="gc-c-place">Borough or reach</label><select id="gc-c-place">${opt('', 'Everywhere', f.place)}${places.map((p) => opt(p, p, f.place)).join('')}</select>
      <label class="sr" for="gc-c-beat">Beat</label><select id="gc-c-beat">${opt('', 'All beats', f.beat)}${beats.map((b) => opt(b, b, f.beat)).join('')}</select>
      <label class="sr" for="gc-c-status">Status</label><select id="gc-c-status">${opt('', 'Any status', f.status)}${CONTACT_STATUSES.map((s) => opt(s.key, s.label, f.status)).join('')}</select>
      <button class="seg mini" data-act="c-black" aria-pressed="${f.black}">Black-owned or centric</button>
    </div>
  </div>`;
}

// What a chosen spreadsheet holds, before anything is saved.
function contactImportHTML() {
  const imp = S.contacts.importing;
  if (!imp) return '';
  const close = `<button class="btn quiet" data-act="contacts-import-cancel">${imp.error ? 'Close' : 'Cancel'}</button>`;
  if (imp.error) {
    return `<div class="card cimport" role="region" aria-label="Import"><h3>${esc(imp.name)}</h3><p class="hint bad" role="alert">${esc(imp.error)}</p>
      <div class="btns"><button class="btn" data-act="contacts-import">Choose another file</button>${close}</div></div>`;
  }
  // What the file would do to the list: the outlets it adds, and for each one already there, the
  // fields it would change. An older copy of the workbook shows up here before it overwrites anything.
  const byName = new Map(S.contacts.rows.map((c) => [c.outlet.toLowerCase(), c]));
  const known = imp.rows.map((r) => [byName.get(r.outlet.toLowerCase()), r]).filter(([cur]) => cur);
  const changed = known.map(([cur, r]) => [cur.outlet, contactChanges(cur, r)]).filter(([, fields]) => fields.length);
  const update = known.length, add = imp.rows.length - update;
  const found = `<p>${esc(plural(imp.rows.length, 'outlet'))} found: ${add} to add${update ? `, ${update} already on the list (${changed.length || 'none'} would change)` : ''}.</p>`;
  const unused = `${imp.unknown.length ? `<p class="hint">Columns not used: ${esc(imp.unknown.join(', '))}.</p>` : ''}${imp.windows
    ? '<p class="hint">This file is not saved as UTF-8, so it was read as Windows text. If an accent or a dash comes out wrong on the list, save the sheet as CSV UTF-8 and import it again.</p>' : ''}`;
  const fold = (title, items) => (items.length ? `<details><summary>${esc(title)}</summary><ul>${items.map(([who, what]) => `<li><b>${esc(who)}:</b> ${esc(what)}</li>`).join('')}</ul></details>` : '');
  const notes = fold(`${plural(imp.notes.length, 'note')} on what was read`, imp.notes);
  if (!add && !changed.length) {
    return `<div class="card cimport" role="region" aria-label="Import"><h3>${esc(imp.name)}</h3>${found}
      <p>The list already matches this file, so there is nothing to import.</p>${unused}${notes}
      <div class="btns"><button class="btn" data-act="contacts-import">Choose another file</button><button class="btn quiet" data-act="contacts-import-cancel">Close</button></div></div>`;
  }
  return `<div class="card cimport" role="region" aria-label="Import">
    <h3>Import ${esc(imp.name)}</h3>
    ${found}
    ${fold(`What would change on the list (${plural(changed.length, 'outlet')})`, changed.map(([who, fields]) => [who, fields.join(', ')]))}
    ${unused}
    ${notes}
    ${imp.problem ? `<p class="hint bad" role="alert">${esc(imp.problem)}</p>` : ''}
    <div class="btns"><button class="btn primary" data-act="contacts-import-run"${imp.busy ? ' disabled' : ''}>${imp.busy ? 'Importing' : `Import ${esc(plural(imp.rows.length, 'outlet'))}`}</button>${close}</div>
  </div>`;
}

// Everything the tab shows once the list has loaded, from what the page holds now.
function contactsHTML() {
  const K = S.contacts;
  const head = (extra = '') => `<div class="rhead"><div><p class="eyebrow">Media team only</p><h2>Media contacts</h2>
    <p class="csub">The outlets the chapter pitches. Chairs and Brothers don't see this tab or the list.</p></div>${extra}</div>`;
  if (K.error) {
    return `<div class="results contacts">${head()}${NOT_SET_UP.test(K.error)
      ? emptyHTML('Media contacts', 'Contacts need their database setup', CONTACTS_SETUP)
      : emptyHTML('Connection', 'The contacts could not load', esc(K.error), '<div class="btns"><button class="btn" data-act="contacts-retry">Try again</button></div>')}</div>`;
  }
  const actions = `<div class="btns"><button class="btn primary" data-act="contact-add">${ICON.plus}Add a contact</button><button class="btn" data-act="contacts-import">Import a spreadsheet</button>${K.rows.length ? `<button class="btn" data-act="contacts-download">${ICON.down}Download CSV</button>` : ''}</div>`;
  if (!K.rows.length) return `<div class="results contacts">${head(actions)}${contactImportHTML()}${K.importing ? '' : emptyHTML('Media contacts', 'No contacts here yet', "Save the Contacts sheet of the chapter's workbook as a CSV and import it, or add outlets one at a time.")}</div>`;
  return `<div class="results contacts">${head(actions)}${contactImportHTML()}${contactSummaryHTML()}${contactFiltersHTML()}<div id="gc-cresults">${contactListHTML()}</div></div>`;
}

// What the tab last drew. A redraw that would change nothing is skipped, so a refresh in the
// background leaves the page as it is: the words someone is copying stay selected, an open list
// of notes stays open, and the keyboard keeps its place.
let contactsDrew = '';
function renderContacts() {
  const K = S.contacts;
  if (!K.loaded) {
    contactsDrew = '';
    el.view.innerHTML = emptyHTML('Media contacts', 'Getting the contacts', 'The list shows here in a moment.');
    if (!K.loading && canContacts()) loadContacts().then(redrawContacts);
    return;
  }
  const html = contactsHTML(), there = el.view.firstElementChild;
  if (html === contactsDrew && there && there.classList.contains('contacts')) return;
  // A redraw replaces the search box. If someone is typing in it, it keeps its focus and caret.
  const box = document.activeElement && document.activeElement.id === 'gc-cq' ? document.activeElement : null;
  const caret = box ? [box.selectionStart, box.selectionEnd] : null;
  contactsDrew = html;
  el.view.innerHTML = html;
  if (caret) {
    const again = $('#gc-cq', el.view);
    if (again) { again.focus({ preventScroll: true }); try { again.setSelectionRange(caret[0], caret[1]); } catch { /* a search box some browsers give no caret */ } }
  }
}

// Sets one filter from a button and puts focus back on the button, which the redraw replaced.
function contactFilter(change, selector) {
  change(S.contacts.f);
  redrawContacts();
  const again = selector && el.view.querySelector(selector);
  if (again) again.focus();
}

// The file picker stays outside the view, for the reason the playbook's does.
const contactsPick = document.createElement('input');
contactsPick.type = 'file';
contactsPick.accept = '.csv,text/csv';
contactsPick.id = 'gc-contacts-file';
contactsPick.hidden = true;
contactsPick.tabIndex = -1;
contactsPick.setAttribute('aria-hidden', 'true');
contactsPick.addEventListener('change', () => {
  const [picked] = contactsPick.files;
  contactsPick.value = '';
  if (picked) readContactsFile(picked);
});
(el.view.closest('.gc') || document.body).appendChild(contactsPick);

async function readContactsFile(file) {
  const K = S.contacts;
  if (!canContacts()) return;
  const name = String(file.name || 'spreadsheet').slice(0, 120);
  const show = (imp) => {
    if (S.contacts !== K) return;
    K.importing = { name, rows: [], notes: [], unknown: [], error: '', problem: '', busy: false, windows: false, ...imp };
    redrawContacts();
    const next = el.view.querySelector('.cimport .btn');
    if (next && S.view === 'contacts') next.focus();
  };
  if (/\.(xlsx|xlsm|xls|numbers|ods)$/i.test(name)) return show({ error: 'That is a spreadsheet workbook. Open it, go to its Contacts sheet, and save that sheet as a CSV: File, then Save As or Download, then CSV. Then import the CSV.' });
  if (file.size > 2 * 1024 * 1024) return show({ error: 'That file is over 2 MB, more than a contacts list holds. Save only the Contacts sheet as a CSV.' });
  let sheet;
  try { sheet = sheetText(await file.arrayBuffer()); } catch { return show({ error: 'That file could not be read. Try saving the CSV again.' }); }
  return show({ ...readContactSheet(parseCsv(sheet.text)), windows: sheet.windows });
}

async function runContactsImport() {
  const K = S.contacts, imp = K.importing;
  if (!imp || imp.error || imp.busy || !canContacts()) return;
  imp.busy = true;
  imp.problem = '';
  redrawContacts();
  try {
    const done = await api.importContacts(imp.rows);
    // A load that began before the import would still show the earlier list, so let it finish first.
    if (K.loading && contactsLoading) await contactsLoading;
    await loadContacts();
    if (S.contacts !== K) return;
    K.importing = null;
    toast(`Imported: ${done.added} added, ${done.updated} updated.${done.unchanged ? ` ${done.unchanged} already matched.` : ''}`);
  } catch (e) {
    if (S.contacts !== K) return;
    imp.busy = false;
    imp.problem = NOT_SET_UP.test(e.message || '') ? `Contacts need their database setup. ${CONTACTS_SETUP}` : (e.message || 'The import did not go through. Try again.');
  }
  redrawContacts();
  const next = el.view.querySelector('.cimport .btn, [data-act="contacts-import"]');
  if (next && S.view === 'contacts') next.focus();
}

// The form's boxes, by the field each one fills.
const CONTACT_INPUT = {
  outlet: 'k-outlet', kind: 'k-kind', reach: 'k-reach', emails: 'k-emails', phone: 'k-phone', website: 'k-website', pitchNotes: 'k-pitch',
  tier: 'k-tier', blackOwned: 'k-black', beats: 'k-beats', x: 'k-x', instagram: 'k-instagram', facebook: 'k-facebook', status: 'k-status',
  checkedOn: 'k-checked', checkNotes: 'k-check-notes', source: 'k-source'
};

function contactForm(id) {
  const existing = id ? S.contacts.rows.find((c) => c.id === id) : null;
  const pre = existing || blankContact();
  return `<form class="dform" id="gc-form" data-kind="contact" data-id="${esc(existing ? existing.id : '')}" novalidate>
    ${drawerHead(existing ? 'Edit contact' : 'New contact', existing ? existing.outlet : 'Add a contact')}
    <div class="dbody">
      ${fieldHTML('k-outlet', 'Outlet', inputHTML('k-outlet', 'text', pre.outlet, 'required maxlength="120" data-autofocus'), '', true)}
      <div class="grid2">
        ${fieldHTML('k-kind', 'Type', inputHTML('k-kind', 'text', pre.kind, 'maxlength="120"'), 'For example: local newspaper, TV, nonprofit newsroom.')}
        ${fieldHTML('k-reach', 'Borough or reach', inputHTML('k-reach', 'text', pre.reach, 'maxlength="120"'), 'For example: Brooklyn, Citywide.')}
      </div>
      ${fieldHTML('k-emails', 'Email', inputHTML('k-emails', 'text', pre.emails, 'maxlength="300" autocomplete="off"'), 'One address, or several with semicolons between them.')}
      <div class="grid2">
        ${fieldHTML('k-phone', 'Phone', inputHTML('k-phone', 'text', pre.phone, 'maxlength="60" inputmode="tel" autocomplete="off"'))}
        ${fieldHTML('k-website', 'Website', inputHTML('k-website', 'url', pre.website, 'placeholder="https://"'))}
      </div>
      <div class="grid2">
        ${fieldHTML('k-tier', 'Priority tier', selectHTML('k-tier', [{ key: '', label: 'No tier' }, ...TIERS], pre.tier))}
        ${fieldHTML('k-beats', 'Beats', inputHTML('k-beats', 'text', pre.beats, 'maxlength="300"'), 'With commas between them: Community, Education.')}
      </div>
      <label class="tick"><input type="checkbox" id="k-black" name="k-black"${pre.blackOwned ? ' checked' : ''}><span>Black-owned or Black-centric outlet</span></label>
      ${fieldHTML('k-pitch', 'Pitch notes', areaHTML('k-pitch', pre.pitchNotes, 'maxlength="1000" class="ta-mid"'), 'What they cover and how they like to be pitched.')}
      <div class="grid3">
        ${fieldHTML('k-x', 'X', inputHTML('k-x', 'url', pre.x, 'placeholder="https://"'))}
        ${fieldHTML('k-instagram', 'Instagram', inputHTML('k-instagram', 'url', pre.instagram, 'placeholder="https://"'))}
        ${fieldHTML('k-facebook', 'Facebook', inputHTML('k-facebook', 'url', pre.facebook, 'placeholder="https://"'))}
      </div>
      <fieldset class="kcheck"><legend>The last check</legend>
        <div class="grid2">
          ${fieldHTML('k-status', 'Status', selectHTML('k-status', CONTACT_STATUSES, pre.status))}
          ${fieldHTML('k-checked', 'Date checked', inputHTML('k-checked', 'date', pre.checkedOn, `max="${todayISO()}"`), '<button type="button" class="btn link small" data-act="contact-today">Set to today</button>')}
        </div>
        ${fieldHTML('k-check-notes', 'What the check found', areaHTML('k-check-notes', pre.checkNotes, 'maxlength="2000" class="ta-short"'))}
        ${fieldHTML('k-source', 'Source', inputHTML('k-source', 'text', pre.source, 'maxlength="500"'), 'The page the details came from.')}
      </fieldset>
      <p class="err" id="gc-form-err" role="alert" hidden></p>
    </div>
    <div class="dfoot" id="gc-dfoot">
      ${existing ? `<button type="button" class="btn danger" data-act="delete-contact" data-id="${esc(existing.id)}">Delete</button><span class="spacer"></span>` : ''}
      <button type="button" class="btn quiet" data-act="close">Cancel</button>
      <button type="submit" class="btn primary">${existing ? 'Save changes' : 'Add contact'}</button>
    </div>
  </form>`;
}

function collectContact(form) {
  const c = { id: form.dataset.id || '' };
  for (const [key, id] of Object.entries(CONTACT_INPUT)) {
    const box = form.elements[id];
    c[key] = key === 'blackOwned' ? !!(box && box.checked) : oneLine(box ? box.value : '');
  }
  return c;
}

const CONTACT_GONE = /^That contact is no longer on the list\.$/;
function dropContact(id) {
  S.contacts.rows = S.contacts.rows.filter((c) => c.id !== id);
  redrawContacts();
  if (S.drawer && S.drawer.type === 'contact-edit') closeDrawer();
}

async function submitContact(form) {
  const d = collectContact(form);
  const [problem, field] = checkContact(d, todayISO());
  if (problem) return formError(problem, CONTACT_INPUT[field]);
  const K = S.contacts, existing = d.id ? K.rows.find((c) => c.id === d.id) : null;
  let saved;
  try { saved = await withBusy(form, () => api.saveContact(d)); } catch (e) {
    if (existing && CONTACT_GONE.test(e.message || '')) { toast(e.message); return dropContact(existing.id); }
    return formError(NOT_SET_UP.test(e.message || '') ? `Contacts need their database setup. ${CONTACTS_SETUP}` : e.message);
  }
  if (S.contacts !== K) return closeDrawer();
  K.rows = sortContacts([...K.rows.filter((c) => c.id !== saved.id), saved]);
  toast(existing ? 'Contact saved' : `${saved.outlet} added`);
  redrawContacts();
  closeDrawer();
}

async function deleteContact(id) {
  const K = S.contacts, c = K.rows.find((x) => x.id === id);
  const form = $('#gc-form', el.drawer);
  try { await withBusy(form || el.drawer, () => api.deleteContact(id)); } catch (e) {
    if (CONTACT_GONE.test(e.message || '')) { toast(e.message); return dropContact(id); }
    return formError(e.message);
  }
  toast(c ? `${c.outlet} removed` : 'Contact removed');
  dropContact(id);
}

// ---------------------------------------------------------------- guide
function renderGuide() {
  // Events, coverage, and assignments are left out until the database has them.
  const events = eventsOn() ? `<div>
      <h3>Events and coverage</h3>
      <p>An event is something the chapter is doing, with its date, time, and place. Events sit on the calendar beside the posts and carry a diamond in place of a category dot. An event is not a post: to get something posted, a chair still sends a request.</p>
      <ul>
        <li><b>Who adds them:</b> committee chairs and the media team, with Add event. An event shows on the calendar right away.</li>
        <li><b>Changing one:</b> a chair can change or delete the events he added. The media team can change any event.</li>
        <li><b>Asking for coverage:</b> tick the box that says you need the media committee to shoot the event, choose photos, video, or both, and say what to capture. The media team gets an email.</li>
        <li><b>What you see:</b> the event shows Needs coverage until someone is assigned. Then it shows Covered.</li>
      </ul>
    </div>
    <div>
      <h3>Assignments</h3>
      <p>The media team assigns posts and event coverage to people on the media committee. That is the media team itself, plus the Brothers the media team adds in Manage access.</p>
      <ul>
        <li><b>More than one person</b> can be on the same post or event, each with his own note.</li>
        <li><b>He gets an email</b> when he is assigned, if the calendar has his address. It comes from his Brother directory record, or from his login if he is on the media team.</li>
        <li><b>Finding yours:</b> anything you have is marked Assigned to you. Assigned to me, beside the filters, lists all of it.</li>
        <li><b>On the media committee:</b> a Brother keeps signing in with his name and PIN. He sees which events still need coverage, and he gets no media team powers.</li>
      </ul>
    </div>` : '';
  el.view.innerHTML = `<div class="guide">
    <h2>How it works</h2>
    <div>
      <h3>Requesting a post</h3>
      <p>Requests come from committee chairs. Brothers who want something posted go through their chair.</p>
      <ol>
        <li><b>Send it three weeks ahead.</b> Use Request a post. The form shows the earliest standard date as you pick one.</li>
        <li><b>The media team reviews it.</b> Your request shows New until someone looks at it.</li>
        <li><b>Answer any questions.</b> If it says Needs info, open it, read the note, and update the request.</li>
        <li><b>Watch it go out.</b> Approved requests appear on the calendar and move from Planned to Posted.</li>
      </ol>
    </div>
    <div>
      <h3>What to include</h3>
      <ul>
        <li><b>Final, curated photos or a finished flyer.</b> Upload them with the form (up to 10 files, 50 MB each), or share a Google Drive link for more or larger files. Send your best selects rather than a full camera roll.</li>
        <li><b>Who, what, when, and where,</b> plus any RSVP, ticket, or registration link.</li>
        <li><b>A draft caption if you have one.</b> The media team edits for voice and length.</li>
        <li><b>Handles to tag:</b> partners, venues, and speakers.</li>
      </ul>
    </div>
    ${events}
    <div>
      <h3>Why three weeks</h3>
      <p>Three weeks covers design, review, and scheduling across Instagram, Threads, X, gil1906.org, and Substack, with room for district or region approval when a flyer needs it. Shorter notice is still welcome; the media team will tell you whether it can run.</p>
      <h3>Photos of young people</h3>
      <p>For Alpha Academy, the Alpha Esquires scout troop, and any youth program, share photos only when a signed media release is on file for every young person shown. The request form asks you to confirm.</p>
    </div>
    <div>
      <h3>Signing in</h3>
      <ul>
        <li><b>First time:</b> choose Sign in, then First time here. Enter the chapter code from the media team, your first and last name, and a PIN of 4 to 6 digits.</li>
        <li><b>On another phone or computer:</b> choose I've signed in before and enter your name and PIN. You stay signed in on one device at a time, so the other one signs out.</li>
        <li><b>Forgot your PIN:</b> ask the media team to reset it.</li>
        <li><b>Committee chairs:</b> sign in like any brother, then the media team marks you as chair so you can send requests.</li>
        <li><b>Media team:</b> sign in with your email and password.</li>
      </ul>
      <h3 class="mt-gap">Who sees what</h3>
      <p>${eventsOn() ? "Only brothers who sign in can see the calendar. Brothers can view every post and event, and who is assigned to each. Committee chairs also send requests, attach files, follow their requests through review, and add their committee's events. The media team edits the calendar, reviews requests, assigns posts and coverage, decides who is a chair and who is on the media committee, sees how each post did on Instagram and Threads, and keeps the media playbook and the media contacts in their own tabs." : 'Only brothers who sign in can see the calendar. Brothers can view every post. Committee chairs also send requests, attach files, and follow their requests through review. The media team edits the calendar, reviews requests, decides who is a chair, sees how each post did on Instagram and Threads, and keeps the media playbook and the media contacts in their own tabs.'}</p>
      <p>For access or questions, contact ${esc(CONTACT)}.</p>
    </div>
    <div>
      <h3>Statuses</h3>
      <dl class="statuslist">${STATUSES.map((s) => `<dt>${pill(s.key)}</dt><dd>${esc(s.desc)}</dd>`).join('')}</dl>
    </div>
    <div>
      <h3>Categories</h3>
      <ul class="legend">${CATS.map((c) => `<li class="k-${c.key}"><i class="dot"></i><span><b>${esc(c.label)}.</b> ${esc(c.desc)}</span></li>`).join('')}
        ${eventsOn() ? '<li><i class="mark"></i><span><b>Events.</b> What the chapter is doing, added by chairs and the media team. An event has no category.</span></li>' : ''}</ul>
    </div>
    <div class="wide">
      <h3>The four national programs</h3>
      <ul>
        <li><b>Go-To-High-School, Go-To-College,</b> since 1922: finishing high school and college as a road to advancement. Alpha Academy carries it in Brooklyn.</li>
        <li><b>A Voteless People Is a Hopeless People,</b> since the 1930s: voter education, registration, and political awareness.</li>
        <li><b>Project Alpha,</b> with March of Dimes since 1980: young men ages 12 to 15 learn about responsibility, relationships, and health.</li>
        <li><b>Brother's Keeper:</b> quality of life for senior brothers, their spouses and widows, and neighbors who need support.</li>
      </ul>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- rail
function renderRail() {
  const legend = `<div class="panel"><h3>Categories</h3><ul class="legend">${CATS.map((c) => `<li class="k-${c.key}"><i class="dot"></i><span>${esc(c.label)}</span></li>`).join('')}${eventsOn() ? '<li><i class="mark"></i><span>Events</span></li>' : ''}</ul></div>`;
  if (!signedIn() || !S.loaded.posts) { el.rail.innerHTML = legend; return; }
  const t = todayISO(), horizon = iso(addDays(new Date(), 14));
  // One line in a rail list, for a post or an event.
  const upItem = (it) => (it.kind === 'event'
    ? `<li><button data-act="event" data-id="${esc(it.x.id)}"><span class="ud">${esc(fmt(it.date, { weekday: 'short', day: 'numeric' }))}</span><span class="ut"><i class="mark"></i><span>${esc(it.x.title)}${it.x.startTime ? ` <span class="tm">${esc(shortTime(it.x.startTime))}</span>` : ''}</span></span></button></li>`
    : `<li><button data-act="post" data-id="${esc(it.x.id)}"><span class="ud">${esc(fmt(it.date, { weekday: 'short', day: 'numeric' }))}</span><span class="ut k-${it.x.category}"><i class="dot"></i><span>${esc(it.x.title)}</span></span></button></li>`);
  const up = visibleItems().filter((it) => it.date >= t && it.date <= horizon);
  const weekEnd = iso(addDays(new Date(), 7));
  const thisWeek = S.posts.filter((p) => p.date >= t && p.date <= weekEnd).length;
  const waiting = S.posts.filter((p) => p.status === 'needs-info' && p.date >= t).length;
  let html = `<div class="panel"><h3>Next two weeks</h3>
    ${up.length ? `<ul class="up">${up.slice(0, 9).map(upItem).join('')}</ul>${up.length > 9 ? `<p class="mt8"><button class="btn small quiet" data-act="view" data-view="agenda">See all ${up.length} in Agenda</button></p>` : ''}`
      : `<p>${S.f.cover ? 'No event in the next two weeks is waiting on coverage.' : S.f.mine ? 'Nothing in the next two weeks is assigned to you.' : `Nothing in the next two weeks${filtersActive() ? ' with these filters' : ''}.`}</p>`}</div>`;
  // Assigned to you: for the media committee, and for anyone else who has something. It lists what is
  // still to come, whatever the filters say.
  if (eventsOn()) {
    const mineKeys = new Set(myAssignments().map((a) => (a.postId ? `post:${a.postId}` : `event:${a.eventId}`)));
    if (onMediaCommittee() || mineKeys.size) {
      const mine = [...S.events.map((x) => ({ kind: 'event', date: x.date, x })), ...S.posts.map((x) => ({ kind: 'post', date: x.date, x }))]
        .filter((it) => it.date >= t && mineKeys.has(`${it.kind}:${it.x.id}`)).sort((a, b) => a.date.localeCompare(b.date));
      html += `<div class="panel" id="gc-mine"><h3>Assigned to you</h3>
        ${mine.length ? `<ul class="up">${mine.slice(0, 5).map(upItem).join('')}</ul>${mineKeys.size > Math.min(mine.length, 5) ? `<p class="mt8"><button class="btn small quiet" data-act="work" data-work="mine" data-on="1">See everything assigned to you</button></p>` : ''}`
          : `<p>Nothing coming up is assigned to you.</p>${mineKeys.size ? '<p><button class="btn small quiet" data-act="work" data-work="mine" data-on="1">See what you had before</button></p>' : ''}`}</div>`;
    }
  }
  if (isStaff()) {
    const newCount = S.requests.filter((r) => r.status === 'new').length;
    const uncovered = eventsOn() ? S.events.filter(needsCover).length : 0;
    html += `<div class="panel"><h3>Desk</h3>
      <div class="stats"><div class="stat"><b>${thisWeek}</b><span>posts in 7 days</span></div><div class="stat"><b>${newCount}</b><span>new requests</span></div></div>
      <p>${waiting ? `${plural(waiting, 'upcoming post')} marked Needs info.` : 'No upcoming posts are waiting on info.'}</p>
      ${eventsOn() ? `<p id="gc-desk-cover">${uncovered ? `<button class="btn small link" data-act="work" data-work="cover" data-on="1">${uncovered === 1 ? '1 event needs coverage' : `${uncovered} events need coverage`}</button>` : 'No upcoming events are waiting on coverage.'}</p>` : ''}
      <button class="btn small" data-act="view" data-view="requests">Review requests</button></div>`;
  } else if (isChair()) {
    const mine = S.requests.filter(isMine);
    const ask = mine.filter((r) => r.status === 'needs-info').length;
    html += `<div class="panel"><h3>Your requests</h3>
      <p>${mine.length ? `${plural(mine.length, 'request')} sent${ask ? `, ${ask} waiting on your answer` : ''}.` : 'Send requests at least three weeks before your post date.'}</p>
      <button class="btn small primary" data-act="request-new">${ICON.plus}Request a post</button></div>`;
  } else {
    html += `<div class="panel"><h3>Requests</h3>
      <p>Requests come from committee chairs. To get something posted, talk to your chair.</p></div>`;
  }
  el.rail.innerHTML = html + legend;
}

// ---------------------------------------------------------------- drawer basics
function fieldHTML(id, label, control, hint = '', required = false) {
  return `<div class="field"><label for="${id}">${esc(label)}${required ? ' <span class="req-mark" aria-hidden="true">*</span>' : ''}</label>${control}${hint ? `<p class="hint" id="${id}-hint">${hint}</p>` : ''}</div>`;
}
const inputHTML = (id, type, value, attrs = '') => `<input id="${id}" name="${id}" type="${type}" value="${esc(value || '')}" ${attrs}>`;
const areaHTML = (id, value, attrs = '') => `<textarea id="${id}" name="${id}" ${attrs}>${esc(value || '')}</textarea>`;
const selectHTML = (id, opts, value, attrs = '') => `<select id="${id}" name="${id}" ${attrs}>${opts.map((o) => `<option value="${esc(o.key)}"${o.key === value ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
const checksHTML = (name, legend, opts, values) => `<fieldset class="field"><legend>${esc(legend)}</legend><div class="checks">${opts.map((o, i) => `<label class="check"><input type="checkbox"${i ? '' : ` id="${name}-first"`} name="${name}" value="${o.key}"${values.includes(o.key) ? ' checked' : ''}><span>${esc(o.label)}</span></label>`).join('')}</div></fieldset>`;
const linkLine = (label, url) => { const u = safeUrl(url); return u ? `<dt>${esc(label)}</dt><dd><a href="${esc(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https?:\/\//, '').slice(0, 60))}</a></dd>` : ''; };
// Committee choices, keeping a value that is no longer on the list so saving never changes it silently.
const committeeOpts = (current) => [...COMMITTEES, ...(current && !COMMITTEES.includes(current) ? [current] : [])].map((c) => ({ key: c, label: c }));

function drawerHead(eyebrow, title) {
  return `<div class="dhead"><div><p class="eyebrow">${eyebrow}</p><h2 id="gc-drawer-title" tabindex="-1">${esc(title)}</h2></div><button type="button" class="iconbtn" data-act="close" aria-label="Close">${ICON.close}</button></div>`;
}

// How to find a drawer's trigger again after the page has been redrawn underneath it, so focus can go
// back to the same button when the drawer closes.
function triggerSelector(t) {
  if (!t || !t.dataset || !t.dataset.act) return '';
  return `[data-act="${CSS.escape(t.dataset.act)}"]` + ['id', 'date', 'view', 'work'].filter((k) => t.dataset[k]).map((k) => `[data-${k}="${CSS.escape(t.dataset[k])}"]`).join('');
}

function openDrawer(type, data, trigger) {
  S.drawer = { type, data, snap: '' };
  if (type === 'request-new' || type === 'request-edit') {
    const r = type === 'request-edit' ? S.reqById.get(data) : null;
    S.drawer.files = { kept: r ? r.files.map((f) => ({ ...f })) : [], added: [], removed: [] };
  }
  if (trigger) { S.lastTrigger = trigger; S.lastTriggerSel = triggerSelector(trigger); }
  el.scrim.hidden = false;
  el.drawer.hidden = false;
  document.body.style.overflow = 'hidden';
  document.documentElement.classList.add('gc-drawer-open');
  drawDrawer(true);
}
function closeDrawer() {
  S.drawer = null;
  el.drawer.hidden = true;
  el.scrim.hidden = true;
  el.drawer.innerHTML = '';
  document.body.style.overflow = '';
  document.documentElement.classList.remove('gc-drawer-open');
  const t = S.lastTrigger, sel = S.lastTriggerSel;
  S.lastTrigger = null;
  S.lastTriggerSel = '';
  // The button that opened the drawer, or the one now standing where it was.
  const back = t && document.body.contains(t) ? t : (sel ? document.querySelector(`.gc-main ${sel}`) : null);
  if (back) back.focus();
  else el.view.focus({ preventScroll: true });
}
const drawerItem = () => {
  const { type, data } = S.drawer;
  if (type === 'post') return S.postsById.get(data);
  if (type === 'event') return S.eventsById.get(data);
  if (type === 'request') return S.reqById.get(data);
  if (type === 'social') return S.results.posts.find((s) => socialKey(s) === data) || null;
  return null;
};
// What an open drawer shows, as text: the item, and for a post or an event who has it and who it
// could go to.
function drawerSnap() {
  const item = drawerItem();
  if (!item) return '';
  const { type, data } = S.drawer;
  return JSON.stringify(type === 'post' || type === 'event' ? [item, assignedTo(type, data), isStaff() ? S.team : null] : item);
}
// After a refresh, redraw an open post, event, or request only if it changed, so focus and scroll stay put.
function refreshDrawer() {
  if (!S.drawer) return;
  const { type } = S.drawer;
  if (type !== 'post' && type !== 'event' && type !== 'request' && type !== 'social') return;
  const item = drawerItem();
  if (!item) { closeDrawer(); toast(type === 'post' ? 'That post was removed.' : type === 'event' ? 'That event was removed.' : type === 'social' ? 'That post is no longer in the results.' : 'That request was removed.'); return; }
  if (drawerSnap() === S.drawer.snap || el.drawer.querySelector('[data-pending]')) return;
  // The redraw replaces whatever had focus. It goes back to the same control, or to the panel's
  // title when that control is gone or has no id, so a keyboard user is not left on the page behind.
  // It also starts the panel's scrolling part at the top again, so that goes back to where it
  // was: the control that gets focus is then still in sight.
  const held = el.drawer.contains(document.activeElement) ? document.activeElement : null;
  const body = $('.dbody', el.drawer), scrolledTo = body ? body.scrollTop : 0;
  drawDrawer(false);
  const redrawn = $('.dbody', el.drawer);
  if (redrawn && scrolledTo) redrawn.scrollTop = scrolledTo;
  if (held && !el.drawer.contains(document.activeElement)) {
    const next = (held.id && el.drawer.querySelector('#' + CSS.escape(held.id))) || $('#gc-drawer-title', el.drawer);
    if (next) next.focus({ preventScroll: true });
  }
}

function drawDrawer(focus) {
  const { type, data } = S.drawer;
  let html = '';
  if (type === 'post') html = postView(S.postsById.get(data));
  else if (type === 'post-edit') html = postForm(data);
  else if (type === 'event') html = eventView(S.eventsById.get(data));
  else if (type === 'event-edit') html = eventForm(data);
  else if (type === 'request-new' || type === 'request-edit') html = requestForm(type === 'request-edit' ? S.reqById.get(data) : null);
  else if (type === 'request') html = requestView(S.reqById.get(data));
  else if (type === 'signin') html = signinView();
  else if (type === 'access') html = accessView();
  else if (type === 'social') html = socialView(data);
  else if (type === 'contact-edit') html = contactForm(data);
  S.drawer.snap = drawerSnap();
  el.drawer.innerHTML = html;
  if (type === 'request-new' || type === 'request-edit') updateLeadHint();
  if (type === 'post' || type === 'request') hydrateFiles();
  if (focus) {
    const target = el.drawer.querySelector('[data-autofocus]') || el.drawer.querySelector('#gc-drawer-title');
    if (target) target.focus();
  }
}

// ---------------------------------------------------------------- posts
function postView(p) {
  if (!p) return '';
  const req = p.requestId && S.reqById.get(p.requestId);
  return `${drawerHead(esc(longDate(p.date)), p.title)}
  <div class="dbody">
    <div class="tags">${catTag(p)}${progTag(p.program)}${pill(p.status)}</div>
    ${p.concept ? `<p class="concept">${esc(p.concept)}</p>` : ''}
    <dl class="kv">
      <dt>Format</dt><dd>${esc(FMT[p.format].label)}</dd>
      <dt>Platforms</dt><dd>${p.platforms.length ? esc(platList(p.platforms)) : 'Not set'}</dd>
      ${p.committee ? `<dt>Committee</dt><dd>${esc(p.committee)}</dd>` : ''}
      ${p.eventDate ? `<dt>Event</dt><dd>${esc(longDate(p.eventDate))}</dd>` : ''}
      ${linkLine('Post link', p.link)}${linkLine('Creative', p.assetLink)}${linkLine('Source', p.source)}
    </dl>
    ${p.caption ? `<div class="block"><h4>Caption</h4><div class="caption" id="gc-caption-text">${esc(p.caption)}</div><div><button type="button" class="btn small" data-act="copy" data-target="gc-caption-text">Copy caption</button></div></div>` : ''}
    ${p.notes ? `<div class="block"><h4>Notes</h4><p>${esc(p.notes)}</p></div>` : ''}
    ${assignBlock('post', p.id)}
    ${req ? `<div class="block"><h4>From a request</h4><p>${esc(req.contactName || 'A chair')}, ${esc(req.committee)}. <button type="button" class="btn small link" data-act="req" data-id="${esc(req.id)}">Open request</button></p></div>` : ''}
    ${req && req.files.length && (isStaff() || isMine(req)) ? filesBlock(req.files, 'Files from the request') : ''}
    ${postResultsBlock(p)}
  </div>
  <div class="dfoot">
    ${isStaff() ? `<label class="sr" for="gc-quick-status">Status</label>${selectHTML('gc-quick-status', STATUSES, p.status, `data-id="${esc(p.id)}" class="autow"`)}<span class="spacer"></span>
      <button type="button" class="btn" data-act="edit-post" data-id="${esc(p.id)}">Edit</button>
      ${p.status !== 'posted' ? `<button type="button" class="btn primary" data-act="mark-posted" data-id="${esc(p.id)}">Mark posted</button>` : ''}`
      : '<button type="button" class="btn" data-act="close">Close</button>'}
  </div>`;
}

// ---------------------------------------------------------------- assignments and events
// Who has a post or an event, in its drawer. Everyone signed in sees the names and notes. The media
// team also gets a picker, a note, and Assign, and can take a person off. Assigning is its own
// action, apart from the post editor, which saves the whole post.
function assignBlock(kind, id, title = 'Assigned to') {
  if (!eventsOn()) return '';
  const list = assignedTo(kind, id);
  if (!list.length && !isStaff()) return '';
  const people = list.length
    ? `<ul class="assignees">${list.map((a) => `<li class="assignee"><span class="an"><b>${esc(a.name)}</b>${isMyAssignment(a) ? ' <span class="yours">Assigned to you</span>' : ''}</span>
        ${a.note ? `<span class="anote">${esc(a.note)}</span>` : ''}
        ${isStaff() ? `<button type="button" class="btn small quiet" data-act="unassign" data-id="${esc(a.id)}" aria-label="Remove ${esc(a.name)}">Remove</button>` : ''}</li>`).join('')}</ul>`
    : '<p class="muted">No one yet.</p>';
  let picker = '';
  if (isStaff()) {
    const has = new Set(list.map((a) => (a.staffId ? `staff:${a.staffId}` : `member:${a.memberId}`)));
    const open = (S.team || []).filter((x) => !has.has(`${x.kind}:${x.id}`));
    const group = (label, k) => { const g = open.filter((x) => x.kind === k); return g.length ? `<optgroup label="${label}">${g.map((x) => `<option value="${esc(`${x.kind}:${x.id}`)}">${esc(x.name)}${x.hasEmail ? '' : ' (no email on file)'}</option>`).join('')}</optgroup>` : ''; };
    picker = !S.team ? '<p class="hint">The list of people to assign could not load. Reload the page to try again.</p>'
      : !open.length ? `<p class="hint">${S.team.length ? 'Everyone on the media committee has this one.' : 'No one is on the media committee yet.'} Add Brothers in Manage access.</p>`
      : `<div class="assign" id="gc-assign">
          <div class="field"><label for="gc-assign-who">Assign to</label><select id="gc-assign-who"><option value="">Choose someone</option>${group('Media team', 'staff')}${group('Brothers on the media committee', 'member')}</select></div>
          <div class="field"><label for="gc-assign-note">Note for him</label><input type="text" id="gc-assign-note" maxlength="300" autocomplete="off" placeholder="Optional"></div>
          <button type="button" class="btn small primary" data-act="assign" data-kind="${kind}" data-id="${esc(id)}">Assign</button>
        </div>`;
  }
  return `<div class="block" id="gc-assigned"><h4>${esc(title)}</h4>${people}${picker}</div>`;
}

function eventView(e) {
  if (!e) return '';
  const day = longDate(e.date);
  return `${drawerHead(esc(day), e.title)}
  <div class="dbody">
    <div class="tags">${EVENT_TAG}${coverPill(e)}</div>
    <dl class="kv">
      <dt>When</dt><dd>${esc(day)}${e.startTime ? `, ${esc(timeRange(e))}` : ''}</dd>
      ${e.location ? `<dt>Where</dt><dd>${esc(e.location)}</dd>` : ''}
      <dt>Committee</dt><dd>${esc(e.committee || 'Not given')}</dd>
      <dt>Added by</dt><dd>${esc(e.contactName || 'Not given')}</dd>
      ${linkLine('Link', e.link)}
    </dl>
    ${e.details ? `<div class="block"><h4>Details</h4><p>${esc(e.details)}</p></div>` : ''}
    ${e.coverage ? `<div class="block"><h4>Coverage</h4><p>${esc(e.committee || 'The committee')} asked the media committee for ${esc(kindsText(e.coverageKinds).toLowerCase() || 'coverage')}.</p>
      ${e.coverageNote ? `<p class="note">${esc(e.coverageNote)}</p>` : ''}</div>` : ''}
    ${assignBlock('event', e.id, e.coverage ? 'Assigned to' : 'Coverage')}
  </div>
  <div class="dfoot">
    ${canEditEvent(e) ? `<button type="button" class="btn" data-act="edit-event" data-id="${esc(e.id)}">Edit</button>` : ''}
    <button type="button" class="btn quiet" data-act="close">Close</button>
  </div>`;
}

function eventForm(data) {
  const existing = data && data.id ? S.eventsById.get(data.id) : null;
  const today = todayISO();
  let date = (data && data.date) || S.sel || today;
  // A chair's events start today or later.
  if (!existing && isChair() && date < today) date = today;
  const pre = existing || Object.assign(normEvent({ id: 'new' }), { title: '', date, contactName: S.me.name || '', committee: isChair() ? S.me.committee || '' : '' });
  const editing = !!existing;
  return `<form class="dform" id="gc-form" data-kind="event" data-id="${esc(editing ? existing.id : '')}" novalidate>
    ${drawerHead(editing ? 'Edit event' : 'New event', editing ? existing.title : 'Add an event')}
    <div class="dbody">
      ${fieldHTML('e-title', 'Event name', inputHTML('e-title', 'text', pre.title, 'required maxlength="120" data-autofocus'), editing ? '' : 'It shows on the calendar for every Brother as soon as you add it.', true)}
      <div class="grid3">
        ${fieldHTML('e-date', 'Date', inputHTML('e-date', 'date', pre.date, `required${isChair() ? ` min="${editing && pre.date < today ? pre.date : today}"` : ''}`), '', true)}
        ${fieldHTML('e-start', 'Starts', inputHTML('e-start', 'time', pre.startTime, 'step="300"'))}
        ${fieldHTML('e-end', 'Ends', inputHTML('e-end', 'time', pre.endTime, 'step="300"'))}
      </div>
      ${fieldHTML('e-location', 'Where', inputHTML('e-location', 'text', pre.location, 'maxlength="160"'))}
      <div class="grid2">
        ${fieldHTML('e-committee', 'Committee', `<select id="e-committee" name="e-committee" required><option value="">Choose the committee</option>${committeeOpts(pre.committee).map((c) => `<option${c.key === pre.committee ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select>`, '', true)}
        ${fieldHTML('e-name', 'Your name', inputHTML('e-name', 'text', pre.contactName, 'required maxlength="80" autocomplete="name"'), '', true)}
      </div>
      ${fieldHTML('e-details', 'Details', areaHTML('e-details', pre.details, 'maxlength="2000"'), 'Who it is for, what happens, and anything Brothers should know.')}
      ${fieldHTML('e-link', 'Link', inputHTML('e-link', 'url', pre.link, 'placeholder="https://"'), 'RSVP, tickets, or registration.')}
      <label class="tick"><input type="checkbox" id="e-coverage" name="e-coverage"${pre.coverage ? ' checked' : ''}><span>We need the media committee to shoot this event.</span></label>
      <div class="covbox" id="gc-coverage-box"${pre.coverage ? '' : ' hidden'}>
        ${checksHTML('e-kinds', 'What do you need?', COVERAGE, pre.coverageKinds)}
        <p class="err" id="gc-kinds-err" role="alert" hidden></p>
        ${fieldHTML('e-note', 'What should they capture?', areaHTML('e-note', pre.coverageNote, 'maxlength="800" class="ta-mid"'), 'For example: the award presentation, a group photo, and short clips for a reel.')}
        <p class="hint">The media team gets an email and assigns someone.</p>
      </div>
      <p class="err" id="gc-form-err" role="alert" hidden></p>
    </div>
    <div class="dfoot" id="gc-dfoot">
      ${editing ? `<button type="button" class="btn danger" data-act="delete-event" data-id="${esc(existing.id)}">Delete</button><span class="spacer"></span>` : ''}
      <button type="button" class="btn quiet" data-act="close">Cancel</button>
      <button type="submit" class="btn primary">${editing ? 'Save changes' : 'Add event'}</button>
    </div>
  </form>`;
}

// ---------------------------------------------------------------- post editor
function postForm(data) {
  const existing = data && data.id ? S.postsById.get(data.id) : null;
  const pre = existing || Object.assign(normPost({ id: 'new' }), { date: (data && data.date) || S.sel || todayISO(), platforms: ['instagram', 'threads'], committee: 'Media' }, (data && data.prefill) || {});
  const editing = !!existing;
  const fromRequest = (data && data.fromRequest) || '';
  return `<form class="dform" id="gc-form" data-kind="post" data-id="${esc(existing ? existing.id : '')}" data-from-request="${esc(fromRequest)}" novalidate>
    ${drawerHead(editing ? 'Edit post' : (fromRequest ? 'Add request to the calendar' : 'New post'), editing ? existing.title : 'Add a post')}
    <div class="dbody">
      ${fieldHTML('p-title', 'Title', inputHTML('p-title', 'text', pre.title === 'Untitled post' ? '' : pre.title, 'required maxlength="160" data-autofocus'), '', true)}
      <div class="grid2">
        ${fieldHTML('p-date', 'Post date', inputHTML('p-date', 'date', pre.date, 'required'), '', true)}
        ${fieldHTML('p-status', 'Status', selectHTML('p-status', STATUSES, pre.status))}
        ${fieldHTML('p-category', 'Category', selectHTML('p-category', CATS, pre.category))}
        ${fieldHTML('p-program', 'National program', selectHTML('p-program', [{ key: '', label: 'None' }, ...PROGRAMS.map((p) => ({ key: p.key, label: p.short }))], pre.program))}
        ${fieldHTML('p-format', 'Format', selectHTML('p-format', FORMATS, pre.format))}
        ${fieldHTML('p-committee', 'Committee', selectHTML('p-committee', committeeOpts(pre.committee), pre.committee || 'Media'))}
      </div>
      ${checksHTML('p-platforms', 'Platforms', PLATFORMS, pre.platforms)}
      ${fieldHTML('p-concept', 'Post idea', areaHTML('p-concept', pre.concept, 'maxlength="2000"'))}
      ${fieldHTML('p-caption', 'Caption', areaHTML('p-caption', pre.caption, 'maxlength="2200"'), 'Instagram allows up to 2,200 characters.')}
      <div class="grid2">
        ${fieldHTML('p-event', 'Event date', inputHTML('p-event', 'date', pre.eventDate))}
        ${fieldHTML('p-link', 'Post link', inputHTML('p-link', 'url', pre.link, 'placeholder="https://"'), 'RSVP, tickets, or registration.')}
      </div>
      ${fieldHTML('p-asset', 'Creative', inputHTML('p-asset', 'url', pre.assetLink, 'placeholder="https://drive.google.com/..."'), 'Link to the final graphic, video, or photo folder.')}
      ${fieldHTML('p-notes', 'Notes', areaHTML('p-notes', pre.notes, 'maxlength="2000" class="ta-short"'))}
      ${fieldHTML('p-source', 'Source', inputHTML('p-source', 'url', pre.source, 'placeholder="https://"'), 'Where a date or fact was confirmed.')}
      <p class="err" id="gc-form-err" role="alert" hidden></p>
    </div>
    <div class="dfoot" id="gc-dfoot">
      ${editing ? `<button type="button" class="btn danger" data-act="delete-post" data-id="${esc(existing.id)}">Delete</button><span class="spacer"></span>` : ''}
      <button type="button" class="btn quiet" data-act="close">Cancel</button>
      <button type="submit" class="btn primary">${editing ? 'Save changes' : 'Add to calendar'}</button>
    </div>
  </form>`;
}

// ---------------------------------------------------------------- requests
function requestForm(r) {
  const pre = r || normReq({ id: 'new', contactName: isChair() ? S.me.name : '', committee: isChair() ? S.me.committee : '', platforms: ['instagram'] });
  const editing = !!r;
  const earliest = iso(addDays(new Date(), LEAD_DAYS));
  const committees = [...COMMITTEES, ...(pre.committee && !COMMITTEES.includes(pre.committee) ? [pre.committee] : [])];
  return `<form class="dform" id="gc-form" data-kind="request" data-id="${esc(editing ? r.id : '')}" novalidate>
    ${drawerHead(editing ? 'Update your request' : 'Request a post', editing ? r.title : 'What should we post?')}
    <div class="dbody">
      ${r && r.reviewNote ? `<p class="note"><b>Media team:</b> ${esc(r.reviewNote)}</p>` : ''}
      <div class="grid2">
        ${fieldHTML('r-name', 'Your name', inputHTML('r-name', 'text', pre.contactName, 'required maxlength="80" autocomplete="name"' + (pre.contactName ? '' : ' data-autofocus')), '', true)}
        ${fieldHTML('r-committee', 'Committee', `<select id="r-committee" name="r-committee" required><option value="">Choose your committee</option>${committees.map((c) => `<option${c === pre.committee ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>`, '', true)}
      </div>
      ${fieldHTML('r-title', 'What should we post?', inputHTML('r-title', 'text', editing ? pre.title : '', 'required maxlength="120"' + (pre.contactName ? ' data-autofocus' : '')), 'A short name, for example: School Daze ticket launch.', true)}
      <div class="grid2">
        ${fieldHTML('r-date', 'Requested post date', inputHTML('r-date', 'date', pre.postDate, `required min="${todayISO()}"`), `Earliest standard date: ${esc(shortDate(earliest))}.`, true)}
        ${fieldHTML('r-event', 'Event date', inputHTML('r-event', 'date', pre.eventDate), 'If the post is about an event.')}
      </div>
      ${fieldHTML('r-about', 'Details', areaHTML('r-about', pre.about, 'required maxlength="2000"'), 'Who, what, when, where, and why it matters.', true)}
      <div class="grid2">
        ${fieldHTML('r-format', 'Format', selectHTML('r-format', FORMATS, pre.format))}
        ${fieldHTML('r-program', 'National program', selectHTML('r-program', [{ key: '', label: 'None' }, ...PROGRAMS.map((p) => ({ key: p.key, label: p.short }))], pre.program))}
      </div>
      ${checksHTML('r-platforms', 'Where should it go?', PLATFORMS, pre.platforms)}
      <div class="field">
        <span class="flabel" id="gc-files-label">Photos, flyer, or video</span>
        <div class="drop" id="gc-drop">
          <input type="file" id="r-files" class="sr" multiple accept="${FILES.accept}" aria-labelledby="gc-files-label" aria-describedby="gc-files-hint">
          <label for="r-files" class="btn small">${ICON.clip}Choose files</label>
          <span class="hint" id="gc-files-hint">Or drag them here. Up to ${FILES.max} files, 50 MB each: photos, videos, or PDFs.</span>
        </div>
        <ul class="filelist" id="gc-filelist">${fileListHTML()}</ul>
        <p class="hint bad" id="gc-files-err" role="alert" hidden></p>
      </div>
      ${fieldHTML('r-asset', 'Or share a link', inputHTML('r-asset', 'url', pre.assetLink, 'placeholder="https://drive.google.com/..."'), 'A Google Drive folder works for large videos or more than 10 files.')}
      ${fieldHTML('r-caption', 'Draft caption', areaHTML('r-caption', pre.caption, 'maxlength="2200"'), 'Optional. Include handles to tag.')}
      ${fieldHTML('r-link', 'Link for the post', inputHTML('r-link', 'url', pre.link, 'placeholder="https://"'), 'RSVP, tickets, or registration.')}
      <label class="tick"><input type="checkbox" id="r-youth" name="r-youth"${pre.youth ? ' checked' : ''}><span>This request includes photos of young people.</span></label>
      <label class="tick" id="gc-releases-row"${pre.youth ? '' : ' hidden'}><input type="checkbox" id="r-releases" name="r-releases"${pre.releases ? ' checked' : ''}><span>Signed media releases are on file for every young person shown.</span></label>
      <p class="err" id="gc-form-err" role="alert" hidden></p>
    </div>
    <div class="dfoot">
      <button type="button" class="btn quiet" data-act="close">Cancel</button>
      <button type="submit" class="btn primary">${editing ? 'Update request' : 'Send request'}</button>
    </div>
  </form>`;
}

function updateLeadHint() {
  const input = $('#r-date', el.drawer), hint = $('#r-date-hint', el.drawer);
  if (!input || !hint) return;
  const v = input.value, earliest = iso(addDays(new Date(), LEAD_DAYS));
  hint.className = 'hint';
  if (!v) { hint.textContent = `Earliest standard date: ${shortDate(earliest)}.`; return; }
  const n = daysBetween(todayISO(), v);
  if (isNaN(n)) { hint.textContent = 'Choose a date.'; return; }
  if (n < 0) { hint.textContent = 'That date has passed. Choose a future date.'; hint.classList.add('bad'); return; }
  if (n < LEAD_DAYS) { hint.textContent = `Short notice: ${plural(n, 'day')} away. The media team will confirm whether it can run.`; hint.classList.add('warn'); return; }
  hint.textContent = `${plural(n, 'day')} away. That meets the three-week lead time.`;
}

// ---------------------------------------------------------------- request files
// The request form keeps its files on S.drawer.files: kept (already attached), added (chosen in this
// form, uploaded when it's sent), and removed (attached before, deleted once the update saves).
function fileListHTML() {
  const fs = S.drawer && S.drawer.files;
  if (!fs) return '';
  const row = (f, kind, i) => `<li class="filerow"><span class="filekind">${esc(KIND_LABEL[fileKind(f)])}</span>
    <span class="filename" title="${esc(f.name)}">${esc(f.name)}</span><span class="filesize">${esc(fmtSize(f.size))}</span>
    <button type="button" class="btn small quiet" data-act="file-remove" data-kind="${kind}" data-i="${i}" aria-label="Remove ${esc(f.name)}">Remove</button></li>`;
  return fs.kept.map((f, i) => row(f, 'kept', i)).join('') +
    fs.added.map((f, i) => row({ name: f.name, size: f.size, type: typeOf(f) }, 'added', i)).join('');
}

function renderFileList() {
  const list = $('#gc-filelist', el.drawer);
  if (list) list.innerHTML = fileListHTML();
}

function addFiles(fileList) {
  const fs = S.drawer && S.drawer.files;
  if (!fs) return;
  const problems = [];
  for (const picked of fileList) {
    const type = typeOf(picked);
    if (!allowedType(type)) { problems.push(`${picked.name} isn't a photo, video, or PDF.`); continue; }
    if (picked.size > FILES.maxBytes) { problems.push(`${picked.name} is over 50 MB. Share large videos as a Google Drive link.`); continue; }
    if (fs.kept.length + fs.added.length >= FILES.max) { problems.push(`Attach up to ${FILES.max} files. Share the rest as a Google Drive link.`); break; }
    fs.added.push(type === picked.type ? picked : new File([picked], picked.name, { type }));
  }
  renderFileList();
  const err = $('#gc-files-err', el.drawer);
  if (err) { err.textContent = problems.join(' '); err.hidden = !problems.length; }
}

function filesBlock(files, title = 'Files') {
  return `<div class="block"><h4>${esc(title)}</h4>
    <ul class="thumbs" data-files>${files.map((f) => `<li class="thumb k-${fileKind(f)}" data-path="${esc(f.path)}" data-name="${esc(f.name)}">
      <a class="thumb-link" target="_blank" rel="noopener"><span class="thumb-img">${esc(KIND_LABEL[fileKind(f)])}</span></a>
      <span class="thumb-name" title="${esc(f.name)}">${esc(f.name)}</span>
      <span class="thumb-meta">${esc(fmtSize(f.size))} <a class="thumb-dl" hidden>Download</a></span></li>`).join('')}</ul>
    <p class="hint" data-files-note>Getting the files.</p></div>`;
}

// Signed links last an hour; keep them for 50 minutes so redraws don't ask again.
const urlCache = new Map();
async function hydrateFiles() {
  const box = el.drawer.querySelector('[data-files]');
  if (!box) return;
  const note = box.parentElement.querySelector('[data-files-note]');
  const items = [...box.querySelectorAll('[data-path]')];
  const fresh = (p) => urlCache.has(p) && Date.now() - urlCache.get(p).at < 50 * 60 * 1000;
  const missing = items.map((li) => li.dataset.path).filter((p) => !fresh(p));
  let failed = '';
  if (missing.length) {
    try {
      const got = await api.fileUrls(missing);
      for (const [path, url] of Object.entries(got)) urlCache.set(path, { url, at: Date.now() });
    } catch (e) { failed = e.message; }
  }
  if (!box.isConnected) return;
  let gone = 0;
  for (const li of items) {
    const hit = fresh(li.dataset.path) && urlCache.get(li.dataset.path);
    if (!hit) { gone++; li.classList.add('gone'); continue; }
    const link = li.querySelector('.thumb-link'), dl = li.querySelector('.thumb-dl');
    link.href = hit.url;
    link.setAttribute('aria-label', `Open ${li.dataset.name}`);
    dl.href = hit.url.startsWith('blob:') ? hit.url : `${hit.url}${hit.url.includes('?') ? '&' : '?'}download=${encodeURIComponent(li.dataset.name)}`;
    dl.setAttribute('download', li.dataset.name);
    dl.hidden = false;
    if (li.classList.contains('k-image')) {
      const img = new Image();
      img.alt = '';
      img.loading = 'lazy';
      img.src = hit.url;
      li.querySelector('.thumb-img').replaceChildren(img);
    }
  }
  if (note) {
    note.textContent = failed || (gone ? (gone === items.length ? 'These files are no longer available.' : `${plural(gone, 'file')} no longer available.`) : '');
    note.hidden = !note.textContent;
  }
}

function requestView(r) {
  if (!r) return '';
  const mine = isMine(r);
  const post = r.postId && S.postsById.get(r.postId);
  let foot = '';
  if (isStaff()) {
    const canAdd = r.status !== 'approved' || !r.postId;
    foot = `${r.status !== 'declined' && r.status !== 'approved' ? `<button type="button" class="btn danger" data-act="decline" data-id="${esc(r.id)}">Decline</button>` : ''}
      ${r.status === 'declined' ? `<button type="button" class="btn" data-act="reopen" data-id="${esc(r.id)}">Reopen</button>` : ''}
      <span class="spacer"></span>
      ${canAdd && r.status !== 'declined' ? `<button type="button" class="btn" data-act="ask-info" data-id="${esc(r.id)}">Ask for info</button><button type="button" class="btn primary" data-act="approve" data-id="${esc(r.id)}">Add to calendar</button>` : ''}
      ${post ? `<button type="button" class="btn" data-act="post" data-id="${esc(post.id)}">Open the post</button>` : ''}`;
  } else {
    foot = `${mine && (r.status === 'new' || r.status === 'needs-info') ? `<button type="button" class="btn primary" data-act="edit-request" data-id="${esc(r.id)}">Edit request</button>` : ''}
      ${post ? `<button type="button" class="btn" data-act="post" data-id="${esc(post.id)}">See the post</button>` : ''}
      <button type="button" class="btn quiet" data-act="close">Close</button>`;
  }
  return `${drawerHead(esc(r.committee || 'Request'), r.title)}
  <div class="dbody">
    <div class="tags">${reqPill(r.status)}${progTag(r.program)}${r.youth ? `<span class="muted">Includes young people${r.releases ? ', releases confirmed' : ''}</span>` : ''}</div>
    ${r.reviewNote ? `<p class="note"><b>Media team:</b> ${esc(r.reviewNote)}</p>` : ''}
    <dl class="kv">
      <dt>Post date</dt><dd>${r.postDate ? `${esc(longDate(r.postDate))} ${leadNote(localDateOf(r.createdAt) || todayISO(), r.postDate)}` : 'Not set'}</dd>
      ${r.eventDate ? `<dt>Event</dt><dd>${esc(longDate(r.eventDate))}</dd>` : ''}
      <dt>From</dt><dd>${esc(r.contactName || 'Not given')}</dd>
      <dt>Format</dt><dd>${esc(FMT[r.format].label)}</dd>
      <dt>Platforms</dt><dd>${r.platforms.length ? esc(platList(r.platforms)) : 'Not set'}</dd>
      ${r.createdAt ? `<dt>Sent</dt><dd>${esc(shortDate(localDateOf(r.createdAt)))}</dd>` : ''}
      ${linkLine('Creative', r.assetLink)}${linkLine('Post link', r.link)}
    </dl>
    ${r.about ? `<div class="block"><h4>Details</h4><p>${esc(r.about)}</p></div>` : ''}
    ${r.files.length ? (isStaff() || mine ? filesBlock(r.files) : `<div class="block"><h4>Files</h4><p>${plural(r.files.length, 'file')} attached.</p></div>`) : ''}
    ${r.caption ? `<div class="block"><h4>Draft caption</h4><div class="caption" id="gc-caption-text">${esc(r.caption)}</div><div><button type="button" class="btn small" data-act="copy" data-target="gc-caption-text">Copy caption</button></div></div>` : ''}
    <div id="gc-review-box"></div>
  </div>
  <div class="dfoot" id="gc-dfoot">${foot}</div>`;
}

function showReviewBox(id, kind) {
  const box = $('#gc-review-box', el.drawer);
  if (!box) return;
  const decline = kind === 'decline';
  box.setAttribute('data-pending', '1');
  box.innerHTML = `<div class="block">
    ${fieldHTML('gc-review-note', decline ? 'Reason, shared with the chair' : 'Question for the chair', areaHTML('gc-review-note', '', 'maxlength="800" class="ta-mid"'), decline ? 'Keep it short and say what would make a future request work.' : 'The chair sees this on the request and can update it.')}
    <div class="confirm"><button type="button" class="btn quiet" data-act="cancel-review">Cancel</button>
    <button type="button" class="btn ${decline ? 'danger' : 'primary'}" data-act="${decline ? 'confirm-decline' : 'confirm-info'}" data-id="${esc(id)}">${decline ? 'Decline request' : 'Send question'}</button></div></div>`;
  const ta = $('#gc-review-note', box);
  if (ta) ta.focus();
}

// ---------------------------------------------------------------- sign in
function signinView() {
  const mode = S.signin.mode;
  const modes = [['join', 'First time here'], ['rejoin', "I've signed in before"], ['staff', 'Media team']];
  const notReady = !DEMO && !S.settings.ready;
  let body = '', foot = '', kind = mode;
  if (mode === 'join') {
    body = `${notReady ? '<p class="note">Sign-in opens once the media team sets the chapter code.</p>' : ''}
      <p class="hint m0">Brothers sign in to view the calendar. Committee chairs sign in here too, then the media team turns on requests for them.</p>
      ${fieldHTML('s-code', 'Chapter code', inputHTML('s-code', 'text', '', 'required autocomplete="off" autocapitalize="off" spellcheck="false" data-autofocus'), DEMO ? 'Demo: any code works.' : 'From the media team. You need it only this once.', true)}
      ${fieldHTML('s-name', 'Your name', inputHTML('s-name', 'text', '', 'required maxlength="40" autocomplete="name"'), 'First and last name. You use it with your PIN to sign in on another device.', true)}
      ${fieldHTML('s-committee', 'Committee', `<select id="s-committee" name="s-committee"><option value="">No committee</option>${COMMITTEES.map((c) => `<option>${esc(c)}</option>`).join('')}</select>`, 'Chairs: the committee you chair.')}
      ${fieldHTML('s-pin', 'PIN', inputHTML('s-pin', 'password', '', 'required inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password"'), '4 to 6 digits. Keep it to yourself.', true)}`;
    foot = '<button type="button" class="btn quiet" data-act="close">Cancel</button><button type="submit" class="btn primary">Sign in</button>';
  } else if (mode === 'rejoin') {
    body = `${fieldHTML('s-name', 'Your name', inputHTML('s-name', 'text', store.get('last-name', ''), 'required maxlength="40" autocomplete="username"' + (store.get('last-name', '') ? '' : ' data-autofocus')), 'The name you used the first time.', true)}
      ${fieldHTML('s-pin', 'PIN', inputHTML('s-pin', 'password', '', 'required inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="current-password"' + (store.get('last-name', '') ? ' data-autofocus' : '')), 'Signing in here signs you out on your other device. Forgot it? The media team can reset it.', true)}`;
    foot = '<button type="button" class="btn quiet" data-act="close">Cancel</button><button type="submit" class="btn primary">Sign in</button>';
  } else if (S.account && !S.account.anonymous) {
    kind = 'claim';
    body = `<p class="m0">Signed in as <b>${esc(S.account.email || 'your email')}</b>. To finish, add your name and the media code.</p>
      ${fieldHTML('s-staff-name', 'Your name', inputHTML('s-staff-name', 'text', '', 'required maxlength="60" autocomplete="name" data-autofocus'), 'Shown to the media team.', true)}
      ${fieldHTML('s-media-code', 'Media code', inputHTML('s-media-code', 'text', '', 'required autocomplete="off" autocapitalize="off" spellcheck="false"'), 'The phrase only the media team knows.', true)}`;
    foot = '<button type="button" class="btn quiet" data-act="signout">Sign out</button><span class="spacer"></span><button type="submit" class="btn primary">Join the media team</button>';
  } else {
    kind = 'staff';
    body = `${fieldHTML('s-email', 'Email', inputHTML('s-email', 'email', '', 'required autocomplete="username" data-autofocus'), '', true)}
      ${fieldHTML('s-password', 'Password', inputHTML('s-password', 'password', '', 'required minlength="8" autocomplete="current-password"'), 'New to the media team? Enter your email and a password of at least 8 characters, then choose Create login.', true)}`;
    foot = '<button type="button" class="btn" data-act="staff-signup">Create login</button><span class="spacer"></span><button type="submit" class="btn primary">Sign in</button>';
  }
  return `<form class="dform" id="gc-form" data-kind="${kind}" novalidate>
    ${drawerHead('Sign in', mode === 'staff' ? 'Media team' : 'Brothers')}
    <div class="dbody">
      <div class="modes" role="group" aria-label="How are you signing in?">${modes.map(([k, l]) => `<button type="button" class="seg" data-act="signin-mode" data-mode="${k}" aria-pressed="${mode === k}">${esc(l)}</button>`).join('')}</div>
      ${S.signin.note ? `<p class="note">${esc(S.signin.note)}</p>` : ''}
      ${S.signin.done ? `<p class="ok">${esc(S.signin.done)}</p>` : ''}
      ${body}
      <p class="err" id="gc-form-err" role="alert" hidden></p>
    </div>
    <div class="dfoot">${foot}</div>
  </form>`;
}

// ---------------------------------------------------------------- manage access
function accessView() {
  const A = S.access;
  const dateOf = (ts) => (ts ? shortDate(localDateOf(ts)) : '');
  let people = '<p class="muted m0">Loading the list.</p>';
  if (A.error) people = `<p class="err">${esc(A.error)}</p>`;
  else if (A.members && !A.members.length) people = '<p class="muted m0">No brothers have signed in yet.</p>';
  else if (A.members) {
    people = `<div class="people">${A.members.map((m) => {
      const pending = A.pending && A.pending.id === m.id ? A.pending.kind : '';
      let act = `${m.chair
        ? `<button type="button" class="btn small" data-act="m-viewer" data-id="${esc(m.id)}">Make viewer</button>`
        : `<button type="button" class="btn small" data-act="m-chair" data-id="${esc(m.id)}">Make chair</button>`}
        ${eventsOn() ? `<button type="button" class="btn small" data-act="${m.media ? 'm-media-off' : 'm-media'}" data-id="${esc(m.id)}">${m.media ? 'Remove from media committee' : 'Add to media committee'}</button>` : ''}
        <button type="button" class="btn small" data-act="m-reset" data-id="${esc(m.id)}">Reset PIN</button><button type="button" class="btn small danger" data-act="m-remove" data-id="${esc(m.id)}">Remove</button>`;
      if (pending === 'chair') {
        act = `<label class="sr" for="gc-chair-${esc(m.id)}">Committee ${esc(m.name)} chairs</label>
          <select id="gc-chair-${esc(m.id)}" class="autow"><option value="">Choose the committee</option>${[...COMMITTEES, ...(m.committee && !COMMITTEES.includes(m.committee) ? [m.committee] : [])].map((c) => `<option${c === m.committee ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
          <button type="button" class="btn small primary" data-act="m-chair-save" data-id="${esc(m.id)}">Make chair</button><button type="button" class="btn small quiet" data-act="m-cancel">Cancel</button>`;
      } else if (pending === 'reset') {
        act = `<label class="sr" for="gc-pin-${esc(m.id)}">New PIN for ${esc(m.name)}</label><input id="gc-pin-${esc(m.id)}" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" placeholder="New PIN">
          <button type="button" class="btn small primary" data-act="m-reset-save" data-id="${esc(m.id)}">Save PIN</button><button type="button" class="btn small quiet" data-act="m-cancel">Cancel</button>`;
      } else if (pending === 'remove') {
        act = `<span class="person-meta">Remove ${esc(m.name)}? ${eventsOn() ? 'His requests and events stay. Anything assigned to him comes off.' : 'Their requests stay.'}</span><button type="button" class="btn small quiet" data-act="m-cancel">Keep</button><button type="button" class="btn small danger" data-act="m-remove-confirm" data-id="${esc(m.id)}">Remove</button>`;
      }
      const meta = [m.chair ? (m.committee ? `${m.committee} chair` : 'Chair') : m.committee, m.createdAt && `joined ${dateOf(m.createdAt)}`, m.lastSeenAt && `last sign-in ${dateOf(m.lastSeenAt)}`, m.chair || m.requests ? plural(m.requests, 'request') : '', m.media && !m.hasEmail ? 'no email on file' : ''].filter(Boolean).join(' · ');
      return `<div class="person">
        <div class="person-top"><span class="person-name">${esc(m.name)}</span><span class="tagrow">${m.chair ? '<span class="pill s-posted">Chair</span>' : '<span class="pill s-planned">Viewer</span>'}${m.media ? '<span class="pill s-in-design">Media committee</span>' : ''}${m.locked ? '<span class="pill s-locked">Locked</span>' : ''}</span></div>
        <span class="person-meta">${esc(meta)}</span>
        <div class="person-act">${act}</div></div>`;
    }).join('')}</div>`;
  }
  const staff = A.staff ? A.staff.map((s) => esc(s.name)).join(', ') : '';
  return `${drawerHead('Media team', 'Manage access')}
  <div class="dbody">
    <p class="m0 muted">Only signed-in brothers can see the calendar. Brothers view it; mark committee chairs below so they can send requests${eventsOn() ? ' and add events' : ''}.</p>
    <form class="block" id="gc-code-form" data-kind="code" novalidate>
      <h4>Chapter code</h4>
      ${fieldHTML('gc-new-code', 'New code', inputHTML('gc-new-code', 'text', '', 'minlength="6" autocomplete="off" autocapitalize="off" spellcheck="false"'), 'Brothers enter it the first time they sign in. Changing it keeps everyone signed in; share the new code at the next meeting.')}
      <div class="btnrow"><button type="submit" class="btn small">Change code</button></div>
      <p class="err" id="gc-code-err" role="alert" hidden></p>
    </form>
    <div class="divider"></div>
    <div class="block">
      <h4>Brothers and chairs${A.members ? ` (${A.members.length})` : ''}</h4>
      <p class="hint">A chair joins like any brother, then you make him chair here. Reset a PIN when someone forgets it and tell him the new one privately. Remove signs a brother out; his requests stay.</p>
      ${eventsOn() ? '<p class="hint">Add a Brother to the media committee so you can assign him posts and event coverage. He keeps signing in with his name and PIN, and he gets no media team powers. He is emailed about an assignment only if his Brother directory record has an email. Taking him off stops new assignments and leaves the ones he has.</p>' : ''}
      ${people}
    </div>
    <div class="divider"></div>
    <div class="block">
      <h4>Media team</h4>
      ${staff ? `<p>${staff}</p>` : ''}
      <p class="hint">To add someone, have them choose Sign in, then Media team, create a login, and enter the media code. Removing someone from the media team is done in Supabase.</p>
    </div>
  </div>
  <div class="dfoot"><button type="button" class="btn" data-act="close">Close</button></div>`;
}

async function loadAccess() {
  try {
    const [members, staff] = await Promise.all([api.memberList(), api.staffList()]);
    S.access.members = members;
    S.access.staff = staff;
    S.access.error = '';
  } catch (e) {
    S.access.error = e.message || 'The list could not load.';
  }
  if (S.drawer && S.drawer.type === 'access') drawDrawer(false);
}

// ---------------------------------------------------------------- writes
function collectPost(form) {
  const fd = new FormData(form);
  const v = (k) => String(fd.get(k) || '').trim();
  return {
    title: v('p-title'), date: v('p-date'), status: v('p-status'), category: v('p-category'), program: v('p-program'),
    format: v('p-format'), committee: v('p-committee'), platforms: fd.getAll('p-platforms').map(String),
    concept: v('p-concept'), caption: v('p-caption'), eventDate: v('p-event'), link: v('p-link'),
    assetLink: v('p-asset'), notes: v('p-notes'), source: v('p-source')
  };
}
function collectRequest(form) {
  const fd = new FormData(form);
  const v = (k) => String(fd.get(k) || '').trim();
  return {
    contactName: v('r-name'), committee: v('r-committee'), title: v('r-title'), postDate: v('r-date'), eventDate: v('r-event'),
    about: v('r-about'), format: v('r-format'), program: v('r-program'), platforms: fd.getAll('r-platforms').map(String),
    assetLink: v('r-asset'), caption: v('r-caption'), link: v('r-link'),
    youth: !!fd.get('r-youth'), releases: !!fd.get('r-releases')
  };
}
function collectEvent(form) {
  const fd = new FormData(form);
  const v = (k) => String(fd.get(k) || '').trim();
  const coverage = !!fd.get('e-coverage');
  return {
    title: oneLine(fd.get('e-title')), date: v('e-date'), startTime: v('e-start'), endTime: v('e-end'), location: oneLine(fd.get('e-location')),
    committee: oneLine(fd.get('e-committee')), contactName: oneLine(fd.get('e-name')), details: v('e-details'), link: v('e-link'),
    coverage, coverageKinds: coverage ? fd.getAll('e-kinds').map(String) : [], coverageNote: coverage ? v('e-note') : ''
  };
}
// Shows a form's message and moves focus to the field it is about. The message goes at the end of
// the form, or in a place of its own beside the field (errId): the event form has one under its
// Photos and Video boxes, since the end of that form is off screen from there. One message shows
// at a time, and one that sits beside its field is brought on screen with it.
function formError(msg, focusId, errId = 'gc-form-err') {
  for (const other of el.drawer.querySelectorAll('#gc-form-err, #gc-kinds-err')) {
    if (other.id !== errId) { other.hidden = true; other.textContent = ''; }
  }
  const err = $('#' + errId, el.drawer);
  if (err) { err.textContent = msg; err.hidden = false; }
  const f = focusId && $('#' + focusId, el.drawer);
  if (f) f.focus();
  if (err && errId !== 'gc-form-err') err.scrollIntoView({ block: 'nearest' });
}
function badUrl(...pairs) {
  for (const [id, val] of pairs) if (val && !safeUrl(val)) return id;
  return '';
}
async function withBusy(form, fn) {
  const btns = [...form.querySelectorAll('button')];
  btns.forEach((b) => { b.disabled = true; });
  try { return await fn(); } finally { btns.forEach((b) => { b.disabled = false; }); }
}

async function submitPost(form) {
  const d = collectPost(form);
  if (!d.title) return formError('Add a title.', 'p-title');
  if (!parse(d.date)) return formError('Choose a post date.', 'p-date');
  const bad = badUrl(['p-link', d.link], ['p-asset', d.assetLink], ['p-source', d.source]);
  if (bad) return formError('Links need to start with https://.', bad);
  const existing = form.dataset.id ? S.postsById.get(form.dataset.id) : null;
  const fromRequest = form.dataset.fromRequest;
  const doc = { ...d, eventDate: parse(d.eventDate) ? d.eventDate : '' };
  if (existing) doc.id = existing.id;
  let saved;
  try {
    saved = await withBusy(form, () => (fromRequest && !existing
      ? api.approveRequest(fromRequest, doc)
      : api.savePost(doc, { isNew: !existing })));
  } catch (e) { return formError(e.message); }
  const p = upsertPost(saved);
  if (fromRequest) await loadData();
  S.sel = p.date;
  const dd = parse(p.date);
  S.ym = { y: dd.getFullYear(), m: dd.getMonth() };
  toast(existing ? 'Post saved' : fromRequest ? 'Request added to the calendar' : 'Post added');
  // Redraw the page first, so the drawer hands focus back to a button that is still there.
  if (existing) { S.drawer = { type: 'post', data: p.id, snap: '' }; drawDrawer(true); render(); } else { render(); closeDrawer(); }
}

// The checks run in the database's order and use its words (cal_private.event_from_json), so a chair
// reads the same sentence whichever side catches it.
async function submitEvent(form) {
  const d = collectEvent(form);
  const time = (t) => !t || /^\d{2}:\d{2}$/.test(t);
  if (d.date && (!parse(d.date) || !eventDateOk(d.date, todayISO()))) return formError('Use a real date for the event.', 'e-date');
  if (!time(d.startTime) || !time(d.endTime)) return formError('Use real times, like 7:00 PM.', time(d.startTime) ? 'e-end' : 'e-start');
  if (d.title.length < 3) return formError("Add the event's name.", 'e-title');
  if (d.title.length > 120) return formError('Keep the event name under 120 characters.', 'e-title');
  if (!d.date) return formError('Choose a date.', 'e-date');
  if (d.endTime && !d.startTime) return formError('Add a start time, or clear the end time.', 'e-start');
  if (d.location.length > 160) return formError('Keep the place under 160 characters.', 'e-location');
  if (d.committee.length < 2) return formError('Choose the committee.', 'e-committee');
  if (d.committee.length > 60) return formError('Keep the committee name under 60 characters.', 'e-committee');
  if (d.contactName.length < 2) return formError('Add your name.', 'e-name');
  if (d.contactName.length > 80) return formError('Keep your name under 80 characters.', 'e-name');
  if (d.details.length > 2000) return formError('Keep the details under 2,000 characters.', 'e-details');
  if (d.link && (!/^https?:\/\/\S+$/i.test(d.link) || !safeUrl(d.link))) return formError('Links need to start with https://.', 'e-link');
  if (d.coverage && !d.coverageKinds.length) return formError('Choose what you need: photos, video, or both.', 'e-kinds-first', 'gc-kinds-err');
  if (d.coverageKinds.some((k) => !COV[k])) return formError('Choose photos or video from the list.', 'e-kinds-first', 'gc-kinds-err');
  if (d.coverageNote.length > 800) return formError('Keep the note for the media committee under 800 characters.', 'e-note');
  const existing = form.dataset.id ? S.eventsById.get(form.dataset.id) : null;
  // A chair's events start today or later; an event already on a past date can keep it.
  if (isChair() && d.date < todayISO() && (!existing || existing.date !== d.date)) return formError('That date has passed. Choose today or a later date.', 'e-date');
  let saved;
  try { saved = await withBusy(form, () => api.saveEvent(d, existing ? { id: existing.id } : {})); } catch (e) {
    if (existing && EVENT_GONE.test(e.message || '')) { toast(e.message); return dropEvent(existing.id); }
    // The database has no events tables yet, and the form went out before the page found that out.
    if (NOT_SET_UP.test(e.message || '')) return eventsNotSetUp();
    return formError(e.message);
  }
  const e = upsertEvent(saved);
  S.sel = e.date;
  const dd = parse(e.date);
  S.ym = { y: dd.getFullYear(), m: dd.getMonth() };
  // The media team is emailed about an event still to come, not one whose date has passed.
  const asked = e.coverage && !(existing && existing.coverage) && e.date >= todayISO();
  toast(`${existing ? 'Event saved' : 'Event added'}${asked ? '. The media team will hear that it needs coverage.' : ''}`);
  if (existing) { S.drawer = { type: 'event', data: e.id, snap: '' }; drawDrawer(true); render(); return; }
  // A new event shows where it sits: leave Requests, Results, or the guide for the calendar.
  if (S.view !== 'calendar' && S.view !== 'agenda') setView(narrow() ? 'agenda' : 'calendar'); else render();
  closeDrawer();
}

// Takes an event off this page, with its assignments, and closes its drawer: it was removed here,
// or someone else removed it while it was open here.
const EVENT_GONE = /^That event no longer exists\.$/;
function dropEvent(id) {
  setEvents(S.events.filter((e) => e.id !== id));
  setAssignments(S.assignments.filter((a) => a.eventId !== id));
  render();
  closeDrawer();
}

async function deleteEvent(id) {
  try { await api.deleteEvent(id); } catch (e) { toast(e.message); if (EVENT_GONE.test(e.message || '')) dropEvent(id); return; }
  toast('Event deleted');
  dropEvent(id);
}

// Assign a post or an event to the person picked in its drawer.
async function assignItem(kind, id, button) {
  const pick = $('#gc-assign-who', el.drawer), noteBox = $('#gc-assign-note', el.drawer);
  if (!isStaff() || !pick) return;
  if (!pick.value) { toast('Choose someone to assign.'); pick.focus(); return; }
  const [personKind, personId] = pick.value.split(':');
  // The picker can be older than the list: it is left alone while someone is chosen in it, and he
  // may have come off the media committee since. The choice is sent all the same, and the answer
  // says what happened to him. When he is not in the list, or the answer says he cannot be
  // assigned, the list is read again and the picker redrawn, with the note that was typed kept.
  const listed = (S.team || []).find((x) => x.kind === personKind && x.id === personId);
  const typed = noteBox ? noteBox.value : '', note = typed.trim();
  if (note.length > 300) { toast('Keep the note under 300 characters.'); noteBox.focus(); return; }
  if (button) button.disabled = true;
  let res;
  try { res = await api.assign({ kind, id, personKind, personId, note }); } catch (e) {
    toast(e.message);
    if (button) button.disabled = false;
    if (kind === 'event' && EVENT_GONE.test(e.message || '')) dropEvent(id);
    else if (!listed || PERSON_GONE.test(e.message || '')) await redrawPicker(kind, id, typed);
    return;
  }
  setAssignments([...S.assignments.filter((a) => a.id !== res.assignment.id), res.assignment]);
  const given = normAssign(res.assignment), person = listed || { name: given.name, hasEmail: true };
  toast(isMyAssignment(given) ? 'Assigned to you.' : res.emailed ? `Assigned to ${person.name}. He gets an email.`
    : person.hasEmail ? `Assigned to ${person.name}. No email went out, so let him know.` : `Assigned to ${person.name}. No email on file, so let him know.`);
  if (!listed) await loadTeam();
  afterAssignChange();
}

// Reads the list of people again and redraws the picker of the post or event that is open, with
// the note that was typed still in its box. PERSON_GONE is what the database, or the demo, says
// about someone who cannot be assigned any more.
const PERSON_GONE = /^That person is no longer on the list\.$| is not on the media committee\. Add him in Manage access first\.$/;
async function redrawPicker(kind, id, typed) {
  await loadTeam();
  if (!S.drawer || S.drawer.type !== kind || S.drawer.data !== id) return;
  drawDrawer(false);
  const noteBox = $('#gc-assign-note', el.drawer);
  if (noteBox) noteBox.value = typed;
  holdAssign();
  const next = $('#gc-assign-who', el.drawer) || $('#gc-drawer-title', el.drawer);
  if (next) next.focus();
}

const ASSIGNMENT_GONE = /^That assignment is no longer there\.$/;
async function unassignItem(assignmentId) {
  const a = S.assignments.find((x) => x.id === assignmentId);
  if (!isStaff() || !a) return;
  try { await api.unassign(assignmentId); } catch (e) {
    toast(e.message);
    // Someone else took it back first, or removed the event. It comes off this page too, and a
    // refresh takes away an event that is gone.
    if (ASSIGNMENT_GONE.test(e.message || '')) {
      setAssignments(S.assignments.filter((x) => x.id !== assignmentId));
      afterAssignChange();
      quietRefresh(true);
    }
    return;
  }
  setAssignments(S.assignments.filter((x) => x.id !== assignmentId));
  toast(`${a.name} no longer has this one.`);
  afterAssignChange();
}

// Redraw the open drawer and the page behind it, and put focus back in the Assigned to block.
function afterAssignChange() {
  if (S.drawer && (S.drawer.type === 'post' || S.drawer.type === 'event')) {
    drawDrawer(false);
    const next = $('#gc-assign-who', el.drawer) || $('#gc-assigned [data-act="unassign"]', el.drawer) || $('#gc-drawer-title', el.drawer);
    if (next) next.focus();
  }
  render();
}

async function submitRequest(form) {
  const d = collectRequest(form);
  if (!d.contactName || d.contactName.length < 2) return formError('Add your name.', 'r-name');
  if (!d.committee) return formError('Choose your committee.', 'r-committee');
  if (d.title.length < 3) return formError('Say what the post is about in a few words.', 'r-title');
  if (!parse(d.postDate)) return formError('Choose a post date.', 'r-date');
  const existing = form.dataset.id ? S.reqById.get(form.dataset.id) : null;
  if (daysBetween(todayISO(), d.postDate) < 0 && (!existing || existing.postDate !== d.postDate)) return formError('That post date has passed. Choose a future date.', 'r-date');
  if (d.about.length < 3) return formError('Add the details: who, what, when, and where.', 'r-about');
  if (!d.platforms.length) return formError('Choose at least one place to post.', '');
  const bad = badUrl(['r-asset', d.assetLink], ['r-link', d.link]);
  if (bad) return formError('Links need to start with https://.', bad);
  if (d.youth && !d.releases) return formError('Confirm that media releases are on file, or remove photos of young people.', 'r-releases');
  d.eventDate = parse(d.eventDate) ? d.eventDate : '';
  // Upload new files first, then send the request with all of them. If anything fails, remove what
  // this attempt uploaded so nothing is left behind, and keep the form as it was.
  const fs = S.drawer.files;
  const folder = isChair() ? S.me.member_id : 'staff';
  const btn = form.querySelector('[type=submit]');
  const label = btn.textContent;
  const uploaded = [];
  let saved;
  try {
    saved = await withBusy(form, async () => {
      for (let i = 0; i < fs.added.length; i++) {
        btn.textContent = fs.added.length > 1 ? `Uploading ${i + 1} of ${fs.added.length}` : 'Uploading';
        uploaded.push(await api.uploadFile(fs.added[i], folder));
      }
      btn.textContent = existing ? 'Updating' : 'Sending';
      d.files = [...fs.kept, ...uploaded];
      return existing ? api.updateRequest(existing.id, d) : api.submitRequest(d);
    });
  } catch (e) {
    btn.textContent = label;
    if (uploaded.length) api.removeFiles(uploaded.map((f) => f.path)).catch(() => {});
    return formError(e.message);
  }
  if (fs.removed.length) api.removeFiles(fs.removed).catch(() => {});
  upsertRequest(saved);
  toast(existing ? 'Request updated' : 'Request sent. Track it under Requests.');
  closeDrawer();
  if (!isStaff()) setView('requests'); else render();
}

async function setPostStatus(id, status) {
  const p = S.postsById.get(id);
  if (!p) return;
  try { await api.setPostStatus(id, status); } catch (e) { toast(e.message); if (S.drawer) drawDrawer(false); return; }
  upsertPost({ ...p, status });
  toast(`Marked ${STAT[status].label.toLowerCase()}`);
  if (S.drawer && S.drawer.type === 'post') drawDrawer(false);
  render();
}

async function deletePost(id) {
  try { await api.deletePost(id); } catch (e) { toast(e.message); return; }
  setPosts(S.posts.filter((p) => p.id !== id));
  setAssignments(S.assignments.filter((a) => a.postId !== id));
  setRequests(S.requests.map((r) => (r.postId === id ? { ...r, postId: '' } : r)));
  toast('Post deleted');
  render();
  closeDrawer();
}

async function reviewRequest(id, status) {
  const ta = $('#gc-review-note', el.drawer);
  const note = ((ta || {}).value || '').trim();
  if (status !== 'new' && !note) { if (ta) ta.focus(); toast('Write a note for the chair first.'); return; }
  try { upsertRequest(await api.reviewRequest(id, status, note)); } catch (e) { toast(e.message); return; }
  toast(status === 'declined' ? 'Request declined' : status === 'new' ? 'Request reopened' : 'Question sent to the chair');
  if (S.drawer) drawDrawer(false);
  render();
}

async function submitSignin(form) {
  const kind = form.dataset.kind;
  const v = (id) => String(($('#' + id, form) || {}).value || '').trim();
  S.signin.done = '';
  try {
    if (kind === 'join') {
      const code = v('s-code'), name = v('s-name').replace(/\s+/g, ' '), pin = v('s-pin');
      if (!code) return formError('Enter the chapter code.', 's-code');
      if (name.length < 2 || name.length > 40) return formError('Use 2 to 40 characters for your name.', 's-name');
      if (!/^\d{4,6}$/.test(pin)) return formError('Your PIN must be 4 to 6 digits.', 's-pin');
      await withBusy(form, () => api.join({ code, name, pin, committee: v('s-committee') }));
      return afterSignIn();
    }
    if (kind === 'rejoin') {
      const name = v('s-name').replace(/\s+/g, ' '), pin = v('s-pin');
      if (name.length < 2) return formError('Enter the name you used the first time.', 's-name');
      if (!/^\d{4,6}$/.test(pin)) return formError('Your PIN is 4 to 6 digits.', 's-pin');
      await withBusy(form, () => api.rejoin({ name, pin }));
      return afterSignIn();
    }
    if (kind === 'staff') {
      const email = v('s-email'), password = ($('#s-password', form) || {}).value || '';
      if (!email || !password) return formError('Enter your email and password.', email ? 's-password' : 's-email');
      await withBusy(form, () => api.staffSignIn(email, password));
      return afterStaffLogin();
    }
    if (kind === 'claim') {
      const name = v('s-staff-name'), code = v('s-media-code');
      if (name.length < 2) return formError('Add your name.', 's-staff-name');
      if (!code) return formError('Enter the media code.', 's-media-code');
      await withBusy(form, () => api.claimStaff(code, name));
      return afterSignIn();
    }
  } catch (e) {
    return formError(e.message);
  }
}

async function staffSignUp() {
  const form = $('#gc-form', el.drawer);
  if (!form) return;
  const email = String(($('#s-email', form) || {}).value || '').trim(), password = ($('#s-password', form) || {}).value || '';
  if (!/^\S+@\S+\.\S+$/.test(email)) return formError('Enter your email address.', 's-email');
  if (password.length < 8) return formError('Use a password of at least 8 characters.', 's-password');
  try {
    const res = await withBusy(form, () => api.staffSignUp(email, password));
    if (res && res.needsConfirm) {
      S.signin.done = 'Check your email for the confirmation link, then come back here and sign in.';
      drawDrawer(false);
      return;
    }
    return afterStaffLogin();
  } catch (e) {
    return formError(e.message);
  }
}

// After an email sign-in: the media team goes straight in; anyone else sees the claim step.
async function afterStaffLogin() {
  await refreshIdentity();
  if (isStaff()) return afterSignIn();
  S.signin.mode = 'staff';
  S.signin.note = '';
  drawDrawer(true);
}

async function afterSignIn() {
  await refreshIdentity();
  S.signin.note = '';
  S.signin.done = '';
  closeDrawer();
  toast(signedIn() ? `Signed in as ${S.me.name}` : 'Signed in');
  render();
  await loadData();
}

async function signOut() {
  try { await api.signOut(); } catch (e) { toast(e.message); return; }
  store.del('was-member');
  S.signin = { mode: store.get('last-name', '') ? 'rejoin' : 'join', note: '', done: '' };
  await refreshIdentity().catch(() => { S.role = 'visitor'; S.me = { role: 'visitor' }; });
  if (S.drawer) closeDrawer();
  toast('Signed out');
  render();
  await loadData();
}

// ---------------------------------------------------------------- export
// A cell that starts with =, +, -, @, a tab, or a carriage return gets a single quote in front, so a
// spreadsheet shows what was typed and does not run it as a formula. Only text a person typed can
// start that way: the dates, times, and labels the page writes never do.
function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
// The exports hold what the agenda shows, posts and events alike.
const exportList = agendaList;
const assignedNames = (kind, id) => assignedTo(kind, id).map((a) => a.name).join(', ');
const coverageText = (e) => (e.coverage ? `${kindsText(e.coverageKinds) || 'Coverage'}${e.coverageNote ? `: ${e.coverageNote}` : ''}` : '');

// One row per post or event. The post columns come first, as they always have; an event has "Event"
// for its category and fills the last four columns, which were added for events and assignments.
function toCSV(list) {
  const rows = [['Date', 'Title', 'Category', 'National program', 'Format', 'Platforms', 'Status', 'Committee', 'Event date', 'Post idea', 'Post link', 'Caption', 'Creative', 'Notes', 'Source', 'Time', 'Place', 'Coverage', 'Assigned to']];
  for (const it of list) {
    if (it.kind === 'event') {
      const e = it.x;
      rows.push([e.date, e.title, 'Event', '', '', '', '', e.committee, e.date, '', e.link, '', '', e.details, '', timeRange(e), e.location, coverageText(e), assignedNames('event', e.id)]);
      continue;
    }
    const p = it.x;
    rows.push([p.date, p.title, CAT[p.category].label, p.program ? PROG[p.program].label : '', FMT[p.format].label, platList(p.platforms), STAT[p.status].label, p.committee, p.eventDate, p.concept, p.link, p.caption, p.assetLink, p.notes, p.source, '', '', '', assignedNames('post', p.id)]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

// iCalendar text: escape per RFC 5545 and fold lines at 75 bytes.
const icsEsc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const encoder = new TextEncoder();
function icsFold(line) {
  if (encoder.encode(line).length <= 75) return line;
  let out = '', cur = '', bytes = 0, limit = 75;
  for (const ch of line) {
    const b = encoder.encode(ch).length;
    if (bytes + b > limit) { out += cur + '\r\n '; cur = ''; bytes = 0; limit = 74; }
    cur += ch;
    bytes += b;
  }
  return out + cur;
}
function toICS(list) {
  const stampNow = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Gamma Iota Lambda Chapter//Content Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:GIL content calendar'];
  for (const it of list) {
    const day = it.date.replace(/-/g, ''), next = iso(addDays(parse(it.date), 1)).replace(/-/g, '');
    if (it.kind === 'event') {
      // An event with a start time is written in local time with no zone, so it reads 7:00 PM on
      // every device. One with no time takes the whole day, as a post does.
      const e = it.x, clock = (t) => `${t.replace(':', '')}00`;
      const who = assignedNames('event', e.id);
      const desc = [`Event${e.committee ? ' · ' + e.committee : ''}`, e.details, e.coverage ? `Coverage: ${coverageText(e)}` : '', who ? `Assigned to: ${who}` : ''].filter(Boolean).join('\n');
      lines.push('BEGIN:VEVENT', `UID:event-${e.id}@gil1906.org`, `DTSTAMP:${stampNow}`);
      if (e.startTime) {
        lines.push(`DTSTART:${day}T${clock(e.startTime)}`);
        // An end before the start is past midnight, so it lands on the next day. An end at the
        // start gives no length, so it is left out and the entry is a moment, not 24 hours.
        if (e.endTime && e.endTime !== e.startTime) lines.push(`DTEND:${e.endTime > e.startTime ? day : next}T${clock(e.endTime)}`);
      } else lines.push(`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${next}`);
      lines.push(`SUMMARY:${icsEsc(e.title)}`, `DESCRIPTION:${icsEsc(desc)}`, 'CATEGORIES:Event');
      if (e.location) lines.push(`LOCATION:${icsEsc(e.location)}`);
      if (safeUrl(e.link)) lines.push(`URL:${safeUrl(e.link)}`);
      lines.push('END:VEVENT');
      continue;
    }
    const p = it.x, has = assignedNames('post', p.id);
    const desc = [
      `${CAT[p.category].label}${p.program ? ' · ' + PROG[p.program].short : ''} · ${FMT[p.format].label}`,
      p.platforms.length ? 'Platforms: ' + platList(p.platforms) : '',
      `Status: ${STAT[p.status].label}`,
      has ? `Assigned to: ${has}` : '',
      p.concept
    ].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${p.id}@gil1906.org`, `DTSTAMP:${stampNow}`, `DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${next}`,
      `SUMMARY:${icsEsc(p.title)}`, `DESCRIPTION:${icsEsc(desc)}`, `CATEGORIES:${icsEsc(CAT[p.category].label)}`, 'TRANSP:TRANSPARENT');
    if (safeUrl(p.link)) lines.push(`URL:${safeUrl(p.link)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(icsFold).join('\r\n') + '\r\n';
}

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function exportFile(kind) {
  const list = exportList();
  if (!list.length) { toast('Nothing to export with these filters.'); return; }
  if (kind === 'ics') {
    download('gil-content-calendar.ics', toICS(list), 'text/calendar;charset=utf-8');
    toast(`Calendar file with ${countItems(list)} downloaded`);
  } else {
    download('gil-content-calendar.csv', '\ufeff' + toCSV(list), 'text/csv;charset=utf-8');
    toast(`Spreadsheet with ${countItems(list)} downloaded`);
  }
}

// ---------------------------------------------------------------- copy and toast
async function copyFrom(id) {
  const node = document.getElementById(id);
  if (!node) return;
  try { await navigator.clipboard.writeText(node.textContent); toast('Caption copied'); } catch {
    const r = document.createRange();
    r.selectNodeContents(node);
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(r);
    toast('Caption selected. Copy it with your keyboard.');
  }
}
let toastTimer = 0;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.hidden = true; }, 3600);
}

// ---------------------------------------------------------------- navigation
function setView(v) {
  if (!VIEWS.includes(v)) return;
  S.view = v;
  store.set('view', v);
  try { history.replaceState(null, '', '#' + v); } catch { /* file:// previews */ }
  render();
  // If the reader had scrolled past the top of the view, bring it back under the nav and toolbar.
  const navH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h')) || 0;
  const bar = $('#gc-bar');
  const sticky = window.matchMedia('(min-width: 901px)').matches;
  const target = el.layout.getBoundingClientRect().top + window.scrollY - navH - (sticky && bar ? bar.offsetHeight : 0);
  if (window.scrollY > target) window.scrollTo({ top: Math.max(0, target), behavior: 'auto' });
}
function shiftMonth(n) {
  const d = new Date(S.ym.y, S.ym.m + n, 1);
  S.ym = { y: d.getFullYear(), m: d.getMonth() };
  const t = new Date();
  S.sel = (d.getFullYear() === t.getFullYear() && d.getMonth() === t.getMonth()) ? todayISO() : iso(d);
  renderMain();
  renderRail();
}

// ---------------------------------------------------------------- events
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act]');
  if (!t || !t.closest('.gc')) return;
  const act = t.dataset.act, id = t.dataset.id;
  switch (act) {
    case 'view': setView(t.dataset.view); break;
    case 'day': {
      S.sel = t.dataset.date;
      const d = parse(S.sel);
      if (d.getMonth() !== S.ym.m || d.getFullYear() !== S.ym.y) S.ym = { y: d.getFullYear(), m: d.getMonth() };
      renderMain();
      if (narrow() || t.classList.contains('more')) { const panel = $('#gc-daypanel'); if (panel) panel.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' }); }
      break;
    }
    case 'prev': shiftMonth(-1); break;
    case 'next': shiftMonth(1); break;
    case 'today': { const n = new Date(); S.ym = { y: n.getFullYear(), m: n.getMonth() }; S.sel = todayISO(); renderMain(); renderRail(); break; }
    case 'cat': {
      // Events is one more toggle in the row. With everything off, everything comes back on.
      const k = t.dataset.cat;
      if (k === 'event') S.f.events = !S.f.events;
      else if (S.f.cats.has(k)) S.f.cats.delete(k); else S.f.cats.add(k);
      if (!S.f.cats.size && !(eventsOn() && S.f.events)) { CATS.forEach((c) => S.f.cats.add(c.key)); S.f.events = true; }
      store.set('cats', [...S.f.cats]);
      store.set('events', S.f.events);
      render();
      { const again = el.cats.querySelector(`[data-cat="${CSS.escape(k)}"]`); if (again) again.focus(); }
      break;
    }
    case 'work': {
      // Needs coverage and Assigned to me: one at a time. The rail's links turn a list on and show
      // it in the agenda, where it reads as a list.
      const k = t.dataset.work === 'cover' ? 'cover' : 'mine';
      const on = t.dataset.on ? true : !S.f[k];
      S.f.cover = false; S.f.mine = false;
      S.f[k] = on;
      if (t.dataset.on && S.view !== 'agenda') setView('agenda'); else render();
      { const again = el.work.querySelector(`[data-work="${k}"]`); if (again) again.focus(); }
      break;
    }
    case 'clear-filters':
      S.f.cats = new Set(CATS.map((c) => c.key)); S.f.events = true; S.f.cover = false; S.f.mine = false;
      S.f.program = ''; S.f.status = ''; S.f.q = ''; el.q.value = '';
      store.set('cats', [...S.f.cats]);
      store.set('events', true);
      render();
      break;
    case 'past': S.f.past = t.checked; renderMain(); break;
    case 'export': exportFile(t.dataset.kind); break;
    case 'req-tab': S.reqTab = t.dataset.tab; renderMain(); break;
    case 'post': openDrawer('post', id, S.drawer ? S.lastTrigger : t); break;
    case 'req': openDrawer('request', id, S.drawer ? S.lastTrigger : t); break;
    case 'event': openDrawer('event', id, S.drawer ? S.lastTrigger : t); break;
    case 'add-event': if (canAddEvent()) openDrawer('event-edit', { date: t.dataset.date || S.sel || todayISO() }, t); break;
    case 'edit-event': { const ev = S.eventsById.get(id); if (ev && canEditEvent(ev)) openDrawer('event-edit', { id }, S.lastTrigger); break; }
    case 'delete-event': {
      // The same inline question the post editor asks. Keep it puts the buttons back as they were,
      // without touching what has been typed.
      const foot = $('#gc-dfoot', el.drawer);
      if (!foot) break;
      S.drawer.foot = foot.innerHTML;
      foot.innerHTML = `<div class="confirm"><span>Delete this event for everyone?</span><button type="button" class="btn quiet" data-act="keep-event">Keep it</button><button type="button" class="btn danger" data-act="confirm-delete-event" data-id="${esc(id)}">Delete event</button></div>`;
      const k = foot.querySelector('[data-act="keep-event"]');
      if (k) k.focus();
      break;
    }
    case 'keep-event': {
      const foot = $('#gc-dfoot', el.drawer);
      if (!foot || !S.drawer || !S.drawer.foot) { drawDrawer(false); break; }
      foot.innerHTML = S.drawer.foot;
      const d = foot.querySelector('[data-act="delete-event"]');
      if (d) d.focus();
      break;
    }
    case 'confirm-delete-event': deleteEvent(id); break;
    case 'assign': assignItem(t.dataset.kind, id, t); break;
    case 'unassign': unassignItem(id); break;
    case 'add-post': if (isStaff()) openDrawer('post-edit', { date: t.dataset.date || S.sel || todayISO() }, t); break;
    case 'edit-post': if (isStaff()) openDrawer('post-edit', { id }, S.lastTrigger); break;
    case 'request-new': if (canRequest()) openDrawer('request-new', null, t); else if (!signedIn()) openDrawer('signin', null, t); break;
    case 'edit-request': openDrawer('request-edit', id, S.drawer ? S.lastTrigger : t); break;
    case 'approve': {
      if (!isStaff()) break;
      const r = S.reqById.get(id);
      if (!r) break;
      openDrawer('post-edit', {
        fromRequest: r.id, date: r.postDate, prefill: {
          title: r.title, date: r.postDate || todayISO(), category: 'chapter', program: r.program, format: r.format,
          platforms: r.platforms.length ? r.platforms : ['instagram'], status: 'planned',
          committee: r.committee || 'Other', concept: r.about, caption: r.caption,
          assetLink: r.assetLink, link: r.link, eventDate: r.eventDate,
          notes: `Requested by ${r.contactName || 'a chair'}${r.committee ? ', ' + r.committee : ''}.${r.youth ? ' Includes young people; releases confirmed.' : ''}`
        }
      }, S.drawer ? S.lastTrigger : t);
      break;
    }
    case 'ask-info': showReviewBox(id, 'info'); break;
    case 'decline': showReviewBox(id, 'decline'); break;
    case 'cancel-review': drawDrawer(false); break;
    case 'confirm-info': reviewRequest(id, 'needs-info'); break;
    case 'confirm-decline': reviewRequest(id, 'declined'); break;
    case 'reopen': reviewRequest(id, 'new'); break;
    case 'mark-posted': setPostStatus(id, 'posted'); break;
    case 'delete-post': {
      const foot = $('#gc-dfoot', el.drawer);
      if (!foot) break;
      foot.innerHTML = `<div class="confirm"><span>Delete this post for everyone?</span><button type="button" class="btn quiet" data-act="keep-post">Keep it</button><button type="button" class="btn danger" data-act="confirm-delete" data-id="${esc(id)}">Delete post</button></div>`;
      const k = foot.querySelector('[data-act="keep-post"]');
      if (k) k.focus();
      break;
    }
    case 'keep-post': drawDrawer(false); break;
    case 'confirm-delete': deletePost(id); break;
    case 'copy': copyFrom(t.dataset.target); break;
    case 'close': closeDrawer(); break;
    case 'reload': location.reload(); break;
    case 'signin': S.signin.done = ''; if (t.dataset.mode) S.signin.mode = t.dataset.mode; openDrawer('signin', null, t); break;
    case 'signin-mode': S.signin.mode = t.dataset.mode; S.signin.done = ''; drawDrawer(false); { const b = el.drawer.querySelector(`[data-mode="${t.dataset.mode}"]`); if (b) b.focus(); } break;
    case 'staff-signup': staffSignUp(); break;
    case 'signout': signOut(); break;
    case 'access': if (isStaff()) { S.access = { members: null, staff: null, error: '', pending: null }; openDrawer('access', null, t); loadAccess(); } break;
    case 'm-reset': S.access.pending = { id, kind: 'reset' }; drawDrawer(false); { const f = document.getElementById('gc-pin-' + id); if (f) f.focus(); } break;
    case 'm-remove': S.access.pending = { id, kind: 'remove' }; drawDrawer(false); break;
    case 'm-cancel': S.access.pending = null; drawDrawer(false); break;
    case 'm-chair': S.access.pending = { id, kind: 'chair' }; drawDrawer(false); { const f = document.getElementById('gc-chair-' + id); if (f) f.focus(); } break;
    case 'm-chair-save': setChair(id, true); break;
    case 'm-viewer': setChair(id, false); break;
    case 'm-media': setMedia(id, true); break;
    case 'm-media-off': setMedia(id, false); break;
    case 'file-remove': {
      const fs = S.drawer && S.drawer.files;
      if (!fs) break;
      const i = Number(t.dataset.i);
      if (t.dataset.kind === 'kept') { const [f] = fs.kept.splice(i, 1); if (f) fs.removed.push(f.path); } else fs.added.splice(i, 1);
      renderFileList();
      const pick = $('#r-files', el.drawer);
      if (pick) pick.focus();
      break;
    }
    case 'm-reset-save': resetPin(id); break;
    case 'm-remove-confirm': removeMember(id); break;
    case 'demo-role': demoRole(t.dataset.role); break;
    case 'demo-reset': api.reset(); store.del('view'); location.reload(); break;
    case 'r-period': resultsControl('period', t.dataset.period, 'r-period'); break;
    case 'r-platform': resultsControl('platform', t.dataset.platform, 'r-platform'); break;
    case 'r-measure': resultsControl('measure', t.dataset.measure, 'r-measure'); break;
    case 'r-table': {
      const c = t.dataset.chart;
      if (S.results.tables.has(c)) S.results.tables.delete(c); else S.results.tables.add(c);
      renderMain();
      const again = el.view.querySelector(`[data-act="r-table"][data-chart="${CSS.escape(c)}"]`);
      if (again) again.focus();
      break;
    }
    case 'r-top-all': S.results.topAll = !S.results.topAll; renderMain(); break;
    case 'r-unmatched-all': S.results.unmatchedAll = !S.results.unmatchedAll; renderMain(); break;
    case 'r-connect': connectSocial(t.dataset.platform, t); break;
    case 'r-disconnect': S.results.confirm = t.dataset.platform; renderMain(); break;
    case 'r-disconnect-cancel': S.results.confirm = ''; renderMain(); break;
    case 'r-disconnect-confirm': disconnectSocial(t.dataset.platform); break;
    case 'r-refresh': syncNow(t); break;
    case 'r-notice-close': S.results.notice = null; renderMain(); break;
    case 'playbook-pick': if (canPlaybook() && !S.playbook.busy) playbookPick.click(); break;
    case 'playbook-retry': S.playbook = freshPlaybook(); renderMain(); break;
    case 'contact-add': if (canContacts()) openDrawer('contact-edit', null, t); break;
    case 'contact-edit': if (canContacts()) openDrawer('contact-edit', id, t); break;
    case 'contact-today': { const box = $('#k-checked', el.drawer); if (box) { box.value = todayISO(); box.focus(); } break; }
    case 'delete-contact': {
      const foot = $('#gc-dfoot', el.drawer);
      if (!foot) break;
      S.drawer.foot = foot.innerHTML;
      foot.innerHTML = `<div class="confirm"><span>Remove this outlet from the list?</span><button type="button" class="btn quiet" data-act="keep-contact">Keep it</button><button type="button" class="btn danger" data-act="confirm-delete-contact" data-id="${esc(id)}">Remove contact</button></div>`;
      const k = foot.querySelector('[data-act="keep-contact"]');
      if (k) k.focus();
      break;
    }
    case 'keep-contact': {
      const foot = $('#gc-dfoot', el.drawer);
      if (!foot || !S.drawer || !S.drawer.foot) { drawDrawer(false); break; }
      foot.innerHTML = S.drawer.foot;
      const d = foot.querySelector('[data-act="delete-contact"]');
      if (d) d.focus();
      break;
    }
    case 'confirm-delete-contact': deleteContact(id); break;
    case 'contacts-import': if (canContacts()) contactsPick.click(); break;
    case 'contacts-import-run': runContactsImport(); break;
    case 'contacts-import-cancel': { S.contacts.importing = null; redrawContacts(); const b = el.view.querySelector('[data-act="contacts-import"]'); if (b) b.focus(); break; }
    case 'contacts-download': if (canContacts()) download(`gil-media-contacts-${todayISO()}.csv`, `\ufeff${contactsCsv(S.contacts.rows)}`, 'text/csv'); break;
    case 'contacts-retry': S.contacts = freshContacts(); renderMain(); break;
    case 'c-tier': contactFilter((f) => { f.tier = t.dataset.tier || ''; }, `[data-act="c-tier"][data-tier="${CSS.escape(t.dataset.tier || '')}"]`); break;
    case 'c-black': contactFilter((f) => { f.black = !f.black; }, '[data-act="c-black"]'); break;
    case 'c-clear': contactFilter((f) => { Object.assign(f, freshContacts().f); }, '#gc-cq'); break;
    case 'social': openDrawer('social', id, S.drawer ? S.lastTrigger : t); break;
    case 'social-save': saveMatch(id, 'manual'); break;
    case 'social-none': saveMatch(id, 'none'); break;
    case 'social-auto': saveMatch(id, 'auto'); break;
  }
});

async function resetPin(id) {
  const input = document.getElementById('gc-pin-' + id);
  const pin = input ? input.value.trim() : '';
  if (!/^\d{4,6}$/.test(pin)) { toast('The new PIN must be 4 to 6 digits.'); if (input) input.focus(); return; }
  const m = (S.access.members || []).find((x) => x.id === id);
  try { await api.resetPin(id, pin); } catch (e) { toast(e.message); return; }
  S.access.pending = null;
  toast(`PIN reset. Tell ${m ? m.name : 'him'} the new PIN privately.`);
  await loadAccess();
}
async function removeMember(id) {
  try { await api.removeMember(id); } catch (e) { toast(e.message); return; }
  S.access.pending = null;
  S.team = null; // he may have been on the media committee
  toast('Brother removed');
  await loadAccess();
  await loadData();
}
async function setChair(id, chair) {
  const m = (S.access.members || []).find((x) => x.id === id);
  let committee = '';
  if (chair) {
    const pick = document.getElementById('gc-chair-' + id);
    committee = pick ? pick.value : '';
    if (!committee) { toast('Choose the committee he chairs.'); if (pick) pick.focus(); return; }
  }
  try { await api.setChair(id, chair, committee); } catch (e) { toast(e.message); return; }
  S.access.pending = null;
  const name = m ? m.name : 'He';
  toast(chair ? `${name} can now send requests${eventsOn() ? ' and add events' : ''} for ${committee}.` : `${name} can view the calendar. He no longer sends requests.`);
  await loadAccess();
}
// On the media committee a Brother can be assigned posts and coverage. Taking him off leaves what he
// already has and stops new assignments.
async function setMedia(id, on) {
  const m = (S.access.members || []).find((x) => x.id === id);
  try { await api.setMedia(id, on); } catch (e) { toast(e.message); return; }
  S.access.pending = null;
  const name = m ? m.name : 'He';
  toast(on ? `${name} can now be assigned posts and coverage.` : `${name} is off the media committee.`);
  await Promise.all([loadAccess(), loadTeam()]);
  const again = el.drawer.querySelector(`[data-act="${on ? 'm-media-off' : 'm-media'}"][data-id="${CSS.escape(id)}"]`);
  if (again) again.focus();
}
async function setChapterCode(form) {
  const input = $('#gc-new-code', form);
  const code = input ? input.value.trim() : '';
  if (code.length < 6) return formError('Use a chapter code of at least 6 characters.', 'gc-new-code', 'gc-code-err');
  try { await withBusy(form, () => api.setChapterCode(code)); } catch (e) { return formError(e.message, 'gc-new-code', 'gc-code-err'); }
  input.value = '';
  const err = $('#gc-code-err', el.drawer);
  if (err) err.hidden = true;
  toast('Chapter code changed. Share the new code with brothers.');
}
async function demoRole(role) {
  api.setRole(role);
  if (S.drawer) closeDrawer();
  await refreshIdentity();
  await loadData();
  toast({ staff: 'Viewing as the media team', chair: 'Viewing as a committee chair', media: 'Viewing as a Brother on the media committee', member: 'Viewing as a brother' }[role] || 'Viewing as a visitor');
}

document.addEventListener('submit', (e) => {
  const form = e.target;
  if (!form.closest || !form.closest('.gc')) return;
  e.preventDefault();
  const kind = form.dataset.kind;
  if (kind === 'post') submitPost(form);
  else if (kind === 'event') submitEvent(form);
  else if (kind === 'request') submitRequest(form);
  else if (kind === 'contact') submitContact(form);
  else if (kind === 'code') setChapterCode(form);
  else if (['join', 'rejoin', 'staff', 'claim'].includes(kind)) submitSignin(form);
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'gc-quick-status') setPostStatus(t.dataset.id, t.value);
  // The whole page, shell included: the Events toggle steps aside while either one is set.
  else if (t.id === 'gc-f-program') { S.f.program = t.value; render(); }
  else if (t.id === 'gc-f-status') { S.f.status = t.value; render(); }
  else if (t.id === 'r-youth') { const row = $('#gc-releases-row', el.drawer); if (row) row.hidden = !t.checked; }
  else if (t.id === 'e-coverage') { const box = $('#gc-coverage-box', el.drawer); if (box) box.hidden = !t.checked; }
  else if (t.id === 'gc-assign-who') holdAssign();
  else if (t.id === 'r-files') { addFiles([...t.files]); t.value = ''; }
  else if (t.id === 'gc-c-place') { S.contacts.f.place = t.value; drawContactList(); }
  else if (t.id === 'gc-c-beat') { S.contacts.f.beat = t.value; drawContactList(); }
  else if (t.id === 'gc-c-status') { S.contacts.f.status = t.value; drawContactList(); }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'r-date') updateLeadHint();
  else if (e.target.id === 'gc-cq') { S.contacts.f.q = e.target.value; drawContactList(); }
  else if (e.target.id === 'gc-assign-note') holdAssign();
});
// While someone is picked or a note is typed in an Assigned to block, a background refresh leaves the
// drawer alone.
function holdAssign() {
  const box = $('#gc-assign', el.drawer), pick = $('#gc-assign-who', el.drawer), note = $('#gc-assign-note', el.drawer);
  if (box) box.toggleAttribute('data-pending', !!((pick && pick.value) || (note && note.value)));
}
// Enter in the note assigns, the way Enter in a form saves it.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.target.id !== 'gc-assign-note') return;
  e.preventDefault();
  const b = $('#gc-assign [data-act="assign"]', el.drawer);
  if (b) b.click();
});
// Drag files onto the request form's upload area.
const dropZone = (e) => (e.target && e.target.closest ? e.target.closest('#gc-drop') : null);
document.addEventListener('dragover', (e) => {
  const zone = dropZone(e);
  if (!zone) return;
  e.preventDefault();
  zone.classList.add('over');
});
document.addEventListener('dragleave', (e) => {
  const zone = dropZone(e);
  if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove('over');
});
document.addEventListener('drop', (e) => {
  const zone = dropZone(e);
  if (!zone) return;
  e.preventDefault();
  zone.classList.remove('over');
  if (e.dataTransfer && e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]);
});
let qTimer = 0;
el.q.addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => { S.f.q = el.q.value; renderMain(); renderRail(); }, 140); });
el.scrim.addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => {
  if (!S.drawer) return;
  if (e.key === 'Escape') { e.preventDefault(); closeDrawer(); return; }
  if (e.key === 'Tab') {
    const f = [...el.drawer.querySelectorAll('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1], at = document.activeElement;
    // Shift+Tab goes round from the first control, and also from the panel's title or anything
    // else in the panel that Tab does not stop on: the next stop back would be the page behind.
    if (e.shiftKey && (at === first || (el.drawer.contains(at) && !f.includes(at)))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  }
});
let lastNarrow = narrow();
window.addEventListener('resize', () => { const n = narrow(); if (n !== lastNarrow) { lastNarrow = n; if (S.view === 'calendar') renderMain(); } });

// The site's nav is fixed; keep the page below it and the toolbar stuck just under it.
function watchNav() {
  const nav = document.getElementById('main-nav');
  if (!nav) return;
  // --nav-top is the bar's height at the top of the page. The page's top padding uses it, so the
  // slimmer bar of a scrolled phone page cannot make the page shorter and set the two chasing.
  const set = () => {
    const h = `${Math.ceil(nav.getBoundingClientRect().height)}px`;
    document.documentElement.style.setProperty('--nav-h', h);
    if (!nav.classList.contains('scrolled')) document.documentElement.style.setProperty('--nav-top', h);
  };
  set();
  if ('ResizeObserver' in window) new ResizeObserver(set).observe(nav, { box: 'border-box' });
  else window.addEventListener('resize', set);
}

// ---------------------------------------------------------------- loading
async function refreshIdentity() {
  const [settings, me] = await Promise.all([api.settings(), api.whoami()]);
  S.settings = { ready: !settings || settings.ready !== false };
  S.me = me && me.role ? me : { role: 'visitor' };
  S.role = ['staff', 'chair', 'member'].includes(S.me.role) ? S.me.role : 'visitor';
  S.account = api.account ? api.account() : null;
  if (S.role === 'member' || S.role === 'chair') { store.set('was-member', true); store.set('last-name', S.me.name); }
  if (S.role === 'staff') store.del('was-member');
}

// Everyone the media team can assign to. It loads with the events, on every refresh, so a Brother
// another login just put on the media committee shows up without a reload. If a read fails, the
// list already here stays.
async function loadTeam() {
  if (!isStaff() || !eventsOn()) { S.team = null; return; }
  try { S.team = (await api.assignable()).filter((x) => x && x.id && (x.kind === 'staff' || x.kind === 'member')); } catch (e) {
    console.warn('The list of people to assign could not load', e);
  }
}

// Events and assignments load on their own: if they can't, the posts still show. A database that
// has no events tables yet (the page can go out before its migration runs) turns the events side of
// the page off until they are there.
const NOT_SET_UP = /could not find the (table|function)|does not exist|schema cache/i;
// Turns the events side of the page off. An event form open at that moment closes and says why.
function eventsNotSetUp() {
  const was = S.eventsOff, form = !!S.drawer && S.drawer.type === 'event-edit';
  S.eventsOff = true; setEvents([], false); setAssignments([]); S.team = null;
  if (was && !form) return;
  // Drawn again now, not when the slower reads finish, so nothing about events lingers. The page
  // is drawn before the form closes, so focus goes to something that is still there.
  render();
  if (form) { closeDrawer(); toast('Events are not set up on this calendar yet.'); }
}
let eventsWarned = false;
async function loadEvents() {
  try {
    const [events, assignments] = await Promise.all([api.events(), api.assignments()]);
    S.eventsOff = false;
    setEvents(events);
    setAssignments(assignments);
  } catch (e) {
    if (NOT_SET_UP.test(e.message || '')) return eventsNotSetUp();
    console.warn('Events could not load', e);
    if (!S.loaded.events && !eventsWarned) { eventsWarned = true; toast('Events could not load. Reload the page to try again.'); }
    return;
  }
  if (isStaff()) await loadTeam();
}

async function loadData() {
  const jobs = [];
  if (signedIn()) jobs.push(api.posts().then((rows) => setPosts(rows)));
  else setPosts([], false);
  if (signedIn()) jobs.push(loadEvents());
  else { setEvents([], false); setAssignments([]); }
  if (!isStaff()) S.team = null;
  if (canRequest()) jobs.push(api.requests().then((rows) => setRequests(rows)));
  else setRequests([], false);
  if (isStaff()) jobs.push(loadResults());
  else S.results = freshResults();
  // The playbook loads when its tab is opened. Anyone but the media team holds nothing of it.
  if (!canPlaybook()) S.playbook = freshPlaybook();
  // The contacts load when their tab is opened, and again with each refresh while it is open.
  if (!canContacts()) S.contacts = freshContacts();
  else if (S.contacts.loaded && S.view === 'contacts' && !S.contacts.error) jobs.push(loadContacts());
  try {
    await Promise.all(jobs);
    S.loadError = '';
  } catch (e) {
    S.loadError = e.message || 'The calendar could not load.';
  }
  render();
  refreshDrawer();
}

// A brother's name can sign in on one device at a time. When this device lost it, say so once.
function noticeSignedOut() {
  store.del('was-member');
  S.signin = { mode: 'rejoin', note: 'You were signed out on this device, most likely because your name signed in on another phone or computer. Sign in again with your name and PIN.', done: '' };
}

let lastRefresh = 0;
async function quietRefresh(force) {
  if (S.role === 'loading' || S.bootError || S.refreshing) return;
  if (!force && Date.now() - lastRefresh < 30000) return;
  if (S.drawer && (S.drawer.type === 'signin' || S.drawer.type === 'post-edit' || S.drawer.type === 'event-edit' || S.drawer.type === 'contact-edit' || S.drawer.type.startsWith('request-'))) return;
  S.refreshing = true;
  lastRefresh = Date.now();
  try {
    const before = S.role, wasMedia = onMediaCommittee(), had = new Set(myAssignments().map((a) => a.id));
    await refreshIdentity();
    let said = false;
    if ((before === 'member' || before === 'chair') && S.role === 'visitor') {
      noticeSignedOut();
      if (S.drawer) closeDrawer();
      toast('You were signed out on this device.');
      said = true;
    } else if (before === 'member' && S.role === 'chair') {
      toast(eventsOn() ? 'You can now send post requests and add events.' : 'You can now send post requests.');
      said = true;
    } else if (before === S.role && !wasMedia && onMediaCommittee()) {
      toast('You are on the media committee now. Posts and coverage can be assigned to you.');
      said = true;
    }
    await loadData();
    // Something newly assigned to the person looking at the page: say so once.
    const fresh = signedIn() && S.role === before ? myAssignments().filter((a) => !had.has(a.id)) : [];
    if (fresh.length && !said) {
      const a = fresh[0], item = a.postId ? S.postsById.get(a.postId) : S.eventsById.get(a.eventId);
      toast(fresh.length === 1 && item ? `Assigned to you: ${item.title}` : `${fresh.length} new assignments for you. See Assigned to me.`);
    }
  } catch (e) {
    console.warn('Calendar refresh failed', e);
  } finally {
    S.refreshing = false;
  }
}

// "#signin" on the address asks for the sign-in drawer: the Sign in menu on every page links to
// calendar.html#signin. It comes off the address once handled, and the view on screen keeps its
// name there (calendar.html#agenda, calendar.html#calendar), the way a tab writes it, so a reload
// lands on the same view on any size of screen. On this page the menu's
// link is "#signin" alone, and a click on it is acted on directly (see boot), so it never reaches
// the address and Back still leaves the page in one press.
function signinFromHash() {
  try { history.replaceState(null, '', location.pathname + location.search + '#' + S.view); } catch { /* file:// previews */ }
  if (S.role !== 'visitor') toast('You are already signed in.');
  else if (!S.drawer || S.drawer.type !== 'signin') openDrawer('signin', null, null);
}

async function boot() {
  buildFilters();
  watchNav();
  initCharts();
  render();
  try {
    await api.init();
    await refreshIdentity();
  } catch (e) {
    S.bootError = e.message || 'Check your connection.';
    S.role = 'visitor';
    render();
    return;
  }
  if (S.role === 'visitor' && store.get('was-member', false)) noticeSignedOut();
  render();
  if (location.hash === '#signin') signinFromHash();
  window.addEventListener('hashchange', () => { if (location.hash === '#signin') signinFromHash(); });
  document.addEventListener('click', (e) => { if (e.target.closest('a[href="#signin"]')) { e.preventDefault(); signinFromHash(); } });
  if (backFromConnect) {
    try { history.replaceState(null, '', location.pathname + '#results'); } catch { /* file:// previews */ }
    if (isStaff()) {
      S.view = 'results';
      const label = (SOC[backFromConnect.platform] || {}).label || 'The account';
      S.results.notice = backFromConnect.error
        ? { ok: false, text: backFromConnect.error }
        : { ok: true, text: `${label} is connected. Its posts and numbers are coming in now and show up here in a minute or two.` };
      if (!backFromConnect.error) reloadResultsSoon([15000, 45000]);
    }
  }
  await loadData();
  lastRefresh = Date.now();
  setInterval(() => { if (!document.hidden) quietRefresh(true); }, 120000);
  window.addEventListener('focus', () => quietRefresh(false));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) quietRefresh(false); });
  if (S.signin.note && S.role === 'visitor') toast('You were signed out on this device.');
}

boot();
