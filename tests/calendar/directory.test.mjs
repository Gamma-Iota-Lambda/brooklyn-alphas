// Brother directory database tests: access rules, claiming and editing records, the media team's
// tools, and the morning greetings run, on real Postgres (PGlite). At the end, a few checks of the
// page's own files: the ways in for a signed-out visitor.
//   node --test "tests/calendar/directory.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDb } from './harness.mjs';

const NOW = '2026-10-30T13:00:00Z';

// Sample brothers (not real people).
const SAMPLE = [
  { first_name: 'Marcus', last_name: 'Bell', status: 'current', phone: '718-555-0101', email: 'marcus@example.org',
    address: '12 Hancock St', city: 'Brooklyn', state: 'NY', zip: '11216', birth_date: '1988-10-30', crossing_date: '2016-10-30' },
  { first_name: 'Andre', last_name: 'Pierre', suffix: 'Jr.', status: 'current', life_member: true, phone: '(347) 555-0102',
    email: 'andre@example.org', birth_date: '1976-02-29', crossing_date: '1996-03-16' },
  { first_name: 'Calvin', last_name: 'Reed', status: 'not-current', phone: '9175550103', crossing_date: '2010-10-31' },
  { first_name: 'Walter', last_name: 'Greene', status: 'deceased', birth_date: '1940-10-30', crossing_date: '1961-10-30' },
  { first_name: 'Theo', last_name: 'Mason', status: 'current', email: 'theo@example.org', share_contact: false,
    phone: '7185550105', birth_date: '1990-10-31', crossing_date: '2020-03-07' }
];

async function seeded() {
  const h = await createDb();
  await h.setNow(NOW);
  const staff = await h.staff('Eugene Aiken');
  const res = await h.rpc1(staff, 'dir_import', { p_rows: JSON.stringify(SAMPLE) });
  assert.deepEqual(res, { added: 5, updated: 0 });
  await h.sql(`select cal_private.set_email_settings('re_testkey_12345678', 'GIL Content Calendar <calendar@mail.gil1906.org>')`);
  return { h, staff };
}

const byName = (rows, last) => rows.find((b) => b.last_name === last);
const calls = (h) => h.sql('select url, body from net.http_calls order by id');

test('the import cleans phones, keeps notes, and updates on a second run', async () => {
  const { h, staff } = await seeded();
  const rows = await h.rpc(staff, 'dir_list');
  const list = rows.map((r) => r.dir_list);
  assert.equal(list.length, 5);
  assert.deepEqual(list.map((b) => b.last_name), ['Bell', 'Greene', 'Mason', 'Pierre', 'Reed'], 'sorted by last name');
  assert.equal(byName(list, 'Pierre').phone, '3475550102');
  assert.equal(byName(list, 'Pierre').name, 'Andre Pierre Jr.');
  assert.equal(byName(list, 'Bell').years, 10);
  assert.equal(byName(list, 'Bell').address, '12 Hancock St', 'the media team sees addresses');

  const again = await h.rpc1(staff, 'dir_import', { p_rows: JSON.stringify([
    { first_name: 'marcus', last_name: 'BELL', city: 'Queens', notes: 'moved' },
    { first_name: 'New', last_name: 'Brother', phone: '718-555-0199' }
  ]) });
  assert.deepEqual(again, { added: 1, updated: 1 });
  const bell = (await h.sql(`select city, email, notes from public.dir_brothers where last_name = 'Bell'`))[0];
  assert.deepEqual(bell, { city: 'Queens', email: 'marcus@example.org', notes: 'moved' }, 'fields not in the row are kept');

  await assert.rejects(() => h.rpc(staff, 'dir_import', { p_rows: JSON.stringify([{ first_name: 'No', last_name: 'Phone', phone: '12345' }]) }), /Row 1: Use a 10-digit phone/);
});

test('visitors and strangers see nothing; brothers see shared details only', async () => {
  const { h } = await seeded();
  await assert.rejects(() => h.rpc(null, 'dir_list'), /permission denied/);
  await assert.rejects(() => h.select(null, 'select * from public.dir_brothers'), /permission denied/);
  const stranger = await h.createUser({ anon: true });
  await assert.rejects(() => h.rpc(stranger, 'dir_list'), /Sign in with the chapter code/);
  assert.equal((await h.select(stranger, 'select * from public.dir_brothers')).length, 0);

  const bro = await h.member('Marcus Bell', '1906');
  assert.equal((await h.select(bro, 'select * from public.dir_brothers')).length, 0, 'the table itself stays closed');
  assert.equal((await h.select(bro, 'select * from public.dir_messages')).length, 0);
  const list = (await h.rpc(bro, 'dir_list')).map((r) => r.dir_list);
  assert.equal(list.length, 5);
  const bell = byName(list, 'Bell');
  assert.equal(bell.phone, '7185550101');
  assert.equal(bell.birthday, '10-30');
  assert.equal(bell.birth_date, undefined, 'no birth year');
  assert.equal(bell.address, undefined, 'no street address');
  assert.equal(bell.notes, undefined);
  assert.equal(bell.claimed, false);
  const theo = byName(list, 'Mason');
  assert.equal(theo.phone, null, 'a brother who does not share contact details');
  assert.equal(theo.email, null);
  assert.equal(theo.birthday, '10-31', 'birthdays still show for shoutouts');
  assert.equal(await h.rpc1(bro, 'dir_me'), null);
});

