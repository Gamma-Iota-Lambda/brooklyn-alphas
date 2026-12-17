// Demo mode: runs when assets/calendar/config.js has no Supabase settings.
// Posts load from demo-posts.json; sample events, assignments, and requests are made up here. Every
// change stays in this browser's localStorage, and attached files stay in this tab only. The demo
// bar lets you view the page as the media team, a committee chair, a Brother on the media
// committee, a Brother, or a visitor. The rules match the database's, and so do the sentences it
// answers with. The Results tab shows sample Instagram and Threads numbers, and the Playbook tab
// keeps the PDF the media team adds in this tab only. The Contacts tab starts with made-up outlets:
// the chapter's real list is never in this repository.

import { safeFileName } from './api-live.js';
import { oneLine, eventDateOk, PLAYBOOK } from './data.js';
import { blankContact, checkContact, readLink, readTier, CONTACT_STATUS, FIELDS as CONTACT_FIELDS } from './contacts.js';

const KEY = 'gilcal-demo:v2';
const ROLE_KEY = 'gilcal-demo:role';
// 'media' is a Brother the media team put on the media committee: he signs in like any Brother.
const ROLES = ['staff', 'chair', 'media', 'member', 'visitor'];

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: keep in memory */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } }
};

const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayISO = () => isoOf(new Date());
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoOf(d); };
const uid = (p) => `${p}-${Math.random().toString(36).slice(2, 10)}`;
const stamp = () => new Date().toISOString();
const clone = (x) => JSON.parse(JSON.stringify(x));

// The people the demo signs you in as. The media team login has an id, the way a real login does,
// so the page can tell which assignments are his.
const DEMO_STAFF = { id: 'demo-staff', name: 'Media team (demo)' };
const DEMO_CHAIR = { member_id: 'demo-chair', name: 'Example Chair', committee: 'Education' };
const DEMO_BROTHER = { member_id: 'demo-brother', name: 'Example Brother', committee: '' };
const DEMO_MEDIA = { member_id: 'demo-media', name: 'Example Photographer', committee: '' };
// Every media team login in the demo. Each has an email address, as a real login does.
const STAFF = [DEMO_STAFF, { id: 'demo-staff-2', name: 'Example Designer' }];

// Files attached in the demo live only in this tab, as object URLs.
const blobs = new Map();
// The media playbook added in the demo, the same way: {path, size, addedAt}, or null.
let demoPlaybook = null;

function exampleRequests() {
  return [
    {
      id: 'demo-request-1', title: 'Example: Wine and Chill flyer', contactName: 'Example Social Chair',
      committee: 'Social & Fundraising', postDate: addDays(30), eventDate: addDays(36),
      about: 'Example request for the demo. Promote the December Wine and Chill and the toy drive.',
      format: 'flyer', platforms: ['instagram', 'threads'], program: '', assetLink: 'https://drive.google.com/',
      caption: '', link: '', youth: false, releases: false, files: [], status: 'new', reviewNote: '', postId: '',
      memberId: 'demo-chair-2', createdAt: stamp(), updatedAt: stamp()
    },
    {
      id: 'demo-request-2', title: 'Example: Alpha Academy recap', contactName: DEMO_CHAIR.name,
      committee: 'Education', postDate: addDays(10), eventDate: '', about: 'Example short-notice request from the demo chair.',
      format: 'carousel', platforms: ['instagram'], program: 'college', assetLink: '', caption: '', link: '',
      youth: true, releases: true, files: [], status: 'needs-info', reviewNote: 'Example note: send three curated photos.',
      postId: '', memberId: DEMO_CHAIR.member_id, createdAt: stamp(), updatedAt: stamp()
    }
  ];
}

// ------------------------------------------------------------ sample events and assignments
// Dated from today, so the demo always has events coming up: one that needs coverage with no one on
// it yet, one that is covered, and one that asked for nothing.

function exampleEvents() {
  const base = { details: '', link: '', coverage: false, coverageKinds: [], coverageNote: '', createdAt: stamp(), updatedAt: stamp() };
  return [
    {
      ...base, id: 'demo-event-1', date: addDays(5), startTime: '10:00', endTime: '14:00', title: 'Example: Alpha Academy campus visit',
      location: 'Example College, Brooklyn', committee: 'Education', contactName: DEMO_CHAIR.name, memberId: DEMO_CHAIR.member_id,
      details: 'Example event for the demo. Students tour the campus and meet Brothers who studied there.',
      coverage: true, coverageKinds: ['photo', 'video'],
      coverageNote: 'Example note: a group photo at the gate, and short clips of the tour for a reel.'
    },
    {
      ...base, id: 'demo-event-2', date: addDays(9), startTime: '19:00', endTime: '21:00', title: 'Example: Chapter meeting',
      location: 'Example Hall, Brooklyn', committee: 'E-Board', contactName: DEMO_STAFF.name, memberId: '',
      details: 'Example event for the demo. The monthly chapter meeting.'
    },
    {
      ...base, id: 'demo-event-3', date: addDays(12), startTime: '11:00', endTime: '', title: 'Example: Winter coat drive',
      location: 'Example Community Center, Brooklyn', committee: 'Community Service', contactName: DEMO_STAFF.name, memberId: '',
      details: 'Example event for the demo. Brothers collect and sort coats for neighbors.', link: 'https://www.gil1906.org/',
      coverage: true, coverageKinds: ['photo'], coverageNote: 'Example note: Brothers sorting coats, and the full table before doors open.'
    }
  ];
}

