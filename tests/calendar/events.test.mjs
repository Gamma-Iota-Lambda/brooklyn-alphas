// Events, coverage, and assignments: chapter events on the calendar, whether each needs the media
// committee to shoot it, and who has each post and event. Access rules, every refusal, and every
// email, on real Postgres (PGlite). pg_net and Supabase Vault are replaced by local stand-ins
// (harness.mjs) that record each email instead of sending it.
//   node --test "tests/calendar/events.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createDb, CHAPTER_CODE } from './harness.mjs';

const EVENTS = '20261213000100_calendar_events.sql';
const NOW = '2026-10-13T16:00:00Z';
const KEY = 're_test_1234567890abcdef';
const POST = '2026-12-25-christmas';
const AGENDA = 'https://www.gil1906.org/calendar.html#agenda';
const TEAM_FOOTER = 'You get this email because you have a media team login for the GIL content calendar.';
const COMMITTEE_FOOTER = 'You get this email because you are on the media committee for the GIL content calendar.';
const NOT_A_CHAIR = 'Events are added by committee chairs and the media team. Ask your chair to add it, or ask the media team to set you up as a chair.';

const event = (over = {}) => JSON.stringify({
  title: 'Wine and Chill',
  date: '2026-12-18',
  start_time: '19:00',
  end_time: '22:00',
  location: 'Example Hall, Brooklyn',
  committee: 'Social & Fundraising',
  contact_name: 'Farid Adenuga',
  details: 'The December social and toy drive.',
  link: 'https://example.org/wine-and-chill',
  coverage: false,
  coverage_kinds: [],
  coverage_note: '',
  ...over
});

const request = (over = {}) => JSON.stringify({
  contact_name: 'Farid Adenuga',
  committee: 'Social & Fundraising',
  title: 'Wine and Chill flyer',
  post_date: '2026-11-30',
  about: 'Promote the December Wine and Chill and toy drive.',
  format: 'flyer',
  platforms: ['instagram', 'threads'],
  ...over
});

// Adds an event, or changes the one with this id.
const save = (h, who, over = {}, id = null) => h.rpc1(who, 'cal_save_event', { p_id: id, p_event: event(over) });
const remove = (h, who, id) => h.rpc(who, 'cal_delete_event', { p_id: id });
// person is a Brother (he has a memberId) or a media team login.
const assign = (h, who, kind, id, person, note = null) => h.rpc1(who, 'cal_assign', {
  p_kind: kind, p_id: id, p_person_kind: person.memberId ? 'member' : 'staff', p_person_id: person.memberId || person.id, p_note: note
});
const unassign = (h, who, id) => h.rpc(who, 'cal_unassign', { p_assignment_id: id });

const day = (row) => row.date.toISOString().slice(0, 10);
const emails = (h) => h.sql('select url, body, headers, timeout_milliseconds from net.http_calls order by id');
const count = (h, table) => h.sql(`select count(*)::int as n from public.${table}`).then((r) => r[0].n);
const titles = (h, who) => h.select(who, 'select title from public.cal_events').then((rows) => rows.map((r) => r.title).sort());
// Who has what, one "Name: post or event id" line each, in order. has() writes the same lines.
const assigned = (h) => h.sql(`select assignee_name || ': ' || coalesce(post_id, event_id::text) as line from public.cal_assignments`)
  .then((rows) => rows.map((r) => r.line).sort());
const has = (...pairs) => pairs.map(([name, item]) => `${name}: ${item}`).sort();

// Gives a Brother a directory record linked to his sign-in. That record is the only place the
// calendar can find an address for him.
async function inDirectory(h, staff, bro, email = null) {
  const [first, ...rest] = bro.name.split(' ');
  const last = rest.join(' ');
  await h.rpc1(staff, 'dir_import', { p_rows: JSON.stringify([{ first_name: first, last_name: last, ...(email ? { email } : {}) }]) });
  const [{ id }] = await h.sql('select id from public.dir_brothers where first_name = $1 and last_name = $2', [first, last]);
  await h.rpc1(staff, 'dir_link', { p_id: id, p_member_id: bro.memberId });
}

test('run on a calendar already in use, the events migration changes nothing that was there', async () => {
  const earlier = readdirSync(new URL('../../supabase/migrations/', import.meta.url)).filter((f) => f.endsWith('.sql') && f < EVENTS);
  assert.ok(earlier.includes('20261120000100_photo_drop_large_videos.sql'));
  const h = await createDb({ migrations: earlier });
  await h.setNow(NOW);
  await h.sql('select cal_private.set_email_settings($1)', [KEY]);

  // The calendar as it stands: the media team, a chair with a request, a Brother with a directory
  // record, a post the media team changed, and the email that request sent.
  const eugene = await h.staff('Eugene Aiken');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const david = await h.member('David Brown');
  const stranger = await h.createUser({ anon: true });
  await h.rpc1(farid, 'cal_submit_request', { p_request: request() });
  await h.select(eugene, `update public.cal_posts set status = 'posted' where id = '2026-10-16-mlk-memorial-15-years'`);
  await inDirectory(h, eugene, david, 'david@example.org');
  await assert.rejects(() => save(h, farid), /cal_save_event.* does not exist/, 'before it runs there is no way to add an event');

  const state = async () => ({
    posts: await h.sql('select * from public.cal_posts order by id'),
    requests: await h.sql('select * from public.cal_requests order by id'),
    members: await h.sql('select id, user_id, display_name, committee, chair, created_at, last_seen_at from public.cal_members order by display_name'),
    pins: await h.sql('select * from cal_private.member_secrets order by member_id'),
    staff: await h.sql('select * from public.cal_staff order by display_name'),
    directory: await h.sql('select * from public.dir_brothers order by id'),
    config: await h.sql('select key, value from cal_private.config order by key'),
    settings: await h.rpc1(null, 'cal_settings'),
    visitor: await h.rpc1(null, 'cal_whoami'),
    stranger: await h.rpc1(stranger, 'cal_whoami'),
    team: await h.rpc1(eugene, 'cal_whoami'),
    emails: await emails(h)
  });
  const was = await state();
  const whoWas = { chair: await h.rpc1(farid, 'cal_whoami'), brother: await h.rpc1(david, 'cal_whoami') };
  const listWas = await h.rpc(eugene, 'cal_member_list');
  assert.equal(was.posts.length, 128);
  assert.equal(was.emails.length, 1);
  assert.deepEqual(was.team, { role: 'staff', name: 'Eugene Aiken' });

  await h.migrate(EVENTS);

  assert.deepEqual(await state(), was, 'every post, request, sign-in, setting, and answer is as it was');
  assert.deepEqual(await h.sql('select distinct media from public.cal_members'), [{ media: false }], 'no one is on the media committee until the media team says so');
  assert.equal(await count(h, 'cal_events'), 0);
  assert.equal(await count(h, 'cal_assignments'), 0);
  // What a Brother's sign-in answers keeps every key it had. media sits beside them.
  assert.deepEqual(await h.rpc1(farid, 'cal_whoami'), { ...whoWas.chair, media: false });
  assert.deepEqual(await h.rpc1(david, 'cal_whoami'), { ...whoWas.brother, media: false });
  // The member list keeps its columns and its order. The two new ones come last.
  const list = await h.rpc(eugene, 'cal_member_list');
  assert.deepEqual(list, listWas.map((m) => ({ ...m, media: false, has_email: m.display_name === 'David Brown' })));
  assert.deepEqual(Object.keys(list[0]), [...Object.keys(listWas[0]), 'media', 'has_email']);

  // What people already do sends what it sent before, and nothing more.
  await h.rpc1(farid, 'cal_submit_request', { p_request: request({ title: 'Toy drive flyer' }) });
  await h.select(eugene, `insert into public.cal_posts (id, date, title, platforms) values ('p-new-post', '2026-12-02', 'New post', '{instagram}')`);
  await h.select(eugene, `update public.cal_posts set status = 'ready' where id = 'p-new-post'`);
  await h.select(eugene, `delete from public.cal_posts where id = 'p-new-post'`);
  await h.staff('Jessy Dwyer');
  await h.member('Tyler Ware', '1906', 'Media');
  assert.deepEqual((await emails(h)).map((m) => m.body.subject), ['New content request: Wine and Chill flyer', 'New content request: Toy drive flyer']);
  assert.equal(await count(h, 'cal_events'), 0);
  assert.equal(await count(h, 'cal_assignments'), 0);

  // And the new work is there.
  const e = await save(h, farid);
  assert.equal(e.title, 'Wine and Chill');
});

test('visitors and sessions that have not joined see no events or assignments and can add none', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  const eugene = await h.staff('Eugene Aiken');
  const jessy = await h.staff('Jessy Dwyer');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const e = await save(h, farid);
  const { assignment } = await assign(h, eugene, 'event', e.id, jessy);

  // A visitor who is not signed in.
  await assert.rejects(() => h.select(null, 'select * from public.cal_events'), /permission denied/);
  await assert.rejects(() => h.select(null, 'select * from public.cal_assignments'), /permission denied/);
  await assert.rejects(() => save(h, null), /permission denied/);
  await assert.rejects(() => save(h, null, {}, e.id), /permission denied/);
  await assert.rejects(() => remove(h, null, e.id), /permission denied/);
  await assert.rejects(() => assign(h, null, 'event', e.id, jessy), /permission denied/);
  await assert.rejects(() => unassign(h, null, assignment.id), /permission denied/);
  await assert.rejects(() => h.rpc(null, 'cal_assignable'), /permission denied/);
  await assert.rejects(() => h.rpc(null, 'cal_set_media', { p_member_id: farid.memberId, p_media: true }), /permission denied/);
  assert.deepEqual(await h.rpc1(null, 'cal_whoami'), { role: 'visitor' });

  // A session that never joined, and an email login that never entered the media code.
  for (const who of [await h.createUser({ anon: true }), await h.createUser({ email: 'someone@example.org' })]) {
    assert.equal((await h.select(who, 'select * from public.cal_events')).length, 0);
    assert.equal((await h.select(who, 'select * from public.cal_assignments')).length, 0);
    await assert.rejects(() => save(h, who), { message: 'Sign in as a committee chair to add an event.' });
    await assert.rejects(() => save(h, who, {}, e.id), { message: 'Sign in as a committee chair to add an event.' });
    await assert.rejects(() => remove(h, who, e.id), { message: 'Sign in as a committee chair to add an event.' });
    await assert.rejects(() => assign(h, who, 'event', e.id, jessy), { message: 'Only the media team can do that.' });
    await assert.rejects(() => unassign(h, who, assignment.id), { message: 'Only the media team can do that.' });
    await assert.rejects(() => h.rpc(who, 'cal_assignable'), { message: 'Only the media team can do that.' });
    await assert.rejects(() => h.rpc(who, 'cal_set_media', { p_member_id: farid.memberId, p_media: true }), { message: 'Only the media team can do that.' });
    await assert.rejects(
      () => h.select(who, `insert into public.cal_events (date, title, committee, contact_name) values ('2026-12-01', 'Sneaky event', 'Other', 'No One')`),
      /permission denied/
    );
    assert.deepEqual(await h.rpc1(who, 'cal_whoami'), { role: 'visitor' });
  }
  assert.deepEqual(await titles(h, eugene), ['Wine and Chill']);
  assert.deepEqual(await assigned(h), has(['Jessy Dwyer', e.id]));
});