test('a brother claims his record with the last four digits of his phone, then edits it', async () => {
  const { h } = await seeded();
  const bro = await h.member('Marcus Bell', '1906');
  const other = await h.member('Calvin Reed', '2222');
  const id = (await h.sql(`select id from public.dir_brothers where last_name = 'Bell'`))[0].id;
  const greeneId = (await h.sql(`select id from public.dir_brothers where last_name = 'Greene'`))[0].id;

  await assert.rejects(() => h.rpc(bro, 'dir_claim', { p_id: id, p_check: '0000' }), /do not match/);
  await assert.rejects(() => h.rpc(bro, 'dir_claim', { p_id: id, p_check: '01' }), /do not match/);
  await assert.rejects(() => h.rpc(bro, 'dir_claim', { p_id: greeneId, p_check: '0101' }), /no phone number on file/);
  const me = await h.rpc1(bro, 'dir_claim', { p_id: id, p_check: '0101' });
  assert.equal(me.name, 'Marcus Bell');
  assert.equal(me.address, '12 Hancock St');
  assert.equal(me.birth_date, '1988-10-30');
  await assert.rejects(() => h.rpc(other, 'dir_claim', { p_id: id, p_check: '0101' }), /already claimed/);
  await assert.rejects(() => h.rpc(bro, 'dir_claim', { p_id: greeneId, p_check: '0101' }), /already have a record/);
  assert.equal((await h.rpc1(bro, 'dir_me')).id, id);

  const saved = await h.rpc1(bro, 'dir_update_me', { p: JSON.stringify({
    email: 'Marcus.Bell@Example.org', phone: '718 555 0111', city: 'Brooklyn', greetings: false, status: 'deceased', notes: 'hacked', life_member: true
  }) });
  assert.equal(saved.email, 'marcus.bell@example.org');
  assert.equal(saved.phone, '7185550111');
  assert.equal(saved.greetings, false);
  assert.equal(saved.status, 'current', 'a brother cannot change his standing');
  assert.equal(saved.life_member, false);
  assert.equal(saved.notes, null);
  await assert.rejects(() => h.rpc(bro, 'dir_update_me', { p: JSON.stringify({ birth_date: '2030-01-01' }) }), /not possible/);
  await assert.rejects(() => h.rpc(bro, 'dir_update_me', { p: JSON.stringify({ crossing_date: '1990-01-01' }) }), /less than 16 years apart/);
  await assert.rejects(() => h.rpc(bro, 'dir_update_me', { p: JSON.stringify({ first_name: '' }) }), /first and last name/);
  await assert.rejects(() => h.rpc(other, 'dir_update_me', { p: JSON.stringify({ city: 'X' }) }), /Claim your record first/);
});

test('a brother not in the directory adds himself, marked for review', async () => {
  const { h, staff } = await seeded();
  const bro = await h.member('Jamal Hart', '3333');
  await assert.rejects(() => h.rpc(bro, 'dir_add_self', { p: JSON.stringify({ first_name: 'Marcus', last_name: 'Bell' }) }), /Claim it instead/);
  const me = await h.rpc1(bro, 'dir_add_self', { p: JSON.stringify({ first_name: 'Jamal', last_name: 'Hart', phone: '718-555-0120', status: 'deceased' }) });
  assert.equal(me.pending, true);
  assert.equal(me.status, 'current');
  await assert.rejects(() => h.rpc(bro, 'dir_add_self', { p: JSON.stringify({ first_name: 'Jamal', last_name: 'Hart' }) }), /already have a record/);
  const list = (await h.rpc(staff, 'dir_list')).map((r) => r.dir_list);
  assert.equal(byName(list, 'Hart').pending, true);
  const ok = await h.rpc1(staff, 'dir_save', { p_id: me.id, p: JSON.stringify({ pending: false, notes: 'Confirmed at the November meeting' }) });
  assert.equal(ok.pending, false);
});