// The covered event has the example photographer on it, and the next two posts each have someone.
function exampleAssignments(state) {
  const base = { postId: '', eventId: '', memberId: '', staffId: '', note: '', assignedByName: DEMO_STAFF.name, createdAt: stamp() };
  const next = state.posts.filter((p) => p.date >= todayISO()).sort((a, b) => a.date.localeCompare(b.date));
  return [
    { ...base, id: 'demo-assign-1', eventId: 'demo-event-3', memberId: DEMO_MEDIA.member_id, name: DEMO_MEDIA.name, note: 'Example note: be there 30 minutes early for setup shots.' },
    ...(next[0] ? [{ ...base, id: 'demo-assign-2', postId: next[0].id, staffId: DEMO_STAFF.id, name: DEMO_STAFF.name }] : []),
    ...(next[1] ? [{ ...base, id: 'demo-assign-3', postId: next[1].id, memberId: DEMO_MEDIA.member_id, name: DEMO_MEDIA.name, note: 'Example note: draft the graphic by Friday.' }] : [])
  ];
}

// Brothers on the media committee in the demo. The first is who "Media committee" signs you in as.
function exampleMediaMembers() {
  const base = { createdAt: stamp(), lastSeenAt: stamp(), locked: false, signedIn: true, committee: '', chair: false, requests: 0, media: true };
  return [
    { ...base, id: DEMO_MEDIA.member_id, name: DEMO_MEDIA.name, hasEmail: true },
    { ...base, id: 'demo-media-2', name: 'Example Videographer', hasEmail: false }
  ];
}

// Made-up outlets for the Contacts tab. Every name, address, and number here is fictional: the
// addresses end in .example and the phone numbers are in the 555-01 range kept for fiction.
function exampleContacts() {
  const c = (over) => ({ ...blankContact(), id: uid('demo-contact'), updatedAt: stamp(), ...over });
  return [
    c({ outlet: 'Example Heritage Weekly', kind: 'Black-owned newspaper', reach: 'Citywide', emails: 'editors@heritageweekly.example', phone: '212-555-0101',
      website: 'https://heritageweekly.example', pitchNotes: 'Community, education, and culture. Pitch the desk by email first.', tier: 'A', blackOwned: true,
      beats: 'Community, Education, Culture', instagram: 'https://www.instagram.com/heritageweekly.example/', status: 'verified', checkedOn: addDays(-24),
      checkNotes: 'Desk address confirmed on the contact page.', source: 'https://heritageweekly.example/contact' }),
    c({ outlet: 'Sample Borough Paper', kind: 'Local newspaper', reach: 'Brooklyn', emails: 'desk@boroughpaper.example; tips form on the site', phone: '718-555-0102',
      website: 'https://boroughpaper.example', pitchNotes: 'Neighborhood news with strong local reach.', tier: 'A', beats: 'Community, Events', status: 'verified',
      checkedOn: addDays(-24), source: 'https://boroughpaper.example/about' }),
    c({ outlet: 'Demo City Radio', kind: 'Citywide radio', reach: 'Citywide', emails: 'tips@cityradio.example', phone: '646-555-0103', website: 'https://cityradio.example/tips',
      pitchNotes: 'Press releases to the tips inbox get no reply. Pitch a reporter directly.', tier: 'A', beats: 'City Hall, Transit, Culture', status: 'partly',
      checkedOn: addDays(-24), checkNotes: 'Address confirmed. The phone number is from a 2024 page.' }),
    c({ outlet: 'Placeholder TV 9', kind: 'Local TV', reach: 'Citywide', emails: 'assignment@tv9.example', phone: '212-555-0104', website: 'https://tv9.example',
      pitchNotes: 'Assignment desk for same-day coverage.', tier: 'A', beats: 'Breaking, Community', status: 'unconfirmed', checkedOn: addDays(-24),
      checkNotes: 'Two searches found no current contact page. Confirm before use.' }),
    c({ outlet: 'Example Schools Report', kind: 'Education newsroom (nonprofit)', reach: 'Citywide', emails: 'tips@schoolsreport.example', website: 'https://schoolsreport.example',
      pitchNotes: 'Schools and education policy. A fit for Alpha Academy and scholarship stories.', tier: 'B', beats: 'Education' }),
    c({ outlet: 'Sample Queens Ledger', kind: 'Local weekly', reach: 'Queens', emails: 'editorial@queensledger.example', phone: '718-555-0106',
      website: 'https://queensledger.example', pitchNotes: 'Neighborhood news across Queens.', tier: 'C', beats: 'Community, Events', status: 'verified', checkedOn: addDays(-120) })
  ];
}

// Saves a contact in the demo: the same checks, in the same order and words, as
// cal_private.contact_from_json and cal_contact_save in the database. Returns the contact as
// saved, and whether anything changed.
function putContact(api, contact) {
  const list = api.state.contacts;
  const cur = contact.id ? list.find((x) => x.id === contact.id) : null;
  if (contact.id && !cur) throw new Error('That contact is no longer on the list.');
  const c = { ...(cur || blankContact()) };
  for (const f of CONTACT_FIELDS) {
    const v = contact[f.key];
    if (v === undefined) continue;
    if (f.key === 'blackOwned') c.blackOwned = v === true || /^(true|t|yes|y|1)$/i.test(String(v));
    else c[f.key] = oneLine(v);
  }
  const [problem] = checkContact(c, todayISO());
  if (problem) throw new Error(problem);
  for (const f of CONTACT_FIELDS) if (f.link) c[f.key] = readLink(c[f.key]) || '';
  c.tier = readTier(c.tier) || '';
  c.status = CONTACT_STATUS[c.status] ? c.status : 'unchecked';
  if (/^[-\u2013\u2014]$/.test(c.emails)) c.emails = '';
  if (list.some((x) => x.id !== c.id && x.outlet.toLowerCase() === c.outlet.toLowerCase())) throw new Error(`${c.outlet} is already on the list.`);
  if (cur && JSON.stringify(c) === JSON.stringify(cur)) return [clone(cur), false];
  c.updatedAt = stamp();
  if (cur) Object.assign(cur, c);
  else { c.id = uid('demo-contact'); list.push(c); }
  api.save();
  return [clone(cur || c), true];
}

// Adds events, assignments, and the media committee to a demo state that has none: a new one, or one
// this browser saved before the calendar had events.
function seedEvents(state) {
  state.events = exampleEvents();
  state.assignments = exampleAssignments(state);
  if (!Array.isArray(state.members)) state.members = [];
  for (const m of exampleMediaMembers()) if (!state.members.some((x) => x.id === m.id)) state.members.push(m);
}