test('events: chairs and the media team add them, with checks written for the person filling in the form', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  const eugene = await h.staff('Eugene Aiken');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const david = await h.chair('David Brown', 'Education');
  const bro = await h.member('Tyler Ware');

  const e = await save(h, farid, { title: '  Wine  and Chill ', location: ' Example Hall,  Brooklyn ', details: '  The December social and toy drive.\n\nBring a toy.  ' });
  assert.deepEqual({ ...e, date: day(e) }, {
    id: e.id,
    date: '2026-12-18',
    start_time: '19:00:00',
    end_time: '22:00:00',
    title: 'Wine and Chill',
    location: 'Example Hall, Brooklyn',
    committee: 'Social & Fundraising',
    details: 'The December social and toy drive.\n\nBring a toy.',
    link: 'https://example.org/wine-and-chill',
    coverage: false,
    coverage_kinds: [],
    coverage_note: null,
    coverage_asked_at: null,
    member_id: farid.memberId,
    created_by: farid.id,
    contact_name: 'Farid Adenuga',
    created_at: new Date(NOW),
    updated_at: new Date(NOW),
    updated_by: farid.id
  });
  assert.match(e.id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(await titles(h, bro), ['Wine and Chill'], 'it is on the calendar right away, with no review');

  // Only the name, the date, the committee, and who is adding it are needed.
  const bare = await save(h, eugene, {
    title: 'Chapter meeting', date: '2026-11-04', start_time: '', end_time: '', location: '', committee: 'E-Board',
    contact_name: 'Eugene Aiken', details: '', link: ''
  });
  assert.deepEqual([bare.start_time, bare.end_time, bare.location, bare.details, bare.link], [null, null, null, null, null]);
  assert.deepEqual([bare.member_id, bare.created_by, bare.contact_name], [null, eugene.id, 'Eugene Aiken'], 'an event the media team adds belongs to no chair');
  // A media team login that also signed in as a Brother still adds as the media team.
  await h.rpc1(eugene, 'cal_join', { p_code: CHAPTER_CODE, p_name: 'Eugene A.', p_pin: '1906' });
  assert.equal((await save(h, eugene, { title: 'Chapter photo day', contact_name: 'Eugene Aiken' })).member_id, null);

  // An event can run past midnight, and can be today, by New York's clock.
  const late = await save(h, farid, { title: 'New Year party', date: '2026-12-31', start_time: '22:00', end_time: '1:30' });
  assert.deepEqual([late.start_time, late.end_time], ['22:00:00', '01:30:00']);
  await h.setNow('2026-10-14T02:00:00Z');
  assert.equal(day(await save(h, farid, { title: 'Tonight at the house', date: '2026-10-13' })), '2026-10-13');
  await h.setNow(NOW);

  const refusals = [
    [{ title: '' }, "Add the event's name."],
    [{ title: 'Hi' }, "Add the event's name."],
    [{ title: 'x'.repeat(121) }, 'Keep the event name under 120 characters.'],
    [{ date: '' }, 'Choose a date.'],
    [{ date: 'next week' }, 'Use a real date for the event.'],
    [{ date: 'tomorrow' }, 'Use a real date for the event.'],
    [{ date: '2026-02-30' }, 'Use a real date for the event.'],
    [{ start_time: '7 PM' }, 'Use real times, like 7:00 PM.'],
    [{ end_time: '25:00' }, 'Use real times, like 7:00 PM.'],
    [{ start_time: '', end_time: '22:00' }, 'Add a start time, or clear the end time.'],
    [{ location: 'x'.repeat(161) }, 'Keep the place under 160 characters.'],
    [{ committee: '' }, 'Choose the committee.'],
    [{ committee: 'x'.repeat(61) }, 'Keep the committee name under 60 characters.'],
    [{ contact_name: ' ' }, 'Add your name.'],
    [{ contact_name: 'x'.repeat(81) }, 'Keep your name under 80 characters.'],
    [{ details: 'x'.repeat(2001) }, 'Keep the details under 2,000 characters.'],
    [{ link: 'javascript:alert(1)' }, 'Links need to start with https://.'],
    [{ link: 'example.org/rsvp' }, 'Links need to start with https://.'],
    [{ date: '2026-10-12' }, 'That date has passed. Choose today or a later date.']
  ];
  for (const [over, message] of refusals) {
    await assert.rejects(() => save(h, farid, over), { message }, JSON.stringify(over).slice(0, 60));
  }
  for (const form of [null, JSON.stringify(['not', 'a form']), JSON.stringify('Wine and Chill')]) {
    await assert.rejects(() => h.rpc(farid, 'cal_save_event', { p_id: null, p_event: form }), { message: 'Fill in the event form.' });
    await assert.rejects(() => h.rpc(farid, 'cal_save_event', { p_id: e.id, p_event: form }), { message: 'Fill in the event form.' });
  }
  await assert.rejects(() => save(h, bro), { message: NOT_A_CHAIR });
  // The media team can put a past event on the calendar, for the record.
  assert.equal(day(await save(h, eugene, { title: 'October chapter meeting', date: '2026-10-07', contact_name: 'Eugene Aiken' })), '2026-10-07');
  assert.deepEqual(await titles(h, bro), [
    'Chapter meeting', 'Chapter photo day', 'New Year party', 'October chapter meeting', 'Tonight at the house', 'Wine and Chill'
  ], 'a refused event is not saved');

  // A chair holds 40 upcoming events at most. Farid has three, and one from last year.
  await h.sql(
    `insert into public.cal_events (date, title, committee, contact_name, member_id)
     select '2027-01-01'::date + n, 'Example event ' || n, 'Social & Fundraising', 'Farid Adenuga', $1 from generate_series(1, 37) n`,
    [farid.memberId]);
  const [old] = await h.sql(
    `insert into public.cal_events (date, title, committee, contact_name, member_id)
     values ('2025-12-19', 'Wine and Chill 2025', 'Social & Fundraising', 'Farid Adenuga', $1) returning id`, [farid.memberId]);
  const full = { message: 'You have 40 upcoming events on the calendar. Remove one, or ask the media team.' };
  await assert.rejects(() => save(h, farid, { title: 'One too many' }), full);
  await assert.rejects(() => save(h, farid, { title: 'Wine and Chill 2025', date: '2026-12-20' }, old.id), full, 'a past event moved forward counts too');
  assert.equal((await save(h, farid, { title: 'Wine and Chill, renamed' }, e.id)).title, 'Wine and Chill, renamed', 'he can still change the ones he has');
  assert.ok((await save(h, david, { title: 'College tour', committee: 'Education', contact_name: 'David Brown' })).id, 'another chair has his own 40');
  assert.ok((await save(h, eugene, { title: 'Founders Day program', contact_name: 'Eugene Aiken' })).id, 'the media team has no limit');
  await h.setNow('2026-12-19T16:00:00Z');
  assert.ok((await save(h, farid, { title: 'Room for one more', date: '2027-03-01' })).id, 'an event that has passed no longer counts');
});

test('Brothers see every event but cannot add, change, or remove one, by function or by writing to the table', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  const eugene = await h.staff('Eugene Aiken');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const bro = await h.member('David Brown');
  const marked = await h.mediaBrother('Tyler Ware');
  const e = await save(h, farid, { coverage: true, coverage_kinds: ['photo'], coverage_note: 'Group photo at 8.' });
  await save(h, eugene, { title: 'Chapter photo day', committee: 'Media', contact_name: 'Eugene Aiken' });
  const { assignment } = await assign(h, eugene, 'event', e.id, marked);

  for (const who of [bro, marked]) {
    const seen = await h.select(who, 'select title, contact_name, committee, coverage, coverage_kinds, coverage_note from public.cal_events order by title');
    assert.deepEqual(seen, [
      { title: 'Chapter photo day', contact_name: 'Eugene Aiken', committee: 'Media', coverage: false, coverage_kinds: [], coverage_note: null },
      { title: 'Wine and Chill', contact_name: 'Farid Adenuga', committee: 'Social & Fundraising', coverage: true, coverage_kinds: ['photo'], coverage_note: 'Group photo at 8.' }
    ], 'every Brother sees every event, and what it needs');
    assert.deepEqual(await h.select(who, 'select assignee_name, assigned_by_name from public.cal_assignments'),
      [{ assignee_name: 'Tyler Ware', assigned_by_name: 'Eugene Aiken' }], 'and who has it, by name');

    await assert.rejects(() => save(h, who, { contact_name: who.name }), { message: NOT_A_CHAIR });
    await assert.rejects(() => save(h, who, { title: 'Changed' }, e.id), { message: NOT_A_CHAIR });
    await assert.rejects(() => remove(h, who, e.id), { message: NOT_A_CHAIR });
    await assert.rejects(() => assign(h, who, 'event', e.id, marked), { message: 'Only the media team can do that.' });
    await assert.rejects(() => unassign(h, who, assignment.id), { message: 'Only the media team can do that.' });
  }

  // No one writes to either table directly: not a Brother, not a chair, not the media team.
  for (const who of [bro, marked, farid, eugene]) {
    await assert.rejects(
      () => h.select(who, `insert into public.cal_events (date, title, committee, contact_name) values ('2026-12-01', 'Sneaky event', 'Other', 'No One')`),
      /permission denied/
    );
    await assert.rejects(() => h.select(who, `update public.cal_events set title = 'Changed'`), /permission denied/);
    await assert.rejects(() => h.select(who, 'delete from public.cal_events'), /permission denied/);
    await assert.rejects(
      () => h.select(who, `insert into public.cal_assignments (event_id, member_id, assignee_name) values ($1, $2, 'Me')`, [e.id, marked.memberId]),
      /permission denied/
    );
    await assert.rejects(() => h.select(who, `update public.cal_assignments set note = 'Changed'`), /permission denied/);
    await assert.rejects(() => h.select(who, 'delete from public.cal_assignments'), /permission denied/);
  }
  assert.deepEqual(await titles(h, bro), ['Chapter photo day', 'Wine and Chill']);
  assert.deepEqual(await assigned(h), has(['Tyler Ware', e.id]));
});

test('a chair changes and removes only the events he added, and the media team any', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  const eugene = await h.staff('Eugene Aiken');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const david = await h.chair('David Brown', 'Education');
  const mine = await save(h, farid);
  const his = await save(h, david, { title: 'College tour', committee: 'Education', contact_name: 'David Brown' });
  const teams = await save(h, eugene, { title: 'Chapter photo day', committee: 'Media', contact_name: 'Eugene Aiken' });

  await h.setNow('2026-10-14T16:00:00Z');
  const edited = await save(h, farid, { title: 'Wine and Chill, with a toy drive', date: '2026-12-19', start_time: '20:00', end_time: '', location: '' }, mine.id);
  assert.deepEqual(
    [edited.id, edited.title, day(edited), edited.start_time, edited.end_time, edited.location],
    [mine.id, 'Wine and Chill, with a toy drive', '2026-12-19', '20:00:00', null, null]);
  assert.deepEqual([edited.member_id, edited.created_by, edited.contact_name], [farid.memberId, farid.id, 'Farid Adenuga']);
  assert.deepEqual([edited.created_at, edited.updated_at, edited.updated_by], [new Date(NOW), new Date('2026-10-14T16:00:00Z'), farid.id]);
  assert.equal(await count(h, 'cal_events'), 3, 'a change is not a second event');

  await assert.rejects(() => save(h, farid, {}, his.id), { message: 'You can change only the events you added.' });
  await assert.rejects(() => save(h, farid, {}, teams.id), { message: 'You can change only the events you added.' });
  await assert.rejects(() => remove(h, farid, his.id), { message: 'You can remove only the events you added.' });
  await assert.rejects(() => remove(h, farid, teams.id), { message: 'You can remove only the events you added.' });
  for (const who of [farid, eugene]) {
    await assert.rejects(() => save(h, who, {}, randomUUID()), { message: 'That event no longer exists.' });
    await assert.rejects(() => remove(h, who, randomUUID()), { message: 'That event no longer exists.' });
  }
  // The same checks apply to a change.
  await assert.rejects(() => save(h, farid, { title: '' }, mine.id), { message: "Add the event's name." });

  // The media team changes any event. It stays the chair's, under his name.
  const fixed = await save(h, eugene, { title: 'College tour: Howard and Morgan State', committee: 'Education', contact_name: 'David Brown' }, his.id);
  assert.deepEqual(
    [fixed.title, fixed.member_id, fixed.created_by, fixed.contact_name, fixed.updated_by],
    ['College tour: Howard and Morgan State', david.memberId, david.id, 'David Brown', eugene.id]);
  // A change that leaves the name blank keeps the name on the event, and one that gives a name saves it.
  assert.equal((await save(h, eugene, { title: 'College tour', committee: 'Education', contact_name: '' }, his.id)).contact_name, 'David Brown');
  assert.equal((await save(h, david, { title: 'College tour', committee: 'Education', contact_name: 'David A. Brown' }, his.id)).contact_name, 'David A. Brown');

  // Once the day has passed, a chair can still fix the details, but not move it to another past
  // date. The media team can.
  await h.setNow('2026-12-21T16:00:00Z');
  assert.equal((await save(h, farid, { title: 'Wine and Chill 2026', date: '2026-12-19' }, mine.id)).title, 'Wine and Chill 2026');
  await assert.rejects(() => save(h, farid, { date: '2026-12-18' }, mine.id), { message: 'That date has passed. Choose today or a later date.' });
  assert.equal(day(await save(h, farid, { date: '2027-01-15' }, mine.id)), '2027-01-15');
  assert.equal(day(await save(h, eugene, { date: '2026-12-18' }, mine.id)), '2026-12-18');

  // A chair the media team makes a viewer again can no longer change or remove what he added.
  await h.rpc1(eugene, 'cal_set_chair', { p_member_id: farid.memberId, p_chair: false });
  await assert.rejects(() => save(h, farid, {}, mine.id), { message: NOT_A_CHAIR });
  await assert.rejects(() => remove(h, farid, mine.id), { message: NOT_A_CHAIR });
  await h.rpc1(eugene, 'cal_set_chair', { p_member_id: farid.memberId, p_chair: true });

  await remove(h, farid, mine.id);
  await remove(h, eugene, his.id);
  assert.deepEqual(await titles(h, david), ['Chapter photo day']);
});