test('the media team edits anyone, links sign-ins, and removes records', async () => {
  const { h, staff } = await seeded();
  const bro = await h.member('Calvin Reed', '2222');
  const id = (await h.sql(`select id from public.dir_brothers where last_name = 'Reed'`))[0].id;
  const bellId = (await h.sql(`select id from public.dir_brothers where last_name = 'Bell'`))[0].id;

  await assert.rejects(() => h.rpc(bro, 'dir_save', { p_id: id, p: JSON.stringify({ city: 'X' }) }), /Only the media team/);
  await assert.rejects(() => h.rpc(bro, 'dir_link', { p_id: id, p_member_id: bro.memberId }), /Only the media team/);
  await assert.rejects(() => h.rpc(bro, 'dir_delete', { p_id: id }), /Only the media team/);
  await assert.rejects(() => h.rpc(bro, 'dir_set_settings', { p: '{}' }), /Only the media team/);

  const linked = await h.rpc1(staff, 'dir_link', { p_id: id, p_member_id: bro.memberId });
  assert.equal(linked.member_id, bro.memberId);
  assert.equal((await h.rpc1(bro, 'dir_me')).id, id);
  await assert.rejects(() => h.rpc(staff, 'dir_link', { p_id: bellId, p_member_id: bro.memberId }), /already linked to another record/);
  const unlinked = await h.rpc1(staff, 'dir_link', { p_id: id, p_member_id: null });
  assert.equal(unlinked.member_id, null);

  const saved = await h.rpc1(staff, 'dir_save', { p_id: id, p: JSON.stringify({ status: 'current', life_member: true, notes: 'Paid dues Oct. 2026', birth_date: '1980-05-05' }) });
  assert.equal(saved.status, 'current');
  assert.equal(saved.life_member, true);
  assert.equal(saved.notes, 'Paid dues Oct. 2026');
  const added = await h.rpc1(staff, 'dir_save', { p_id: null, p: JSON.stringify({ first_name: 'Omar', last_name: 'Diallo', phone: '718-555-0130' }) });
  assert.equal(added.name, 'Omar Diallo');
  await h.rpc(staff, 'dir_delete', { p_id: added.id });
  assert.equal((await h.sql(`select count(*)::int n from public.dir_brothers where last_name = 'Diallo'`))[0].n, 0);
  await assert.rejects(() => h.rpc(staff, 'dir_delete', { p_id: added.id }), /no longer in the directory/);

  // The media team reads the table directly too.
  assert.equal((await h.select(staff, 'select * from public.dir_brothers')).length, 5);
});

test('the morning run emails birthdays and anniversaries once, and the media team about tomorrow', async () => {
  const { h, staff } = await seeded();
  // October 30, 2026: Marcus Bell's birthday and 10-year anniversary; Walter Greene is deceased and skipped.
  let res = await h.sql(`select cal_private.dir_run_greetings() as r`);
  assert.deepEqual(res[0].r, { day: '2026-10-30', sent: 2, skipped: 0, digest: true });
  let sent = await calls(h);
  assert.equal(sent.length, 3);
  assert.ok(sent.every((c) => c.url === 'https://api.resend.com/emails'));
  const birthday = sent.find((c) => /birthday/i.test(c.body.subject));
  assert.deepEqual(birthday.body.to, ['marcus@example.org']);
  assert.equal(birthday.body.subject, 'Happy birthday, Brother Marcus');
  assert.match(birthday.body.text, /celebrate you today/);
  assert.match(birthday.body.html, /Gamma Iota Lambda Chapter/);
  assert.match(birthday.body.html, /gil1906.org\/directory/);
  const anniv = sent.find((c) => /anniversary/i.test(c.body.subject));
  assert.equal(anniv.body.subject, 'Happy Alpha anniversary, Brother Marcus: 10 years in the bond');
  assert.match(anniv.body.text, /On this day in 2016/);
  assert.match(anniv.body.text, /10 years of brotherhood/);
  const digest = sent.find((c) => /Tomorrow/.test(c.body.subject));
  assert.deepEqual(digest.body.to, ['eugene@example.org']);
  assert.match(digest.body.subject, /^Tomorrow, Saturday, October 31: 2 brothers to celebrate$/);
  assert.match(digest.body.text, /Birthday: Theo Mason/);
  assert.match(digest.body.text, /Alpha anniversary: Calvin Reed \(16 years, crossed October 31, 2010\)\. No email on file.*917-555-0103/);

  // A second run the same morning sends nothing new.
  res = await h.sql(`select cal_private.dir_run_greetings() as r`);
  assert.deepEqual(res[0].r, { day: '2026-10-30', sent: 0, skipped: 2, digest: false });
  assert.equal((await calls(h)).length, 3);
  const log = await h.select(staff, 'select kind, day, sent_to from public.dir_messages order by id');
  assert.deepEqual(log.map((m) => m.kind).sort(), ['anniversary', 'birthday', 'digest']);

  // The next day: Theo asked for no greetings? No: he gets his birthday email; Calvin has no email.
  await h.setNow('2026-10-31T13:00:00Z');
  res = await h.sql(`select cal_private.dir_run_greetings() as r`);
  assert.equal(res[0].r.sent, 1);
  assert.equal(res[0].r.skipped, 1);
  assert.equal(res[0].r.digest, false, 'nothing to report for November 1');
});

