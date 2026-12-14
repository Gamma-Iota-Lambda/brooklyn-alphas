// The calendar page against the database, for events, coverage, and assignments.
// The page has two back ends: the demo (assets/calendar/api-demo.js), which keeps everything in the
// browser, and live mode (assets/calendar/api-live.js), which calls the database. Here both run in
// Node: the demo on stand-ins for localStorage and fetch, and live mode on the real migrations in
// PGlite through a small stand-in for the Supabase client. Each is asked the same things, so a rule
// or a sentence that differs between the demo and the database fails here.
//   node --test "tests/calendar/events-page.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createDb } from './harness.mjs';
import { COVERAGE, oneLine, eventDateOk } from '../../assets/calendar/data.js';
import { LiveApi } from '../../assets/calendar/api-live.js';
import { DemoApi } from '../../assets/calendar/api-demo.js';

const NOT_A_CHAIR = 'Events are added by committee chairs and the media team. Ask your chair to add it, or ask the media team to set you up as a chair.';
const STAFF_ONLY = 'Only the media team can do that.';
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
// Five years from today, give or take some days. The database counts today in New York and the
// demo on this machine's clock, so the tests stay two days clear of the line.
const inFiveYears = (n) => { const d = new Date(); d.setFullYear(d.getFullYear() + 5); d.setDate(d.getDate() + n); return iso(d); };
const keys = (o) => Object.keys(o).sort();

// An event as the page's form sends it.
const event = (over = {}) => ({
  title: 'Wine and Chill', date: inDays(30), startTime: '19:00', endTime: '22:00', location: 'Example Hall, Brooklyn',
  committee: 'Social & Fundraising', contactName: 'Farid Adenuga', details: 'The December social and toy drive.',
  link: 'https://example.org/wine-and-chill', coverage: false, coverageKinds: [], coverageNote: '', ...over
});

// The demo, with the two things it asks a browser for.
async function startDemo() {
  const saved = new Map();
  globalThis.localStorage = { getItem: (k) => (saved.has(k) ? saved.get(k) : null), setItem: (k, v) => { saved.set(k, String(v)); }, removeItem: (k) => { saved.delete(k); } };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => ({ json: async () => JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) });
  const api = new DemoApi();
  try { await api.init(); } finally { globalThis.fetch = realFetch; }
  return {
    api,
    as: (role) => api.setRole(role === 'stranger' ? 'visitor' : role),
    x: {
      staffEvent: 'demo-event-2', chairEvent: 'demo-event-1', post: api.state.posts[0].id, brother: 'demo-brother', brotherName: 'Example Brother',
      marked: 'demo-media', markedName: 'Example Photographer', staff: 'demo-staff', chairMember: 'demo-chair', missing: 'not-there'
    }
  };
}

// Live mode, with the database behind a stand-in for the Supabase client: rpc() and paged table
// reads, answered as the Data API answers them, as whoever is signed in.
async function startLive() {
  const h = await createDb({ postgrestTypes: true });
  const people = {
    staff: await h.staff('Eugene Aiken'), chair: await h.chair('Farid Adenuga', 'Social & Fundraising'),
    member: await h.member('David Brown'), media: await h.mediaBrother('Tyler Ware'), stranger: await h.createUser({ anon: true })
  };
  let who = people.staff;
  const SETS = new Set(['cal_member_list', 'cal_assignable']);
  const answer = async (fn) => { try { return { data: await fn(), error: null }; } catch (e) { return { data: null, error: { message: e.message } }; } };
  const api = new LiveApi({ supabaseUrl: 'http://localhost', supabaseKey: 'test' });
  api.client = {
    rpc: (fn, args = {}) => answer(async () => {
      const sent = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, v && typeof v === 'object' ? JSON.stringify(v) : v]));
      const rows = await h.rpc(who, fn, sent);
      if (SETS.has(fn)) return rows;
      const row = rows[0];
      return row && Object.keys(row).length === 1 && fn in row ? row[fn] : (row ?? null);
    }),
    from: (table) => {
      const order = [];
      const q = {
        select: () => q,
        order: (col) => { order.push(col); return q; },
        range: (from, to) => answer(() => h.select(who, `select * from public.${table} order by ${order.join(', ')} limit ${to - from + 1} offset ${from}`))
      };
      return q;
    }
  };
  const as = (role) => { who = people[role]; api.session = { user: { id: who.id, email: who.email || '', is_anonymous: !!who.anon } }; };
  as('staff');
  const staffEvent = await api.saveEvent(event({ title: 'Chapter meeting', contactName: 'Eugene Aiken' }));
  as('chair');
  const chairEvent = await api.saveEvent(event());
  as('staff');
  return {
    api, as, h,
    x: {
      staffEvent: staffEvent.id, chairEvent: chairEvent.id, post: '2026-12-25-christmas', brother: people.member.memberId, brotherName: 'David Brown',
      marked: people.media.memberId, markedName: 'Tyler Ware', staff: people.staff.id, chairMember: people.chair.memberId, missing: randomUUID()
    }
  };
}

