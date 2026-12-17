// Media contacts: the list of outlets the chapter pitches, for the media team alone. The rules the
// page and the demo share (assets/calendar/contacts.js), then the table, its access rules, and its
// three functions on real Postgres (PGlite).
// Every outlet, address, and number here is made up. The chapter's list is never in this repository.
//   node --test "tests/calendar/contacts.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createDb } from './harness.mjs';
import {
  FIELDS, CONTACT_STATUSES, TIERS, blankContact, checkContact, contactPayload, rowToContact, readContactSheet, parseCsv, sheetText, contactChanges, contactsCsv,
  readStatus, readDate, readTier, readLink, emailsIn, telHref, beatsIn, placesIn, contactMatches, sortContacts
} from '../../assets/calendar/contacts.js';
import { DemoApi } from '../../assets/calendar/api-demo.js';

const CONTACTS = '20261217000100_media_contacts.sql';
const NOW = '2026-12-17T17:00:00Z';
const contact = (over = {}) => JSON.stringify({
  outlet: 'Example Heritage Weekly',
  kind: 'Black-owned newspaper',
  reach: 'Citywide',
  emails: 'editors@heritageweekly.example',
  phone: '212-555-0101',
  website: 'https://heritageweekly.example',
  pitch_notes: 'Community, education, and culture.',
  tier: 'A',
  black_owned: true,
  beats: 'Community, Education',
  status: 'verified',
  checked_on: '2026-11-19',
  check_notes: 'Desk address confirmed.',
  source: 'https://heritageweekly.example/contact',
  ...over
});
const save = (h, who, over = {}, id = null) => h.rpc1(who, 'cal_contact_save', { p_id: id, p: contact(over) });
const names = (h, who) => h.select(who, 'select outlet from public.cal_contacts order by lower(outlet)').then((rows) => rows.map((r) => r.outlet));
const one = (h, outlet) => h.sql('select *, checked_on::text as checked from public.cal_contacts where outlet = $1', [outlet]).then((r) => r[0]);

// ------------------------------------------------------------------ the shared rules

test('contacts: the workbook\'s headings map to fields, and a sheet reads into rows with notes on what was left out', () => {
  const sheet = [
    'Outlet,Ownership/Type,Borough/Reach,Email(s),Phone,Website,Pitch Notes,Priority Tier,Black-Owned/Centric,Beats,X/Twitter,Instagram,Facebook,Verification Status,Date Checked,What Changed,Source,Mail Merge',
    'Example Daily,Local newspaper,Brooklyn,desk@daily.example; tips form,718-555-0102,daily.example,"Community, events",A,TRUE,"Metro, Community",https://x.com/exampledaily,,,Verified,11/19/2026,Desk address confirmed,https://daily.example/contact,x',
    `Sample Radio,Radio,Citywide,${String.fromCharCode(8212)},,not a link,,Tier B,FALSE,Culture,,,,Partly verified,2026-11-19,,,`,
    'Demo TV,TV,Citywide,assign@tv.example,212-555-0104,https://tv.example,,D,,Breaking,,,,Maybe,sometime,,,',
    'example daily,listed again,,,,,,,,,,,,,,,,',
    ',a row with no outlet,,,,,,,,,,,,,,,,'
  ].join('\r\n');
  const read = readContactSheet(parseCsv(sheet));
  assert.equal(read.error, '');
  assert.deepEqual(read.unknown, ['Mail Merge'], 'a column it has no field for is named, not guessed at');
  assert.deepEqual(read.rows[0], {
    outlet: 'Example Daily', kind: 'Local newspaper', reach: 'Brooklyn', emails: 'desk@daily.example; tips form', phone: '718-555-0102',
    website: 'https://daily.example', pitchNotes: 'Community, events', tier: 'A', blackOwned: true, beats: 'Metro, Community',
    x: 'https://x.com/exampledaily', instagram: '', facebook: '', status: 'verified', checkedOn: '2026-11-19',
    checkNotes: 'Desk address confirmed', source: 'https://daily.example/contact'
  });
  // A dash for "none" is empty. A cell that cannot be read is left out of its row, so an import keeps what the list had.
  assert.equal(read.rows[1].emails, '');
  assert.equal('website' in read.rows[1], false);
  assert.equal(read.rows[1].tier, 'B');
  assert.equal(read.rows[1].status, 'partly');
  assert.equal('tier' in read.rows[2] || 'status' in read.rows[2] || 'checkedOn' in read.rows[2], false);
  assert.equal(read.rows.length, 3, 'a second row for the same outlet and a row with no outlet are skipped');
  assert.deepEqual(read.notes, [
    ['Sample Radio', 'website "not a link" is not a link, so it is left out'],
    ['Demo TV', 'tier "D" is not A, B, or C, so it is left out'],
    ['Demo TV', 'status "Maybe" was not understood, so it is left out'],
    ['Demo TV', 'date checked "sometime" could not be read, so it is left out'],
    ['example daily', 'listed twice in the file; the first row is used']
  ]);

  // A sheet with fewer columns carries only those: the payload leaves the rest alone.
  const few = readContactSheet(parseCsv('Outlet,Phone\r\nExample Daily,718-555-0199\r\n'));
  assert.deepEqual(few.rows, [{ outlet: 'Example Daily', phone: '718-555-0199' }]);
  assert.deepEqual(contactPayload(few.rows[0]), { outlet: 'Example Daily', phone: '718-555-0199' });

  // Two columns for one field: the first is read, and the second is named as not used.
  const twice = readContactSheet(parseCsv('Outlet,Notes,Verification Notes,Status,Verified\r\nExample Daily,first,second,Verified,Partly\r\n'));
  assert.deepEqual(twice.rows, [{ outlet: 'Example Daily', checkNotes: 'first', status: 'verified' }]);
  assert.deepEqual(twice.unknown, ['Verification Notes', 'Verified']);

  // The four columns the chapter's re-verified workbook adds, under its own headings and wording.
  const verified = readContactSheet(parseCsv([
    'Outlet,Verification Status,Last Checked,Verification Notes,Source',
    'Example Daily,Verified,2026-11-19,Desk address confirmed.,https://daily.example/contact',
    'Sample Radio,Partly verified,2026-11-19,,',
    'Demo TV,Not confirmed,2026-11-19,No current contact page.,',
    'Placeholder Weekly,Not re-checked,,,'
  ].join('\r\n')));
  assert.deepEqual([verified.unknown, verified.notes], [[], []]);
  assert.deepEqual(verified.rows.map((r) => [r.status, r.checkedOn, r.checkNotes, r.source]), [
    ['verified', '2026-11-19', 'Desk address confirmed.', 'https://daily.example/contact'],
    ['partly', '2026-11-19', '', ''], ['unconfirmed', '2026-11-19', 'No current contact page.', ''], ['unchecked', '', '', '']
  ]);

  assert.match(readContactSheet(parseCsv('Name of paper,Phone\r\nExample Daily,1\r\n')).error, /no Outlet column/);
  assert.match(readContactSheet(parseCsv('Outlet,Phone\r\n')).error, /no rows to import/);
  assert.match(readContactSheet(parseCsv('Outlet,Phone\r\n,718-555-0199\r\n')).error, /no outlets to import/);
  assert.match(readContactSheet(parseCsv('Outlet,Name\r\nA,B\r\n')).error, /more than one Outlet column/);
});