test('greetings respect each brother\'s choice, the master switch, and leap-day birthdays', async () => {
  const { h, staff } = await seeded();
  await h.sql(`update public.dir_brothers set greetings = false where last_name = 'Bell'`);
  let res = (await h.sql(`select cal_private.dir_run_greetings() as r`))[0].r;
  assert.equal(res.sent, 0);
  assert.equal(res.skipped, 2);

  await h.rpc(staff, 'dir_set_settings', { p: JSON.stringify({ greetings_on: false, digest_on: false }) });
  await h.sql(`update public.dir_brothers set greetings = true where last_name = 'Bell'`);
  res = (await h.sql(`select cal_private.dir_run_greetings() as r`))[0].r;
  assert.deepEqual(res, { day: '2026-10-30', sent: 0, skipped: 0, digest: false });
  const s = await h.rpc1(staff, 'dir_settings');
  assert.equal(s.greetings_on, false);
  assert.equal(s.digest_on, false);
  assert.equal(s.email_ready, true);

  await h.rpc(staff, 'dir_set_settings', { p: JSON.stringify({ greetings_on: true }) });
  // 2027 has no February 29: Andre's birthday goes out on the 28th.
  await h.setNow('2027-02-28T13:00:00Z');
  res = (await h.sql(`select cal_private.dir_run_greetings() as r`))[0].r;
  assert.equal(res.sent, 1);
  const last = (await calls(h)).pop();
  assert.deepEqual(last.body.to, ['andre@example.org']);
  // 2028 has one: the 28th sends nothing, the 29th does.
  await h.setNow('2028-02-28T13:00:00Z');
  assert.equal((await h.sql(`select cal_private.dir_run_greetings() as r`))[0].r.sent, 0);
  await h.setNow('2028-02-29T13:00:00Z');
  assert.equal((await h.sql(`select cal_private.dir_run_greetings() as r`))[0].r.sent, 1);
});

test('the media team edits the messages, previews them, and sends a test', async () => {
  const { h, staff } = await seeded();
  const bro = await h.member('Marcus Bell', '1906');
  await assert.rejects(() => h.rpc(bro, 'dir_send_test', { p_kind: 'birthday' }), /Only the media team/);
  await assert.rejects(() => h.rpc(bro, 'dir_preview', { p_kind: 'birthday', p_subject: '', p_text: '' }), /Only the media team/);

  const prev = await h.rpc1(staff, 'dir_preview', { p_kind: 'anniversary', p_subject: '', p_text: 'Brother {last_name}: {name}, {years_text} ({ordinal}) since {crossing_year}. {date}' });
  assert.equal(prev.subject, 'Happy Alpha anniversary, Brother Charles: 10 years in the bond');
  assert.equal(prev.text, 'Brother Wesley: Charles Wesley, 10 years (10th) since 2016. October 30, 2026');

  const s = await h.rpc1(staff, 'dir_set_settings', { p: JSON.stringify({ birthday_subject: 'Many happy returns, {first_name}', birthday_text: 'Enjoy the day, Brother {first_name}.' }) });
  assert.equal(s.birthday_subject, 'Many happy returns, {first_name}');
  await assert.rejects(() => h.rpc(staff, 'dir_set_settings', { p: JSON.stringify({ from: 'not an address' }) }), /Use a sender like/);
  await assert.rejects(() => h.rpc(staff, 'dir_set_settings', { p: JSON.stringify({ nope: 1 }) }), /Unknown setting/);

  const t = await h.rpc1(staff, 'dir_send_test', { p_kind: 'birthday' });
  assert.equal(t.to, 'eugene@example.org');
  assert.equal(t.subject, 'Many happy returns, Sample');
  const last = (await calls(h)).pop();
  assert.equal(last.body.subject, '[Test] Many happy returns, Sample');
  assert.equal(last.body.text, 'Enjoy the day, Brother Sample.');
  // Resetting a template to its default clears the override.
  const back = await h.rpc1(staff, 'dir_set_settings', { p: JSON.stringify({ birthday_subject: '' }) });
  assert.equal(back.birthday_subject, 'Happy birthday, Brother {first_name}');

  // Without email set up, tests say so and the morning run sends nothing.
  await h.sql(`delete from vault.secrets where name = 'calendar_resend_api_key'`);
  await assert.rejects(() => h.rpc(staff, 'dir_send_test', { p_kind: 'birthday' }), /Email is not set up yet/);
  const res = (await h.sql(`select cal_private.dir_run_greetings() as r`))[0].r;
  assert.equal(res.sent, 0);
  assert.equal((await h.rpc1(null, 'dir_settings')).email_ready, false);
});

test('the run never throws: a failing mail path is logged and reported', async () => {
  const { h } = await seeded();
  await h.sql(`select set_config('app.net_fail', 'on', false)`);
  const res = (await h.sql(`select cal_private.dir_run_greetings() as r`))[0].r;
  assert.equal(res.day, '2026-10-30');
  assert.match(res.error, /pg_net is not available/);
});