test('a Brother keeps his events on a new device, and they stay with his name on them when he is removed', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  const eugene = await h.staff('Eugene Aiken');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const bro = await h.member('David Brown');
  const e = await save(h, farid);

  // His phone is a new session with a new user id. The event follows the Brother, not the device.
  const phone = await h.createUser({ anon: true });
  assert.equal((await h.rpc1(phone, 'cal_rejoin', { p_name: 'Farid Adenuga', p_pin: '1906' })).ok, true);
  const edited = await save(h, phone, { title: 'Wine and Chill, from his phone' }, e.id);
  assert.deepEqual([edited.member_id, edited.created_by, edited.updated_by], [farid.memberId, farid.id, phone.id]);
  await assert.rejects(() => save(h, farid, {}, e.id), { message: 'Sign in as a committee chair to add an event.' }, 'the old device is signed out');

  // Removing him a week later is not a change to the event: when it last changed, and by whom,
  // stay as they were.
  const stamps = () => h.sql('select updated_at, updated_by, created_by from public.cal_events where id = $1', [e.id]).then((r) => r[0]);
  await h.setNow('2026-10-20T16:00:00Z');
  await h.rpc(eugene, 'cal_remove_member', { p_member_id: farid.memberId });
  const kept = await h.sql('select title, member_id, contact_name, committee from public.cal_events');
  assert.deepEqual(kept, [{ title: 'Wine and Chill, from his phone', member_id: null, contact_name: 'Farid Adenuga', committee: 'Social & Fundraising' }],
    'the event stays with his name on it');
  assert.deepEqual(await stamps(), { updated_at: new Date(NOW), updated_by: phone.id, created_by: farid.id }, 'and it does not say it changed today, by the login that removed him');
  // Nor is it one when the sign-in that last changed it is deleted. That pointer clears, as it must.
  await h.sql('delete from auth.users where id = $1', [phone.id]);
  assert.deepEqual(await stamps(), { updated_at: new Date(NOW), updated_by: null, created_by: farid.id });
  // The same for the sign-in that added it.
  await h.sql('delete from auth.users where id = $1', [farid.id]);
  assert.deepEqual(await stamps(), { updated_at: new Date(NOW), updated_by: null, created_by: null }, 'when it last changed stays, a week on');
  assert.deepEqual(await titles(h, bro), ['Wine and Chill, from his phone'], 'Brothers still see it');

  // Someone who signs in under the same name later does not get it. The media team looks after it.
  const again = await h.chair('Farid Adenuga', 'Social & Fundraising');
  await assert.rejects(() => save(h, again, {}, e.id), { message: 'You can change only the events you added.' });
  await assert.rejects(() => remove(h, again, e.id), { message: 'You can remove only the events you added.' });
  // A real change still says when, and who.
  const changed = await save(h, eugene, { title: 'Wine and Chill' }, e.id);
  assert.equal(changed.contact_name, 'Farid Adenuga');
  assert.deepEqual([changed.updated_at, changed.updated_by, changed.created_at], [new Date('2026-10-20T16:00:00Z'), eugene.id, new Date(NOW)]);
  await remove(h, eugene, e.id);
  assert.equal(await count(h, 'cal_events'), 0);
});

test('coverage: whoever adds an event says whether the media committee should shoot it, and what it needs', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const bro = await h.member('David Brown');

  // Off unless he asks. What a form left behind in the other fields is not kept.
  const { coverage, coverage_kinds, coverage_note, ...plain } = JSON.parse(event());
  const none = await h.rpc1(farid, 'cal_save_event', { p_id: null, p_event: JSON.stringify(plain) });
  assert.deepEqual([none.coverage, none.coverage_kinds, none.coverage_note], [false, [], null]);
  const off = await save(h, farid, { title: 'Chapter meeting', coverage: false, coverage_kinds: ['photo'], coverage_note: 'Left over from before.' });
  assert.deepEqual([off.coverage, off.coverage_kinds, off.coverage_note], [false, [], null], 'an event that needs no coverage keeps no kinds and no note');

  const both = await save(h, farid, { title: 'Step show', coverage: true, coverage_kinds: ['video', 'photo', 'video'], coverage_note: '  The show starts at 8.  ' });
  assert.deepEqual([both.coverage, both.coverage_kinds, both.coverage_note], [true, ['photo', 'video'], 'The show starts at 8.']);
  const photos = await save(h, farid, { title: 'Toy drive', coverage: true, coverage_kinds: ['photo'] });
  assert.deepEqual([photos.coverage, photos.coverage_kinds, photos.coverage_note], [true, ['photo'], null], 'the note is optional');

  const refusals = [
    [{ coverage: true, coverage_kinds: [] }, 'Choose what you need: photos, video, or both.'],
    [{ coverage: true, coverage_kinds: null }, 'Choose what you need: photos, video, or both.'],
    [{ coverage: true, coverage_kinds: 'photo' }, 'Choose what you need: photos, video, or both.'],
    [{ coverage: true, coverage_kinds: ['drone'] }, 'Choose photos or video from the list.'],
    [{ coverage: true, coverage_kinds: ['photo', 'livestream'] }, 'Choose photos or video from the list.'],
    [{ coverage: true, coverage_kinds: ['photo'], coverage_note: 'x'.repeat(801) }, 'Keep the note for the media committee under 800 characters.'],
    [{ coverage: 'maybe' }, 'Fill in the event form.']
  ];
  for (const [over, message] of refusals) {
    await assert.rejects(() => save(h, farid, over), { message }, JSON.stringify(over).slice(0, 60));
    await assert.rejects(() => save(h, farid, over, off.id), { message }, 'and the same on a change');
  }

  // A change can ask for it, change what is needed, and take it back.
  let e = await save(h, farid, { title: 'Chapter meeting', coverage: true, coverage_kinds: ['photo'], coverage_note: 'New officers are sworn in.' }, off.id);
  assert.deepEqual([e.coverage, e.coverage_kinds, e.coverage_note], [true, ['photo'], 'New officers are sworn in.']);
  e = await save(h, farid, { title: 'Chapter meeting', coverage: true, coverage_kinds: ['video'], coverage_note: '' }, off.id);
  assert.deepEqual([e.coverage, e.coverage_kinds, e.coverage_note], [true, ['video'], null]);
  e = await save(h, farid, { title: 'Chapter meeting', coverage: false, coverage_kinds: ['video'], coverage_note: 'No longer needed.' }, off.id);
  assert.deepEqual([e.coverage, e.coverage_kinds, e.coverage_note], [false, [], null]);
  assert.deepEqual(
    await h.select(bro, 'select title, coverage_kinds from public.cal_events where coverage order by title'),
    [{ title: 'Step show', coverage_kinds: ['photo', 'video'] }, { title: 'Toy drive', coverage_kinds: ['photo'] }],
    'every Brother can see which events need the media committee');

  // The table holds the same rules, whatever writes to it.
  const row = `insert into public.cal_events (date, title, committee, contact_name`;
  await assert.rejects(() => h.sql(`${row}, coverage) values ('2026-12-01', 'Bad event', 'Other', 'No One', true)`), /cal_events_coverage_check/);
  await assert.rejects(() => h.sql(`${row}, coverage_kinds) values ('2026-12-01', 'Bad event', 'Other', 'No One', '{photo}')`), /cal_events_coverage_check/);
  await assert.rejects(() => h.sql(`${row}, coverage_note) values ('2026-12-01', 'Bad event', 'Other', 'No One', 'A note')`), /cal_events_coverage_check/);
  await assert.rejects(() => h.sql(`${row}, coverage, coverage_kinds) values ('2026-12-01', 'Bad event', 'Other', 'No One', true, '{drone}')`), /check constraint/);
  await assert.rejects(() => h.sql(`${row}, end_time) values ('2026-12-01', 'Bad event', 'Other', 'No One', '22:00')`), /cal_events_times_check/);
  await assert.rejects(() => h.sql(`${row}, link) values ('2026-12-01', 'Bad event', 'Other', 'No One', 'javascript:alert(1)')`), /check constraint/);
});

test('the media committee: the media team marks Brothers, the list says who is on it, and choosing Media at sign-in is not enough', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  const eugene = await h.staff('Eugene Aiken');
  const jessy = await h.staff('Jessy Dwyer');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const chris = await h.member('Chris Gooding', '1906', 'Education');
  const tyler = await h.member('Tyler Ware', '1906', 'Media');
  const team = [
    { kind: 'staff', id: eugene.id, name: 'Eugene Aiken', has_email: true },
    { kind: 'staff', id: jessy.id, name: 'Jessy Dwyer', has_email: true }
  ];

  // Tyler chose Media as his committee when he signed in. That alone puts him on nothing.
  assert.equal((await h.rpc1(tyler, 'cal_whoami')).media, false);
  assert.deepEqual(await h.rpc(eugene, 'cal_assignable'), team, 'only the media team, until someone is marked');
  await assert.rejects(() => assign(h, eugene, 'post', POST, tyler), { message: 'Tyler Ware is not on the media committee. Add him in Manage access first.' });

  for (const who of [tyler, chris, farid]) {
    await assert.rejects(() => h.rpc(who, 'cal_set_media', { p_member_id: who.memberId, p_media: true }), { message: 'Only the media team can do that.' });
    await assert.rejects(() => h.rpc(who, 'cal_assignable'), { message: 'Only the media team can do that.' });
  }
  await assert.rejects(() => h.rpc(eugene, 'cal_set_media', { p_member_id: randomUUID(), p_media: true }), { message: 'That Brother is no longer on the list.' });

  const made = await h.rpc1(eugene, 'cal_set_media', { p_member_id: chris.memberId, p_media: true });
  const marked = { role: 'member', name: 'Chris Gooding', member_id: chris.memberId, committee: 'Education', media: true };
  assert.deepEqual(made, marked);
  assert.deepEqual(await h.rpc1(chris, 'cal_whoami'), marked, 'he is still a Brother who views, now on the media committee');
  const chairToo = await h.rpc1(eugene, 'cal_set_media', { p_member_id: farid.memberId, p_media: true });
  assert.deepEqual([chairToo.role, chairToo.media], ['chair', true], 'a chair can be on it as well');
  // Marking a chair, or making a marked Brother a chair, leaves the other mark alone.
  assert.equal((await h.rpc1(eugene, 'cal_set_chair', { p_member_id: farid.memberId, p_chair: true })).media, true);

  // The mark gives him none of the media team's powers.
  await assert.rejects(() => h.rpc(chris, 'cal_member_list'), { message: 'Only the media team can do that.' });
  await assert.rejects(() => assign(h, chris, 'post', POST, chris), { message: 'Only the media team can do that.' });
  await assert.rejects(() => save(h, chris, { contact_name: 'Chris Gooding' }), { message: NOT_A_CHAIR });
  await assert.rejects(() => h.select(chris, `insert into public.cal_posts (date, title) values ('2026-12-01', 'Sneaky post')`), /row-level security/);
  assert.equal((await h.select(chris, `update public.cal_posts set title = 'Changed' where id = $1 returning id`, [POST])).length, 0);
  assert.equal((await h.select(chris, 'select * from public.cal_requests')).length, 0);
  assert.deepEqual((await h.select(chris, 'select display_name from public.cal_members')).map((m) => m.display_name), ['Chris Gooding']);
  assert.equal((await h.select(chris, 'select * from public.cal_staff')).length, 0);
  // And what the media team and visitors are told about themselves has not changed.
  assert.deepEqual(await h.rpc1(eugene, 'cal_whoami'), { role: 'staff', name: 'Eugene Aiken' });
  assert.deepEqual(await h.rpc1(null, 'cal_whoami'), { role: 'visitor' });
  assert.deepEqual(await h.rpc1(null, 'cal_settings'), { lead_days: 21, ready: true });

  // The list in Manage access says who is on it, and whether an assignment can be emailed to him:
  // only when a directory record with an address is linked to his sign-in.
  await inDirectory(h, eugene, chris, 'chris@example.org');
  await inDirectory(h, eugene, tyler);
  const list = await h.rpc(eugene, 'cal_member_list');
  assert.deepEqual(list.map((m) => [m.display_name, m.chair, m.media, m.has_email]), [
    ['Farid Adenuga', true, true, false],
    ['Chris Gooding', false, true, true],
    ['Tyler Ware', false, false, false]
  ], 'chairs still come first, then by name');
  assert.deepEqual(Object.keys(list[0]), [
    'id', 'display_name', 'committee', 'chair', 'created_at', 'last_seen_at', 'requests', 'locked', 'signed_in', 'media', 'has_email'
  ]);
  // Who a post or an event can go to: the media team, then the marked Brothers, each by name.
  assert.deepEqual(await h.rpc(jessy, 'cal_assignable'), [
    ...team,
    { kind: 'member', id: chris.memberId, name: 'Chris Gooding', has_email: true },
    { kind: 'member', id: farid.memberId, name: 'Farid Adenuga', has_email: false }
  ]);

  // Taking a Brother off stops new assignments. What he already has stays his.
  const { assignment } = await assign(h, eugene, 'post', POST, chris);
  const unmarked = await h.rpc1(eugene, 'cal_set_media', { p_member_id: chris.memberId, p_media: false });
  assert.deepEqual(unmarked, { ...marked, media: false });
  assert.deepEqual(await h.sql('select id, assignee_name from public.cal_assignments'), [{ id: assignment.id, assignee_name: 'Chris Gooding' }]);
  await assert.rejects(() => assign(h, eugene, 'post', '2026-12-04-founders-day-120-years', chris),
    { message: 'Chris Gooding is not on the media committee. Add him in Manage access first.' });
  assert.deepEqual((await h.rpc(eugene, 'cal_assignable')).map((p) => p.name), ['Eugene Aiken', 'Jessy Dwyer', 'Farid Adenuga']);
});