test('contacts: statuses, dates, tiers, links, and phone numbers read the way people write them', () => {
  assert.deepEqual(['Verified', 'verified on site', 'Partly verified', 'Partial', 'Not confirmed', 'Unconfirmed', 'Not re-checked', 'Not checked', '', 'Maybe'].map(readStatus),
    ['verified', 'verified', 'partly', 'partly', 'unconfirmed', 'unconfirmed', 'unchecked', 'unchecked', 'unchecked', null]);
  assert.deepEqual(['2026-11-19', '11/19/2026', '11/19/26', 'Nov 19, 2026', 'November 19 2026', '46345', '', '2026-02-30', '13/45/2026', 'soon'].map(readDate),
    ['2026-11-19', '2026-11-19', '2026-11-19', '2026-11-19', '2026-11-19', '2026-11-19', '', null, null, null]);
  assert.deepEqual(['A', 'b', 'Tier C', 'Priority A', '', 'D', 'AB'].map(readTier), ['A', 'B', 'C', 'A', '', null, null]);
  assert.deepEqual(['https://daily.example/tips', 'daily.example', 'www.daily.example/contact', '', '-', 'not a link', 'javascript:alert(1)', 'ftp://daily.example'].map(readLink),
    ['https://daily.example/tips', 'https://daily.example', 'https://www.daily.example/contact', '', '', null, null, null]);
  assert.deepEqual(emailsIn('desk@daily.example; editor@daily.example (pitches), tips form'), ['desk@daily.example', 'editor@daily.example']);
  assert.deepEqual(['212-555-0104', '(718) 555-0102 ext. 4', '1 646 555 0103', 'call the desk', ''].map(telHref),
    ['tel:+12125550104', 'tel:+17185550102', 'tel:+16465550103', '', '']);
  assert.deepEqual(beatsIn('Metro, Community; Education'), ['Metro', 'Community', 'Education']);
  assert.deepEqual(placesIn('Brooklyn/Citywide'), ['Brooklyn', 'Citywide']);
  assert.deepEqual(TIERS.map((t) => t.key), ['A', 'B', 'C']);
  assert.deepEqual(CONTACT_STATUSES.map((s) => s.key), ['verified', 'partly', 'unconfirmed', 'unchecked']);
});