// The same checks, in the same order and words, as cal_private.event_from_json in the database.
// Returns the event's fields, tidied.
function cleanEvent(e) {
  if (!e || typeof e !== 'object') throw new Error('Fill in the event form.');
  const date = String(e.date ?? '').trim();
  const realDate = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); if (!m) return false; const x = new Date(+m[1], +m[2] - 1, +m[3]); return x.getMonth() === +m[2] - 1 && x.getDate() === +m[3]; };
  if (date && (!realDate(date) || !eventDateOk(date, todayISO()))) throw new Error('Use a real date for the event.');
  const time = (v) => {
    const t = String(v ?? '').trim();
    if (!t) return '';
    const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(t);
    if (!m || +m[1] > 23 || +m[2] > 59) throw new Error('Use real times, like 7:00 PM.');
    return `${m[1].padStart(2, '0')}:${m[2]}`;
  };
  const startTime = time(e.startTime), endTime = time(e.endTime);
  const title = oneLine(e.title), location = oneLine(e.location), committee = oneLine(e.committee), contactName = oneLine(e.contactName);
  const details = String(e.details ?? '').trim(), link = String(e.link ?? '').trim();
  const coverage = !!e.coverage;
  const coverageKinds = coverage && Array.isArray(e.coverageKinds) ? [...new Set(e.coverageKinds.map(String))] : [];
  const coverageNote = coverage ? String(e.coverageNote ?? '').trim() : '';
  if (title.length < 3) throw new Error("Add the event's name.");
  if (title.length > 120) throw new Error('Keep the event name under 120 characters.');
  if (!date) throw new Error('Choose a date.');
  if (endTime && !startTime) throw new Error('Add a start time, or clear the end time.');
  if (location.length > 160) throw new Error('Keep the place under 160 characters.');
  if (committee.length < 2) throw new Error('Choose the committee.');
  if (committee.length > 60) throw new Error('Keep the committee name under 60 characters.');
  if (contactName.length < 2) throw new Error('Add your name.');
  if (contactName.length > 80) throw new Error('Keep your name under 80 characters.');
  if (details.length > 2000) throw new Error('Keep the details under 2,000 characters.');
  if (link && !/^https?:\/\/\S+$/i.test(link)) throw new Error('Links need to start with https://.');
  if (coverage && !coverageKinds.length) throw new Error('Choose what you need: photos, video, or both.');
  if (coverageKinds.some((k) => k !== 'photo' && k !== 'video')) throw new Error('Choose photos or video from the list.');
  if (coverageNote.length > 800) throw new Error('Keep the note for the media committee under 800 characters.');
  return { date, startTime, endTime, title, location, committee, contactName, details, link, coverage, coverageKinds, coverageNote };
}

// ------------------------------------------------------------ sample results
// Numbers for the Results tab: Instagram and Threads posts from the last four months, matched to the
// calendar the way the database matches them. Before the real calendar begins, example posts fill
// in, so the demo has history on any date. A seeded generator keeps the numbers the same each visit.

const NY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
const nyDay = (ts) => NY.format(new Date(ts));
const SAMPLE_DAYS = 120;