test('a visiting brother adds himself from the public form, with no chapter code', async () => {
  const { h, staff } = await seeded();
  const guest = await h.createUser({ anon: true });
  const form = (over = {}) => JSON.stringify({ first_name: 'Marcus', last_name: 'Holloway', email: 'MHolloway@Example.org', phone: '917-555-0112',
    initiation_chapter: 'Beta Chapter', home_chapter: 'Delta Chapter', crossing_date: '2014-04-12', city: 'Brooklyn', state: 'ny',
    guest_note: 'Moved to Clinton Hill. Interested in Alpha Academy.', greetings: true, share_contact: true, ...over });

  await assert.rejects(() => h.rpc(null, 'dir_guest_submit', { p: form() }), /permission denied/);
  await assert.rejects(() => h.rpc(guest, 'dir_guest_submit', { p: form({ email: '', phone: '' }) }), /email or a phone number/);
  await assert.rejects(() => h.rpc(guest, 'dir_guest_submit', { p: form({ first_name: 'Marcus', last_name: 'Bell' }) }), /already on the chapter roll/);

  const res = await h.rpc1(guest, 'dir_guest_submit', { p: form() });
  assert.deepEqual(res, { ok: true, updated: false, name: 'Marcus Holloway' });
  const row = (await h.sql(`select status, pending, share_contact, email, phone, state, home_chapter, guest_note, created_by from public.dir_brothers where last_name = 'Holloway'`))[0];
  assert.deepEqual(row, { status: 'visiting', pending: true, share_contact: false, email: 'mholloway@example.org', phone: '9175550112', state: 'NY',
    home_chapter: 'Delta Chapter', guest_note: 'Moved to Clinton Hill. Interested in Alpha Academy.', created_by: guest.id }, 'contact details stay unshared even when the form says otherwise');
  const mail = (await calls(h)).pop();
  assert.deepEqual(mail.body.to, ['eugene@example.org']);
  assert.equal(mail.body.subject, 'Visiting brother: Marcus Holloway');
  assert.match(mail.body.text, /Chapter now: Delta Chapter/);
  assert.match(mail.body.text, /Interested in Alpha Academy/);

  // Again with the same email: an update, still one record.
  const again = await h.rpc1(guest, 'dir_guest_submit', { p: form({ phone: '', city: 'Queens' }) });
  assert.equal(again.updated, true);
  const rows = await h.sql(`select phone, city from public.dir_brothers where last_name = 'Holloway'`);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], { phone: '9175550112', city: 'Queens' }, 'blanks do not erase what he sent before');

  // The honeypot swallows bots; brothers see him as visiting without contact details; staff see all.
  assert.deepEqual(await h.rpc1(guest, 'dir_guest_submit', { p: form({ last_name: 'Bot' }), p_website: 'http://spam' }), { ok: true });
  assert.equal((await h.sql(`select count(*)::int n from public.dir_brothers where last_name = 'Bot'`))[0].n, 0);
  const bro = await h.member('Marcus Bell', '1906');
  const seen = (await h.rpc(bro, 'dir_list')).map((r) => r.dir_list).find((b) => b.last_name === 'Holloway');
  assert.equal(seen.status, 'visiting');
  assert.equal(seen.home_chapter, 'Delta Chapter');
  assert.equal(seen.email, null);
  const full = (await h.rpc(staff, 'dir_list')).map((r) => r.dir_list).find((b) => b.last_name === 'Holloway');
  assert.equal(full.guest_note, 'Moved to Clinton Hill. Interested in Alpha Academy.');
  // The media team confirms him and shares his details; he still gets anniversary notes.
  await h.rpc(staff, 'dir_save', { p_id: full.id, p: JSON.stringify({ pending: false, share_contact: true }) });
  await h.setNow('2027-04-12T13:00:00Z');
  const run = (await h.sql(`select cal_private.dir_run_greetings() as r`))[0].r;
  assert.ok(run.sent >= 1);
  assert.ok((await calls(h)).some((c) => c.body.to[0] === 'mholloway@example.org' && /13 years/.test(c.body.subject)));
  // Three a day from one session is the limit.
  const other = await h.createUser({ anon: true });
  for (const n of ['One', 'Two', 'Three']) await h.rpc(other, 'dir_guest_submit', { p: form({ last_name: n, email: `${n}@example.org` }) });
  await assert.rejects(() => h.rpc(other, 'dir_guest_submit', { p: form({ last_name: 'Four', email: 'four@example.org' }) }), /enough for today/);
});

// ------------------------------------------------------------------ the page's own files
// The page runs in a browser, so these only read the files: the tab in directory.html, and what
// assets/directory/app.js draws and listens for. directory-demo-smoke.mjs clicks through the same
// things in a real browser.
const siteFile = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('the page has a Visiting Brothers tab, kept hidden until the page shows it to a visitor', () => {
  const html = siteFile('directory.html');
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  const tabs = [...main.matchAll(/<button class="tab" role="tab" data-act="view" data-view="([a-z]+)" aria-controls="gc-view"( hidden)?>([^<]+)/g)]
    .map((m) => [m[1], m[3].trim(), !!m[2]]);
  assert.deepEqual(tabs.map((t) => t[0]), ['directory', 'celebrations', 'me', 'messages', 'manage', 'guest', 'guide']);
  assert.deepEqual(tabs.find((t) => t[0] === 'guest'), ['guest', 'Visiting Brothers', true]);

  const app = siteFile('assets/directory/app.js');
  assert.match(app, /if \(v === 'guest'\) t\.hidden = signedIn\(\) && S\.view !== 'guest';/, 'shown to visitors, and to a signed-in Brother only while he is on the form');
});