const demo = await startDemo();
const live = await startLive();
const sides = [['the demo', demo], ['the database', live]];

test('the page and the database take the same coverage kinds, and call them the same things', async () => {
  const [{ def }] = await live.h.sql(`select pg_get_constraintdef(oid) as def from pg_constraint
    where conrelid = 'public.cal_events'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ 'coverage_kinds <@'`);
  const allowed = [...def.matchAll(/'([^']+)'::text/g)].map((m) => m[1]);
  assert.deepEqual(allowed.sort(), COVERAGE.map((c) => c.key).sort(), 'COVERAGE in data.js and the check on cal_events.coverage_kinds');
  for (const c of COVERAGE) {
    const [{ label }] = await live.h.sql('select cal_private.coverage_label($1::text[]) as label', [[c.key]]);
    assert.equal(label, c.label, 'the emails name it as the page does');
  }
  const [{ label }] = await live.h.sql('select cal_private.coverage_label($1::text[]) as label', [COVERAGE.map((c) => c.key)]);
  assert.equal(label, 'Photos and video');
});

test('the demo and the live calendar offer the page the same methods', () => {
  const names = (c, own) => Object.getOwnPropertyNames(c.prototype).filter((n) => n !== 'constructor' && !own.includes(n)).sort();
  const inLive = names(LiveApi, ['rpc', 'rows', 'allRows', 'ensureSession']);
  const inDemo = names(DemoApi, ['save', 'reset', 'setRole', 'brother', 'requireStaff', 'requireChair', 'requireEventWriter', 'myFolder', 'checkFiles']);
  assert.deepEqual(inDemo, inLive, 'each has every method the other has, apart from its own helpers');
  // Everything the page calls is there, on both. reset and setRole belong to the demo bar.
  const app = readFileSync(new URL('../../assets/calendar/app.js', import.meta.url), 'utf8');
  const called = [...new Set([...app.matchAll(/\bapi\.([a-zA-Z]+)\(/g)].map((m) => m[1]))].filter((n) => !['reset', 'setRole'].includes(n)).sort();
  assert.deepEqual(called.filter((n) => !inLive.includes(n)), [], 'the page calls nothing live mode lacks');
  for (const n of ['events', 'assignments', 'saveEvent', 'deleteEvent', 'assign', 'unassign', 'assignable', 'setMedia', 'memberList', 'whoami', 'account']) {
    assert.ok(called.includes(n), `the page uses ${n}`);
    assert.equal(DemoApi.prototype[n].length, LiveApi.prototype[n].length, `${n} takes the same arguments in both`);
  }
});

test('an event, an assignment, and the people read the same from the demo and from the database', async () => {
  const seen = {};
  for (const [name, side] of sides) {
    const { api, as, x } = side;
    const s = seen[name] = {};
    as('staff');
    s.staffMe = await api.whoami();
    s.account = api.account();
    assert.equal(s.account.id, x.staff, `${name}: the login's id is how the page knows which assignments are his`);
    const asked = event({ title: 'Founders brunch', coverage: true, coverageKinds: ['video', 'photo'], coverageNote: 'The toast.' });
    const e = s.event = await api.saveEvent(asked);
    assert.deepEqual({ ...e, coverageKinds: [...e.coverageKinds].sort() }, { ...asked, coverageKinds: ['photo', 'video'], id: e.id, memberId: '', createdAt: e.createdAt, updatedAt: e.updatedAt },
      `${name}: what was sent comes back, with times as HH:MM`);
    assert.deepEqual((await api.events()).find((r) => r.id === e.id), e, `${name}: and reads the same from the list`);
    const bare = await api.saveEvent(event({ startTime: '', endTime: '', location: '', details: '', link: '' }), { id: e.id });
    assert.deepEqual([bare.id, bare.startTime, bare.endTime, bare.location, bare.details, bare.link, bare.coverage, bare.coverageKinds, bare.coverageNote], [e.id, '', '', '', '', '', false, [], ''],
      `${name}: a change can clear the times, the place, and the coverage`);

    as('chair');
    s.chairMe = await api.whoami();
    const mine = await api.saveEvent(event({ title: 'Toy drive' }));
    assert.equal(mine.memberId, x.chairMember, `${name}: a chair's event carries his member id`);
    assert.equal(s.chairMe.member_id, x.chairMember);
    await api.deleteEvent(mine.id);

    as('staff');
    s.marked = await api.setMedia(x.brother, true);
    s.team = await api.assignable();
    assert.deepEqual(s.team.map((p) => p.kind), [...s.team.map((p) => p.kind)].sort().reverse(), `${name}: the media team's logins come first`);
    assert.ok(s.team.some((p) => p.kind === 'member' && p.id === x.brother) && s.team.some((p) => p.kind === 'staff' && p.id === x.staff));
    s.members = await api.memberList();
    assert.equal(s.members.find((m) => m.id === x.brother).media, true);
    const first = s.assigned = await api.assign({ kind: 'event', id: e.id, personKind: 'member', personId: x.brother, note: '  Arrive early.  ' });
    assert.deepEqual(first.assignment, { id: first.assignment.id, postId: '', eventId: e.id, memberId: x.brother, staffId: '', name: x.brotherName, note: 'Arrive early.',
      assignedByName: s.staffMe.name, createdAt: first.assignment.createdAt }, `${name}: an assignment to a Brother`);
    const second = await api.assign({ kind: 'post', id: x.post, personKind: 'staff', personId: x.staff, note: '' });
    assert.deepEqual([second.assignment.postId, second.assignment.eventId, second.assignment.memberId, second.assignment.staffId, second.assignment.note], [x.post, '', '', x.staff, ''],
      `${name}: an assignment of a post to a media team login`);
    assert.equal(second.emailed, false, `${name}: no one is emailed about what he assigns himself`);
    // The same moment can be written two ways (Z or +00:00), so the times are compared as times.
    const read = (await api.assignments()).find((a) => a.id === first.assignment.id);
    assert.deepEqual({ ...read, createdAt: Date.parse(read.createdAt) }, { ...first.assignment, createdAt: Date.parse(first.assignment.createdAt) },
      `${name}: and it reads the same from the list`);
    as('member');
    s.brotherMe = await api.whoami();
    assert.equal(s.brotherMe.media, true, `${name}: his sign-in says he is on the media committee`);
    assert.ok((await api.assignments()).some((a) => a.id === first.assignment.id && a.memberId === s.brotherMe.member_id), `${name}: a Brother reads who has what`);
    assert.equal(api.account() && !api.account().anonymous ? 'login' : 'none', 'none', `${name}: a Brother has no email login`);
    as('staff');
    await api.unassign(second.assignment.id);
    await api.unassign(first.assignment.id);
    await api.setMedia(x.brother, false);
    await api.deleteEvent(e.id);
    assert.equal((await api.events()).some((r) => r.id === e.id), false);
  }
  const [d, l] = [seen['the demo'], seen['the database']];
  for (const part of ['staffMe', 'chairMe', 'brotherMe', 'account', 'event', 'marked']) assert.deepEqual(keys(d[part]), keys(l[part]), `${part} has the same keys in both`);
  assert.deepEqual(keys(d.assigned), keys(l.assigned));
  assert.deepEqual(keys(d.assigned.assignment), keys(l.assigned.assignment));
  assert.deepEqual(keys(d.team[0]), keys(l.team[0]));
  assert.deepEqual(keys(d.members[0]), keys(l.members[0]));
});

test('the demo and the database tidy what is typed the same way', async () => {
  const NBSP = '\u00A0', ZW = '\u200B';
  const GRAD = '\u{1F9D1}\u{1F3FE}\u200D\u{1F393}', FAMILY = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
  for (const [name, side] of sides) {
    const { api, as, x } = side;
    as('staff');
    // One-line fields lose characters that take no room, and a no-break space becomes a plain
    // one. Details and the note lose spaces and line breaks at both ends, and keep the ones inside.
    const e = await api.saveEvent(event({
      title: `Wine${NBSP}and${ZW} Chill${NBSP}`, location: `\uFEFFExample${NBSP}${NBSP}Hall\u202F`, committee: `Social${NBSP}& Fundraising`, contactName: `Fa${ZW}rid Adenuga`,
      date: inFiveYears(-2), details: ' \n The December social.\nBring a toy. \n\n', coverage: true, coverageKinds: ['photo'], coverageNote: '\n\n The toast.\n '
    }));
    assert.deepEqual([e.title, e.location, e.committee, e.contactName, e.details, e.coverageNote, e.date],
      ['Wine and Chill', 'Example Hall', 'Social & Fundraising', 'Farid Adenuga', 'The December social.\nBring a toy.', 'The toast.', inFiveYears(-2)], name);
    assert.deepEqual(keys(e).filter((k) => /asked/i.test(k)), [], `${name}: when the media team was emailed is not something the page is handed`);
    const blank = await api.saveEvent(event({ details: ' \n ', coverage: true, coverageKinds: ['photo'], coverageNote: ' \n\n ' }), { id: e.id });
    assert.deepEqual([blank.details, blank.coverageNote], ['', ''], `${name}: text that is only spaces and line breaks is no text`);
    // The note on an assignment, the same.
    const first = await api.assign({ kind: 'event', id: e.id, personKind: 'member', personId: x.marked, note: ' \n Arrive early.\nUse the side door. \n' });
    assert.equal(first.assignment.note, 'Arrive early.\nUse the side door.', name);
    const second = await api.assign({ kind: 'event', id: e.id, personKind: 'staff', personId: x.staff, note: ' \n\n ' });
    assert.equal(second.assignment.note, '', name);

    // The ends lose everything a browser's trim() takes off, not only spaces and line breaks: a
    // no-break space, a line or paragraph separator, an ideographic space, a byte order mark, and
    // the rest. Text made only of those is no text. A zero-width space is not one of them: it stays.
    const ENDS = '\u0009\u000B\u000C\u00A0\u1680\u2000\u2003\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF';
    assert.equal(ENDS.trim(), '');
    let held = first.assignment.id;
    for (const [typed, kept] of [[`${ENDS}Doors at 7.${NBSP}Bring a toy.${ENDS}`, `Doors at 7.${NBSP}Bring a toy.`], [ENDS, ''], [ZW, ZW], [`${ENDS}${ZW}${ENDS}`, ZW]]) {
      const saved = await api.saveEvent(event({ details: typed, coverage: true, coverageKinds: ['photo'], coverageNote: typed }), { id: e.id });
      assert.deepEqual([saved.details, saved.coverageNote], [kept, kept], `${name}: ${JSON.stringify(typed)}`);
      await api.unassign(held);
      const again = await api.assign({ kind: 'event', id: e.id, personKind: 'member', personId: x.marked, note: typed });
      assert.equal(again.assignment.note, kept, `${name}: ${JSON.stringify(typed)}`);
      held = again.assignment.id;
    }
    // An emoji made of several parts is held together by a zero-width joiner, which is kept in the
    // one-line fields: a graduate with a skin tone and a family come back as they were typed.
    const party = await api.saveEvent(event({ title: `Graduation party ${GRAD}`, location: `Example Hall ${FAMILY}`, contactName: `Fa${ZW}rid Adenuga ${GRAD}` }), { id: e.id });
    assert.deepEqual([party.title, party.location, party.contactName], [`Graduation party ${GRAD}`, `Example Hall ${FAMILY}`, `Farid Adenuga ${GRAD}`], name);
    await api.deleteEvent(e.id);
  }
  // The form checks with the same two rules before it sends anything.
  assert.equal(oneLine(`\uFEFF Wine${NBSP}and${ZW}  Chill${NBSP}`), 'Wine and Chill');
  assert.equal(oneLine(ZW.repeat(3)), '');
  assert.equal(oneLine(`\u2060 Graduation${NBSP}party ${GRAD}\uFEFF`), `Graduation party ${GRAD}`, 'the joiner inside an emoji stays');
  assert.equal(oneLine('a\u200C\u200Db'), 'a\u200C\u200Db');
  assert.deepEqual(['1999-12-31', '2000-01-01', '2031-10-13', '2031-10-14'].map((d) => eventDateOk(d, '2026-10-13')), [false, true, true, false]);
  assert.deepEqual(['2033-02-28', '2033-03-01'].map((d) => eventDateOk(d, '2028-02-29')), [true, false], 'five years after February 29 is February 28, as the database counts it');
  const app = readFileSync(new URL('../../assets/calendar/app.js', import.meta.url), 'utf8');
  assert.match(app, /!eventDateOk\(d\.date, todayISO\(\)\)\)\) return formError\('Use a real date for the event\.', 'e-date'\)/, 'the form refuses such a date in the same words');
  assert.equal((app.match(/oneLine\(fd\.get\('e-(title|location|committee|name)'\)\)/g) || []).length, 4, 'and tidies its four one-line fields');
});