function seeded(seed) {
  let s = 2166136261;
  for (const c of String(seed)) s = Math.imul(s ^ c.charCodeAt(0), 16777619) >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

const PAST_EXAMPLES = [
  ['chapter', 'graphic', 'Example: Chapter meeting reminder', ''],
  ['series', 'carousel', 'Example: Brother spotlight', ''],
  ['program', 'carousel', 'Example: Alpha Academy applications open', 'college'],
  ['heritage', 'graphic', 'Example: Heritage month post', ''],
  ['alpha', 'carousel', 'Example: This day in Alpha history', ''],
  ['chapter', 'reel', 'Example: Step show highlights', ''],
  ['program', 'graphic', 'Example: Register to vote', 'vote'],
  ['holiday', 'graphic', 'Example: Holiday greeting', ''],
  ['notable', 'graphic', 'Example: Happy birthday to a notable brother', ''],
  ['chapter', 'flyer', 'Example: Event flyer', ''],
  ['d9', 'graphic', "Example: A Divine Nine Founders' Day", ''],
  ['program', 'carousel', 'Example: Project Alpha workshop recap', 'project-alpha'],
  ['series', 'carousel', 'Example: This month in Alpha history', ''],
  ['program', 'graphic', "Example: Brother's Keeper visit", 'keeper']
];
const CAT_PULL = { alpha: 1.6, chapter: 1.3, program: 1.0, heritage: 1.1, d9: 0.9, notable: 1.2, series: 0.85, holiday: 0.9, faith: 1.0 };
const FMT_PULL = { reel: 2.4, carousel: 1.35, flyer: 1.1, graphic: 1, text: 0.7, story: 0.5 };

function sampleNumbers(platform, post, ageDays, rand) {
  const grown = Math.min(1, (ageDays + 1) / 6) ** 0.6;
  const pull = (CAT_PULL[post.category] || 1) * (FMT_PULL[post.format] || 1) * (0.7 + 0.6 * rand()) * grown;
  if (platform === 'instagram') {
    const views = Math.round(880 * pull);
    const likes = Math.round(views * (0.06 + 0.03 * rand())), comments = Math.round(views * 0.008 * (0.5 + rand()));
    const saves = Math.round(views * 0.009 * (0.5 + rand())), shares = Math.round(views * 0.012 * (0.5 + rand()));
    return { views, reach: Math.round(views * (0.72 + 0.1 * rand())), likes, comments, saves, shares, interactions: likes + comments + saves + shares };
  }
  const views = Math.round(260 * pull);
  const likes = Math.round(views * (0.05 + 0.03 * rand())), replies = Math.round(views * 0.012 * (0.5 + rand()));
  const reposts = Math.round(views * 0.006 * (0.5 + rand())), quotes = Math.round(views * 0.002 * rand()), shares = Math.round(views * 0.004 * rand());
  return { views, likes, replies, reposts, quotes, shares, interactions: likes + replies + reposts + quotes + shares };
}

// When the nightly sync last ran: the latest 8:20 UTC.
function lastNightly() {
  const sync = new Date();
  sync.setUTCHours(8, 20, 0, 0);
  if (sync > new Date()) sync.setUTCDate(sync.getUTCDate() - 1);
  return sync.toISOString();
}

function sampleAccount(platform, connectedAt) {
  return {
    platform, username: 'gil1906', connectedAt, tokenExpiresAt: new Date(Date.now() + 52 * 86400000).toISOString(),
    lastSyncAt: lastNightly(), lastError: '', lastErrorAt: ''
  };
}

// Matches platform posts to calendar posts by date, the way cal_private.social_match does: one post
// that day on the platform, and one calendar post that day for the platform that isn't skipped, isn't
// a story, and isn't already matched. Hand matches stay.
function rematch(state) {
  const ids = new Set(state.posts.map((p) => p.id));
  for (const platform of ['instagram', 'threads']) {
    const mine = state.social.posts.filter((s) => s.platform === platform);
    for (const s of mine) {
      if (s.matchSource === 'date' || (s.matchSource === 'manual' && !ids.has(s.postId))) { s.postId = ''; s.matchSource = ''; }
    }
    const taken = new Set(mine.filter((s) => s.postId).map((s) => s.postId));
    const open = new Map();
    for (const s of mine) if (!s.matchSource) open.set(nyDay(s.postedAt), [...(open.get(nyDay(s.postedAt)) || []), s]);
    for (const [day, list] of open) {
      if (list.length !== 1) continue;
      const fits = state.posts.filter((p) => p.date === day && (p.platforms || []).includes(platform) && p.status !== 'skipped' && p.format !== 'story' && !taken.has(p.id));
      if (fits.length !== 1) continue;
      Object.assign(list[0], { postId: fits[0].id, matchSource: 'date' });
    }
  }
}

function seedSocial(state) {
  const rand = seeded('gil1906');
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - SAMPLE_DAYS);
  const startISO = isoOf(start), yesterday = addDays(-1);
  // Example calendar posts every few days before the real calendar begins.
  const firstReal = state.posts.reduce((m, p) => (p.date < m ? p.date : m), '9999-12-31');
  const examples = [];
  for (let d = new Date(start), k = 0; isoOf(d) < firstReal && isoOf(d) <= yesterday; d.setDate(d.getDate() + 3 + (k % 2)), k += 1) {
    const [category, format, title, program] = PAST_EXAMPLES[k % PAST_EXAMPLES.length];
    examples.push({
      id: `demo-past-${k}`, date: isoOf(d), title, category, program, format, platforms: format === 'reel' ? ['instagram'] : ['instagram', 'threads'],
      status: 'posted', committee: 'Media', concept: 'Example post for the demo, from before the calendar began.', notes: '', eventDate: '',
      link: '', assetLink: '', caption: '', source: '', requestId: '', createdAt: stamp(), updatedAt: stamp()
    });
  }
  state.posts.push(...examples);

  const posts = [];
  let n = 0;
  const add = (platform, day, hourUTC, post) => {
    n += 1;
    const postedAt = new Date(`${day}T${String(hourUTC).padStart(2, '0')}:${String(Math.floor(rand() * 50)).padStart(2, '0')}:00Z`).toISOString();
    const age = Math.round((Date.now() - Date.parse(postedAt)) / 86400000);
    posts.push({
      platform, mediaId: `demo-${platform === 'instagram' ? 'ig' : 'th'}-${n}`, postedAt,
      permalink: platform === 'instagram' ? 'https://www.instagram.com/gil1906/' : 'https://www.threads.com/@gil1906',
      mediaType: platform === 'instagram' ? (post.format === 'reel' ? 'REELS' : post.format === 'carousel' ? 'CAROUSEL_ALBUM' : 'IMAGE') : 'TEXT_POST',
      caption: String(post.caption || post.concept || post.title).slice(0, 300), postId: '', matchSource: '',
      views: null, reach: null, likes: null, comments: null, saves: null, shares: null, replies: null, reposts: null, quotes: null, interactions: null,
      ...sampleNumbers(platform, post, age, rand)
    });
  };
  const planned = state.posts.filter((p) => p.date >= startISO && p.date <= yesterday && p.status !== 'skipped' && p.format !== 'story')
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const p of planned) {
    if (p.platforms.includes('instagram') && rand() < 0.9) add('instagram', p.date, 22, p);
    if (p.platforms.includes('threads') && rand() < 0.78) add('threads', p.date, 23, p);
  }
  // A few posts that weren't on the calendar, for the matching list.
  const busy = new Set(state.posts.map((p) => p.date));
  const free = [];
  for (let i = 5; i < SAMPLE_DAYS && free.length < 4; i += 9) { const d = addDays(-i); if (!busy.has(d)) free.push(d); }
  const extra = { category: 'chapter', format: 'carousel', caption: 'Thank you to everyone who came out this weekend. More photos on our page.' };
  free.slice(0, 3).forEach((d) => add('instagram', d, 21, extra));
  if (free[3]) add('threads', free[3], 21, { ...extra, format: 'text', caption: 'Chapter meeting is this Thursday. See you there, brothers.' });

  const followers = [];
  let ig = 1362, th = 291;
  for (let d = new Date(start); isoOf(d) <= isoOf(today); d.setDate(d.getDate() + 1)) {
    ig += Math.round(rand() * 2.4 - 0.4);
    th += Math.round(rand() * 1.8 - 0.3);
    followers.push({ platform: 'instagram', day: isoOf(d), followers: ig }, { platform: 'threads', day: isoOf(d), followers: th });
  }
  const connectedAt = new Date(start.getTime() + 43200000).toISOString();
  state.social = { accounts: { instagram: sampleAccount('instagram', connectedAt), threads: sampleAccount('threads', connectedAt) }, posts, followers };
  rematch(state);
}