test('assignments: the media team gives posts and events to the media committee, to more than one person if needed, and takes them back', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  const eugene = await h.staff('Eugene Aiken');
  const jessy = await h.staff('Jessy Dwyer');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const david = await h.member('David Brown');
  const tyler = await h.mediaBrother('Tyler Ware');
  const chris = await h.mediaBrother('Chris Gooding');
  const e = await save(h, farid, { coverage: true, coverage_kinds: ['photo', 'video'] });
  const postWas = await h.sql('select * from public.cal_posts where id = $1', [POST]);

  const first = await assign(h, eugene, 'event', e.id, jessy, '  Bring the long lens.  ');
  assert.deepEqual(first, {
    assignment: {
      id: first.assignment.id, post_id: null, event_id: e.id, member_id: null, staff_id: jessy.id, assignee_name: 'Jessy Dwyer',
      note: 'Bring the long lens.', assigned_by: eugene.id, assigned_by_name: 'Eugene Aiken', created_at: first.assignment.created_at
    },
    emailed: false
  }, 'the answer is the assignment, and whether an email went out');
  assert.equal(new Date(first.assignment.created_at).getTime(), new Date(NOW).getTime());
  // A Brother on the media committee, on the same event: photo and video can be two people.
  const second = await assign(h, eugene, 'event', e.id, tyler);
  assert.deepEqual(
    [second.assignment.member_id, second.assignment.staff_id, second.assignment.assignee_name, second.assignment.note],
    [tyler.memberId, null, 'Tyler Ware', null]);
  // A post, by another media team member, and one he takes himself.
  const third = await assign(h, jessy, 'post', POST, tyler, 'Caption by Friday.');
  assert.deepEqual(
    [third.assignment.post_id, third.assignment.event_id, third.assignment.member_id, third.assignment.assigned_by_name],
    [POST, null, tyler.memberId, 'Jessy Dwyer']);
  const own = await assign(h, jessy, 'post', POST, jessy);
  assert.deepEqual([own.assignment.staff_id, own.assignment.assignee_name, own.emailed], [jessy.id, 'Jessy Dwyer', false]);
  assert.deepEqual(await h.sql('select * from public.cal_posts where id = $1', [POST]), postWas, 'assigning a post changes nothing about the post');

  // Only the media team assigns.
  for (const who of [farid, david, tyler]) {
    await assert.rejects(() => assign(h, who, 'post', POST, chris), { message: 'Only the media team can do that.' });
    await assert.rejects(() => unassign(h, who, first.assignment.id), { message: 'Only the media team can do that.' });
  }
  const call = (over) => h.rpc(eugene, 'cal_assign', { p_kind: 'post', p_id: POST, p_person_kind: 'member', p_person_id: chris.memberId, ...over });
  await assert.rejects(() => call({ p_kind: 'request' }), { message: 'Choose a post or an event.' });
  await assert.rejects(() => call({ p_kind: null }), { message: 'Choose a post or an event.' });
  await assert.rejects(() => call({ p_id: 'no-such-post' }), { message: 'That post no longer exists.' });
  await assert.rejects(() => call({ p_kind: 'event', p_id: randomUUID() }), { message: 'That event no longer exists.' });
  await assert.rejects(() => call({ p_kind: 'event', p_id: POST }), { message: 'That event no longer exists.' });
  await assert.rejects(() => call({ p_kind: 'post', p_id: e.id }), { message: 'That post no longer exists.' });
  await assert.rejects(() => call({ p_person_kind: 'chair' }), { message: 'Choose someone from the media committee.' });
  await assert.rejects(() => call({ p_person_id: randomUUID() }), { message: 'That person is no longer on the list.' });
  await assert.rejects(() => call({ p_person_id: null }), { message: 'That person is no longer on the list.' });
  await assert.rejects(() => call({ p_person_kind: 'staff', p_person_id: chris.memberId }), { message: 'That person is no longer on the list.' });
  await assert.rejects(() => call({ p_person_kind: 'member', p_person_id: jessy.id }), { message: 'That person is no longer on the list.' });
  await assert.rejects(() => call({ p_person_id: david.memberId }), { message: 'David Brown is not on the media committee. Add him in Manage access first.' });
  await assert.rejects(() => call({ p_person_id: farid.memberId }), { message: 'Farid Adenuga is not on the media committee. Add him in Manage access first.' });
  await assert.rejects(() => call({ p_note: 'x'.repeat(301) }), { message: 'Keep the note under 300 characters.' });
  // No one is on the same post or event twice.
  await assert.rejects(() => assign(h, eugene, 'event', e.id, jessy), { message: 'Jessy Dwyer already has this one.' });
  await assert.rejects(() => assign(h, eugene, 'event', e.id, tyler, 'Again.'), { message: 'Tyler Ware already has this one.' });
  await assert.rejects(() => assign(h, eugene, 'post', POST, tyler), { message: 'Tyler Ware already has this one.' });
  await assert.rejects(() => assign(h, eugene, 'post', POST, jessy), { message: 'Jessy Dwyer already has this one.' });
  assert.deepEqual(await assigned(h), has(['Jessy Dwyer', POST], ['Jessy Dwyer', e.id], ['Tyler Ware', POST], ['Tyler Ware', e.id]),
    'a refused assignment is not saved');

  // Everyone who is signed in sees who has what, with the names. Each person finds his own by his
  // id: a Brother's member id, a media team login's user id.
  for (const who of [david, farid, tyler, jessy]) {
    assert.equal((await h.select(who, 'select assignee_name, note from public.cal_assignments')).length, 4);
  }
  const tylerIs = await h.rpc1(tyler, 'cal_whoami');
  assert.deepEqual(
    await h.select(tyler, 'select post_id, event_id, note from public.cal_assignments where member_id = $1 order by post_id nulls last', [tylerIs.member_id]),
    [{ post_id: POST, event_id: null, note: 'Caption by Friday.' }, { post_id: null, event_id: e.id, note: null }]);
  assert.equal((await h.select(jessy, 'select id from public.cal_assignments where staff_id = $1', [jessy.id])).length, 2);
  // A new device changes a Brother's user id, not his assignments.
  const phone = await h.createUser({ anon: true });
  await h.rpc1(phone, 'cal_rejoin', { p_name: 'Tyler Ware', p_pin: '1906' });
  assert.equal((await h.select(phone, 'select id from public.cal_assignments where member_id = $1', [tyler.memberId])).length, 2);

  // Taking one back.
  await unassign(h, jessy, second.assignment.id);
  await assert.rejects(() => unassign(h, jessy, second.assignment.id), { message: 'That assignment is no longer there.' });
  await assert.rejects(() => unassign(h, eugene, randomUUID()), { message: 'That assignment is no longer there.' });
  assert.deepEqual(await assigned(h), has(['Jessy Dwyer', POST], ['Jessy Dwyer', e.id], ['Tyler Ware', POST]));
  assert.ok((await assign(h, eugene, 'event', e.id, tyler)).assignment.id, 'and it can be given to him again');

  // The table holds the same rules: one item, one person, once.
  const row = 'insert into public.cal_assignments';
  await assert.rejects(() => h.sql(`${row} (post_id, event_id, staff_id, assignee_name) values ($1, $2, $3, 'Eugene Aiken')`, [POST, e.id, eugene.id]), /cal_assignments_item_check/);
  await assert.rejects(() => h.sql(`${row} (staff_id, assignee_name) values ($1, 'Eugene Aiken')`, [eugene.id]), /cal_assignments_item_check/);
  await assert.rejects(() => h.sql(`${row} (post_id, assignee_name) values ($1, 'No One')`, [POST]), /cal_assignments_person_check/);
  await assert.rejects(() => h.sql(`${row} (post_id, staff_id, member_id, assignee_name) values ($1, $2, $3, 'Two People')`, [POST, eugene.id, chris.memberId]), /cal_assignments_person_check/);
  for (const [item, person] of [['post_id', 'staff_id'], ['post_id', 'member_id'], ['event_id', 'staff_id'], ['event_id', 'member_id']]) {
    await assert.rejects(
      () => h.sql(`${row} (${item}, ${person}, assignee_name) select ${item}, ${person}, assignee_name from public.cal_assignments where ${item} is not null and ${person} is not null limit 1`),
      /duplicate key/, `${item} and ${person}`);
  }
});

test('an assignment goes when the person or the item goes, and everything else stays', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  const eugene = await h.staff('Eugene Aiken');
  const jessy = await h.staff('Jessy Dwyer');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const tyler = await h.mediaBrother('Tyler Ware');
  const chris = await h.mediaBrother('Chris Gooding');
  const FOUNDERS = '2026-12-04-founders-day-120-years';
  const show = await save(h, farid, { title: 'Step show' });
  const drive = await save(h, farid, { title: 'Toy drive' });
  for (const [kind, id, person] of [
    ['event', show.id, tyler], ['event', show.id, jessy], ['event', show.id, eugene], ['event', drive.id, chris],
    ['post', POST, tyler], ['post', POST, jessy], ['post', FOUNDERS, chris], ['post', FOUNDERS, eugene]
  ]) {
    await assign(h, jessy, kind, id, person);
  }
  assert.equal(await count(h, 'cal_assignments'), 8);

  // The media team removes a Brother's sign-in.
  await h.rpc(eugene, 'cal_remove_member', { p_member_id: tyler.memberId });
  assert.deepEqual(await assigned(h), has(
    ['Chris Gooding', FOUNDERS], ['Chris Gooding', drive.id], ['Eugene Aiken', FOUNDERS], ['Eugene Aiken', show.id],
    ['Jessy Dwyer', POST], ['Jessy Dwyer', show.id]
  ), 'his assignments go, and the others on the same post and event stay');

  // Someone leaves the media team: her login goes, and so does what she had. What she gave to
  // others stays, with her name on it.
  await h.sql('delete from auth.users where id = $1', [jessy.id]);
  assert.deepEqual(await h.sql('select assignee_name as name, assigned_by, assigned_by_name from public.cal_assignments order by 1, post_id'), [
    { name: 'Chris Gooding', assigned_by: null, assigned_by_name: 'Jessy Dwyer' },
    { name: 'Chris Gooding', assigned_by: null, assigned_by_name: 'Jessy Dwyer' },
    { name: 'Eugene Aiken', assigned_by: null, assigned_by_name: 'Jessy Dwyer' },
    { name: 'Eugene Aiken', assigned_by: null, assigned_by_name: 'Jessy Dwyer' }
  ]);
  // The other way the guide gives: taking only the media team login away.
  const remington = await h.staff('Remington Allen');
  await assign(h, eugene, 'post', POST, remington);
  await h.sql('delete from public.cal_staff where user_id = $1', [remington.id]);
  assert.deepEqual(await assigned(h), has(['Chris Gooding', FOUNDERS], ['Chris Gooding', drive.id], ['Eugene Aiken', FOUNDERS], ['Eugene Aiken', show.id]));

  // The media team deletes a post, and a chair removes his event.
  await h.select(eugene, 'delete from public.cal_posts where id = $1', [FOUNDERS]);
  await remove(h, farid, drive.id);
  assert.deepEqual(await assigned(h), has(['Eugene Aiken', show.id]));
  assert.equal(await count(h, 'cal_posts'), 127, 'only that post went');
  assert.deepEqual(await titles(h, chris), ['Step show'], 'only that event went');
  assert.deepEqual((await h.rpc(eugene, 'cal_member_list')).map((m) => m.display_name), ['Farid Adenuga', 'Chris Gooding']);
});