test('the demo refuses what the database refuses, in the same words', async () => {
  const long = (n) => 'x'.repeat(n);
  const form = (over, message) => [message, 'staff', (api) => api.saveEvent(event(over)), message];
  const cases = [
    // The event form, in the order the checks run.
    form({ date: '2027-02-30' }, 'Use a real date for the event.'),
    form({ date: '0001-01-01' }, 'Use a real date for the event.'),
    form({ date: '1999-12-31' }, 'Use a real date for the event.'),
    form({ date: inFiveYears(2) }, 'Use a real date for the event.'),
    form({ date: '9999-12-31' }, 'Use a real date for the event.'),
    form({ startTime: '25:00' }, 'Use real times, like 7:00 PM.'),
    form({ endTime: '9pm' }, 'Use real times, like 7:00 PM.'),
    form({ title: 'ab' }, "Add the event's name."),
    form({ title: '\u200b\u200b\u200b' }, "Add the event's name."),
    form({ title: 'ab\u00a0' }, "Add the event's name."),
    form({ title: 'a\u200b\u2060\ufeffb' }, "Add the event's name."),
    form({ title: long(121) }, 'Keep the event name under 120 characters.'),
    form({ date: '' }, 'Choose a date.'),
    form({ startTime: '' }, 'Add a start time, or clear the end time.'),
    form({ location: long(161) }, 'Keep the place under 160 characters.'),
    form({ committee: '' }, 'Choose the committee.'),
    form({ committee: '\u200b\u00a0' }, 'Choose the committee.'),
    form({ committee: long(61) }, 'Keep the committee name under 60 characters.'),
    form({ contactName: ' ' }, 'Add your name.'),
    form({ contactName: '\u00a0\u202f\u200b' }, 'Add your name.'),
    form({ contactName: long(81) }, 'Keep your name under 80 characters.'),
    form({ details: long(2001) }, 'Keep the details under 2,000 characters.'),
    form({ link: 'ftp://example.org/flyer' }, 'Links need to start with https://.'),
    form({ link: 'https://example.org/a flyer' }, 'Links need to start with https://.'),
    form({ coverage: true }, 'Choose what you need: photos, video, or both.'),
    form({ coverage: true, coverageKinds: ['photo', 'drone'] }, 'Choose photos or video from the list.'),
    form({ coverage: true, coverageKinds: ['photo'], coverageNote: long(801) }, 'Keep the note for the media committee under 800 characters.'),
    // Who adds, changes, and removes events.
    ['a Brother adds an event', 'member', (api) => api.saveEvent(event()), NOT_A_CHAIR],
    ['a Brother on the media committee adds an event', 'media', (api) => api.saveEvent(event()), NOT_A_CHAIR],
    ['a session with no Brother behind it adds an event', 'stranger', (api) => api.saveEvent(event()), 'Sign in as a committee chair to add an event.'],
    ['a Brother removes an event', 'member', (api, x) => api.deleteEvent(x.staffEvent), NOT_A_CHAIR],
    ["a chair changes the media team's event", 'chair', (api, x) => api.saveEvent(event(), { id: x.staffEvent }), 'You can change only the events you added.'],
    ["a chair removes the media team's event", 'chair', (api, x) => api.deleteEvent(x.staffEvent), 'You can remove only the events you added.'],
    ['a chair adds an event on a day no one would mean', 'chair', (api) => api.saveEvent(event({ date: '1999-12-31' })), 'Use a real date for the event.'],
    ['a chair adds an event on a day that has passed', 'chair', (api) => api.saveEvent(event({ date: inDays(-3) })), 'That date has passed. Choose today or a later date.'],
    ['a chair moves his event to a day that has passed', 'chair', (api, x) => api.saveEvent(event({ date: inDays(-3) }), { id: x.chairEvent }), 'That date has passed. Choose today or a later date.'],
    ['a change to an event that is gone', 'staff', (api, x) => api.saveEvent(event(), { id: x.missing }), 'That event no longer exists.'],
    ['removing an event that is gone', 'staff', (api, x) => api.deleteEvent(x.missing), 'That event no longer exists.'],
    // The media committee and assignments.
    ['a chair marks the media committee', 'chair', (api, x) => api.setMedia(x.brother, true), STAFF_ONLY],
    ['marking a Brother who is gone', 'staff', (api, x) => api.setMedia(x.missing, true), 'That Brother is no longer on the list.'],
    ['a chair asks who can be assigned', 'chair', (api) => api.assignable(), STAFF_ONLY],
    ['a Brother on the media committee assigns', 'media', (api, x) => api.assign({ kind: 'event', id: x.staffEvent, personKind: 'member', personId: x.marked }), STAFF_ONLY],
    ['assigning something that is not a post or an event', 'staff', (api, x) => api.assign({ kind: 'request', id: x.post, personKind: 'member', personId: x.marked }), 'Choose a post or an event.'],
    ['assigning a post that is gone', 'staff', (api, x) => api.assign({ kind: 'post', id: 'not-a-post', personKind: 'member', personId: x.marked }), 'That post no longer exists.'],
    ['assigning an event that is gone', 'staff', (api, x) => api.assign({ kind: 'event', id: x.missing, personKind: 'member', personId: x.marked }), 'That event no longer exists.'],
    ['assigning to no kind of person', 'staff', (api, x) => api.assign({ kind: 'post', id: x.post, personKind: 'chair', personId: x.marked }), 'Choose someone from the media committee.'],
    ['assigning to someone who is gone', 'staff', (api, x) => api.assign({ kind: 'post', id: x.post, personKind: 'staff', personId: x.missing }), 'That person is no longer on the list.'],
    ['assigning to a Brother who is not on the media committee', 'staff', (api, x) => api.assign({ kind: 'post', id: x.post, personKind: 'member', personId: x.brother }),
      (x) => `${x.brotherName} is not on the media committee. Add him in Manage access first.`],
    ['a note that is too long', 'staff', (api, x) => api.assign({ kind: 'post', id: x.post, personKind: 'member', personId: x.marked, note: long(301) }), 'Keep the note under 300 characters.'],
    ['assigning the same person twice', 'staff', async (api, x) => {
      const once = await api.assign({ kind: 'event', id: x.staffEvent, personKind: 'member', personId: x.marked });
      try { await api.assign({ kind: 'event', id: x.staffEvent, personKind: 'member', personId: x.marked, note: 'Again' }); } finally { await api.unassign(once.assignment.id); }
    }, (x) => `${x.markedName} already has this one.`],
    ['a Brother takes an assignment back', 'member', (api, x) => api.unassign(x.missing), STAFF_ONLY],
    ['taking back an assignment that is gone', 'staff', (api, x) => api.unassign(x.missing), 'That assignment is no longer there.']
  ];
  for (const [what, role, attempt, message] of cases) {
    for (const [name, side] of sides) {
      side.as(role);
      await assert.rejects(() => attempt(side.api, side.x), { message: typeof message === 'function' ? message(side.x) : message }, `${what}, in ${name}`);
    }
  }
  // Nothing above got through on either side.
  for (const [name, side] of sides) {
    side.as('staff');
    const titles = (await side.api.events()).map((e) => e.title);
    assert.equal(titles.includes('Wine and Chill') ? titles.filter((t) => t === 'Wine and Chill').length : 0, name === 'the database' ? 1 : 0, `${name}: no refused event was saved`);
  }
});