function exampleMembers() {
  const base = { createdAt: stamp(), lastSeenAt: stamp(), locked: false, signedIn: true, media: false, hasEmail: false };
  return [
    { ...base, id: DEMO_CHAIR.member_id, name: DEMO_CHAIR.name, committee: 'Education', chair: true, requests: 1, hasEmail: true },
    { ...base, id: 'demo-chair-2', name: 'Example Social Chair', committee: 'Social & Fundraising', chair: true, requests: 1 },
    { ...base, id: DEMO_BROTHER.member_id, name: DEMO_BROTHER.name, committee: '', chair: false, requests: 0 }
  ];
}

export class DemoApi {
  constructor() {
    this.mode = 'demo';
    this.state = null;
    const role = store.get(ROLE_KEY, 'staff');
    this.role = ROLES.includes(role) ? role : 'staff';
  }

  async init() {
    let state = store.get(KEY, null);
    if (!state || !Array.isArray(state.posts)) {
      const res = await fetch(new URL('./demo-posts.json', import.meta.url));
      const posts = await res.json();
      state = { posts, requests: exampleRequests(), members: exampleMembers() };
    }
    if (state.brother) Object.assign(DEMO_BROTHER, state.brother);
    if (!state.social || !Array.isArray(state.social.posts)) seedSocial(state);
    // A state saved before the calendar had events has none: add the samples, as with results above.
    if (!Array.isArray(state.events) || !Array.isArray(state.assignments)) seedEvents(state);
    // The same for the media contacts.
    if (!Array.isArray(state.contacts)) state.contacts = exampleContacts();
    this.state = state;
    this.save();
  }

  save() { store.set(KEY, this.state); }

  reset() {
    store.del(KEY);
    store.del(ROLE_KEY);
  }

  setRole(role) {
    this.role = ROLES.includes(role) ? role : 'visitor';
    store.set(ROLE_KEY, this.role);
  }

  async settings() { return { lead_days: 21, ready: true }; }

  // The Brother behind the role, or null for the media team and visitors.
  brother() {
    return { chair: DEMO_CHAIR, member: DEMO_BROTHER, media: DEMO_MEDIA }[this.role] || null;
  }

  // A Brother's answer says whether the media team put him on the media committee.
  async whoami() {
    if (this.role === 'staff') return { role: 'staff', name: DEMO_STAFF.name };
    const b = this.brother();
    if (!b) return { role: 'visitor' };
    const listed = this.state.members.find((m) => m.id === b.member_id);
    return { role: this.role === 'chair' ? 'chair' : 'member', ...b, media: !!(listed && listed.media) };
  }

  // The email login behind the session, if any. Live mode uses it for the media team's claim step,
  // and its id is how the page knows which assignments belong to this media team login.
  account() {
    return this.role === 'staff' ? { id: DEMO_STAFF.id, email: 'media@example.org', anonymous: false } : null;
  }

  requireStaff() { if (this.role !== 'staff') throw new Error('Only the media team can do that.'); }

  requireChair() {
    if (this.role === 'staff' || this.role === 'chair') return;
    if (this.brother()) throw new Error('Requests come from committee chairs. Ask your chair to send it, or ask the media team to set you up as a chair.');
    throw new Error('Sign in as a committee chair to send a request.');
  }

  // Events come from committee chairs and the media team.
  requireEventWriter() {
    if (this.role === 'staff' || this.role === 'chair') return;
    if (this.brother()) throw new Error('Events are added by committee chairs and the media team. Ask your chair to add it, or ask the media team to set you up as a chair.');
    throw new Error('Sign in as a committee chair to add an event.');
  }

  // Mirrors row level security: signed-in brothers see posts, events, and who has each; chairs and
  // the media team see requests.
  async posts() { return this.role === 'visitor' ? [] : clone(this.state.posts); }

  async events() { return this.role === 'visitor' ? [] : clone(this.state.events); }

  async assignments() { return this.role === 'visitor' ? [] : clone(this.state.assignments); }

  async requests() { return this.role === 'staff' || this.role === 'chair' ? clone(this.state.requests) : []; }

  // Any chapter code works in the demo; the name and PIN rules match the database. Signs in as a brother.
  async join({ code, name, committee, pin }) {
    const clean = String(name || '').trim().replace(/\s+/g, ' ');
    if (!String(code || '').trim()) throw new Error('That chapter code is not right. Check it with the media team.');
    if (clean.length < 2 || clean.length > 40 || /[<>]/.test(clean)) throw new Error('Use 2 to 40 characters for your name.');
    if (!/^\d{4,6}$/.test(pin || '')) throw new Error('Your PIN must be 4 to 6 digits.');
    this.setRole('member');
    DEMO_BROTHER.name = clean;
    DEMO_BROTHER.committee = committee || '';
    this.state.brother = { name: DEMO_BROTHER.name, committee: DEMO_BROTHER.committee };
    const listed = this.state.members.find((m) => m.id === DEMO_BROTHER.member_id);
    if (listed) Object.assign(listed, { name: DEMO_BROTHER.name, committee: DEMO_BROTHER.committee, lastSeenAt: stamp(), signedIn: true });
    else this.state.members.push({ id: DEMO_BROTHER.member_id, name: DEMO_BROTHER.name, committee: DEMO_BROTHER.committee, chair: false, createdAt: stamp(), lastSeenAt: stamp(), requests: 0, locked: false, signedIn: true });
    this.save();
    return { role: 'member', ...DEMO_BROTHER };
  }

  async rejoin({ name, pin }) { return this.join({ code: 'demo', name, pin, committee: DEMO_BROTHER.committee }); }

  async staffSignIn(email, password) {
    if (!email || !password) throw new Error('Enter your email and password.');
    this.setRole('staff');
  }
  async staffSignUp(email, password) {
    if (!email || !password) throw new Error('Enter your email and password.');
    this.setRole('staff');
    return { needsConfirm: false };
  }
  async claimStaff(_code, name) { this.setRole('staff'); return { role: 'staff', name }; }
  async signOut() { this.setRole('visitor'); }