test('contacts: the list downloads with the workbook\'s headings and imports back unchanged', () => {
  const rows = [
    { ...blankContact(), outlet: 'Example Daily', emails: 'desk@daily.example; tips form', website: 'https://daily.example', pitchNotes: 'Says "pitch by email", then call', tier: 'A', blackOwned: true, status: 'partly', checkedOn: '2026-11-19' },
    { ...blankContact(), outlet: 'Sample Radio, Inc.', beats: 'Culture, Events' }
  ];
  const csv = contactsCsv(rows);
  assert.equal(csv.split('\r\n')[0], 'Outlet,Ownership/Type,Borough/Reach,Email(s),Phone,Website,Pitch Notes,Priority Tier,Black-Owned/Centric,Beats,X/Twitter,Instagram,Facebook,Status,Date Checked,Notes,Source');
  const back = readContactSheet(parseCsv(csv));
  assert.deepEqual(back.unknown, []);
  assert.deepEqual(back.notes, []);
  assert.deepEqual(back.rows, rows.map(({ id, updatedAt, ...r }) => r));

  // A cell a spreadsheet would run as a formula goes out with a single quote in front, the
  // calendar's own rule for its exports, and comes back in without it.
  const risky = [{ ...blankContact(), outlet: 'Example Daily', phone: '+1 212-555-0101', pitchNotes: '=HYPERLINK("https://x.example","click")', beats: '@community', checkNotes: '-5 years on the desk' }];
  const guarded = contactsCsv(risky).split('\r\n')[1];
  assert.equal(guarded, `Example Daily,,,,'+1 212-555-0101,,"'=HYPERLINK(""https://x.example"",""click"")",,FALSE,'@community,,,,Not checked,,'-5 years on the desk,`);
  for (const cell of parseCsv(contactsCsv(risky))[1]) assert.equal(/^[=+\-@]/.test(cell), false, `"${cell}" would run as a formula`);
  assert.deepEqual(readContactSheet(parseCsv(contactsCsv(risky))).rows, risky.map(({ id, updatedAt, ...r }) => r));
});

test('contacts: a CSV reads right whether a spreadsheet saved it as UTF-8 or as Windows text', () => {
  const sheet = `Outlet,Email(s)\r\nCaf\u00e9 Example Paper,${String.fromCharCode(8212)}\r\n`;
  const want = [{ outlet: 'Caf\u00e9 Example Paper', emails: '' }];
  const utf8 = Buffer.from(`\ufeff${sheet}`, 'utf8');
  // The same sheet as Excel's plain "CSV" writes it: one byte for the accent, one for the dash.
  const windows = Buffer.from(sheet.split('').map((ch) => ({ '\u00e9': 0xe9, [String.fromCharCode(8212)]: 0x97 }[ch] ?? ch.charCodeAt(0))));
  assert.equal(windows.includes(0x97) && windows.includes(0xe9), true);
  assert.equal(sheetText(utf8).windows, false);
  assert.deepEqual(readContactSheet(parseCsv(sheetText(utf8).text)).rows, want);
  assert.equal(sheetText(windows).windows, true, 'the page is told, so it can say how the file was read');
  assert.deepEqual(readContactSheet(parseCsv(sheetText(windows).text)).rows, want, 'the dash still reads as "none", and the accent survives');
  // What the page passes is an ArrayBuffer.
  assert.deepEqual(readContactSheet(parseCsv(sheetText(utf8.buffer.slice(utf8.byteOffset, utf8.byteOffset + utf8.byteLength)).text)).rows, want);
  assert.deepEqual(sheetText(Buffer.from('Outlet,Phone\r\nExample Daily,718-555-0102\r\n')), { text: 'Outlet,Phone\r\nExample Daily,718-555-0102\r\n', windows: false }, 'plain letters and digits are UTF-8 already');
});

test('contacts: searching and filtering, and Tier A first', () => {
  const list = [
    { ...blankContact(), outlet: 'Sample Queens Ledger', reach: 'Queens', tier: 'C', beats: 'Community, Events' },
    { ...blankContact(), outlet: 'Example Heritage Weekly', reach: 'Citywide', tier: 'A', blackOwned: true, beats: 'Community, Education', status: 'verified', pitchNotes: 'Pitch the desk by email.' },
    { ...blankContact(), outlet: 'Demo Schools Report', reach: 'Citywide', beats: 'Education' },
    { ...blankContact(), outlet: 'Another Example Paper', reach: 'Brooklyn/Citywide', tier: 'A', beats: 'Community' }
  ];
  assert.deepEqual(sortContacts(list).map((c) => c.outlet), ['Another Example Paper', 'Example Heritage Weekly', 'Sample Queens Ledger', 'Demo Schools Report']);
  const found = (f) => list.filter((c) => contactMatches(c, f)).map((c) => c.outlet);
  assert.deepEqual(found({}), list.map((c) => c.outlet));
  assert.deepEqual(found({ q: 'education citywide' }), ['Example Heritage Weekly', 'Demo Schools Report'], 'every word has to appear');
  assert.deepEqual(found({ q: 'DESK' }), ['Example Heritage Weekly'], 'pitch notes are searched, whatever the capitals');
  assert.deepEqual(found({ tier: 'A' }), ['Example Heritage Weekly', 'Another Example Paper']);
  assert.deepEqual(found({ place: 'Brooklyn' }), ['Another Example Paper']);
  assert.deepEqual(found({ place: 'Citywide' }), ['Example Heritage Weekly', 'Demo Schools Report', 'Another Example Paper']);
  assert.deepEqual(found({ beat: 'education' }), ['Example Heritage Weekly', 'Demo Schools Report']);
  assert.deepEqual(found({ black: true }), ['Example Heritage Weekly']);
  assert.deepEqual(found({ status: 'unchecked', tier: 'C' }), ['Sample Queens Ledger']);
});