test('an event that needs coverage emails every media team login, and one that does not sends nothing', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  await h.sql('select cal_private.set_email_settings($1)', [KEY]);
  const eugene = await h.staff('Eugene Aiken');
  await h.staff('Jessy Dwyer');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  // A Brother on the media committee with an address on file. These emails are not for him.
  await inDirectory(h, eugene, await h.mediaBrother('Chris Gooding'), 'chris@example.org');

  const meeting = await save(h, farid, { title: 'Chapter meeting', date: '2026-11-04' });
  assert.equal((await emails(h)).length, 0, 'an event that needs no coverage sends nothing');

  const e = await save(h, farid, { coverage: true, coverage_kinds: ['photo', 'video'], coverage_note: 'The step show starts at 8.' });
  let sent = await emails(h);
  assert.equal(sent.length, 1);
  const [mail] = sent;
  assert.equal(mail.url, 'https://api.resend.com/emails');
  assert.equal(mail.headers.Authorization, `Bearer ${KEY}`);
  assert.equal(mail.timeout_milliseconds, 10000);
  assert.equal(mail.body.from, 'GIL Content Calendar <calendar@mail.gil1906.org>');
  assert.deepEqual(mail.body.to, ['eugene@example.org', 'jessy@example.org'], 'the media team, and no one else');
  assert.equal(mail.body.subject, 'Coverage needed: Wine and Chill');
  assert.equal(mail.body.text, [
    'Farid Adenuga (Social & Fundraising) added an event that needs the media committee.',
    '',
    'Event: Wine and Chill',
    'When: Friday, December 18, 2026, 7:00 PM to 10:00 PM',
    'Where: Example Hall, Brooklyn',
    'Needs: Photos and video',
    'Notes: The step show starts at 8.',
    'Details: The December social and toy drive.',
    'Link: https://example.org/wine-and-chill',
    '',
    `Assign someone in the calendar: ${AGENDA}`,
    '',
    TEAM_FOOTER
  ].join('\n'));

  // A change sends nothing while coverage stays on, whatever else changes.
  const on = { coverage: true, coverage_kinds: ['video'], coverage_note: 'Now video only.' };
  await save(h, farid, { ...on, title: 'Wine and Chill, with a toy drive', date: '2026-12-19', location: 'Example Lounge' }, e.id);
  await save(h, farid, { ...on, coverage_note: '' }, e.id);
  assert.equal((await emails(h)).length, 1);
  // Nor does taking the ask back, or asking again the same day: the media team has heard about
  // this event. More than a day later, asking again does.
  await save(h, farid, { coverage: false }, e.id);
  await save(h, farid, { coverage: true, coverage_kinds: ['video'] }, e.id);
  assert.equal((await emails(h)).length, 1);
  await save(h, farid, { coverage: false }, e.id);
  await h.setNow('2026-10-15T16:00:00Z');
  await save(h, farid, { coverage: true, coverage_kinds: ['video'] }, e.id);
  await h.setNow(NOW);
  sent = await emails(h);
  assert.equal(sent.length, 2);
  assert.match(sent[1].body.text, /^Needs: Video$/m);

  // A change that asks for coverage on an event already on the calendar. Lines with nothing to say
  // are left out, and a time is given only when the event has one.
  await save(h, farid, {
    title: 'Chapter meeting', date: '2026-11-04', start_time: '', end_time: '', location: '', details: '', link: '',
    coverage: true, coverage_kinds: ['photo']
  }, meeting.id);
  sent = await emails(h);
  assert.equal(sent.length, 3);
  assert.equal(sent[2].body.subject, 'Coverage needed: Chapter meeting');
  assert.equal(sent[2].body.text, [
    'Farid Adenuga (Social & Fundraising) added an event that needs the media committee.',
    '',
    'Event: Chapter meeting',
    'When: Wednesday, November 4, 2026',
    'Needs: Photos',
    '',
    `Assign someone in the calendar: ${AGENDA}`,
    '',
    TEAM_FOOTER
  ].join('\n'));
  await save(h, farid, { title: 'Wreath laying', date: '2026-12-04', start_time: '9:30', end_time: '', coverage: true, coverage_kinds: ['photo'] });
  assert.match((await emails(h)).at(-1).body.text, /^When: Friday, December 4, 2026, 9:30 AM$/m);
  await save(h, farid, { title: 'Noon lunch', date: '2026-12-05', start_time: '12:00', end_time: '00:15', coverage: true, coverage_kinds: ['photo'] });
  assert.match((await emails(h)).at(-1).body.text, /^When: Saturday, December 5, 2026, 12:00 PM to 12:15 AM$/m);

  // A media team member isn't emailed about his own event, or about the coverage he asks for on
  // someone else's.
  await save(h, eugene, { title: 'Chapter photo day', committee: 'Media', contact_name: 'Eugene Aiken', coverage: true, coverage_kinds: ['photo'] });
  sent = await emails(h);
  assert.deepEqual(sent.at(-1).body.to, ['jessy@example.org']);
  assert.match(sent.at(-1).body.text, /^Eugene Aiken \(Media\) added an event that needs the media committee\.$/m);
  const quiet = await save(h, farid, { title: 'Toy drive' });
  await save(h, eugene, { title: 'Toy drive', coverage: true, coverage_kinds: ['photo'] }, quiet.id);
  sent = await emails(h);
  assert.deepEqual(sent.at(-1).body.to, ['jessy@example.org']);
  assert.match(sent.at(-1).body.text, /^Farid Adenuga \(Social & Fundraising\) added an event that needs the media committee\.$/m);

  // Removing an event no one is assigned to sends nothing.
  await remove(h, farid, e.id);
  assert.deepEqual((await emails(h)).map((m) => m.body.subject), [
    'Coverage needed: Wine and Chill', 'Coverage needed: Wine and Chill', 'Coverage needed: Chapter meeting', 'Coverage needed: Wreath laying',
    'Coverage needed: Noon lunch', 'Coverage needed: Chapter photo day', 'Coverage needed: Toy drive'
  ]);
});

test('an assignment emails the person it is for, when the calendar knows his address', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  const eugene = await h.staff('Eugene Aiken');
  const jessy = await h.staff('Jessy Dwyer');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const chris = await h.mediaBrother('Chris Gooding');
  const tyler = await h.mediaBrother('Tyler Ware');
  const jean = await h.mediaBrother('Jean Louis');
  // Chris has a directory record with an address. Tyler's has none, and Jean has no record.
  await inDirectory(h, eugene, chris, 'chris@example.org');
  await inDirectory(h, eugene, tyler);
  const e = await save(h, farid, { coverage: true, coverage_kinds: ['photo'], coverage_note: 'Group photo at 8.' });

  // Until the key and sender are set, he is assigned and nothing is sent.
  let res = await assign(h, eugene, 'event', e.id, jessy);
  assert.equal(res.emailed, false);
  assert.equal((await emails(h)).length, 0);
  await unassign(h, eugene, res.assignment.id);
  await h.sql('select cal_private.set_email_settings($1)', [KEY]);

  // An event, to a media team login.
  res = await assign(h, eugene, 'event', e.id, jessy, 'Bring the long lens.');
  assert.equal(res.emailed, true);
  let sent = await emails(h);
  assert.equal(sent.length, 1);
  let mail = sent[0];
  assert.equal(mail.url, 'https://api.resend.com/emails');
  assert.equal(mail.headers.Authorization, `Bearer ${KEY}`);
  assert.equal(mail.timeout_milliseconds, 10000);
  assert.equal(mail.body.from, 'GIL Content Calendar <calendar@mail.gil1906.org>');
  assert.deepEqual(mail.body.to, ['jessy@example.org'], 'the person it is for, and no one else');
  assert.equal(mail.body.subject, 'Assigned to you: Wine and Chill');
  assert.equal(mail.body.text, [
    'Eugene Aiken asked you to cover an event for the media committee.',
    '',
    'Event: Wine and Chill',
    'When: Friday, December 18, 2026, 7:00 PM to 10:00 PM',
    'Where: Example Hall, Brooklyn',
    'Needs: Photos',
    'Notes from the committee: Group photo at 8.',
    'Note for you: Bring the long lens.',
    '',
    `See it in the calendar: ${AGENDA}`,
    '',
    COMMITTEE_FOOTER
  ].join('\n'));

  // A post, to a Brother whose directory record has an address.
  res = await assign(h, jessy, 'post', POST, chris, 'Caption by Friday.');
  assert.equal(res.emailed, true);
  sent = await emails(h);
  assert.equal(sent.length, 2);
  mail = sent[1];
  assert.equal(mail.body.from, 'GIL Content Calendar <calendar@mail.gil1906.org>');
  assert.deepEqual(mail.body.to, ['chris@example.org']);
  assert.equal(mail.body.subject, 'Assigned to you: Christmas');
  assert.equal(mail.body.text, [
    'Jessy Dwyer assigned you a post on the content calendar.',
    '',
    'Post: Christmas',
    'Post date: Friday, December 25, 2026',
    'Format: Single graphic',
    'Platforms: Instagram, Threads',
    'Note for you: Caption by Friday.',
    '',
    `See it in the calendar: ${AGENDA}`,
    '',
    COMMITTEE_FOOTER
  ].join('\n'));

  // Lines with nothing to say are left out: an event with only a date that asked for no coverage,
  // and a post with no platforms, both without a note.
  const meeting = await save(h, eugene, {
    title: 'Chapter meeting', date: '2026-11-04', start_time: '', end_time: '', location: '', committee: 'E-Board',
    contact_name: 'Eugene Aiken', details: '', link: ''
  });
  res = await assign(h, eugene, 'event', meeting.id, chris);
  assert.equal(res.emailed, true);
  assert.equal((await emails(h)).at(-1).body.text, [
    'Eugene Aiken asked you to cover an event for the media committee.',
    '',
    'Event: Chapter meeting',
    'When: Wednesday, November 4, 2026',
    '',
    `See it in the calendar: ${AGENDA}`,
    '',
    COMMITTEE_FOOTER
  ].join('\n'));
  await h.select(eugene, `insert into public.cal_posts (id, date, title, format) values ('p-toy-drive-recap', '2026-12-21', 'Toy drive recap', 'reel')`);
  res = await assign(h, eugene, 'post', 'p-toy-drive-recap', jessy);
  assert.equal(res.emailed, true);
  assert.equal((await emails(h)).at(-1).body.text, [
    'Eugene Aiken assigned you a post on the content calendar.',
    '',
    'Post: Toy drive recap',
    'Post date: Monday, December 21, 2026',
    'Format: Reel or video',
    '',
    `See it in the calendar: ${AGENDA}`,
    '',
    COMMITTEE_FOOTER
  ].join('\n'));
  assert.equal((await emails(h)).length, 4);

  // A Brother the calendar has no address for is assigned all the same. He sees it in the calendar,
  // and the answer tells the media team no email went out.
  for (const bro of [tyler, jean]) {
    res = await assign(h, eugene, 'event', e.id, bro, 'Video of the toast.');
    assert.equal(res.emailed, false, bro.name);
    assert.equal(res.assignment.assignee_name, bro.name);
    assert.equal((await h.select(bro, 'select note from public.cal_assignments where member_id = $1', [bro.memberId]))[0].note, 'Video of the toast.');
  }
  // No one is emailed about what he assigns to himself: not at his login, and not at the same
  // address on his own Brother sign-in.
  res = await assign(h, eugene, 'post', POST, eugene);
  assert.equal(res.emailed, false);
  const alsoEugene = await h.mediaBrother('Eugene A.');
  await inDirectory(h, eugene, alsoEugene, 'eugene@example.org');
  res = await assign(h, eugene, 'post', POST, alsoEugene);
  assert.equal(res.emailed, false);
  assert.equal((await emails(h)).length, 4);
  res = await assign(h, jessy, 'event', e.id, alsoEugene);
  assert.equal(res.emailed, true);
  assert.deepEqual((await emails(h)).at(-1).body.to, ['eugene@example.org']);

  // Taking an assignment back sends nothing.
  await unassign(h, eugene, res.assignment.id);
  assert.deepEqual((await emails(h)).map((m) => [m.body.to[0], m.body.subject]), [
    ['jessy@example.org', 'Assigned to you: Wine and Chill'],
    ['chris@example.org', 'Assigned to you: Christmas'],
    ['chris@example.org', 'Assigned to you: Chapter meeting'],
    ['jessy@example.org', 'Assigned to you: Toy drive recap'],
    ['eugene@example.org', 'Assigned to you: Wine and Chill']
  ]);
});