  myFolder() { return this.role === 'chair' ? DEMO_CHAIR.member_id : 'staff'; }

  checkFiles(files) {
    if ((files || []).length > 10) throw new Error('Attach up to 10 files. For more, share a Google Drive link.');
    if (this.role === 'chair' && (files || []).some((f) => String(f.path).split('/')[1] !== DEMO_CHAIR.member_id)) {
      throw new Error('Attach files with this form\'s upload button.');
    }
  }

  async submitRequest(q) {
    this.requireChair();
    if (q.postDate < todayISO()) throw new Error('That post date has passed. Choose a future date.');
    this.checkFiles(q.files);
    const r = {
      ...clone(q), files: clone(q.files || []), id: uid('demo-request'), status: 'new', reviewNote: '', postId: '',
      memberId: this.role === 'chair' ? DEMO_CHAIR.member_id : '', createdAt: stamp(), updatedAt: stamp()
    };
    this.state.requests.push(r);
    this.save();
    return clone(r);
  }

  async updateRequest(id, q) {
    this.requireChair();
    const r = this.state.requests.find((x) => x.id === id);
    if (!r) throw new Error('That request no longer exists.');
    if (this.role !== 'staff' && r.memberId !== DEMO_CHAIR.member_id) throw new Error('You can edit only your own requests.');
    if (this.role !== 'staff' && !['new', 'needs-info'].includes(r.status)) throw new Error('The media team already reviewed this request. Send a new request for changes.');
    if (q.postDate < todayISO() && q.postDate !== r.postDate) throw new Error('That post date has passed. Choose a future date.');
    this.checkFiles(q.files);
    Object.assign(r, clone(q), { files: clone(q.files || []), status: r.status === 'needs-info' && this.role !== 'staff' ? 'new' : r.status, updatedAt: stamp() });
    this.save();
    return clone(r);
  }

  // ------------------------------------------------------------ events (chairs and the media team)

  // Adds an event, or changes the one with this id. The media team may change any event; a chair
  // only the ones he added, and he cannot add one in the past or keep more than 40 coming up.
  async saveEvent(event, { id } = {}) {
    this.requireEventWriter();
    const staff = this.role === 'staff', today = todayISO();
    const mine = (x) => x.memberId === DEMO_CHAIR.member_id;
    const cur = id ? this.state.events.find((x) => x.id === id) : null;
    if (id && !cur) throw new Error('That event no longer exists.');
    if (cur && !staff && !mine(cur)) throw new Error('You can change only the events you added.');
    // A change that leaves the name blank keeps the name already on the event.
    const e = cleanEvent(cur && event && !String(event.contactName ?? '').trim() ? { ...event, contactName: cur.contactName } : event);
    if (!staff && e.date < today && (!cur || e.date !== cur.date)) throw new Error('That date has passed. Choose today or a later date.');
    // Counted when a chair puts one more upcoming event on the calendar: a new one, or a past one
    // moved forward.
    if (!staff && e.date >= today && (!cur || cur.date < today) && this.state.events.filter((x) => mine(x) && x.date >= today).length >= 40) {
      throw new Error('You have 40 upcoming events on the calendar. Remove one, or ask the media team.');
    }
    if (cur) {
      Object.assign(cur, e, { updatedAt: stamp() });
      this.save();
      return clone(cur);
    }
    const added = { ...e, id: uid('demo-event'), memberId: staff ? '' : DEMO_CHAIR.member_id, createdAt: stamp(), updatedAt: stamp() };
    this.state.events.push(added);
    this.save();
    return clone(added);
  }

  // Whoever is assigned to the event comes off with it, as in the database.
  async deleteEvent(id) {
    this.requireEventWriter();
    const cur = this.state.events.find((x) => x.id === id);
    if (!cur) throw new Error('That event no longer exists.');
    if (this.role !== 'staff' && cur.memberId !== DEMO_CHAIR.member_id) throw new Error('You can remove only the events you added.');
    this.state.events = this.state.events.filter((x) => x.id !== id);
    this.state.assignments = this.state.assignments.filter((a) => a.eventId !== id);
    this.save();
  }

  // ------------------------------------------------------------ files (this tab only)

  async uploadFile(file, folder) {
    if (this.role !== 'staff' && this.role !== 'chair') throw new Error('Only committee chairs and the media team can attach files.');
    if (file.size > 50 * 1024 * 1024) throw new Error('That file is over 50 MB. For large videos, share a Google Drive link instead.');
    const path = `requests/${folder || this.myFolder()}/${uid('f').slice(2)}-${safeFileName(file.name)}`;
    blobs.set(path, URL.createObjectURL(file));
    return { path, name: String(file.name || 'file').slice(0, 200), size: file.size, type: file.type || '' };
  }

  async removeFiles(paths) {
    for (const p of paths) {
      const url = blobs.get(p);
      if (url) URL.revokeObjectURL(url);
      blobs.delete(p);
    }
  }

  async fileUrls(paths) {
    const mine = (p) => this.role === 'staff' || (this.role === 'chair' && String(p).split('/')[1] === DEMO_CHAIR.member_id);
    return Object.fromEntries(paths.filter((p) => blobs.has(p) && mine(p)).map((p) => [p, blobs.get(p)]));
  }

  // ------------------------------------------------------------ media playbook (this tab only)

  // The playbook the tab shows, or null: {path, size, addedAt}. Only the media team has one.
  async playbook() {
    return this.role === 'staff' && demoPlaybook ? { ...demoPlaybook } : null;
  }