test('signed out, the page offers two ways in, and the sign-in drawer and the form point at each other', () => {
  const app = siteFile('assets/directory/app.js');
  const ways = app.slice(app.indexOf('function renderWays()'), app.indexOf('// ---------------------------------------------------------------- directory'));
  assert.ok(ways.length > 200, 'the two cards');
  const cards = [...ways.matchAll(/<section class="mycard way"[^>]*>([\s\S]*?)<\/section>/g)].map((m) => m[1]);
  assert.equal(cards.length, 2);
  assert.match(cards[0], /<h2 id="gc-way-gil">Gamma Iota Lambda Brothers<\/h2>/);
  assert.match(cards[0], /<button class="btn primary" data-act="signin">Sign in<\/button>/);
  assert.match(cards[0], /data-act="view" data-view="guide">How it works<\/button>/, 'How it works stays in reach');
  assert.match(cards[0], /\$\{esc\(CONTACT\)\}/, 'who to ask for the chapter code');
  assert.match(cards[1], /<h2 id="gc-way-guest">Visiting Brothers<\/h2>/);
  assert.match(cards[1], /<button class="btn primary" data-act="view" data-view="guest">Add your info<\/button>/);
  assert.match(cards[1], /No sign-in needed/);

  assert.match(app, /<button class="btn primary" data-act="signin">Sign in<\/button><button class="btn" data-act="view" data-view="guest">Visiting Brother\? Add your info<\/button>/, 'the two buttons under the page title');
  assert.match(app, /Visiting from another chapter\? <button type="button" class="btn link" data-act="view" data-view="guest">Add your info instead<\/button>/, 'the sign-in drawer leads to the form');
  assert.match(app, /Already a GIL brother\? <button type="button" class="btn link" data-act="signin">Sign in instead<\/button>/, 'the form leads to the sign-in drawer');
  assert.match(app, /Sign in, then Visiting Brothers; or Chapter, then Visiting Brothers/, 'How it works says where the form is in the menu');
});