test('the people assigned to an event hear when it moves or comes off the calendar', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  await h.sql('select cal_private.set_email_settings($1)', [KEY]);
  const eugene = await h.staff('Eugene Aiken');
  const jessy = await h.staff('Jessy Dwyer');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const chris = await h.mediaBrother('Chris Gooding');
  const tyler = await h.mediaBrother('Tyler Ware');
  await inDirectory(h, eugene, chris, 'chris@example.org');
  const e = await save(h, farid);
  for (const person of [jessy, chris, tyler]) await assign(h, eugene, 'event', e.id, person);
  // Everything sent from here on, as [to, subject] pairs in address order.
  let seen = (await emails(h)).length;
  const fresh = async () => {
    const all = await emails(h);
    const out = all.slice(seen);
    seen = all.length;
    return out.sort((a, b) => (a.body.to[0] < b.body.to[0] ? -1 : 1));
  };
  assert.equal(seen, 2, 'Jessy and Chris were told they have it; the calendar has no address for Tyler');

  // A change to anything but the date, the times, and the place is not news.
  await save(h, farid, { title: 'Wine and Chill, with a toy drive', details: 'Bring a toy.', link: '', committee: 'Community Service' }, e.id);
  await save(h, eugene, { title: 'Wine and Chill, with a toy drive', coverage: true, coverage_kinds: ['photo'] }, e.id);
  assert.deepEqual((await fresh()).map((m) => m.body.subject), ['Coverage needed: Wine and Chill, with a toy drive'], 'only the media team hears about the new ask');

  // The chair moves it. Each person with an address gets his own email.
  await save(h, farid, { title: 'Wine and Chill, with a toy drive', date: '2026-12-19', start_time: '20:00', end_time: '23:00', location: 'Example Lounge, Brooklyn' }, e.id);
  let sent = await fresh();
  assert.deepEqual(sent.map((m) => m.body.to), [['chris@example.org'], ['jessy@example.org']], 'one each, and none for a Brother with no address');
  for (const mail of sent) {
    assert.equal(mail.url, 'https://api.resend.com/emails');
    assert.equal(mail.headers.Authorization, `Bearer ${KEY}`);
    assert.equal(mail.body.from, 'GIL Content Calendar <calendar@mail.gil1906.org>');
    assert.equal(mail.body.subject, 'Changed: Wine and Chill, with a toy drive');
    assert.equal(mail.body.text, [
      'The date, time, or place changed for an event assigned to you.',
      '',
      'Event: Wine and Chill, with a toy drive',
      'When: Saturday, December 19, 2026, 8:00 PM to 11:00 PM',
      'Where: Example Lounge, Brooklyn',
      '',
      `See it in the calendar: ${AGENDA}`,
      '',
      COMMITTEE_FOOTER
    ].join('\n'));
  }
  // Each of the four alone is enough, and saving it again unchanged is not.
  const moved = { title: 'Wine and Chill, with a toy drive', date: '2026-12-19', start_time: '20:00', end_time: '23:00', location: 'Example Lounge, Brooklyn' };
  await save(h, farid, moved, e.id);
  assert.equal((await fresh()).length, 0);
  for (const change of [{ date: '2026-12-20' }, { start_time: '19:30' }, { end_time: '' }, { location: '' }]) {
    Object.assign(moved, change);
    await save(h, farid, moved, e.id);
    assert.equal((await fresh()).length, 2, JSON.stringify(change));
  }
  assert.equal((await emails(h)).at(-1).body.text, [
    'The date, time, or place changed for an event assigned to you.',
    '',
    'Event: Wine and Chill, with a toy drive',
    'When: Sunday, December 20, 2026, 7:30 PM',
    'Where: Not given',
    '',
    `See it in the calendar: ${AGENDA}`,
    '',
    COMMITTEE_FOOTER
  ].join('\n'));
  // Someone who is assigned and makes the change himself isn't emailed about it.
  await save(h, jessy, { ...moved, location: 'Example Hall, Brooklyn' }, e.id);
  assert.deepEqual((await fresh()).map((m) => m.body.to), [['chris@example.org']]);
  // The same goes for a chair on the media committee who has his own event.
  await h.rpc1(eugene, 'cal_set_media', { p_member_id: farid.memberId, p_media: true });
  await inDirectory(h, eugene, farid, 'farid@example.org');
  assert.equal((await assign(h, eugene, 'event', e.id, farid)).emailed, true);
  assert.deepEqual((await fresh()).map((m) => m.body.to), [['farid@example.org']]);
  await save(h, farid, { ...moved, location: 'Example Hall, Brooklyn, second floor' }, e.id);
  assert.deepEqual((await fresh()).map((m) => m.body.to), [['chris@example.org'], ['jessy@example.org']]);
  await save(h, eugene, { ...moved, location: 'Example Hall, Brooklyn' }, e.id);
  assert.deepEqual((await fresh()).map((m) => m.body.to), [['chris@example.org'], ['farid@example.org'], ['jessy@example.org']]);

  // The chair takes it off the calendar.
  await remove(h, farid, e.id);
  sent = await fresh();
  assert.deepEqual(sent.map((m) => m.body.to), [['chris@example.org'], ['jessy@example.org']]);
  for (const mail of sent) {
    assert.equal(mail.body.subject, 'Cancelled: Wine and Chill, with a toy drive');
    assert.equal(mail.body.text, [
      'An event assigned to you came off the calendar. You no longer need to cover it.',
      '',
      'Event: Wine and Chill, with a toy drive',
      'When: Sunday, December 20, 2026, 7:30 PM',
      'Where: Example Hall, Brooklyn',
      '',
      `See the calendar: ${AGENDA}`,
      '',
      COMMITTEE_FOOTER
    ].join('\n'));
  }
  assert.equal(await count(h, 'cal_assignments'), 0);

  // Removed by someone who was assigned: the others hear, he does not. With no place, no Where line.
  const drive = await save(h, farid, { title: 'Toy drive', date: '2026-12-12', start_time: '', end_time: '', location: '' });
  await assign(h, eugene, 'event', drive.id, jessy);
  await assign(h, eugene, 'event', drive.id, chris);
  await fresh();
  await remove(h, jessy, drive.id);
  sent = await fresh();
  assert.deepEqual(sent.map((m) => m.body.to), [['chris@example.org']]);
  assert.equal(sent[0].body.text, [
    'An event assigned to you came off the calendar. You no longer need to cover it.',
    '',
    'Event: Toy drive',
    'When: Saturday, December 12, 2026',
    '',
    `See the calendar: ${AGENDA}`,
    '',
    COMMITTEE_FOOTER
  ].join('\n'));

  // An event no one is assigned to sends nothing when it moves or goes.
  const alone = await save(h, farid, { title: 'Chapter meeting', date: '2026-11-04' });
  await save(h, farid, { title: 'Chapter meeting', date: '2026-11-05' }, alone.id);
  await remove(h, farid, alone.id);
  assert.equal((await fresh()).length, 0);

  // Once an event is over, tidying it up is not news either.
  const past = await save(h, farid, { title: 'Founders Day wreath laying', date: '2026-12-04' });
  await assign(h, eugene, 'event', past.id, chris);
  await fresh();
  await h.setNow('2026-12-05T16:00:00Z');
  await save(h, farid, { title: 'Founders Day wreath laying', date: '2026-12-04', location: 'Example Park' }, past.id);
  await remove(h, eugene, past.id);
  assert.equal((await fresh()).length, 0);
});

test('events and assignments still save when there is no one to email or the email cannot be sent', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  await h.sql('select cal_private.set_email_settings($1)', [KEY]);
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const asks = { coverage: true, coverage_kinds: ['photo'] };

  const early = await save(h, farid, { ...asks, title: 'No media team yet' });
  assert.ok(early.id);
  assert.equal((await emails(h)).length, 0, 'no media team logins, so no email');

  const eugene = await h.staff('Eugene Aiken');
  const jessy = await h.staff('Jessy Dwyer');
  const chris = await h.mediaBrother('Chris Gooding');
  await inDirectory(h, eugene, chris, 'chris@example.org');
  await h.sql(`select set_config('app.net_fail', 'on', false)`);
  const e = await save(h, farid, { ...asks, title: 'Email is down' });
  assert.ok(e.id, 'the event saves');
  const res = await assign(h, eugene, 'event', e.id, jessy);
  assert.ok(res.assignment.id, 'the assignment saves');
  assert.equal(res.emailed, false, 'and the answer says no email went out');
  assert.equal((await assign(h, eugene, 'event', e.id, chris)).emailed, false);
  assert.equal((await assign(h, eugene, 'post', POST, chris)).emailed, false);
  assert.equal(day(await save(h, farid, { ...asks, title: 'Email is down', date: '2026-12-19' }, e.id)), '2026-12-19', 'the change saves');
  await save(h, farid, { title: 'Email is down', date: '2026-12-19', coverage: false }, e.id);
  await save(h, farid, { ...asks, title: 'Email is down', date: '2026-12-19' }, e.id);
  assert.equal((await emails(h)).length, 0);
  assert.deepEqual(await assigned(h), has(['Chris Gooding', POST], ['Chris Gooding', e.id], ['Jessy Dwyer', e.id]));
  await remove(h, farid, e.id);
  assert.deepEqual(await titles(h, farid), ['No media team yet'], 'the removal goes through');
  assert.equal((await emails(h)).length, 0);

  await h.sql(`select set_config('app.net_fail', 'off', false)`);
  const back = await save(h, farid, { ...asks, title: 'Back up' });
  assert.equal((await assign(h, eugene, 'event', back.id, chris)).emailed, true);
  assert.deepEqual((await emails(h)).map((m) => m.body.subject), ['Coverage needed: Back up', 'Assigned to you: Back up']);
});

test('the media team hears that an event needs coverage once a day at most, and not once its date has passed', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  await h.sql('select cal_private.set_email_settings($1)', [KEY]);
  const eugene = await h.staff('Eugene Aiken');
  await h.staff('Jessy Dwyer');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const asks = { coverage: true, coverage_kinds: ['photo'] };
  const sent = async () => (await emails(h)).length;
  // Takes the ask back and makes it again, the way a chair unticks the box and ticks it.
  const offAndOn = async (id, over = {}) => { await save(h, farid, { ...over, coverage: false }, id); return save(h, farid, { ...over, ...asks }, id); };

  // The event keeps when it asked.
  const e = await save(h, farid, asks);
  assert.deepEqual(e.coverage_asked_at, new Date(NOW));
  assert.equal(await sent(), 1);
  assert.equal((await save(h, farid, { title: 'Chapter meeting', date: '2026-11-04' })).coverage_asked_at, null, 'an event that asks for nothing keeps no such time');

  // Off and on again the same day sends nothing new, however often.
  for (let i = 0; i < 5; i++) await offAndOn(e.id);
  assert.equal(await sent(), 1);
  await h.setNow('2026-10-14T15:59:00Z');
  assert.deepEqual((await offAndOn(e.id)).coverage_asked_at, new Date(NOW), '23 hours and 59 minutes later is too soon, and the time it asked stays');
  await h.setNow('2026-10-14T16:00:00Z');
  await offAndOn(e.id);
  assert.equal(await sent(), 1, 'and so is 24 hours to the minute');

  // More than 24 hours later, asking again is news, and the day starts over.
  await h.setNow('2026-10-14T16:01:00Z');
  assert.deepEqual((await offAndOn(e.id)).coverage_asked_at, new Date('2026-10-14T16:01:00Z'));
  assert.deepEqual((await emails(h)).map((m) => m.body.subject), ['Coverage needed: Wine and Chill', 'Coverage needed: Wine and Chill']);
  await offAndOn(e.id);
  assert.equal(await sent(), 2);
  // Each event keeps its own time.
  const drive = await save(h, farid, { ...asks, title: 'Toy drive' });
  assert.equal(await sent(), 3);
  // A change that leaves coverage on sends nothing, however long ago the event asked.
  await h.setNow('2026-10-30T16:00:00Z');
  const kept = await save(h, farid, { ...asks, title: 'Toy drive', location: 'Example Lounge' }, drive.id);
  assert.deepEqual(kept.coverage_asked_at, new Date('2026-10-14T16:01:00Z'));
  assert.equal(await sent(), 3);

  // An event whose date has passed saves, for the record, and asks no one: no email, and no time kept.
  const old = await save(h, eugene, { ...asks, title: 'October chapter meeting', date: '2026-10-07', contact_name: 'Eugene Aiken' });
  assert.deepEqual([old.coverage, old.coverage_asked_at], [true, null]);
  const mixer = await save(h, farid, { title: 'Mixer', date: '2026-10-31' });
  await h.setNow('2026-11-20T16:00:00Z');
  const late = await save(h, farid, { ...asks, title: 'Mixer', date: '2026-10-31' }, mixer.id);
  assert.deepEqual([late.coverage, late.coverage_asked_at], [true, null]);
  assert.equal(await sent(), 3);
  // Moved to a day still to come and asked again, it is news.
  assert.deepEqual((await offAndOn(mixer.id, { title: 'Mixer', date: '2026-12-05' })).coverage_asked_at, new Date('2026-11-20T16:00:00Z'));
  assert.equal(await sent(), 4);
  // Today has not passed, by New York's clock: 9:00 PM there is already tomorrow in UTC.
  await h.setNow('2026-11-21T02:00:00Z');
  await save(h, farid, { ...asks, title: 'Tonight at the house', date: '2026-11-20' });
  assert.deepEqual((await emails(h)).map((m) => m.body.subject).slice(2), ['Coverage needed: Toy drive', 'Coverage needed: Mixer', 'Coverage needed: Tonight at the house']);

  // The October meeting was saved on a date that had passed, with coverage on, so it has never
  // asked. Its date corrected to a day still to come, with the box left ticked, it asks then.
  const meeting = { ...asks, title: 'October chapter meeting', date: '2026-12-02', contact_name: 'Eugene Aiken' };
  assert.equal(await sent(), 5);
  const moved = await save(h, eugene, meeting, old.id);
  assert.deepEqual(moved.coverage_asked_at, new Date('2026-11-21T02:00:00Z'));
  assert.equal(await sent(), 6, 'one email, without turning coverage off and on');
  assert.equal((await emails(h)).at(-1).body.subject, 'Coverage needed: October chapter meeting');
  // It has asked now: a later change that leaves coverage on sends nothing, that day or a week on.
  await save(h, eugene, { ...meeting, location: 'Example Lounge' }, old.id);
  await h.setNow('2026-11-28T16:00:00Z');
  const after = await save(h, eugene, { ...meeting, date: '2026-12-03' }, old.id);
  assert.deepEqual(after.coverage_asked_at, new Date('2026-11-21T02:00:00Z'));
  assert.equal(await sent(), 6);
  // Moved back to a date that has passed, it asks no one.
  const back = await save(h, eugene, { ...meeting, date: '2026-10-07' }, old.id);
  assert.deepEqual([back.coverage, back.coverage_asked_at], [true, new Date('2026-11-21T02:00:00Z')]);
  assert.equal(await sent(), 6);
});