  async playbookUpload(file) {
    if (this.role !== 'staff') throw new Error('Only the media team can change the playbook.');
    if (file.type !== 'application/pdf') throw new Error('The playbook must be a PDF.');
    if (file.size > PLAYBOOK.maxBytes) throw new Error('That file is over 50 MB. Save a smaller PDF and add that.');
    if (demoPlaybook) await this.removeFiles([demoPlaybook.path]);
    const path = `${PLAYBOOK.folder}/${PLAYBOOK.stem}-${uid('d').slice(2)}.pdf`;
    blobs.set(path, URL.createObjectURL(file));
    demoPlaybook = { path, size: file.size, addedAt: stamp() };
    return { ...demoPlaybook };
  }

  // ------------------------------------------------------------ media contacts (media team)

  async contacts() {
    return this.role === 'staff' ? clone(this.state.contacts).sort((a, b) => a.outlet.localeCompare(b.outlet)) : [];
  }

  // Adds a contact, or changes the one with this id, under the rules the database keeps. A field
  // the contact leaves out keeps what it had, and a change that leaves every field as it was
  // saves nothing.
  async saveContact(contact) {
    this.requireStaff();
    return putContact(this, contact)[0];
  }

  async deleteContact(id) {
    this.requireStaff();
    if (!this.state.contacts.some((x) => x.id === id)) throw new Error('That contact is no longer on the list.');
    this.state.contacts = this.state.contacts.filter((x) => x.id !== id);
    this.save();
  }

  // Imports rows read from a spreadsheet. One row that cannot be saved stops the whole import.
  // Returns {added, updated, unchanged}.
  async importContacts(rows) {
    this.requireStaff();
    if (!Array.isArray(rows) || !rows.length) throw new Error('Nothing to import.');
    if (rows.length > 500) throw new Error('Import at most 500 rows at a time.');
    const before = clone(this.state.contacts);
    let added = 0, updated = 0, unchanged = 0;
    for (const [i, row] of rows.entries()) {
      const name = oneLine(row && row.outlet);
      const cur = this.state.contacts.find((x) => x.outlet.toLowerCase() === name.toLowerCase());
      try {
        if (!row || typeof row !== 'object') throw new Error('This row is not a contact.');
        if (cur) {
          // The names matched, so the row on the list keeps its own spelling.
          const { outlet, ...rest } = row;
          if (putContact(this, { ...rest, id: cur.id })[1]) updated += 1; else unchanged += 1;
        } else { putContact(this, { ...row, id: '' }); added += 1; }
      } catch (e) {
        this.state.contacts = before;
        this.save();
        throw new Error(`Row ${i + 1} (${name || 'no outlet name'}): ${e.message}`);
      }
    }
    return { added, updated, unchanged };
  }

  // ------------------------------------------------------------ media team

  async savePost(post, { isNew }) {
    this.requireStaff();
    const p = { ...clone(post), updatedAt: stamp() };
    if (isNew) {
      p.id = p.id || uid('p');
      p.requestId = p.requestId || '';
      p.createdAt = stamp();
      this.state.posts.push(p);
    } else {
      const i = this.state.posts.findIndex((x) => x.id === post.id);
      if (i < 0) throw new Error('That post no longer exists.');
      this.state.posts[i] = { ...this.state.posts[i], ...p };
    }
    rematch(this.state);
    this.save();
    return clone(isNew ? p : this.state.posts.find((x) => x.id === post.id));
  }

  async setPostStatus(id, status) {
    this.requireStaff();
    const p = this.state.posts.find((x) => x.id === id);
    if (p) { p.status = status; p.updatedAt = stamp(); rematch(this.state); this.save(); }
  }

  async deletePost(id) {
    this.requireStaff();
    this.state.posts = this.state.posts.filter((x) => x.id !== id);
    this.state.assignments = this.state.assignments.filter((a) => a.postId !== id);
    for (const r of this.state.requests) if (r.postId === id) r.postId = '';
    rematch(this.state);
    this.save();
  }

  async reviewRequest(id, status, note) {
    this.requireStaff();
    const r = this.state.requests.find((x) => x.id === id);
    if (!r) throw new Error('That request no longer exists.');
    if (status !== 'new' && !note) throw new Error('Add a note for the chair.');
    Object.assign(r, { status, reviewNote: note || '', updatedAt: stamp() });
    this.save();
    return clone(r);
  }

  async approveRequest(id, post) {
    this.requireStaff();
    const r = this.state.requests.find((x) => x.id === id);
    if (!r) throw new Error('That request no longer exists.');
    if (r.status === 'approved' && r.postId) throw new Error('This request is already on the calendar.');
    const p = { ...clone(post), id: post.id || uid('p'), requestId: id, createdAt: stamp(), updatedAt: stamp() };
    this.state.posts.push(p);
    Object.assign(r, { status: 'approved', postId: p.id, reviewNote: '', updatedAt: stamp() });
    rematch(this.state);
    this.save();
    return clone(p);
  }

  async memberList() {
    this.requireStaff();
    return clone(this.state.members).map((m) => ({ ...m, media: !!m.media, hasEmail: !!m.hasEmail }));
  }

  async staffList() { this.requireStaff(); return STAFF.map((s) => ({ name: s.name, createdAt: stamp() })); }

  async setChair(memberId, chair, committee) {
    this.requireStaff();
    const m = this.state.members.find((x) => x.id === memberId);
    if (!m) throw new Error('That brother is no longer on the list.');
    if (chair && !(committee || m.committee)) throw new Error('Choose the committee he chairs.');
    Object.assign(m, { chair: !!chair, committee: committee || m.committee });
    this.save();
    return { role: m.chair ? 'chair' : 'member', name: m.name, member_id: m.id, committee: m.committee, media: !!m.media };
  }

  // Puts a Brother on the media committee, or takes him off. Taking him off leaves what he already
  // has; it only stops new assignments.
  async setMedia(memberId, on) {
    this.requireStaff();
    const m = this.state.members.find((x) => x.id === memberId);
    if (!m) throw new Error('That Brother is no longer on the list.');
    m.media = !!on;
    this.save();
    return { role: m.chair ? 'chair' : 'member', name: m.name, member_id: m.id, committee: m.committee, media: m.media };
  }