// ------------------------------------------------------------------ the database

test('contacts: the migration adds one table to a calendar already in use and changes nothing else', async () => {
  const before = readdirSync(new URL('../../supabase/migrations/', import.meta.url)).filter((f) => f.endsWith('.sql') && f < CONTACTS);
  const h = await createDb({ migrations: before });
  await h.setNow(NOW);
  const staff = await h.staff();
  const chair = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const tables = () => h.sql(`select table_name from information_schema.tables where table_schema = 'public' order by table_name`).then((r) => r.map((x) => x.table_name));
  const counts = async () => Object.fromEntries(await Promise.all(['cal_posts', 'cal_members', 'cal_staff', 'cal_requests', 'cal_events'].map(async (t) => [t, (await h.sql(`select count(*)::int as n from public.${t}`))[0].n])));
  const had = await tables(), held = await counts();
  assert.equal(had.includes('cal_contacts'), false);
  await assert.rejects(() => save(h, staff), /cal_contact_save/, 'before the migration there is no such function');

  await h.migrate(CONTACTS);
  assert.deepEqual(await tables(), [...had, 'cal_contacts'].sort());
  assert.deepEqual(await counts(), held, 'no post, sign-in, request, or event changed');
  assert.deepEqual(await names(h, staff), [], 'the list starts empty: the contacts come in through the page');
  const saved = await save(h, staff);
  assert.equal(saved.outlet, 'Example Heritage Weekly');
  assert.deepEqual(await names(h, chair), []);
  // The file holds no contact of its own.
  const sql = readFileSync(new URL(`../../supabase/migrations/${CONTACTS}`, import.meta.url), 'utf8');
  assert.equal(/insert into public\.cal_contacts[^;]*values\s*\(\s*'/i.test(sql), false, 'the migration seeds no outlet');
});

test('contacts: only the media team reads the list, and no one writes to the table directly', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  const staff = await h.staff();
  const second = await h.staff('Jessy Dwyer');
  const chair = await h.chair('Farid Adenuga', 'Social & Fundraising');
  const shooter = await h.mediaBrother('Chris Gooding');
  const bro = await h.member('Tyler Ware');
  const saved = await save(h, staff);

  assert.deepEqual(await names(h, staff), ['Example Heritage Weekly']);
  assert.deepEqual(await names(h, second), ['Example Heritage Weekly'], 'every media team login reads it');
  for (const [who, label] of [[chair, 'a chair'], [shooter, 'a Brother on the media committee'], [bro, 'a brother']]) {
    assert.deepEqual(await names(h, who), [], `${label} sees no contact`);
    await assert.rejects(() => save(h, who, { outlet: 'Sneaky Outlet' }), { message: 'Only the media team can do that.' }, `${label} cannot add one`);
    await assert.rejects(() => save(h, who, { phone: '000' }, saved.id), { message: 'Only the media team can do that.' }, `${label} cannot change one`);
    await assert.rejects(() => h.rpc(who, 'cal_contact_delete', { p_id: saved.id }), { message: 'Only the media team can do that.' }, `${label} cannot remove one`);
    await assert.rejects(() => h.rpc(who, 'cal_contacts_import', { p_rows: JSON.stringify([{ outlet: 'Sneaky Outlet' }]) }), { message: 'Only the media team can do that.' }, `${label} cannot import`);
  }
  // A visitor has no sign-in at all: the table and the functions are closed to him.
  await assert.rejects(() => names(h, null), /permission denied/);
  await assert.rejects(() => save(h, null, { outlet: 'Sneaky Outlet' }), /permission denied/);
  await assert.rejects(() => h.rpc(null, 'cal_contact_delete', { p_id: saved.id }), /permission denied/);
  await assert.rejects(() => h.rpc(null, 'cal_contacts_import', { p_rows: '[]' }), /permission denied/);

  // The table takes no direct write from any sign-in, the media team's included: the functions are the only way in.
  for (const who of [staff, chair, bro]) {
    await assert.rejects(() => h.select(who, `insert into public.cal_contacts (outlet) values ('Straight In')`), /permission denied/);
    await assert.rejects(() => h.select(who, `update public.cal_contacts set phone = '000'`), /permission denied/);
    await assert.rejects(() => h.select(who, 'delete from public.cal_contacts'), /permission denied/);
  }
  // The helpers behind the functions cannot be called on their own.
  for (const call of [`select cal_private.contact_link('daily.example', 'website')`, `select cal_private.contact_text('x', 5, 'type')`]) {
    for (const who of [staff, bro, null]) await assert.rejects(() => h.select(who, call), /permission denied/);
  }
  assert.deepEqual(await names(h, staff), ['Example Heritage Weekly'], 'nothing changed');
  assert.equal((await one(h, 'Example Heritage Weekly')).phone, '212-555-0101');
});

test('contacts: saving tidies a contact, says what is wrong in plain words, and keeps one row per outlet', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  const staff = await h.staff();
  const second = await h.staff('Jessy Dwyer');

  const made = await save(h, staff, { outlet: '  Example   Heritage Weekly ', website: 'heritageweekly.example/contact', x_url: 'x.com/heritageweekly', tier: 'a', black_owned: 'TRUE', emails: ' editors@heritageweekly.example ;  tips form ' });
  let row = await one(h, 'Example Heritage Weekly');
  assert.equal(row.id, made.id);
  assert.equal(row.website, 'https://heritageweekly.example/contact', 'a bare address gets https:// in front');
  assert.equal(row.x_url, 'https://x.com/heritageweekly');
  assert.equal(row.tier, 'A');
  assert.equal(row.black_owned, true);
  assert.equal(row.emails, 'editors@heritageweekly.example ; tips form');
  assert.equal(row.status, 'verified');
  assert.equal(row.checked, '2026-11-19');
  assert.equal(row.updated_by, staff.id);
  assert.equal(row.updated_at.toISOString(), '2026-12-17T17:00:00.000Z');
  assert.equal(row.created_at.toISOString(), '2026-12-17T17:00:00.000Z');

  // A change carries only what it changes. The row remembers who saved it last and when it began.
  await h.setNow('2026-12-18T15:00:00Z');
  await h.rpc1(second, 'cal_contact_save', { p_id: made.id, p: JSON.stringify({ phone: '212-555-0199', status: 'partly', checked_on: '2026-12-18', emails: String.fromCharCode(8212) }) });
  row = await one(h, 'Example Heritage Weekly');
  assert.equal(row.phone, '212-555-0199');
  assert.equal(row.status, 'partly');
  assert.equal(row.checked, '2026-12-18');
  assert.equal(row.emails, null, 'a dash for "none" is stored as empty');
  assert.equal(row.website, 'https://heritageweekly.example/contact', 'a field the change leaves out stays');
  assert.equal(row.pitch_notes, 'Community, education, and culture.');
  assert.equal(row.updated_by, second.id);
  assert.equal(row.updated_at.toISOString(), '2026-12-18T15:00:00.000Z');
  assert.equal(row.created_at.toISOString(), '2026-12-17T17:00:00.000Z');

  // Saving it again as it is writes nothing: the row keeps who changed it last, and when.
  await h.setNow('2026-12-19T15:00:00Z');
  const again = await h.rpc1(staff, 'cal_contact_save', { p_id: made.id, p: JSON.stringify({ phone: ' 212-555-0199 ', status: 'partly', website: 'heritageweekly.example/contact', tier: 'a', black_owned: true }) });
  assert.equal(again.id, made.id);
  row = await one(h, 'Example Heritage Weekly');
  assert.deepEqual([row.updated_by, row.updated_at.toISOString()], [second.id, '2026-12-18T15:00:00.000Z'], 'nothing differed, so nothing was written');
  await h.rpc1(staff, 'cal_contact_save', { p_id: made.id, p: JSON.stringify({ phone: '212-555-0198' }) });
  row = await one(h, 'Example Heritage Weekly');
  assert.deepEqual([row.phone, row.updated_by, row.updated_at.toISOString()], ['212-555-0198', staff.id, '2026-12-19T15:00:00.000Z']);
  await h.setNow('2026-12-18T15:00:00Z');

  // A new contact with nothing but a name is "not checked", with no tier.
  const bare = await h.rpc1(staff, 'cal_contact_save', { p_id: null, p: JSON.stringify({ outlet: 'Sample Radio' }) });
  assert.deepEqual([bare.status, bare.tier, bare.black_owned, bare.checked_on], ['unchecked', null, false, null]);

  const refused = [
    [{ outlet: ' ' }, 'Give the outlet a name.'],
    [{ outlet: 'X' }, 'Give the outlet a name.'],
    [{ outlet: 'x'.repeat(121) }, "Keep the outlet's name to 120 characters."],
    [{ outlet: 'New Outlet', kind: 'x'.repeat(121) }, 'Keep the type to 120 characters.'],
    [{ outlet: 'New Outlet', emails: 'x'.repeat(301) }, 'Keep the email addresses to 300 characters.'],
    [{ outlet: 'New Outlet', pitch_notes: 'x'.repeat(1001) }, 'Keep the pitch notes to 1000 characters.'],
    [{ outlet: 'New Outlet', check_notes: 'x'.repeat(2001) }, 'Keep the notes from the check to 2000 characters.'],
    [{ outlet: 'New Outlet', website: 'not a link' }, 'The website must be a link, like https://example.org.'],
    [{ outlet: 'New Outlet', website: 'javascript:alert(1)' }, 'The website must be a link, like https://example.org.'],
    [{ outlet: 'New Outlet', instagram_url: 'ftp://example.org' }, 'The Instagram link must be a link, like https://example.org.'],
    [{ outlet: 'New Outlet', tier: 'D' }, 'The tier is A, B, or C.'],
    [{ outlet: 'New Outlet', status: 'maybe' }, 'Choose a status from the list.'],
    [{ outlet: 'New Outlet', checked_on: '11/19/2026' }, 'Write the date checked as 2026-11-19.'],
    [{ outlet: 'New Outlet', checked_on: '2026-02-30' }, 'Write the date checked as 2026-11-19.'],
    [{ outlet: 'New Outlet', checked_on: '2027-03-01' }, 'The date checked is in the future.'],
    [{ outlet: 'EXAMPLE heritage weekly' }, 'EXAMPLE heritage weekly is already on the list.']
  ];
  for (const [over, message] of refused) await assert.rejects(() => save(h, staff, over), { message }, JSON.stringify(over).slice(0, 60));
  await assert.rejects(() => h.rpc(staff, 'cal_contact_save', { p_id: null, p: '"a string"' }), { message: 'Fill in the form.' });
  // Renaming a contact onto another one's name is refused; keeping its own name, in other capitals, is fine.
  await assert.rejects(() => h.rpc(staff, 'cal_contact_save', { p_id: bare.id, p: JSON.stringify({ outlet: 'example heritage weekly' }) }), { message: 'example heritage weekly is already on the list.' });
  await h.rpc1(staff, 'cal_contact_save', { p_id: bare.id, p: JSON.stringify({ outlet: 'SAMPLE Radio' }) });
  assert.deepEqual(await names(h, staff), ['Example Heritage Weekly', 'SAMPLE Radio'], 'nothing that was refused got in');

  // The page's own check says the same things the database does.
  const page = (c) => checkContact({ ...blankContact(), ...c }, '2026-12-18')[0];
  assert.equal(page({ outlet: 'X' }), 'Give the outlet a name.');
  assert.equal(page({ outlet: 'x'.repeat(121) }), "Keep the outlet's name to 120 characters.");
  assert.equal(page({ outlet: 'New Outlet', kind: 'x'.repeat(121) }), 'Keep the type to 120 characters.');
  assert.equal(page({ outlet: 'New Outlet', website: 'not a link' }), 'The website must be a link, like https://example.org.');
  assert.equal(page({ outlet: 'New Outlet', instagram: 'ftp://example.org' }), 'The Instagram link must be a link, like https://example.org.');
  assert.equal(page({ outlet: 'New Outlet', tier: 'D' }), 'The tier is A, B, or C.');
  assert.equal(page({ outlet: 'New Outlet', status: 'maybe' }), 'Choose a status from the list.');
  assert.equal(page({ outlet: 'New Outlet', checkedOn: '11/19/2026' }), 'Write the date checked as 2026-11-19.');
  assert.equal(page({ outlet: 'New Outlet', checkedOn: '2027-03-01' }), 'The date checked is in the future.');
  assert.equal(page({ outlet: 'New Outlet', website: 'daily.example', tier: 'B', status: 'verified', checkedOn: '2026-12-18' }), '');
  // The page counts a long field the way it prints it (1,000); the database prints 1000. Both refuse it.
  assert.match(page({ outlet: 'New Outlet', pitchNotes: 'x'.repeat(1001) }), /^Keep the pitch notes to 1,000 characters\.$/);

  // Removing one. A second try says it is gone.
  await h.rpc(staff, 'cal_contact_delete', { p_id: bare.id });
  assert.deepEqual(await names(h, staff), ['Example Heritage Weekly']);
  await assert.rejects(() => h.rpc(staff, 'cal_contact_delete', { p_id: bare.id }), { message: 'That contact is no longer on the list.' });
  await assert.rejects(() => h.rpc(staff, 'cal_contact_save', { p_id: bare.id, p: JSON.stringify({ phone: '1' }) }), { message: 'That contact is no longer on the list.' });
});