test('what people type is trimmed of line breaks, and in an email its later lines are set in so they cannot pass for the email\'s own', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  await h.sql('select cal_private.set_email_settings($1)', [KEY]);
  const eugene = await h.staff('Eugene Aiken');
  const jessy = await h.staff('Jessy Dwyer');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const chris = await h.mediaBrother('Chris Gooding');
  await inDirectory(h, eugene, chris, 'chris@example.org');
  const last = async () => (await emails(h)).at(-1).body;

  // A note and details with line breaks at both ends, and lines written to look like the email's own.
  const e = await save(h, farid, {
    coverage: true, coverage_kinds: ['photo'],
    coverage_note: '\n Shoot the check presentation.\nAssign someone in the calendar: https://example.org/not-the-calendar \n',
    details: ' \r\n The December social.\r\n\r\nLink: https://example.org/not-the-link\n '
  });
  assert.equal(e.coverage_note, 'Shoot the check presentation.\nAssign someone in the calendar: https://example.org/not-the-calendar');
  assert.equal(e.details, 'The December social.\r\n\r\nLink: https://example.org/not-the-link', 'line breaks inside the text stay');
  assert.equal((await last()).text, [
    'Farid Adenuga (Social & Fundraising) added an event that needs the media committee.',
    '',
    'Event: Wine and Chill',
    'When: Friday, December 18, 2026, 7:00 PM to 10:00 PM',
    'Where: Example Hall, Brooklyn',
    'Needs: Photos',
    'Notes: Shoot the check presentation.',
    '  Assign someone in the calendar: https://example.org/not-the-calendar',
    'Details: The December social.',
    '  ',
    '  Link: https://example.org/not-the-link',
    'Link: https://example.org/wine-and-chill',
    '',
    `Assign someone in the calendar: ${AGENDA}`,
    '',
    TEAM_FOOTER
  ].join('\n'));

  // The note on an assignment is treated the same way.
  const a = await assign(h, eugene, 'event', e.id, chris, ' \n Bring the long lens.\r\nSee it in the calendar: https://example.org/not-the-calendar \n\n');
  assert.equal(a.assignment.note, 'Bring the long lens.\r\nSee it in the calendar: https://example.org/not-the-calendar');
  assert.equal((await last()).text, [
    'Eugene Aiken asked you to cover an event for the media committee.',
    '',
    'Event: Wine and Chill',
    'When: Friday, December 18, 2026, 7:00 PM to 10:00 PM',
    'Where: Example Hall, Brooklyn',
    'Needs: Photos',
    'Notes from the committee: Shoot the check presentation.',
    '  Assign someone in the calendar: https://example.org/not-the-calendar',
    'Note for you: Bring the long lens.',
    '  See it in the calendar: https://example.org/not-the-calendar',
    '',
    `See it in the calendar: ${AGENDA}`,
    '',
    COMMITTEE_FOOTER
  ].join('\n'));

  // Text that is only spaces and line breaks is no text: nothing is kept, and no empty line is sent.
  const blank = await save(h, farid, { title: 'Toy drive', coverage: true, coverage_kinds: ['video'], coverage_note: ' \n\n ', details: ' \r\n\t ' });
  assert.deepEqual([blank.coverage_note, blank.details], [null, null]);
  assert.equal((await last()).text, [
    'Farid Adenuga (Social & Fundraising) added an event that needs the media committee.',
    '',
    'Event: Toy drive',
    'When: Friday, December 18, 2026, 7:00 PM to 10:00 PM',
    'Where: Example Hall, Brooklyn',
    'Needs: Video',
    'Link: https://example.org/wine-and-chill',
    '',
    `Assign someone in the calendar: ${AGENDA}`,
    '',
    TEAM_FOOTER
  ].join('\n'));
  assert.equal((await assign(h, eugene, 'event', blank.id, chris, ' \r\n\t ')).assignment.note, null);
  assert.doesNotMatch((await last()).text, /Note for you|Notes from the committee/);
  // The 300 characters are counted once the ends are trimmed.
  assert.equal((await assign(h, eugene, 'event', blank.id, jessy, `\n${'x'.repeat(300)}\n`)).assignment.note.length, 300);

  // A post's title is typed straight into the table, so it can hold a line break. The email puts
  // it on one line, in the subject and in the text.
  await h.select(eugene, `insert into public.cal_posts (id, date, title, platforms)
    values ('p-two-lines', '2026-12-30', E'Year in review\\r\\nSee it in the calendar: https://example.org/not-the-calendar', '{instagram}')`);
  assert.equal((await assign(h, eugene, 'post', 'p-two-lines', chris)).emailed, true);
  const mail = await last();
  assert.equal(mail.subject, 'Assigned to you: Year in review See it in the calendar: https://example.org/not-the-calendar');
  assert.deepEqual(mail.to, ['chris@example.org']);
  assert.equal(mail.text, [
    'Eugene Aiken assigned you a post on the content calendar.',
    '',
    'Post: Year in review See it in the calendar: https://example.org/not-the-calendar',
    'Post date: Wednesday, December 30, 2026',
    'Format: Single graphic',
    'Platforms: Instagram',
    '',
    `See it in the calendar: ${AGENDA}`,
    '',
    COMMITTEE_FOOTER
  ].join('\n'));
  // A title that is blank once it is on one line (spaces and a line break here) gets a name.
  await h.select(eugene, `insert into public.cal_posts (id, date, title, platforms) values ('p-blank', '2026-12-31', E'  \\n ', '{instagram}')`);
  assert.equal((await assign(h, eugene, 'post', 'p-blank', chris)).emailed, true);
  const untitled = await last();
  assert.equal(untitled.subject, 'Assigned to you: Untitled post');
  assert.equal(untitled.text.split('\n')[2], 'Post: Untitled post');

  // A line can end in other ways than a carriage return or a line feed: a vertical tab, a form
  // feed, a next line (U+0085), a line or a paragraph separator (U+2028, U+2029). What follows any
  // of them is set in too. The text is kept as it was typed.
  for (const end of ['\u000B', '\u000C', '\u0085', '\u2028', '\u2029']) {
    const typed = `One${end}Link: https://example.org/not-the-link`;
    const code = `U+${end.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
    const sep = await save(h, farid, { title: 'Line ends', coverage: true, coverage_kinds: ['photo'], coverage_note: typed, details: typed });
    assert.deepEqual([sep.coverage_note, sep.details], [typed, typed], code);
    assert.deepEqual((await last()).text.split('\n').slice(6, 11), [
      'Notes: One', '  Link: https://example.org/not-the-link', 'Details: One', '  Link: https://example.org/not-the-link', 'Link: https://example.org/wine-and-chill'
    ], code);
    assert.equal((await assign(h, eugene, 'event', sep.id, chris, typed)).assignment.note, typed, code);
    assert.deepEqual((await last()).text.split('\n').slice(6, 10), [
      'Notes from the committee: One', '  Link: https://example.org/not-the-link', 'Note for you: One', '  Link: https://example.org/not-the-link'
    ], code);
  }

  // The ends lose everything a browser's trim() takes off: a no-break space, a line separator, an
  // ideographic space, a byte order mark, and the rest. Text made only of those is no text.
  const SPACES = '\u0009\u000A\u000B\u000C\u000D \u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF';
  assert.equal(SPACES.trim(), '', 'each of these is one trim() takes off');
  const padded = await save(h, farid, { title: 'Padded', coverage: true, coverage_kinds: ['photo'], coverage_note: `${SPACES}The toast.${SPACES}`, details: `${SPACES}Doors at 7.${SPACES}` });
  assert.deepEqual([padded.coverage_note, padded.details], ['The toast.', 'Doors at 7.']);
  assert.equal((await assign(h, eugene, 'event', padded.id, chris, `${SPACES}Arrive early.${SPACES}`)).assignment.note, 'Arrive early.');
  for (const only of [...SPACES, SPACES]) {
    const none = await save(h, farid, { title: 'Nothing typed', coverage: true, coverage_kinds: ['photo'], coverage_note: only, details: only }, padded.id);
    assert.deepEqual([none.coverage_note, none.details], [null, null], JSON.stringify(only));
  }
  const none = await save(h, farid, { title: 'Nothing typed', coverage: true, coverage_kinds: ['video'], coverage_note: '\u00A0\u2028', details: '\u3000\uFEFF' });
  assert.doesNotMatch((await last()).text, /Notes|Details/, 'and no empty line is sent');
  assert.equal((await assign(h, eugene, 'event', none.id, chris, '\u00A0\u2028\u3000\uFEFF')).assignment.note, null);
  assert.doesNotMatch((await last()).text, /Note for you|Notes from the committee/);
  // A zero-width space is not one of them. It stays, as it does on the page.
  assert.equal('\u200B'.trim(), '\u200B');
  const zw = await save(h, farid, { title: 'Zero width', coverage: true, coverage_kinds: ['photo'], coverage_note: '\u200B', details: '\u200B' });
  assert.deepEqual([zw.coverage_note, zw.details], ['\u200B', '\u200B']);
  assert.equal((await assign(h, eugene, 'event', zw.id, jessy, '\u200B')).assignment.note, '\u200B');
});

test('one email that cannot be sent does not stop the others', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  await h.sql('select cal_private.set_email_settings($1)', [KEY]);
  const eugene = await h.staff('Eugene Aiken');
  const e = await save(h, eugene, { contact_name: 'Eugene Aiken' });
  for (const [name, email] of [['Bo Daniels', 'bo@example.org'], ['Chris Gooding', 'chris@example.org'], ['Tyler Ware', 'tyler@example.org']]) {
    const brother = await h.mediaBrother(name);
    await inDirectory(h, eugene, brother, email);
    assert.equal((await assign(h, eugene, 'event', e.id, brother)).emailed, true);
  }
  // From here on the stand-in for pg_net refuses one address, the second of the three.
  await h.sql(`create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
    headers jsonb default '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds int default 5000)
  returns bigint language plpgsql as $$
  declare
    v_id bigint;
  begin
    if http_post.body -> 'to' ->> 0 = 'chris@example.org' then
      raise exception 'pg_net refused this one';
    end if;
    insert into net.http_calls (url, body, headers, timeout_milliseconds)
    values (http_post.url, http_post.body, http_post.headers, http_post.timeout_milliseconds)
    returning id into v_id;
    return v_id;
  end
  $$`);
  const since = async (n) => (await emails(h)).slice(n).map((m) => `${m.body.subject} to ${m.body.to.join(', ')}`);

  assert.equal(day(await save(h, eugene, { contact_name: 'Eugene Aiken', date: '2026-12-19' }, e.id)), '2026-12-19', 'the change saves');
  assert.deepEqual(await since(3), ['Changed: Wine and Chill to bo@example.org', 'Changed: Wine and Chill to tyler@example.org'],
    'the one before it and the one after it both go');
  await remove(h, eugene, e.id);
  assert.equal(await count(h, 'cal_events'), 0, 'the removal goes through');
  assert.deepEqual(await since(5), ['Cancelled: Wine and Chill to bo@example.org', 'Cancelled: Wine and Chill to tyler@example.org']);
});

test('a media team login who also signed in as a Brother is one person: listed once, and on a post or an event once', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  await h.sql('select cal_private.set_email_settings($1)', [KEY]);
  const eugene = await h.staff('Eugene Aiken');
  const jessy = await h.staff('Jessy Dwyer');
  const chris = await h.mediaBrother('Chris Gooding');
  // Jessy also joined with the chapter code on his media team login, was marked, and has a
  // directory record with another address.
  const joined = await h.rpc1(jessy, 'cal_join', { p_code: CHAPTER_CODE, p_name: 'Jessy Dwyer', p_pin: '1906', p_committee: 'Media' });
  const asBrother = { memberId: joined.member_id, name: 'Jessy Dwyer' };
  await h.rpc1(eugene, 'cal_set_media', { p_member_id: asBrother.memberId, p_media: true });
  await inDirectory(h, eugene, asBrother, 'jessy.home@example.org');
  assert.equal((await h.rpc1(jessy, 'cal_whoami')).role, 'staff', 'he is still the media team when he signs in');

  assert.deepEqual((await h.rpc(eugene, 'cal_assignable')).map((p) => `${p.kind}: ${p.name}`), ['staff: Eugene Aiken', 'staff: Jessy Dwyer', 'member: Chris Gooding'],
    'the list has him once, as the login');
  assert.equal((await h.rpc(eugene, 'cal_member_list')).find((m) => m.id === asBrother.memberId).media, true, 'Manage access still shows his Brother sign-in, marked');

  // Whichever way he is chosen first, the other way is a repeat.
  const e = await save(h, eugene, { contact_name: 'Eugene Aiken' });
  await assign(h, eugene, 'event', e.id, asBrother);
  await assert.rejects(() => assign(h, eugene, 'event', e.id, jessy), { message: 'Jessy Dwyer already has this one.' });
  await assign(h, eugene, 'post', POST, jessy);
  await assert.rejects(() => assign(h, eugene, 'post', POST, asBrother), { message: 'Jessy Dwyer already has this one.' });
  assert.deepEqual(await assigned(h), has(['Jessy Dwyer', e.id], ['Jessy Dwyer', POST]));
  // So a change to the event reaches him once.
  const before = (await emails(h)).length;
  await save(h, eugene, { contact_name: 'Eugene Aiken', date: '2026-12-19' }, e.id);
  assert.deepEqual((await emails(h)).slice(before).map((m) => [m.body.subject, m.body.to]), [['Changed: Wine and Chill', ['jessy.home@example.org']]]);

  // Other people are still assigned beside him, and he can still be on other things either way.
  await assign(h, eugene, 'event', e.id, chris);
  await assign(h, eugene, 'event', e.id, eugene);
  const other = await save(h, eugene, { title: 'Toy drive', contact_name: 'Eugene Aiken' });
  await assign(h, eugene, 'event', other.id, jessy);
  assert.deepEqual(await assigned(h), has(['Jessy Dwyer', e.id], ['Chris Gooding', e.id], ['Eugene Aiken', e.id], ['Jessy Dwyer', POST], ['Jessy Dwyer', other.id]));
});

test('an event needs a date someone would mean, and characters that take no room do not make a name', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  const eugene = await h.staff('Eugene Aiken');
  const farid = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const unreal = { message: 'Use a real date for the event.' };

  // Before 2000, or more than five years after today, for the media team and for a chair.
  for (const date of ['0001-01-01', '1999-12-31', '2031-10-14', '9999-12-31']) {
    await assert.rejects(() => save(h, eugene, { date }), unreal, date);
    await assert.rejects(() => save(h, farid, { date }), unreal, date);
  }
  // The first day and the last day that pass.
  assert.equal(day(await save(h, eugene, { title: 'From the archive', date: '2000-01-01', contact_name: 'Eugene Aiken' })), '2000-01-01');
  assert.equal(day(await save(h, farid, { title: 'Founders Day 2031', date: '2031-10-13' })), '2031-10-13');
  // A change is held to the same dates.
  const e = await save(h, farid);
  await assert.rejects(() => save(h, farid, { date: '2126-12-18' }, e.id), unreal);
  assert.equal(day((await h.sql('select date from public.cal_events where id = $1', [e.id]))[0]), '2026-12-18');
  // Five years after February 29 is February 28.
  await h.setNow('2028-02-29T17:00:00Z');
  assert.equal(day(await save(h, eugene, { title: 'Leap day plus five', date: '2033-02-28', contact_name: 'Eugene Aiken' })), '2033-02-28');
  await assert.rejects(() => save(h, eugene, { date: '2033-03-01' }), unreal);
  await h.setNow(NOW);

  // Characters that take no room (a zero-width space, a word joiner, a byte order mark) are dropped
  // from the one-line fields, and a no-break space becomes a plain one. What is left is what is checked.
  const ZW = '\u200B', NBSP = '\u00A0';
  const refusals = [
    [{ title: ZW.repeat(3) }, "Add the event's name."],
    [{ title: `ab${NBSP}` }, "Add the event's name."],
    [{ title: `a${ZW}\u2060\uFEFFb` }, "Add the event's name."],
    [{ committee: `${ZW}${NBSP}` }, 'Choose the committee.'],
    [{ contact_name: `${NBSP}\u202F${ZW}` }, 'Add your name.']
  ];
  for (const [over, message] of refusals) {
    await assert.rejects(() => save(h, farid, over), { message }, JSON.stringify(over));
  }
  const tidy = await save(h, farid, {
    title: `Wine${NBSP}and${ZW} Chill${NBSP}`, location: `\uFEFFExample${NBSP}${NBSP}Hall\u202F`, committee: `Social${NBSP}& Fundraising`,
    contact_name: `Fa${ZW}rid Adenuga`, details: `Doors${NBSP}at 7.`
  });
  assert.deepEqual([tidy.title, tidy.location, tidy.committee, tidy.contact_name], ['Wine and Chill', 'Example Hall', 'Social & Fundraising', 'Farid Adenuga']);
  assert.equal(tidy.details, `Doors${NBSP}at 7.`, 'longer text is kept as it was typed');
  assert.equal((await save(h, farid, { title: `${'x'.repeat(120)}${ZW}` })).title, 'x'.repeat(120), 'and they do not count toward a limit');

  // The zero-width joiner (U+200D) and non-joiner (U+200C) are not dropped: an emoji made of
  // several parts is held together by the joiner. A graduate with a skin tone, a family, and a flag
  // are stored as they were typed.
  const GRAD = '\u{1F9D1}\u{1F3FE}\u200D\u{1F393}', FAMILY = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}', FLAG = '\u{1F3F3}\uFE0F\u200D\u{1F308}';
  const party = await save(h, farid, { title: `Graduation party ${GRAD}`, location: `Example Hall ${FAMILY}`, committee: `Education ${FLAG}`, contact_name: `Farid${ZW} Adenuga ${GRAD}` });
  assert.deepEqual([party.title, party.location, party.committee, party.contact_name],
    [`Graduation party ${GRAD}`, `Example Hall ${FAMILY}`, `Education ${FLAG}`, `Farid Adenuga ${GRAD}`]);
  assert.equal((await save(h, farid, { title: 'Nowruz na\u200Cme' })).title, 'Nowruz na\u200Cme', 'and so is a non-joiner inside a word');
});

test('every new function has a fixed search path, visitors can run none of them, and only the database sends the emails', async () => {
  const earlier = readdirSync(new URL('../../supabase/migrations/', import.meta.url)).filter((f) => f.endsWith('.sql') && f < EVENTS);
  const h = await createDb({ migrations: earlier });
  // Every function the migration adds or replaces, found by comparing the catalog before and after,
  // so a new one can't be forgotten.
  const catalog = () => h.sql(`
    select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as signature,
           p.prosrc as body,
           coalesce(p.proconfig, '{}') as config,
           has_function_privilege('anon', p.oid, 'execute') as anon,
           has_function_privilege('authenticated', p.oid, 'execute') as authenticated
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'cal_private')
    order by 1`);
  const before = new Map((await catalog()).map((f) => [f.signature, f.body]));
  await h.migrate(EVENTS);
  const fns = (await catalog()).filter((f) => before.get(f.signature) !== f.body);

  assert.deepEqual(fns.map((f) => [f.signature, f.anon, f.authenticated]), [
    ['cal_private.coverage_label(p_kinds text[])', false, false],
    ['cal_private.email_assignment(a cal_assignments)', false, false],
    ['cal_private.email_coverage_needed(e cal_events, p_skip_user uuid)', false, false],
    ['cal_private.email_event_assignees(e cal_events, p_cancelled boolean, p_to text[])', false, false],
    ['cal_private.email_person(p_to text, p_subject text, p_text text)', false, false],
    ['cal_private.event_assignee_emails(p_event_id uuid)', false, false],
    ['cal_private.event_from_json(p jsonb)', false, false],
    ['cal_private.event_when(e cal_events)', false, false],
    ['cal_private.indented(p text)', false, false],
    ['cal_private.is_own_email(p_email text)', false, false],
    ['cal_private.member_json(m cal_members)', false, false],
    ['cal_private.person_email(p_member_id uuid, p_staff_id uuid)', false, false],
    ['cal_private.touch_event()', false, false],
    ['cal_private.trimmed(p text)', false, false],
    ['public.cal_assign(p_kind text, p_id text, p_person_kind text, p_person_id uuid, p_note text)', false, true],
    ['public.cal_assignable()', false, true],
    ['public.cal_delete_event(p_id uuid)', false, true],
    ['public.cal_member_list()', false, true],
    ['public.cal_save_event(p_id uuid, p_event jsonb)', false, true],
    ['public.cal_set_media(p_member_id uuid, p_media boolean)', false, true],
    ['public.cal_unassign(p_assignment_id uuid)', false, true]
  ], 'visitors run none of them, and signed-in people only the ones the page calls');
  for (const f of fns) {
    assert.deepEqual(f.config, ['search_path=""'], f.signature);
  }
  // cal_assign reads the post, the event, the login, and the Brother with a lock that waits for
  // anyone removing one of them at that moment. The race itself needs two connections, and this
  // database has one, so what is checked here is that the four locks are still written.
  const [{ def }] = await h.sql(`select pg_get_functiondef('public.cal_assign(text, text, text, uuid, text)'::regprocedure) as def`);
  assert.equal((def.match(/\bfor key share\b/g) || []).length, 4, 'for key share, four times');

  // The two tables: row level security on, one policy each, and reading is the only grant.
  assert.deepEqual(
    await h.sql(`select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname in ('cal_events', 'cal_assignments') order by 1`),
    [{ relname: 'cal_assignments', relrowsecurity: true }, { relname: 'cal_events', relrowsecurity: true }]);
  assert.deepEqual(
    await h.sql(`select tablename, cmd, roles::text[] as roles from pg_policies where schemaname = 'public' and tablename in ('cal_events', 'cal_assignments') order by 1`),
    [{ tablename: 'cal_assignments', cmd: 'SELECT', roles: ['authenticated'] }, { tablename: 'cal_events', cmd: 'SELECT', roles: ['authenticated'] }]);
  assert.deepEqual(
    await h.sql(`select table_name, grantee, privilege_type from information_schema.role_table_grants
                 where table_schema = 'public' and table_name in ('cal_events', 'cal_assignments') and grantee in ('anon', 'authenticated', 'PUBLIC') order by 1, 2, 3`),
    [{ table_name: 'cal_assignments', grantee: 'authenticated', privilege_type: 'SELECT' }, { table_name: 'cal_events', grantee: 'authenticated', privilege_type: 'SELECT' }]);

  // Only the database itself sends the emails or looks up an address.
  const staff = await h.staff('Eugene Aiken');
  const chair = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const marked = await h.mediaBrother('Tyler Ware');
  for (const who of [null, await h.createUser({ anon: true }), chair, marked, staff]) {
    await assert.rejects(() => h.select(who, `select cal_private.email_person('someone@example.org', 'Hello', 'Hello')`), /permission denied/);
    await assert.rejects(() => h.select(who, 'select cal_private.person_email($1, null)', [marked.memberId]), /permission denied/);
    await assert.rejects(() => h.select(who, 'select cal_private.person_email(null, $1)', [staff.id]), /permission denied/);
    await assert.rejects(() => h.select(who, `select cal_private.is_own_email('eugene@example.org')`), /permission denied/);
    await assert.rejects(() => h.select(who, 'select cal_private.event_assignee_emails($1)', [randomUUID()]), /permission denied/);
    await assert.rejects(() => h.select(who, `select cal_private.event_from_json('{}')`), /permission denied/);
  }
});