  async resetPin(memberId, pin) {
    this.requireStaff();
    if (!/^\d{4,6}$/.test(pin || '')) throw new Error('The new PIN must be 4 to 6 digits.');
    const m = this.state.members.find((x) => x.id === memberId);
    if (!m) throw new Error('That brother is no longer on the list.');
    m.locked = false;
    this.save();
  }

  // Requests and events stay, with the name on them, and his assignments go, as in the database.
  async removeMember(memberId) {
    this.requireStaff();
    if (!this.state.members.some((m) => m.id === memberId)) throw new Error('That brother is no longer on the list.');
    this.state.members = this.state.members.filter((m) => m.id !== memberId);
    for (const r of this.state.requests) if (r.memberId === memberId) r.memberId = '';
    for (const e of this.state.events) if (e.memberId === memberId) e.memberId = '';
    this.state.assignments = this.state.assignments.filter((a) => a.memberId !== memberId);
    this.save();
  }

  // ------------------------------------------------------------ assignments (media team)

  // Everyone a post or an event can be assigned to: media team logins, then Brothers on the media
  // committee, each group by name.
  async assignable() {
    this.requireStaff();
    const byName = (a, b) => a.name.localeCompare(b.name);
    return [
      ...STAFF.map((s) => ({ kind: 'staff', id: s.id, name: s.name, hasEmail: true })).sort(byName),
      ...this.state.members.filter((m) => m.media).map((m) => ({ kind: 'member', id: m.id, name: m.name, hasEmail: !!m.hasEmail })).sort(byName)
    ];
  }

  // The same checks and sentences as cal_assign. The demo sends no email; emailed says whether the
  // real calendar would have: the person has an address, and he is not assigning it to himself.
  async assign({ kind, id, personKind, personId, note }) {
    this.requireStaff();
    if (kind !== 'post' && kind !== 'event') throw new Error('Choose a post or an event.');
    const item = (kind === 'post' ? this.state.posts : this.state.events).find((x) => String(x.id) === String(id));
    if (!item) throw new Error(kind === 'post' ? 'That post no longer exists.' : 'That event no longer exists.');
    if (personKind !== 'staff' && personKind !== 'member') throw new Error('Choose someone from the media committee.');
    const person = personKind === 'staff' ? STAFF.find((s) => s.id === personId) : this.state.members.find((m) => m.id === personId);
    if (!person) throw new Error('That person is no longer on the list.');
    if (personKind === 'member' && !person.media) throw new Error(`${person.name} is not on the media committee. Add him in Manage access first.`);
    const text = String(note ?? '').trim();
    if (text.length > 300) throw new Error('Keep the note under 300 characters.');
    const itemKey = kind === 'post' ? 'postId' : 'eventId', personKey = personKind === 'staff' ? 'staffId' : 'memberId';
    if (this.state.assignments.some((a) => a[itemKey] === item.id && a[personKey] === person.id)) throw new Error(`${person.name} already has this one.`);
    const a = {
      id: uid('demo-assign'), postId: '', eventId: '', memberId: '', staffId: '', name: person.name, note: text,
      assignedByName: DEMO_STAFF.name, createdAt: stamp(), [itemKey]: item.id, [personKey]: person.id
    };
    this.state.assignments.push(a);
    this.save();
    const hasEmail = personKind === 'staff' || !!person.hasEmail;
    return { assignment: clone(a), emailed: hasEmail && !(personKind === 'staff' && person.id === DEMO_STAFF.id) };
  }

  async unassign(assignmentId) {
    this.requireStaff();
    if (!this.state.assignments.some((a) => a.id === assignmentId)) throw new Error('That assignment is no longer there.');
    this.state.assignments = this.state.assignments.filter((a) => a.id !== assignmentId);
    this.save();
  }

  async setChapterCode(code) { this.requireStaff(); if ((code || '').trim().length < 6) throw new Error('Use a chapter code of at least 6 characters.'); }

  // ------------------------------------------------------------ results (sample numbers)

  async socialResults() {
    this.requireStaff();
    const s = this.state.social;
    // The demo's sync never misses a night or lets a sign-in run out, however long it has been
    // sitting in this browser.
    for (const a of Object.values(s.accounts)) {
      if (!(a.lastSyncAt >= lastNightly())) a.lastSyncAt = lastNightly();
      a.tokenExpiresAt = new Date(Date.now() + 52 * 86400000).toISOString();
    }
    return clone({ accounts: Object.values(s.accounts), posts: s.posts, followers: s.followers });
  }

  // Live mode sends the browser to Instagram or Threads; the demo connects in place.
  async socialConnect(platform) {
    this.requireStaff();
    if (!['instagram', 'threads'].includes(platform)) throw new Error('Choose Instagram or Threads.');
    this.state.social.accounts[platform] = sampleAccount(platform, stamp());
    this.save();
    return { demo: true };
  }

  async socialDisconnect(platform) {
    this.requireStaff();
    delete this.state.social.accounts[platform];
    this.save();
  }

  async socialSyncNow() {
    this.requireStaff();
    const accounts = Object.values(this.state.social.accounts);
    if (!accounts.length) return { ok: false, message: 'Connect Instagram or Threads first.' };
    for (const a of accounts) Object.assign(a, { lastSyncAt: stamp(), lastError: '', lastErrorAt: '' });
    this.save();
    return { ok: true, message: 'Refreshing. New numbers show up in a minute or two.' };
  }

  async socialSetMatch(platform, mediaId, postId, auto = false) {
    this.requireStaff();
    const s = this.state.social.posts.find((x) => x.platform === platform && x.mediaId === mediaId);
    if (!s) throw new Error('That post is no longer in the results.');
    if (auto) Object.assign(s, { postId: '', matchSource: '' });
    else if (!postId) Object.assign(s, { postId: '', matchSource: 'none' });
    else {
      if (!this.state.posts.some((p) => p.id === postId)) throw new Error('That calendar post no longer exists.');
      Object.assign(s, { postId, matchSource: 'manual' });
    }
    rematch(this.state);
    this.save();
  }
}