test('contacts: an import adds new outlets, updates the ones on the list, and saves nothing when a row is bad', async () => {
  const h = await createDb();
  await h.setNow(NOW);
  const staff = await h.staff();
  const first = await save(h, staff);
  const rows = (list) => ({ p_rows: JSON.stringify(list) });

  // Rows as the page sends them, from a sheet read by the shared rules.
  const sheet = readContactSheet(parseCsv([
    'Outlet,Email(s),Phone,Priority Tier,Status,Date Checked',
    'example heritage weekly,news@heritageweekly.example,,B,Partly verified,12/01/2026',
    'Sample Borough Paper,desk@boroughpaper.example,718-555-0102,A,Verified,2026-12-01',
    'Demo City Radio,tips@cityradio.example,,,,'
  ].join('\r\n')));
  const done = await h.rpc1(staff, 'cal_contacts_import', rows(sheet.rows.map(contactPayload)));
  assert.deepEqual(done, { added: 2, updated: 1, unchanged: 0 });
  assert.deepEqual(await names(h, staff), ['Demo City Radio', 'Example Heritage Weekly', 'Sample Borough Paper'], 'the outlet on the list keeps its own spelling');
  const kept = await one(h, 'Example Heritage Weekly');
  assert.equal(kept.id, first.id);
  assert.deepEqual([kept.emails, kept.tier, kept.status, kept.checked], ['news@heritageweekly.example', 'B', 'partly', '2026-12-01']);
  assert.equal(kept.phone, null, 'an empty cell in a column the sheet has clears the field');
  assert.equal(kept.website, 'https://heritageweekly.example', 'a column the sheet lacks leaves its field alone');
  assert.equal(kept.pitch_notes, 'Community, education, and culture.');
  assert.deepEqual([(await one(h, 'Demo City Radio')).status, (await one(h, 'Demo City Radio')).tier], ['unchecked', null]);

  // The same sheet again changes nothing: no row is written, and each keeps when it was last changed.
  const stamps = () => h.sql('select outlet, updated_at, updated_by from public.cal_contacts order by outlet').then((r) => JSON.stringify(r));
  const before = await stamps();
  const second = await h.staff('Jessy Dwyer');
  await h.setNow('2026-12-20T17:00:00Z');
  assert.deepEqual(await h.rpc1(second, 'cal_contacts_import', rows(sheet.rows.map(contactPayload))), { added: 0, updated: 0, unchanged: 3 });
  assert.equal(await stamps(), before);
  // One cell differs: that row alone is written.
  const edited = sheet.rows.map((r) => (r.outlet === 'Demo City Radio' ? { ...r, phone: '646-555-0103' } : r));
  assert.deepEqual(await h.rpc1(second, 'cal_contacts_import', rows(edited.map(contactPayload))), { added: 0, updated: 1, unchanged: 2 });
  const radio = await one(h, 'Demo City Radio');
  assert.deepEqual([radio.phone, radio.updated_by, radio.updated_at.toISOString()], ['646-555-0103', second.id, '2026-12-20T17:00:00.000Z']);
  assert.equal((await one(h, 'Sample Borough Paper')).updated_by, staff.id);
  await h.rpc1(staff, 'cal_contact_save', { p_id: radio.id, p: JSON.stringify({ phone: '' }) });
  await h.setNow(NOW);

  // The page's own forecast of an import says the same: which fields a row would change.
  const onList = (await h.select(staff, 'select to_jsonb(t) as row from public.cal_contacts t order by outlet')).map((r) => rowToContact(r.row));
  const byName = new Map(onList.map((c) => [c.outlet.toLowerCase(), c]));
  assert.deepEqual(sheet.rows.map((r) => contactChanges(byName.get(r.outlet.toLowerCase()), r)), [[], [], []], 'the sheet just imported would change nothing');
  assert.deepEqual(contactChanges(byName.get('example heritage weekly'), { outlet: 'EXAMPLE HERITAGE WEEKLY', emails: 'editors@heritageweekly.example', phone: '212-555-0101', tier: 'B', status: 'verified', blackOwned: false, website: 'https://heritageweekly.example' }),
    ['Email(s)', 'Phone', 'Black-Owned/Centric', 'Status'], 'the name is never a change, and a field that matches is not one either');

  // What the database reads back is what the page shows.
  // to_jsonb gives each row the way the Data API sends it: a date as 2026-12-01, not a Date.
  const shown = (await h.select(staff, 'select to_jsonb(t) as row from public.cal_contacts t order by outlet')).map((r) => rowToContact(r.row));
  assert.deepEqual(shown.map((c) => [c.outlet, c.tier, c.status, c.checkedOn]), [
    ['Demo City Radio', '', 'unchecked', ''], ['Example Heritage Weekly', 'B', 'partly', '2026-12-01'], ['Sample Borough Paper', 'A', 'verified', '2026-12-01']
  ]);
  assert.deepEqual(Object.keys(shown[0]).sort(), [...FIELDS.map((f) => f.key), 'id', 'updatedAt'].sort());

  // One bad row stops the import, names itself, and leaves the list as it was.
  await assert.rejects(
    () => h.rpc(staff, 'cal_contacts_import', rows([{ outlet: 'Placeholder TV 9', tier: 'A' }, { outlet: 'Broken Row', website: 'not a link' }])),
    { message: 'Row 2 (Broken Row): The website must be a link, like https://example.org.' });
  await assert.rejects(() => h.rpc(staff, 'cal_contacts_import', rows([{ outlet: 'Placeholder TV 9' }, { phone: '212-555-0104' }])), { message: 'Row 2 (no outlet name): Give the outlet a name.' });
  await assert.rejects(() => h.rpc(staff, 'cal_contacts_import', rows([{ outlet: 'Placeholder TV 9' }, 'a string'])), { message: 'Row 2 (no outlet name): This row is not a contact.' });
  assert.deepEqual(await names(h, staff), ['Demo City Radio', 'Example Heritage Weekly', 'Sample Borough Paper']);

  await assert.rejects(() => h.rpc(staff, 'cal_contacts_import', rows([])), { message: 'Nothing to import.' });
  await assert.rejects(() => h.rpc(staff, 'cal_contacts_import', { p_rows: '{"outlet":"Not a list"}' }), { message: 'Nothing to import.' });
  await assert.rejects(() => h.rpc(staff, 'cal_contacts_import', rows(Array.from({ length: 501 }, (_, i) => ({ outlet: `Outlet ${i}` })))), { message: 'Import at most 500 rows at a time.' });

  // The same outlet twice in one import: the second row updates the first.
  assert.deepEqual(await h.rpc1(staff, 'cal_contacts_import', rows([{ outlet: 'Placeholder TV 9', tier: 'A' }, { outlet: 'placeholder tv 9', phone: '212-555-0104' }])), { added: 1, updated: 1, unchanged: 0 });
  const tv = await one(h, 'Placeholder TV 9');
  assert.deepEqual([tv.tier, tv.phone], ['A', '212-555-0104']);
});