test('the Visiting Brothers card carries the QR code for the form', () => {
  const app = siteFile('assets/directory/app.js');
  const ways = app.slice(app.indexOf('function renderWays()'), app.indexOf('// ---------------------------------------------------------------- directory'));
  const guest = [...ways.matchAll(/<section class="mycard way"[^>]*>([\s\S]*?)<\/section>/g)].map((m) => m[1])[1];
  assert.match(guest, /<figure class="way-qr">\s*<img src="assets\/directory\/visiting-qr\.png" width="128" height="128" alt="QR code that opens the visiting Brothers form on a phone">/);
  assert.match(guest, /<figcaption>Scan with your phone's camera to add your info there\.<\/figcaption>/);
  assert.ok(guest.indexOf('way-qr') < guest.indexOf('data-view="guest"'), 'the code sits above the button');
  // The picture itself: a square PNG, big enough to scan off a screen. It encodes
  // https://www.gil1906.org/directory.html#guest, so it has to be remade if that address changes.
  const png = readFileSync(new URL('../../assets/directory/visiting-qr.png', import.meta.url));
  assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG');
  assert.equal(png.readUInt32BE(16), png.readUInt32BE(20), 'square');
  assert.ok(png.readUInt32BE(16) >= 400, 'at least 400px across');
  assert.match(siteFile('assets/directory/directory.css'), /\.gc \.way-qr img \{[^}]*background: #fff/, 'on white, so cameras can read it');
});

test('"#signin" and "#guest" from the site menu: both pages act on a change of hash, and "#signin" comes off the address', () => {
  const dir = siteFile('assets/directory/app.js');
  const cal = siteFile('assets/calendar/app.js');
  // The menu's links to the page they are on are the "#..." part alone, so nothing loads again:
  // the page has to act on the change of hash. A link to the hash the address already has does
  // nothing, so "#signin" is taken off once handled and the same link works again.
  for (const [name, app] of [['directory', dir], ['calendar', cal]]) {
    assert.match(app, /window\.addEventListener\('hashchange'/, `${name}: listens for a change of hash`);
    const fn = app.slice(app.indexOf('function signinFromHash()'));
    const body = fn.slice(0, fn.indexOf('\n}\n'));
    assert.ok(body.length > 100, `${name}: handles "#signin"`);
    assert.match(body, /history\.replaceState\(null, '', location\.pathname \+ location\.search/, `${name}: takes "#signin" off the address`);
    assert.match(body, /openDrawer\('signin', null, null\)/, `${name}: opens the sign-in drawer`);
    assert.match(body, /toast\('You are already signed in\.'\)/, `${name}: says so to someone who is signed in`);
    // Every page fades out before following a link to another address, and a link back to the same
    // page with only a new "#..." never loads again. So neither page writes such a link.
    assert.doesNotMatch(app, new RegExp(`href="${name}\\.html#`), `${name}: no link to its own page with a "#..." on the end`);
  }
  assert.match(dir, /if \(v === 'signin'\) \{ signinFromHash\(\); return; \}/, 'directory: "#signin" is a request, not a view');
  assert.match(dir, /if \(VIEWS\.includes\(v\) && v !== S\.view\) \{ S\.view = v; closeDrawer\(\);/, 'directory: "#guest" switches the view and closes an open drawer');
  assert.match(cal, /if \(location\.hash === '#signin'\) signinFromHash\(\);/, 'calendar: on arrival');
});

test('a click on the menu\'s own "#signin" link is acted on directly, so it adds nothing to the browser\'s history', () => {
  // Through the address, every such click left one more Back press that did nothing. Arrivals from
  // other pages still come through the address, which the test above covers.
  const dir = siteFile('assets/directory/app.js');
  const cal = siteFile('assets/calendar/app.js');
  assert.match(dir, /if \(booted && e\.target\.closest\('a\[href="#signin"\]'\)\) \{ e\.preventDefault\(\); signinFromHash\(\); return; \}/, 'directory: once the page knows who is signed in');
  assert.match(cal, /document\.addEventListener\('click', \(e\) => \{ if \(e\.target\.closest\('a\[href="#signin"\]'\)\) \{ e\.preventDefault\(\); signinFromHash\(\); \} \}\);/, 'calendar');
  // The calendar starts listening in boot, after it knows who is signed in.
  const boot = cal.slice(cal.indexOf('async function boot()'));
  assert.ok(boot.indexOf('await refreshIdentity();') < boot.indexOf(`e.target.closest('a[href="#signin"]')`), 'calendar: after the identity is known');
});

test('a Brother who is signed in and asks for sign-in is told so and stays where he is', () => {
  const dir = siteFile('assets/directory/app.js');
  const fn = dir.slice(dir.indexOf('function signinFromHash()'));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  assert.match(body, /if \(signedIn\(\)\) \{ toast\('You are already signed in\.'\); return; \}/, 'a message and nothing else');
  // It used to switch to the Directory tab and draw it again, which threw away anything typed.
  assert.doesNotMatch(body, /S\.view = /, 'the view is left alone');
  assert.doesNotMatch(body, /render\(\)|closeDrawer\(\)|viewToTop\(\)/, 'nothing is drawn again, closed or scrolled');
});

test('the plain directory address is the directory view, so Back from the visiting Brothers form leaves the form', () => {
  const dir = siteFile('assets/directory/app.js');
  // Only when the address had named the view on screen. A view the page chose by itself, such as
  // My record right after sign-in, is not on the address and is not thrown away by this.
  assert.match(dir, /function fromHash\(was\) \{\s*let v = \(location\.hash \|\| ''\)\.replace\('#', ''\);\s*if \(!v && was && was === S\.view\) v = 'directory';/, 'no "#..." at all reads as the directory');
  assert.match(dir, /window\.addEventListener\('hashchange', \(e\) => \{ if \(booted\) fromHash\(\(new URL\(e\.oldURL\)\.hash \|\| ''\)\.replace\('#', ''\)\); \}\);/, 'the address before the change comes from the event');
  // First load is untouched: the view starts as the directory, and the boot code passes no "was".
  assert.match(dir, /view: VIEWS\.includes\(hashView\) \? hashView : 'directory',/);
  assert.match(dir, /booted = true;\s*fromHash\(\);/);
  assert.match(dir, /if \(VIEWS\.includes\(v\) && v !== S\.view\) \{/, 'only a change of view draws the page again');
});

test('after a visiting Brother sends the form, focus goes to the thank-you heading', () => {
  const dir = siteFile('assets/directory/app.js');
  assert.match(dir, /<h2 tabindex="-1">Thank you, /, 'the heading can take focus');
  const sent = dir.slice(dir.indexOf('S.guest.done = res;'));
  const lines = sent.slice(0, sent.indexOf('return true;'));
  assert.match(lines, /renderGuest\(\);[\s\S]*const thanks = \$\('\.thanks h2', el\.view\);\s*if \(thanks\) \{ thanks\.focus\(\{ preventScroll: true \}\); thanksIntoView\(thanks\); \}/, 'drawn, focused, then brought on screen');
  assert.doesNotMatch(lines, /window\.scrollTo\(\{ top: 0/, 'not the top of the page, which hides it on a small phone');
});

test('the thank-you is brought on screen by one scroll that does not depend on where the page is', () => {
  // Enter pressed the instant focus reaches the Send button catches the page partway through a
  // smooth scroll down to that button. A scroll made only "if the page is below the view" or "if
  // the heading is below the screen" is then skipped, and the page carries on past the thank-you.
  const dir = siteFile('assets/directory/app.js');
  const from = dir.slice(dir.indexOf('function thanksIntoView(heading) {'));
  const body = from.slice(0, from.indexOf('\n}\n'));
  assert.ok(body.length > 200, 'thanksIntoView is there');
  assert.match(body, /let target = Math\.min\(viewTop\(\), lowest\);/, 'the top of the view, or as far down as the page now goes');
  assert.match(body, /const top = box\.top \+ window\.scrollY - target;/, 'where the heading will be, not where it is');
  assert.match(body, /if \(top < navHeight\(\) \|\| top \+ box\.height > window\.innerHeight\) target = /, 'the heading has to end up between the menu bar and the bottom of the screen');
  assert.match(body, /\n  window\.scrollTo\(\{ top: target, behavior: 'auto' \}\);$/, 'the scroll is always made: nothing stands in front of it');
  assert.doesNotMatch(body, /behavior: 'instant'/, 'a jump lets the scroll already on its way add a step after it');
  // The other views keep the old rule: only a reader who had scrolled past the top is brought back.
  assert.match(dir, /function viewToTop\(\) \{\s*const target = viewTop\(\);\s*if \(window\.scrollY > target\) window\.scrollTo\(\{ top: target, behavior: 'auto' \}\);\s*\}/);
});

test('what a visiting Brother has typed is kept while he is away from the form, in the page\'s memory only', () => {
  const dir = siteFile('assets/directory/app.js');
  assert.match(dir, /guest: \{ done: null, typed: \{\} \},/, 'starts empty on every load');
  // Kept field by field as he types, from the visiting Brothers form and no other.
  const from = dir.slice(dir.indexOf('function keepGuest(e) {'));
  const keep = from.slice(0, from.indexOf('\n}\n'));
  assert.match(keep, /if \(!field\.id \|\| !field\.closest \|\| !field\.closest\('#gc-form\[data-kind="guest"\]'\)\) return;\s*S\.guest\.typed\[field\.id\] = field\.type === 'checkbox' \? field\.checked : field\.value;$/);
  assert.match(dir, /document\.addEventListener\('input', \(e\) => \{[^}]*\}[^}]*\}\s*keepGuest\(e\);\s*\}\);/, 'on every keystroke');
  assert.match(dir, /document\.addEventListener\('change', \(e\) => \{ if \(e\.target\.id === 'gc-import'\) readImport\(e\.target\.files\[0\]\); else keepGuest\(e\); \}\);/, 'and on a change the browser makes itself');
  // Put back whenever the form is drawn again: after Back and Forward, and after another tab.
  const drawn = dir.slice(dir.indexOf('function renderGuest() {'));
  const draw = drawn.slice(0, drawn.indexOf('\n}\n'));
  const back = draw.match(/for \(const \[id, value\] of Object\.entries\(G\.typed\)\) \{\s*const field = document\.getElementById\(id\);\s*if \(!field \|\| !el\.view\.contains\(field\)\) continue;\s*if \(field\.type === 'checkbox'\) field\.checked = value; else field\.value = value;\s*\}$/);
  assert.ok(back, 'the last thing renderGuest does to the form');
  // Gone once the form is sent, so "Add another brother" starts with an empty form.
  assert.match(dir, /S\.guest\.done = res;\s*S\.guest\.typed = \{\};\s*renderGuest\(\);/);
  // These are personal details and the form is used on shared devices. Nothing of them may be
  // written where the next person could find it: the page stores one thing, the name used to
  // sign in, and nothing else reaches storage, a cookie or the address.
  assert.doesNotMatch(keep + back[0], /store\.|Storage|cookie|location|history/);
  assert.deepEqual(dir.match(/store\.set\([^)]*\)/g), ["store.set('last-name', name)", "store.set('last-name', name)"]);
  assert.equal(dir.split('localStorage').length - 1, 2, 'localStorage is touched only inside "store"');
  assert.doesNotMatch(dir, /sessionStorage|document\.cookie/);
  assert.doesNotMatch(dir, /S\.guest\.typed[^;\n]*(?:location|history|JSON\.stringify)/);
});

test('the page keeps its top padding when the bar slims down on a scrolled phone', () => {
  // The bar is 35px shorter once a phone page has scrolled. A page whose own top padding followed
  // it got shorter too, scrolled back, and set the bar growing and shrinking without end.
  const css = siteFile('assets/calendar/calendar.css');
  assert.match(css, /\.gc-main \{[^}]*padding-top: var\(--nav-top, var\(--nav-h, 88px\)\);/, 'the page frame uses the bar\'s height at the top of the page');
  assert.match(css, /\.gc \.bar \{ position: sticky; top: var\(--nav-h, 88px\);/, 'the toolbar still sticks under the bar as it is now');
  for (const name of ['directory', 'calendar']) {
    const app = siteFile(`assets/${name}/app.js`);
    const fn = app.slice(app.indexOf('function watchNav()'));
    const body = fn.slice(0, fn.indexOf('\n}\n'));
    assert.match(body, /document\.documentElement\.style\.setProperty\('--nav-h', h\);/, `${name}: --nav-h follows the bar`);
    assert.match(body, /if \(!nav\.classList\.contains\('scrolled'\)\) document\.documentElement\.style\.setProperty\('--nav-top', h\);/, `${name}: --nav-top only while the bar is at full height`);
  }
});

test('on a phone the visiting Brothers form comes up under the slim bar, and the back-to-top button keeps off forms', () => {
  const dir = siteFile('assets/directory/app.js');
  const fn = dir.slice(dir.indexOf('function formIntoView('));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  // The bar is at full height when the scroll starts and slim when it ends. style.css names the
  // room to leave for the slim bar, and the page reads it from there.
  assert.match(body, /const room = parseFloat\(getComputedStyle\(document\.documentElement\)\.scrollPaddingTop\) \|\| navHeight\(\);/);
  assert.match(body, /const target = tabBar\(\)\.getBoundingClientRect\(\)\.top \+ window\.scrollY - room;/);
  assert.match(siteFile('style.css'), /@media \(max-width: 900px\) \{[^}]*html \{ scroll-padding-top: 4\.5rem; \}/, 'style.css: the room for the slim bar');
  // The button floats over the bottom right corner, where a phone form's fields end.
  assert.match(siteFile('assets/directory/directory.css'), /@media \(max-width: 900px\) \{ body:has\(#gc-view #gc-form\) \.back-to-top \{ display: none; \} \}/);
  assert.match(siteFile('directory.html'), /<button id="back-to-top" class="back-to-top"/, 'the button the rule hides');
});