// ------------------------------------------------------------------ the demo

test('contacts: the demo keeps the same rules, and its sample outlets are made up', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ json: async () => [] });
  try {
    const api = new DemoApi();
    await api.init();
    api.setRole('staff');
    const sample = await api.contacts();
    assert.ok(sample.length >= 5);
    for (const c of sample) {
      for (const address of emailsIn(c.emails)) assert.match(address, /\.example$/, `${c.outlet}: a made-up address`);
      if (c.website) assert.match(new URL(c.website).hostname, /\.example$/, `${c.outlet}: a made-up website`);
      if (c.phone) assert.match(c.phone, /^\d{3}-555-01\d\d$/, `${c.outlet}: a number kept for fiction`);
      assert.equal(checkContact(c)[0], '', `${c.outlet} passes the page's own check`);
    }
    for (const role of ['chair', 'media', 'member', 'visitor']) {
      api.setRole(role);
      assert.deepEqual(await api.contacts(), [], `${role} gets no contact`);
      await assert.rejects(() => api.saveContact({ outlet: 'Sneaky Outlet' }), { message: 'Only the media team can do that.' });
      await assert.rejects(() => api.deleteContact(sample[0].id), { message: 'Only the media team can do that.' });
      await assert.rejects(() => api.importContacts([{ outlet: 'Sneaky Outlet' }]), { message: 'Only the media team can do that.' });
    }
    api.setRole('staff');
    const made = await api.saveContact({ ...blankContact(), outlet: 'New Example Outlet', website: 'newoutlet.example', tier: 'b' });
    assert.deepEqual([made.website, made.tier, made.status], ['https://newoutlet.example', 'B', 'unchecked']);
    await assert.rejects(() => api.saveContact({ ...blankContact(), outlet: 'new example outlet' }), { message: 'new example outlet is already on the list.' });
    await assert.rejects(() => api.saveContact({ ...blankContact(), outlet: 'Another Outlet', website: 'not a link' }), { message: 'The website must be a link, like https://example.org.' });
    const changed = await api.saveContact({ id: made.id, phone: '212-555-0188' });
    assert.deepEqual([changed.outlet, changed.phone, changed.website], ['New Example Outlet', '212-555-0188', 'https://newoutlet.example'], 'a field the change leaves out stays');
    assert.deepEqual(await api.importContacts([{ outlet: 'NEW EXAMPLE OUTLET', tier: 'A' }, { outlet: 'Imported Example' }]), { added: 1, updated: 1, unchanged: 0 });
    // The same rows again change nothing, even at the same moment on the clock.
    const stamped = JSON.stringify(await api.contacts());
    assert.deepEqual(await api.importContacts([{ outlet: 'new example outlet', tier: 'a' }, { outlet: 'Imported Example' }]), { added: 0, updated: 0, unchanged: 2 });
    assert.equal(JSON.stringify(await api.contacts()), stamped);
    await assert.rejects(() => api.importContacts([{ outlet: 'Fine Outlet' }, 'a string']), { message: 'Row 2 (no outlet name): This row is not a contact.' });
    assert.equal((await api.contacts()).find((c) => c.id === made.id).outlet, 'New Example Outlet', 'the outlet on the list keeps its own spelling');
    const count = (await api.contacts()).length;
    await assert.rejects(() => api.importContacts([{ outlet: 'Fine Outlet' }, { outlet: 'Broken Row', website: 'not a link' }]), { message: 'Row 2 (Broken Row): The website must be a link, like https://example.org.' });
    assert.equal((await api.contacts()).length, count, 'a bad row saves nothing');
    await api.deleteContact(made.id);
    await assert.rejects(() => api.deleteContact(made.id), { message: 'That contact is no longer on the list.' });
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.localStorage;
  }
});
