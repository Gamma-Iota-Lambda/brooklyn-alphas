// Live mode, end to end in a real browser, against a local stand-in for Supabase
// (live-server.mjs) that runs the real migration, seed, row level security, and storage policies.
//
// A visitor sees only the sign-in prompt. The media team creates a login and claims it with the
// media code. The story starts on a database that has not run the events migration yet, because
// the page can go out a little before it: posts work and nothing about events shows. Then the
// migration runs and the media team adds an event that needs coverage. A brother joins on his phone
// and can only view: he sees the event, and the database refuses his writes. The media team makes
// him a committee chair; he sends a request with a photo and a PDF attached, answers a question by
// swapping a file, and sees it approved. The media team opens his files. He adds his committee's
// event and asks for photos. The media team puts him on the media committee and assigns him an
// event and a post, and he finds both under Assigned to me. He signs in on a laptop, which signs
// out the phone. The media team resets his PIN, makes him a viewer again, and finally removes him:
// his event stays and his assignments go.
// The home page's Sign in menu opens the calendar's sign-in panel. Last, the media team connects Instagram
// and Threads through the real Edge Function (with Meta simulated), matches a post by hand, refreshes,
// and disconnects.
//
//   npm install --no-save @electric-sql/pglite@0.5.8 playwright@1.56.0
//   npx playwright install chromium   (once)
//   node tests/calendar/live-smoke.mjs
//
// Optional: SCREENSHOTS=dir saves screenshots along the way.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLiveServer } from './live-server.mjs';
import { CHAPTER_CODE, MEDIA_CODE } from './harness.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = process.env.SCREENSHOTS || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const DESKTOP = { width: 1366, height: 900 };
const PHONE = { width: 390, height: 844 };
const PHOTO = { name: 'chapter-flyer.png', mimeType: 'image/png', buffer: readFileSync(join(root, 'gil-crest.png')) };
const PDF = { name: 'run of show.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n') };
const NOTE = { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a photo') };
// The events migration, and every migration before it.
const EVENTS = '20261213000100_calendar_events.sql';
const BEFORE_EVENTS = readdirSync(join(root, 'supabase', 'migrations')).filter((f) => f.endsWith('.sql') && f < EVENTS);
const NOT_A_CHAIR = 'Events are added by committee chairs and the media team. Ask your chair to add it, or ask the media team to set you up as a chair.';

const nyDate = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d);
};
const step = (s) => console.log('·', s);

const server = await startLiveServer({ port: 5181, migrations: BEFORE_EVENTS });
const browser = await chromium.launch();
const errors = [];
const opened = [];

async function open(name, viewport, path = '/calendar.html') {
  const ctx = await browser.newContext({ viewport, timezoneId: 'America/New_York', acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${name}: ${m.text()}`);
  });
  // Nothing outside this machine is asked for. The home page embeds the newsletter from another
  // host; that and anything like it is dropped. Fonts and the tag manager get an empty answer.
  await page.route((url) => url.hostname !== 'localhost', (r) => r.abort());
  await page.route(/fonts\.googleapis\.com|fonts\.gstatic\.com|googletagmanager\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  opened.push({ name, page });
  await page.goto(`${server.origin}${path}`);
  if (path.startsWith('/calendar')) await ready(page);
  return { ctx, page };
}
const ready = (page) => page.waitForFunction(() => !/Opening the 2026-2027 calendar/.test(document.querySelector('#gc-view')?.textContent || ''));

// On a failure, show what each page was displaying so the failure explains itself.
process.on('uncaughtException', async (e) => {
  console.error(e);
  for (const x of opened) {
    const text = await x.page.evaluate(() => (document.querySelector('.gc-main') || document.body)?.innerText || '').catch(() => '');
    console.error(`\n--- ${x.name}\n${text.replace(/\n{2,}/g, '\n').slice(0, 1200)}`);
  }
  if (errors.length) console.error('errors:\n' + errors.join('\n'));
  process.exit(1);
});

const D = (page) => page.locator('#gc-drawer');
const toast = async (page, re) => {
  await page.waitForFunction((src) => {
    const t = document.querySelector('#gc-toast');
    return t && !t.hidden && new RegExp(src).test(t.textContent);
  }, re.source, { timeout: 8000 });
};
// A form's message: at the end of the form, or in a place of its own beside the field (where).
const formError = async (page, re, where = '#gc-form-err') => {
  await page.waitForFunction(([src, sel]) => { const p = document.querySelector(sel); return !!p && !p.hidden && new RegExp(src).test(p.textContent); }, [re.source, where], { timeout: 8000 });
};
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: `${SHOTS}/live-${name}.png` }); } };
const one = async (sql, params) => (await server.sql(sql, params))[0];
const reload = async (page) => { await page.reload(); await ready(page); };
const closed = (page) => page.waitForSelector('#gc-drawer', { state: 'hidden' });
// Asks the Data API directly from the page, with the page's own session when it has one.
const ask = (page, calls) => page.evaluate(async (list) => {
  const saved = JSON.parse(localStorage.getItem('gilcal.auth') || 'null');
  const headers = { apikey: 'sb_publishable_test', 'Content-Type': 'application/json', Prefer: 'return=representation' };
  if (saved) headers.Authorization = `Bearer ${saved.access_token}`;
  const out = [];
  for (const [method, path, body] of list) {
    const r = await fetch(`/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    out.push({ status: r.status, body: await r.json().catch(() => null) });
  }
  return out;
}, calls);

// ------------------------------------------------------------------ visitors
step('a visitor sees only the sign-in prompt, and no calendar data is read');
const visitor = await open('visitor', DESKTOP);
const visitorReads = [];
visitor.page.on('request', (r) => { if (/\/rest\/v1\/cal_(posts|requests|events|assignments)/.test(r.url())) visitorReads.push(r.url()); });
await reload(visitor.page);
await visitor.page.waitForSelector('.empty h2:has-text("Sign in to see the calendar")');
assert.equal(await visitor.page.locator('#gc-bar').isHidden(), true, 'no tabs or filters for visitors');
assert.equal(await visitor.page.locator('#gc-actions a[href="directory.html"]').count(), 0, 'the link to the directory waits for a sign-in');
assert.equal(await visitor.page.locator('#main-nav .nav-dropdown-menu a[href="directory.html"]').count(), 1, 'the site menu carries it for everyone');
assert.equal(visitorReads.length, 0, 'the page does not even ask for posts, events, or assignments');

step('the home page has a Sign in menu whose Content Calendar item opens the sign-in panel');
const home = await open('home', DESKTOP, '/index.html');
assert.equal(await home.page.locator('#main-nav a.nav-signin').getAttribute('href'), 'directory.html#signin', 'the button itself opens the Brother Directory sign-in');
await home.page.locator('#main-nav .nav-account').hover();
await home.page.locator('#main-nav .nav-account-menu a[href="calendar.html#signin"]').click();
await home.page.waitForURL(/calendar\.html/);
await ready(home.page);
await home.page.waitForSelector('#gc-drawer:not([hidden]) .modes');
assert.equal(new URL(home.page.url()).hash, '#calendar', 'the #signin hash is gone and the view on screen is named instead');
await home.ctx.close();

// ------------------------------------------------------------------ media team
step('the media team creates a login and claims it with the media code');
const media = await open('media', DESKTOP);
await media.page.locator('#gc-actions').getByRole('button', { name: 'Sign in' }).click();
await media.page.locator('.modes .seg', { hasText: 'Media team' }).click();
await media.page.fill('#s-email', 'eugene@example.org');
await media.page.fill('#s-password', 'black and gold 1906');
await D(media.page).getByRole('button', { name: 'Create login' }).click();
await media.page.waitForSelector('#s-staff-name');
await media.page.fill('#s-staff-name', 'Eugene Aiken');
await media.page.fill('#s-media-code', 'not the code');
await D(media.page).getByRole('button', { name: 'Join the media team' }).click();
await formError(media.page, /media code is not right/);
await media.page.fill('#s-media-code', MEDIA_CODE.toUpperCase());
await D(media.page).getByRole('button', { name: 'Join the media team' }).click();
await toast(media.page, /Signed in as Eugene Aiken/);
await media.page.waitForSelector('.who:has-text("Eugene Aiken")');
assert.equal(await media.page.locator('#gc-actions a.btn[href="directory.html"]').innerText(), 'Brother directory');

step('the media team sees the full seeded calendar, with no Facebook anywhere');
await media.page.locator('.tab', { hasText: 'Agenda' }).click();
await media.page.check('#gc-past');
await media.page.waitForFunction(() => document.querySelectorAll('#gc-view .row').length === 128);

step('the media team adds a post and changes its status');
await media.page.getByRole('button', { name: 'Add post' }).first().click();
assert.equal(await media.page.locator('input[name="p-platforms"][value="facebook"]').count(), 0, 'Facebook is not offered');
await media.page.fill('#p-title', 'Live smoke post');
await media.page.fill('#p-date', nyDate(25));
await media.page.fill('#p-caption', 'Caption for brothers');
await D(media.page).getByRole('button', { name: 'Add to calendar' }).click();
await toast(media.page, /Post added/);
const staffUser = [...server.users.values()].find((u) => u.email === 'eugene@example.org');
const post = await one(`select id, updated_by, platforms from public.cal_posts where title = 'Live smoke post'`);
assert.equal(post.updated_by, staffUser.id);
assert.deepEqual(post.platforms, ['instagram', 'threads']);
await media.page.locator('.row', { hasText: 'Live smoke post' }).click();
await media.page.selectOption('#gc-quick-status', 'ready');
await toast(media.page, /Marked ready/);
assert.equal((await one('select status from public.cal_posts where id = $1', [post.id])).status, 'ready');
assert.equal(await D(media.page).locator('#gc-assigned').count(), 0, 'no Assigned to block before the database has assignments');
await media.page.keyboard.press('Escape');

// ------------------------------------------------------------------ events: before and after the migration
step('before the events migration runs, the page offers nothing about events and nothing breaks');
assert.equal(await one(`select to_regclass('public.cal_events') as t`).then((r) => r.t), null, 'this database has no events yet');
assert.equal(await media.page.locator('[data-act="add-event"]').count(), 0, 'no Add event');
assert.equal(await media.page.locator('.cat-toggle.ev').count(), 0, 'no Events filter');
assert.equal(await media.page.locator('#gc-work').isHidden(), true, 'no work lists');
assert.equal(await media.page.locator('#gc-desk-cover').count(), 0, 'no coverage line on the Desk');
assert.equal(await media.page.getAttribute('#gc-q', 'placeholder'), 'Search posts', 'the search box names posts only');
assert.equal(await media.page.getAttribute('#gc-cats', 'aria-label'), 'Show categories', 'and so does the filter group');
assert.doesNotMatch(await media.page.textContent('#gc-toast'), /could not load/i, 'and no complaint about it');
await media.page.locator('.tab', { hasText: 'How it works' }).click();
await media.page.waitForSelector('.guide');
assert.doesNotMatch(await media.page.locator('.guide').innerText(), /Add event|media committee/, 'the guide leaves events out too');
assert.deepEqual(errors, [], 'nothing went wrong in the browser');

step('on a slow connection Add event can show before the page learns there are no events: the form closes and says why');
{
  // The two events reads answer three seconds late. Until they do, the page offers Add event.
  const page = media.page, slow = /\/rest\/v1\/cal_(events|assignments)/;
  await page.route(slow, async (r) => { await new Promise((done) => setTimeout(done, 3000)); await r.continue().catch(() => {}); });
  const add = page.locator('#gc-actions [data-act="add-event"]');
  const formGone = async (how) => {
    await toast(page, /^Events are not set up on this calendar yet\.$/);
    await closed(page);
    assert.equal(await add.count(), 0, `Add event is gone, ${how}`);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'gc-view', `focus is on the page, not lost, ${how}`);
  };
  // The form is open when the reads come back.
  await page.reload();
  await add.click();
  await page.fill('#e-title', 'Too early');
  await formGone('when the read fails under an open form');
  // The form is sent before they do. The database's own words for it are not shown.
  await page.reload();
  await add.click();
  await page.fill('#e-title', 'Too early');
  await page.selectOption('#e-committee', 'Education');
  await D(page).getByRole('button', { name: 'Add event' }).click();
  await formGone('when the form was sent first');
  assert.doesNotMatch(await page.locator('.gc-main').innerText(), /Could not find|schema cache/);
  await page.waitForTimeout(3200); // the slowed reads come back before the next step
  await page.unroute(slow);
  assert.equal(await page.locator('#gc-drawer').isHidden(), true);
  assert.deepEqual(errors, [], 'and nothing went wrong in the browser');
}

step('the events migration runs, and after a reload the page offers events');
await server.migrate(EVENTS);
await reload(media.page);
await media.page.waitForSelector('#gc-actions [data-act="add-event"]');
assert.match(await media.page.locator('.guide').innerText(), /Events and coverage[\s\S]*Assignments/, 'and the guide explains them');
await media.page.locator('.tab', { hasText: 'Calendar' }).click();
assert.match(await media.page.locator('.cat-toggle.ev').innerText(), /Events\s*0/);
assert.match(await media.page.textContent('#gc-desk-cover'), /No upcoming events are waiting on coverage\./);
assert.equal(await media.page.locator('#gc-work').isHidden(), false, 'the media team gets its work lists');
assert.equal(await media.page.getAttribute('#gc-q', 'placeholder'), 'Search posts and events');
assert.equal(await media.page.getAttribute('#gc-cats', 'aria-label'), 'Show categories and events');
assert.deepEqual((await ask(visitor.page, [['GET', 'cal_events?select=*'], ['GET', 'cal_assignments?select=*']])).map((r) => [r.status, Array.isArray(r.body)]),
  [[403, false], [403, false]], 'a visitor who asks the Data API directly reads neither table');

step('the media team adds an event that needs coverage');
await media.page.locator('#gc-actions [data-act="add-event"]').click();
await media.page.waitForSelector('#e-title');
assert.equal(await media.page.inputValue('#e-name'), 'Eugene Aiken', 'his name is filled in');
await media.page.fill('#e-title', 'Chapter holiday social');
await media.page.fill('#e-date', nyDate(12));
await media.page.fill('#e-start', '19:00');
await media.page.fill('#e-end', '22:00');
await media.page.fill('#e-location', 'Example Hall, Brooklyn');
await media.page.selectOption('#e-committee', 'Social & Fundraising');
await media.page.fill('#e-link', 'example.org/social');
await media.page.check('#e-coverage');
await D(media.page).getByRole('button', { name: 'Add event' }).click();
await formError(media.page, /Links need to start with https:/);
await media.page.fill('#e-link', 'https://example.org/social');
await D(media.page).getByRole('button', { name: 'Add event' }).click();
await formError(media.page, /Choose what you need: photos, video, or both\./, '#gc-kinds-err');
assert.equal(await media.page.locator('#gc-form-err').isHidden(), true, 'one message at a time: the one about the link is gone');
await media.page.check('input[name="e-kinds"][value="video"]');
await media.page.check('input[name="e-kinds"][value="photo"]');
await media.page.fill('#e-note', 'The toy drive table and a group photo.');
await D(media.page).getByRole('button', { name: 'Add event' }).click();
await toast(media.page, /Event added\. The media team will hear that it needs coverage\./);
await closed(media.page);
const social = await one(`select id, date::text as date, start_time::text as start_time, end_time::text as end_time, location, committee, link, coverage,
  coverage_kinds, coverage_note, member_id, created_by, contact_name from public.cal_events where title = 'Chapter holiday social'`);
assert.deepEqual(social, {
  id: social.id, date: nyDate(12), start_time: '19:00:00', end_time: '22:00:00', location: 'Example Hall, Brooklyn',
  committee: 'Social & Fundraising', link: 'https://example.org/social', coverage: true, coverage_kinds: ['photo', 'video'],
  coverage_note: 'The toy drive table and a group photo.', member_id: null, created_by: staffUser.id, contact_name: 'Eugene Aiken'
});
const socialChip = media.page.locator('.chip.ev', { hasText: 'Chapter holiday social' });
assert.equal(await socialChip.count(), 1, 'the event sits on the month grid, marked as an event');
assert.equal(await socialChip.locator('.cam').count(), 1, 'its chip carries the camera');
const socialRow = await media.page.locator('#gc-daypanel .row', { hasText: 'Chapter holiday social' }).innerText();
assert.match(socialRow, /Event/);
assert.match(socialRow, /7:00 PM to 10:00 PM/, 'the time the database keeps as 19:00:00 reads as a time of day');
assert.match(socialRow, /Example Hall, Brooklyn/);
assert.match(socialRow, /Needs coverage/);
assert.match(await media.page.textContent('#gc-desk-cover'), /1 event needs coverage/);
await shot(media.page, 'events-month');

step('in a second tab, what another login changed arrives without a reload: someone new to assign, and an event that is gone');
{
  // Two events and a Brother on the media committee, written straight to the database the way
  // another media team login's page would have them written. All three are gone again at the end.
  for (const title of ['Second tab event', 'Removed elsewhere']) {
    await server.sql(`insert into public.cal_events (date, title, committee, contact_name) values ($1, $2, 'Education', 'Eugene Aiken')`, [nyDate(5), title]);
  }
  const tab = await media.ctx.newPage();
  tab.on('pageerror', (e) => errors.push(`second tab: ${e.message}`));
  await tab.route((url) => url.hostname !== 'localhost', (r) => r.abort());
  await tab.route(/fonts\.googleapis\.com|fonts\.gstatic\.com|googletagmanager\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await tab.goto(`${server.origin}/calendar.html`);
  await ready(tab);
  await tab.locator('.tab', { hasText: 'Agenda' }).click();
  await tab.locator('#gc-view .row', { hasText: 'Second tab event' }).click();
  await tab.waitForSelector('#gc-drawer:not([hidden]) #gc-assign-who');
  const people = () => tab.locator('#gc-assign-who option').allTextContents();
  assert.deepEqual(await people(), ['Choose someone', 'Eugene Aiken']);
  await server.sql(`insert into public.cal_members (display_name, committee, media) values ('Marcus Reed', 'Media', true)`);
  // The page refreshes itself quietly when its tab gets the focus back, at most every 30 seconds.
  // This tab's clock is moved a minute on, so the refresh runs now.
  await tab.clock.setFixedTime(new Date(Date.now() + 60000));
  await tab.evaluate(() => window.dispatchEvent(new Event('focus')));
  await tab.waitForFunction(() => [...document.querySelectorAll('#gc-assign-who option')].some((o) => /Marcus Reed/.test(o.textContent)));
  assert.deepEqual(await people(), ['Choose someone', 'Eugene Aiken', 'Marcus Reed (no email on file)'], 'the open panel lists him, with no reload');

  // He is chosen and a note typed, and another login takes him off the media committee. Assign
  // sends the choice, the database says what happened, and the picker comes back without him and
  // with the note kept. Twice: before this page has read the list again, and after. A panel with
  // someone chosen is left alone by a refresh, so the second time the picker still shows a person
  // the page's own list no longer has.
  const assignButton = D(tab).getByRole('button', { name: 'Assign', exact: true });
  const onTheEvent = () => one(`select count(*)::int as n from public.cal_assignments where event_id = (select id from public.cal_events where title = 'Second tab event')`).then((r) => r.n);
  const picked = () => tab.evaluate(() => { const who = document.querySelector('#gc-assign-who'); return [who.selectedOptions[0].textContent, document.querySelector('#gc-assign-note').value, document.activeElement.id]; });
  const refreshed = async (minutes) => {
    const read = tab.waitForResponse((r) => /\/rpc\/cal_assignable/.test(r.url()));
    await tab.clock.setFixedTime(new Date(Date.now() + minutes * 60000));
    await tab.evaluate(() => window.dispatchEvent(new Event('focus')));
    await read;
    await tab.waitForTimeout(300);
  };
  for (const readFirst of [false, true]) {
    const when = readFirst ? 'after the page read the list again' : 'before the page read the list again';
    await tab.selectOption('#gc-assign-who', { label: 'Marcus Reed (no email on file)' });
    await tab.fill('#gc-assign-note', 'Bring the long lens');
    await server.sql(`update public.cal_members set media = false where display_name = 'Marcus Reed'`);
    if (readFirst) {
      await refreshed(4);
      assert.deepEqual(await picked(), ['Marcus Reed (no email on file)', 'Bring the long lens', 'gc-assign-note'], 'the refresh left the half-made assignment alone');
    }
    await assignButton.click();
    await toast(tab, /^Marcus Reed is not on the media committee\. Add him in Manage access first\.$/);
    await tab.waitForFunction(() => ![...document.querySelectorAll('#gc-assign-who option')].some((o) => /Marcus Reed/.test(o.textContent)));
    assert.deepEqual(await people(), ['Choose someone', 'Eugene Aiken'], when);
    assert.deepEqual(await picked(), ['Choose someone', 'Bring the long lens', 'gc-assign-who'], `no one is chosen now, the note is still there, and focus is on the picker, ${when}`);
    assert.equal(await onTheEvent(), 0);
    // "Choose someone" is what an empty picker gets, and only that.
    await assignButton.click();
    await toast(tab, /^Choose someone to assign\.$/);
    if (readFirst) break;
    // He goes back on the media committee, and this page lists him again once the note is cleared.
    await server.sql(`update public.cal_members set media = true where display_name = 'Marcus Reed'`);
    await tab.fill('#gc-assign-note', '');
    await refreshed(2);
    await tab.waitForFunction(() => [...document.querySelectorAll('#gc-assign-who option')].some((o) => /Marcus Reed/.test(o.textContent)));
  }

  // An assignment made here is taken back elsewhere. Remove says it is no longer there, and it
  // comes off this page: the panel, and the row behind it.
  await tab.selectOption('#gc-assign-who', { label: 'Eugene Aiken' });
  await assignButton.click();
  await toast(tab, /^Assigned to you\.$/);
  const secondRow = tab.locator('#gc-view .row', { hasText: 'Second tab event' });
  assert.deepEqual([await D(tab).locator('.assignee').count(), await secondRow.locator('.yours').count(), await onTheEvent()], [1, 1, 1]);
  await server.sql(`delete from public.cal_assignments where event_id = (select id from public.cal_events where title = 'Second tab event')`);
  await D(tab).getByRole('button', { name: 'Remove Eugene Aiken' }).click();
  await toast(tab, /^That assignment is no longer there\.$/);
  await tab.waitForFunction(() => !document.querySelector('#gc-drawer .assignee'));
  assert.equal(await secondRow.locator('.yours').count(), 0, 'the row no longer says it is his');
  assert.match(await D(tab).locator('#gc-assigned').innerText(), /No one yet\./);

  // A refresh that redraws the open panel leaves keyboard focus in it: on the same control, or on
  // the panel's title when the control had no name of its own. Marcus goes back on the media
  // committee elsewhere and comes off again, and each change redraws the picker. The tab's clock
  // only goes forward, so these refreshes are later than the ones above.
  const listsMarcus = () => [...document.querySelectorAll('#gc-assign-who option')].some((o) => /Marcus Reed/.test(o.textContent));
  // The window is made short, so the panel scrolls, and the panel is scrolled to its end. The
  // redraw leaves it there: the control that gets focus back is still in sight.
  const size = tab.viewportSize();
  await tab.setViewportSize({ width: size.width, height: 340 });
  await tab.focus('#gc-assign-who');
  const scrolled = () => tab.evaluate(() => { const body = document.querySelector('#gc-drawer .dbody'); return [body.scrollTop, document.querySelector('#gc-assign-who').getBoundingClientRect().bottom <= window.innerHeight]; });
  await tab.evaluate(() => { const body = document.querySelector('#gc-drawer .dbody'); body.scrollTop = body.scrollHeight; });
  const was = await scrolled();
  assert.ok(was[0] > 0 && was[1], `the panel is scrolled and the picker is in sight: ${was}`);
  await server.sql(`update public.cal_members set media = true where display_name = 'Marcus Reed'`);
  await refreshed(6);
  await tab.waitForFunction(listsMarcus);
  assert.equal(await tab.evaluate(() => document.activeElement.id), 'gc-assign-who', 'focus is still on the picker after the panel was redrawn');
  assert.deepEqual(await scrolled(), was, 'and the panel is where it was scrolled to, with the picker in sight');
  await tab.setViewportSize(size);
  await D(tab).locator('.dhead [data-act="close"]').focus();
  await server.sql(`update public.cal_members set media = false where display_name = 'Marcus Reed'`);
  await refreshed(8);
  await tab.waitForFunction(() => ![...document.querySelectorAll('#gc-assign-who option')].some((o) => /Marcus Reed/.test(o.textContent)));
  assert.equal(await tab.evaluate(() => document.activeElement.id), 'gc-drawer-title', 'from a control with no name of its own, focus goes to the panel title, not the page behind');
  // Shift+Tab from the title goes round to the panel's last control, never to the page behind.
  await tab.keyboard.press('Shift+Tab');
  assert.deepEqual(await tab.evaluate(() => { const at = document.activeElement; return [!!at.closest('#gc-drawer'), at.tagName]; }), [true, 'BUTTON'], 'Shift+Tab from the title stays in the panel');
  await tab.keyboard.press('Escape');
  await closed(tab);

  // The other event is removed elsewhere while its panel is open here. Assign says so, and the
  // page stops showing it.
  await tab.locator('#gc-view .row', { hasText: 'Removed elsewhere' }).click();
  await tab.waitForSelector('#gc-drawer:not([hidden]) #gc-assign-who');
  await tab.selectOption('#gc-assign-who', { label: 'Eugene Aiken' });
  await server.sql(`delete from public.cal_events where title = 'Removed elsewhere'`);
  await D(tab).getByRole('button', { name: 'Assign', exact: true }).click();
  await toast(tab, /That event no longer exists\./);
  await closed(tab);
  assert.equal(await tab.locator('#gc-view .row', { hasText: 'Removed elsewhere' }).count(), 0, 'its row is gone too');
  assert.equal(await tab.locator('#gc-view .row', { hasText: 'Second tab event' }).count(), 1, 'and nothing else went with it');
  await tab.close();
  await server.sql(`delete from public.cal_events where title = 'Second tab event'`);
  await server.sql(`delete from public.cal_members where display_name = 'Marcus Reed'`);
}

// ------------------------------------------------------------------ a brother: view only
step('a brother joins on his phone with the chapter code and can only view');
const phone = await open('phone', PHONE);
await phone.page.locator('#gc-actions').getByRole('button', { name: 'Sign in' }).click();
await phone.page.fill('#s-code', 'wrong code');
await phone.page.fill('#s-name', 'Jean Louis');
await phone.page.selectOption('#s-committee', 'Education');
await phone.page.fill('#s-pin', '24680');
await D(phone.page).getByRole('button', { name: 'Sign in', exact: true }).click();
await formError(phone.page, /chapter code is not right/);
await phone.page.fill('#s-code', `  ${CHAPTER_CODE.toLowerCase()} `);
await D(phone.page).getByRole('button', { name: 'Sign in', exact: true }).click();
await toast(phone.page, /Signed in as Jean Louis/);
await phone.page.waitForSelector('#gc-view .row');
assert.equal(await phone.page.locator('#gc-actions').getByRole('button', { name: 'Request a post' }).count(), 0, 'brothers cannot request');
assert.equal(await phone.page.locator('#gc-actions a.btn[href="directory.html"]').count(), 1, 'brothers get the link to the directory');
assert.equal(await phone.page.locator('.tab[data-view="requests"]').isHidden(), true, 'no Requests tab for brothers');
assert.equal(await phone.page.locator('.tab[data-view="results"]').isHidden(), true, 'no Results tab for brothers');
const brotherReads = await phone.page.evaluate(async () => {
  const r = await fetch('/rest/v1/cal_social_posts?select=*', { headers: { apikey: 'sb_publishable_test', Authorization: `Bearer ${JSON.parse(localStorage.getItem('gilcal.auth')).access_token}` } });
  return r.json();
});
assert.deepEqual(brotherReads, [], 'brothers read no results, even asking the Data API directly');
await phone.page.locator('.row', { hasText: 'Live smoke post' }).click();
assert.match(await D(phone.page).innerText(), /Caption for brothers/);
await phone.page.keyboard.press('Escape');
await shot(phone.page, 'phone-brother');

step('he sees the event, and the database refuses his writes to events and assignments');
assert.equal(await phone.page.locator('[data-act="add-event"]').count(), 0, 'Brothers cannot add events');
assert.equal(await phone.page.locator('#gc-work').isHidden(), true, 'no work lists for a Brother with nothing assigned');
await phone.page.locator('#gc-view .row', { hasText: 'Chapter holiday social' }).click();
await phone.page.waitForSelector('#gc-drawer:not([hidden]) .dhead');
assert.match(await D(phone.page).locator('.tags').textContent(), /Event.*Needs coverage/s);
assert.match(await D(phone.page).innerText(), /7:00 PM to 10:00 PM[\s\S]*Example Hall, Brooklyn[\s\S]*Added by\s+Eugene Aiken/);
assert.match(await D(phone.page).innerText(), /Social & Fundraising asked the media committee for photos and video\./);
assert.equal(await D(phone.page).locator('#gc-assigned, #gc-assign, [data-act="assign"], [data-act="edit-event"]').count(), 0, 'nothing to assign or change');
await phone.page.keyboard.press('Escape');
assert.equal(await phone.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, 'no sideways scroll on the phone');
const brotherId = (await one(`select id from public.cal_members where display_name = 'Jean Louis'`)).id;
const refused = await ask(phone.page, [
  ['GET', 'cal_events?select=title'],
  ['POST', 'cal_events', { date: nyDate(3), title: 'Not a real event', committee: 'Education', contact_name: 'Jean Louis' }],
  ['PATCH', `cal_events?id=eq.${social.id}`, { title: 'Changed by a Brother' }],
  ['DELETE', `cal_events?id=eq.${social.id}`],
  ['POST', 'cal_assignments', { event_id: social.id, member_id: brotherId, assignee_name: 'Jean Louis' }],
  ['POST', 'rpc/cal_save_event', { p_id: null, p_event: { title: 'Not a real event', date: nyDate(3), committee: 'Education', contact_name: 'Jean Louis' } }],
  ['POST', 'rpc/cal_delete_event', { p_id: social.id }],
  ['POST', 'rpc/cal_assign', { p_kind: 'event', p_id: social.id, p_person_kind: 'member', p_person_id: brotherId }],
  ['POST', 'rpc/cal_set_media', { p_member_id: brotherId, p_media: true }]
]);
assert.deepEqual(refused[0], { status: 200, body: [{ title: 'Chapter holiday social' }] }, 'he reads the events');
assert.deepEqual(refused.slice(1, 5).map((r) => r.status), [403, 403, 403, 403], 'no direct write to either table');
assert.ok(refused.slice(1, 5).every((r) => /permission denied/.test(r.body.message)));
assert.deepEqual(refused.slice(5).map((r) => r.body.message), [NOT_A_CHAIR, NOT_A_CHAIR, 'Only the media team can do that.', 'Only the media team can do that.'], 'and the functions say who can');
assert.deepEqual(await server.sql('select title from public.cal_events'), [{ title: 'Chapter holiday social' }]);
assert.equal((await one('select count(*)::int as n from public.cal_assignments')).n, 0);
assert.equal((await one('select media from public.cal_members where id = $1', [brotherId])).media, false);

// ------------------------------------------------------------------ the media team makes him a chair
step('the media team makes him the Education chair');
await media.page.getByRole('button', { name: 'Manage access' }).click();
await media.page.waitForSelector('.person:has-text("Jean Louis")');
await media.page.locator('.person', { hasText: 'Jean Louis' }).getByRole('button', { name: 'Make chair' }).click();
await media.page.selectOption('.person select', 'Education');
await media.page.locator('.person', { hasText: 'Jean Louis' }).getByRole('button', { name: 'Make chair' }).click();
await toast(media.page, /Jean Louis can now send requests and add events for Education\./);
assert.deepEqual(await one(`select chair, committee from public.cal_members where display_name = 'Jean Louis'`), { chair: true, committee: 'Education' });
await media.page.waitForSelector('.person:has-text("Jean Louis") .pill:has-text("Chair")');
await shot(media.page, 'access');
await media.page.keyboard.press('Escape');

step('as a chair, he sends a request with a photo and a PDF attached');
await reload(phone.page);
await phone.page.locator('#gc-actions').getByRole('button', { name: 'Request a post' }).click();
assert.equal(await phone.page.inputValue('#r-name'), 'Jean Louis');
assert.equal(await phone.page.inputValue('#r-committee'), 'Education');
await phone.page.fill('#r-title', 'Alpha Academy college tour');
await phone.page.fill('#r-date', nyDate(30));
await phone.page.fill('#r-about', 'Alpha Academy visits Howard. Photos from the chaperones.');
await phone.page.setInputFiles('#r-files', [NOTE]);
await phone.page.waitForSelector('#gc-files-err:not([hidden])');
assert.match(await phone.page.textContent('#gc-files-err'), /isn't a photo, video, or PDF/);
await phone.page.setInputFiles('#r-files', [PHOTO, PDF]);
await phone.page.waitForFunction(() => document.querySelectorAll('#gc-filelist .filerow').length === 2);
await shot(phone.page, 'request-files');
await D(phone.page).getByRole('button', { name: 'Send request' }).click();
await toast(phone.page, /Request sent/);
const chairRow = await one(`select id from public.cal_members where display_name = 'Jean Louis'`);
let req = await one(`select id, status, member_id, platforms, files from public.cal_requests where title = 'Alpha Academy college tour'`);
assert.equal(req.status, 'new');
assert.equal(req.member_id, chairRow.id);
assert.deepEqual(req.platforms, ['instagram']);
assert.equal(req.files.length, 2);
assert.ok(req.files.every((f) => f.path.startsWith(`requests/${chairRow.id}/`)), 'files sit in his folder');
assert.deepEqual(req.files.map((f) => f.name), ['chapter-flyer.png', 'run of show.pdf']);
assert.equal(server.files.size, 2);

step('the media team opens the request and the files load through signed links');
await reload(media.page);
await media.page.waitForSelector('#gc-req-badge:not([hidden])');
await media.page.locator('.tab', { hasText: 'Requests' }).click();
await media.page.locator('.req', { hasText: 'Alpha Academy college tour' }).getByRole('button', { name: 'Open' }).click();
await media.page.waitForFunction(() => {
  const img = document.querySelector('#gc-drawer .thumb.k-image img');
  return img && img.complete && img.naturalWidth > 0;
});
const dl = await D(media.page).locator('.thumb.k-pdf .thumb-dl').getAttribute('href');
assert.match(dl, /download=run%20of%20show\.pdf/);
const fetched = await media.page.request.get(dl);
assert.equal(fetched.status(), 200);
assert.match(fetched.headers()['content-disposition'] || '', /attachment/);
assert.ok((await fetched.body()).toString().startsWith('%PDF'));
await shot(media.page, 'request-files-staff');

step('the media team asks a question; he swaps the PDF for another photo');
await D(media.page).getByRole('button', { name: 'Ask for info' }).click();
await media.page.fill('#gc-review-note', 'Send one more photo instead of the PDF.');
await D(media.page).getByRole('button', { name: 'Send question' }).click();
await toast(media.page, /Question sent/);
await media.page.keyboard.press('Escape');
await reload(phone.page);
await phone.page.waitForSelector('#gc-req-badge:not([hidden])');
await phone.page.locator('.tab', { hasText: 'Requests' }).click();
await phone.page.locator('.req', { hasText: 'Alpha Academy college tour' }).getByRole('button', { name: 'Edit' }).click();
await phone.page.waitForFunction(() => document.querySelectorAll('#gc-filelist .filerow').length === 2);
await phone.page.getByRole('button', { name: 'Remove run of show.pdf' }).click();
await phone.page.setInputFiles('#r-files', [{ ...PHOTO, name: 'second-photo.png' }]);
await phone.page.check('#r-youth');
await phone.page.check('#r-releases');
await D(phone.page).getByRole('button', { name: 'Update request' }).click();
await toast(phone.page, /Request updated/);
req = await one('select status, files from public.cal_requests where title = $1', ['Alpha Academy college tour']);
assert.equal(req.status, 'new');
assert.deepEqual(req.files.map((f) => f.name), ['chapter-flyer.png', 'second-photo.png']);
let objects = [];
for (let i = 0; i < 40; i++) { // the page removes the old file right after the update saves
  objects = await server.sql(`select name from storage.objects where bucket_id = 'calendar-files' order by name`);
  if (objects.length === 2) break;
  await new Promise((r) => setTimeout(r, 100));
}
assert.equal(objects.length, 2, 'the removed PDF is deleted from storage');
assert.ok(!objects.some((o) => o.name.endsWith('run-of-show.pdf')));

step('the media team approves it; the post shows the request files');
await reload(media.page);
await media.page.locator('.tab', { hasText: 'Requests' }).click();
await media.page.locator('.req', { hasText: 'Alpha Academy college tour' }).getByRole('button', { name: 'Add to calendar' }).click();
assert.equal(await media.page.inputValue('#p-committee'), 'Education');
await D(media.page).getByRole('button', { name: 'Add to calendar' }).click();
await toast(media.page, /Request added to the calendar/);
const approved = await one(`select r.status, p.request_id, p.title from public.cal_requests r join public.cal_posts p on p.id = r.post_id where r.title = 'Alpha Academy college tour'`);
assert.equal(approved.status, 'approved');
await media.page.locator('.seg', { hasText: 'On the calendar' }).click();
await media.page.locator('.req', { hasText: 'Alpha Academy college tour' }).getByRole('button', { name: 'See the post' }).click();
await media.page.waitForSelector('#gc-drawer h4:has-text("Files from the request")');
await media.page.waitForFunction(() => document.querySelectorAll('#gc-drawer .thumb img').length === 2);
await media.page.keyboard.press('Escape');

step('he sees it on the calendar');
await reload(phone.page);
await phone.page.locator('.tab', { hasText: 'Requests' }).click();
await phone.page.waitForSelector('.req:has-text("Alpha Academy college tour") .pill:has-text("On the calendar")');

// ------------------------------------------------------------------ events, coverage, and assignments
step("as a chair, he adds his committee's event and asks for photos");
await phone.page.locator('#gc-actions [data-act="add-event"]').click();
await phone.page.waitForSelector('#e-title');
assert.equal(await phone.page.inputValue('#e-committee'), 'Education');
assert.equal(await phone.page.inputValue('#e-name'), 'Jean Louis');
await phone.page.fill('#e-title', 'Alpha Academy campus visit');
await phone.page.fill('#e-date', nyDate(-1));
await D(phone.page).getByRole('button', { name: 'Add event' }).click();
await formError(phone.page, /That date has passed\. Choose today or a later date\./);
await phone.page.fill('#e-date', nyDate(20));
await phone.page.fill('#e-start', '10:00');
await phone.page.check('#e-coverage');
await phone.page.check('input[name="e-kinds"][value="photo"]');
await phone.page.fill('#e-note', 'A group photo at the gate.');
await shot(phone.page, 'events-form-phone');
await D(phone.page).getByRole('button', { name: 'Add event' }).click();
await toast(phone.page, /Event added\. The media team will hear that it needs coverage\./);
await closed(phone.page);
const visit = await one(`select id, start_time::text as start_time, end_time, committee, coverage, coverage_kinds, coverage_note, member_id, contact_name
  from public.cal_events where title = 'Alpha Academy campus visit'`);
assert.deepEqual(visit, {
  id: visit.id, start_time: '10:00:00', end_time: null, committee: 'Education', coverage: true, coverage_kinds: ['photo'],
  coverage_note: 'A group photo at the gate.', member_id: chairRow.id, contact_name: 'Jean Louis'
});
await phone.page.waitForSelector('.agendabar');
await phone.page.locator('#gc-view .row', { hasText: 'Alpha Academy campus visit' }).click();
await phone.page.waitForSelector('#gc-drawer:not([hidden]) .dhead');
assert.match(await D(phone.page).locator('.tags').textContent(), /Needs coverage/);
assert.equal(await D(phone.page).locator('[data-act="edit-event"]').count(), 1, 'he can change the event he added');
assert.equal(await D(phone.page).locator('#gc-assign, [data-act="assign"]').count(), 0, 'a chair asks, and the media team assigns');
await phone.page.keyboard.press('Escape');
await phone.page.locator('#gc-view .row', { hasText: 'Chapter holiday social' }).click();
await phone.page.waitForSelector('#gc-drawer:not([hidden]) .dhead');
assert.equal(await D(phone.page).locator('[data-act="edit-event"]').count(), 0, "and not the media team's");
await phone.page.keyboard.press('Escape');
assert.deepEqual((await ask(phone.page, [['POST', 'rpc/cal_save_event', { p_id: social.id, p_event: { title: 'Changed by a chair', date: nyDate(12), committee: 'Education', contact_name: 'Jean Louis' } }],
  ['POST', 'rpc/cal_delete_event', { p_id: social.id }]])).map((r) => r.body.message),
  ['You can change only the events you added.', 'You can remove only the events you added.'], 'the database holds him to his own events');

step('the media team puts him on the media committee');
await media.page.getByRole('button', { name: 'Manage access' }).click();
await media.page.waitForSelector('.person:has-text("Jean Louis")');
await media.page.locator('.person', { hasText: 'Jean Louis' }).getByRole('button', { name: 'Add to media committee' }).click();
await toast(media.page, /Jean Louis can now be assigned posts and coverage\./);
await media.page.waitForSelector('.person:has-text("Jean Louis") .pill:has-text("Media committee")');
assert.equal(await media.page.locator('.person', { hasText: 'Jean Louis' }).locator('.pill', { hasText: 'Chair' }).count(), 1, 'he is still a chair');
assert.match(await media.page.locator('.person', { hasText: 'Jean Louis' }).locator('.person-meta').innerText(), /no email on file/);
assert.deepEqual(await one(`select chair, media from public.cal_members where display_name = 'Jean Louis'`), { chair: true, media: true });
await shot(media.page, 'events-access');
await media.page.keyboard.press('Escape');

step('the media team sees what needs coverage, and assigns its event to him and to a media team login');
await reload(media.page);
await media.page.locator('.tab', { hasText: 'Calendar' }).click();
assert.match(await media.page.textContent('#gc-desk-cover'), /2 events need coverage/);
assert.equal(await media.page.locator('#gc-req-badge').isHidden(), true, 'coverage does not count as a request');
await media.page.locator('#gc-desk-cover button').click();
await media.page.waitForSelector('.agendabar');
assert.equal(await media.page.getAttribute('#gc-work [data-work="cover"]', 'aria-pressed'), 'true');
assert.match(await media.page.textContent('#gc-view h2'), /Needs coverage/);
assert.deepEqual(await media.page.locator('#gc-view .row .ttl').allTextContents(), ['Chapter holiday social', 'Alpha Academy campus visit']);
await media.page.locator('#gc-view .row', { hasText: 'Chapter holiday social' }).click();
await media.page.waitForSelector('#gc-drawer:not([hidden]) #gc-assign');
assert.deepEqual(await media.page.locator('#gc-assign-who optgroup').evaluateAll((g) => g.map((x) => [x.label, ...[...x.children].map((o) => o.textContent)])),
  [['Media team', 'Eugene Aiken'], ['Brothers on the media committee', 'Jean Louis (no email on file)']]);
await media.page.selectOption('#gc-assign-who', { label: 'Jean Louis (no email on file)' });
await media.page.fill('#gc-assign-note', 'Arrive early for setup shots.');
await D(media.page).getByRole('button', { name: 'Assign', exact: true }).click();
await toast(media.page, /Assigned to Jean Louis\. No email on file, so let him know\./);
assert.match(await D(media.page).locator('.tags').textContent(), /Covered/);
await media.page.selectOption('#gc-assign-who', { label: 'Eugene Aiken' });
await D(media.page).getByRole('button', { name: 'Assign', exact: true }).click();
await toast(media.page, /Assigned to you\./);
assert.equal(await D(media.page).locator('.assignee').count(), 2, 'more than one person can have it');
assert.match(await D(media.page).locator('#gc-assigned').innerText(), /Everyone on the media committee has this one\./);
assert.deepEqual(await server.sql(`select post_id, event_id, member_id, staff_id, assignee_name, note, assigned_by, assigned_by_name
  from public.cal_assignments order by created_at`), [
  { post_id: null, event_id: social.id, member_id: chairRow.id, staff_id: null, assignee_name: 'Jean Louis', note: 'Arrive early for setup shots.', assigned_by: staffUser.id, assigned_by_name: 'Eugene Aiken' },
  { post_id: null, event_id: social.id, member_id: null, staff_id: staffUser.id, assignee_name: 'Eugene Aiken', note: null, assigned_by: staffUser.id, assigned_by_name: 'Eugene Aiken' }
]);
await shot(media.page, 'events-drawer');
await media.page.keyboard.press('Escape');
await closed(media.page);
assert.deepEqual(await media.page.locator('#gc-view .row .ttl').allTextContents(), ['Alpha Academy campus visit'], 'an event leaves the list once someone has it');
assert.match(await media.page.textContent('#gc-desk-cover'), /1 event needs coverage/);
assert.match(await media.page.textContent('#gc-mine'), /Chapter holiday social/, 'the rail lists what this login has');
await media.page.locator('#gc-work [data-work="cover"]').click();

step('the media team assigns him a post too');
await media.page.locator('.tab', { hasText: 'Agenda' }).click();
await media.page.locator('#gc-view .row', { hasText: 'Live smoke post' }).click();
await media.page.waitForSelector('#gc-drawer:not([hidden]) #gc-assign');
await media.page.selectOption('#gc-assign-who', { label: 'Jean Louis (no email on file)' });
await D(media.page).getByRole('button', { name: 'Assign', exact: true }).click();
await toast(media.page, /Assigned to Jean Louis\./);
assert.match(await D(media.page).locator('.assignee').innerText(), /Jean Louis/);
assert.deepEqual(await one('select member_id, event_id from public.cal_assignments where post_id = $1', [post.id]), { member_id: chairRow.id, event_id: null });
await media.page.keyboard.press('Escape');
await closed(media.page);

step('he finds both under Assigned to me');
await reload(phone.page);
await phone.page.waitForSelector('#gc-view .row');
assert.match(await phone.page.locator('#gc-work [data-work="mine"]').innerText(), /Assigned to me\s*2/);
await phone.page.locator('#gc-work [data-work="mine"]').click();
assert.match(await phone.page.textContent('#gc-view h2'), /Assigned to you/);
assert.deepEqual(await phone.page.locator('#gc-view .row .ttl').allTextContents(), ['Chapter holiday social', 'Live smoke post']);
assert.equal(await phone.page.locator('#gc-view .row .yours').count(), 2, 'each row says it is his');
await phone.page.locator('#gc-view .row', { hasText: 'Chapter holiday social' }).click();
await phone.page.waitForSelector('#gc-drawer:not([hidden]) .dhead');
assert.match(await D(phone.page).locator('.assignees').innerText(), /Jean Louis\s+Assigned to you\s+Arrive early for setup shots\.\s+Eugene Aiken/i);
assert.equal(await D(phone.page).locator('#gc-assign, [data-act="assign"], [data-act="unassign"], [data-act="edit-event"]').count(), 0, 'being on the media committee gives him no media team powers');
await shot(phone.page, 'events-mine-phone');
await phone.page.keyboard.press('Escape');
await phone.page.locator('#gc-work [data-work="mine"]').click();
assert.equal(await phone.page.getAttribute('#gc-work [data-work="mine"]', 'aria-pressed'), 'false');
assert.equal(await phone.page.locator('.tab[data-view="results"]').isHidden(), true);
assert.equal(await phone.page.locator('[data-act="add-post"], [data-act="access"]').count(), 0);

// ------------------------------------------------------------------ the media playbook
// One PDF under docs/ in the request files' bucket. Only a media team login can list it, open it,
// add one, or remove one. Jean Louis is a chair on the media committee, the closest anyone else
// comes, and he gets neither the tab nor the file.
{
  const EDITION_1 = { name: 'GIL Media Infrastructure Playbook.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% first edition\n%%EOF\n') };
  const EDITION_2 = { name: 'playbook, second edition.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% second edition\n%%EOF\n') };
  const playbookKeys = () => [...server.files.keys()].filter((k) => k.startsWith('calendar-files/docs/')).sort();
  // Asks Storage directly from the page, with the page's own session.
  const store = (page, calls) => page.evaluate(async (list) => {
    const saved = JSON.parse(localStorage.getItem('gilcal.auth') || 'null');
    const headers = { apikey: 'sb_publishable_test', 'Content-Type': 'application/json' };
    if (saved) headers.Authorization = `Bearer ${saved.access_token}`;
    const out = [];
    for (const [method, path, body] of list) {
      const r = await fetch(`/storage/v1/object/${path}`, { method, headers, body: JSON.stringify(body) });
      out.push({ status: r.status, body: await r.json().catch(() => null) });
    }
    return out;
  }, calls);

  step('the media team opens the Playbook tab, which starts empty, and adds the PDF');
  const viewBeforePlaybook = await media.page.locator('.tab[aria-selected="true"]').getAttribute('data-view');
  await media.page.locator('.tab', { hasText: 'Playbook' }).click();
  await media.page.waitForSelector('.pbook .empty');
  assert.match(await media.page.locator('.pbook').innerText(), /Media team only[\s\S]*No playbook here yet/i);
  await media.page.setInputFiles('#gc-playbook-file', [NOTE]);
  await media.page.waitForSelector('.pbook [role="alert"]');
  assert.match(await media.page.locator('.pbook [role="alert"]').innerText(), /notes\.txt isn't a PDF/);
  assert.deepEqual(playbookKeys(), [], 'a file that is not a PDF is never sent');
  const [chooser] = await Promise.all([media.page.waitForEvent('filechooser'), media.page.locator('.pbook [data-act="playbook-pick"]').click()]);
  await chooser.setFiles(EDITION_1);
  await toast(media.page, /Playbook added/);
  await media.page.waitForSelector('.pbook-file');
  const firstKeys = playbookKeys();
  assert.equal(firstKeys.length, 1);
  assert.match(firstKeys[0], /^calendar-files\/docs\/media-playbook-\d{8}T\d{6}-[0-9a-f]{4}\.pdf$/, 'the file is named for when it was added');
  assert.match(await media.page.locator('.pbook-file').innerText(), /Media Infrastructure Playbook\s+1 KB · Added [A-Z][a-z]+ \d{1,2}, \d{4}/);
  const openLink = media.page.locator('.pbook-file a', { hasText: 'Open the playbook' });
  const link1 = await openLink.getAttribute('href');
  assert.match(link1, /\/storage\/v1\/object\/sign\/calendar-files\/docs\/media-playbook-/);
  const got1 = await media.page.request.get(link1);
  assert.equal(got1.status(), 200);
  assert.equal(got1.headers()['content-type'], 'application/pdf');
  assert.match((await got1.body()).toString(), /first edition/);
  const save1 = await media.page.locator('.pbook-file a[download]').getAttribute('href');
  assert.match(save1, /download=GIL%20Media%20Infrastructure%20Playbook\.pdf/);
  assert.match((await media.page.request.get(save1)).headers()['content-disposition'] || '', /attachment; filename="GIL Media Infrastructure Playbook\.pdf"/);
  await shot(media.page, 'playbook');
  await reload(media.page);
  await media.page.waitForSelector('.pbook-file');
  assert.equal(await media.page.locator('.tab[aria-selected="true"]').textContent(), 'Playbook', 'the tab is still there after a reload, with its file');

  step('a chair on the media committee gets no Playbook tab, and Storage refuses him the file');
  await reload(phone.page);
  assert.equal(await phone.page.locator('.tab[data-view="playbook"]').isHidden(), true);
  await phone.page.goto(`${server.origin}/calendar.html#playbook`);
  await reload(phone.page);
  await phone.page.waitForSelector('#gc-view .row, #gc-view .agendabar, #gc-view .monthbar');
  assert.equal(await phone.page.locator('.pbook').count(), 0, 'the address of the tab opens the calendar for him');
  assert.notEqual(await phone.page.locator('.tab[aria-selected="true"]').getAttribute('data-view'), 'playbook');
  const playbookPath = firstKeys[0].slice('calendar-files/'.length);
  const refused = await store(phone.page, [
    ['POST', 'list/calendar-files', { prefix: 'docs', limit: 100, offset: 0, sortBy: { column: 'name', order: 'asc' } }],
    ['POST', 'sign/calendar-files', { expiresIn: 3600, paths: [playbookPath] }],
    ['DELETE', 'calendar-files', { prefixes: [playbookPath] }]
  ]);
  assert.deepEqual(refused[0], { status: 200, body: [] }, 'the folder looks empty to him');
  assert.equal(refused[1].body[0].signedURL, null, 'Storage makes him no link');
  assert.deepEqual(refused[2].body, [], 'he removes nothing');
  // A later date in the name would make a file of his the one the tab shows, if Storage took it.
  const planted = await phone.page.evaluate(async () => {
    const saved = JSON.parse(localStorage.getItem('gilcal.auth'));
    const form = new FormData();
    form.append('', new File(['%PDF-1.4 not the playbook'], 'planted.pdf', { type: 'application/pdf' }));
    const r = await fetch('/storage/v1/object/calendar-files/docs/media-playbook-99991231T235959-ffff.pdf', {
      method: 'POST', headers: { apikey: 'sb_publishable_test', Authorization: `Bearer ${saved.access_token}` }, body: form
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  });
  assert.equal(planted.status, 400);
  assert.match(planted.body.message, /row-level security/);
  assert.deepEqual(playbookKeys(), firstKeys, 'the playbook is untouched');
  await phone.page.goto(`${server.origin}/calendar.html`);
  await ready(phone.page);

  step('the media team replaces the playbook: the new file opens, and the earlier one is gone');
  await media.page.setInputFiles('#gc-playbook-file', [EDITION_2]);
  await toast(media.page, /Playbook replaced/);
  await media.page.waitForFunction((old) => { const a = document.querySelector('.pbook-file a.primary'); return !!a && a.getAttribute('href') !== old; }, link1);
  const secondKeys = playbookKeys();
  assert.equal(secondKeys.length, 1, 'storage holds one playbook');
  assert.notEqual(secondKeys[0], firstKeys[0]);
  const link2 = await openLink.getAttribute('href');
  assert.match((await (await media.page.request.get(link2)).body()).toString(), /second edition/);
  assert.equal((await media.page.request.get(link1)).status(), 404, 'the earlier file no longer opens');
  await media.page.locator(`.tab[data-view="${viewBeforePlaybook}"]`).click();
}

// ------------------------------------------------------------------ the media contacts
// A table only a media team login can read, written through three functions. The page can go out
// before its migration runs, so the story starts there. Jean Louis, a chair on the media committee,
// gets neither the tab nor a row, whatever he asks the Data API for. Every outlet, address, and
// number here is made up: the chapter's list is never in this repository.
{
  const CONTACTS = '20261217000100_media_contacts.sql';
  const outlets = (page) => page.locator('.clist .contact h3').allInnerTexts();
  const card = (page, name) => page.locator('.clist .contact').filter({ has: page.locator('h3', { hasText: new RegExp(`^${name}$`) }) });
  const onList = () => server.sql('select outlet from public.cal_contacts order by lower(outlet)').then((rows) => rows.map((r) => r.outlet));
  const viewBeforeContacts = await media.page.locator('.tab[aria-selected="true"]').getAttribute('data-view');

  step('before the contacts migration runs, the Contacts tab says what to run and offers nothing that could not work');
  await media.page.locator('.tab', { hasText: 'Contacts' }).click();
  await media.page.waitForSelector('.contacts .empty');
  assert.match(await media.page.locator('.contacts .empty').innerText(),
    /Contacts need their database setup\s+Run supabase\/migrations\/20261217000100_media_contacts\.sql in the Supabase SQL Editor, then reload this page\./);
  assert.equal(await media.page.locator('[data-act="contact-add"], [data-act="contacts-import"], [data-act="contacts-download"]').count(), 0);
  await media.page.locator('.tab', { hasText: 'Agenda' }).click();
  await media.page.waitForSelector('.agendabar');
  assert.ok(await media.page.locator('#gc-view .row').count() > 0, 'the rest of the page is as it was');
  await media.page.locator('.tab', { hasText: 'Contacts' }).click();
  await media.page.waitForSelector('.contacts .empty');

  step('the contacts migration runs, and after a reload the list starts empty and takes its first import');
  await server.migrate(CONTACTS);
  await reload(media.page);
  await media.page.waitForSelector('.contacts .empty h2:has-text("No contacts here yet")');
  assert.equal(await media.page.locator('.tab[aria-selected="true"]').textContent(), 'Contacts', 'the tab is still open after the reload');
  assert.deepEqual(await onList(), [], 'the migration brings no outlet of its own');
  // The chapter workbook's Contacts sheet, saved as a CSV, with the four columns its last check added.
  const checked = nyDate(-5);
  const sheet = [
    'Outlet,Ownership/Type,Borough/Reach,Email(s),Phone,Website,Pitch Notes,Priority Tier,Black-Owned/Centric,Beats,X/Twitter,Instagram,Facebook,Verification Status,Last Checked,Verification Notes,Source',
    `Example Heritage Weekly,Black-owned newspaper,Citywide,editors@heritageweekly.example,212-555-0101,https://heritageweekly.example,"Community, education, and culture.",A,TRUE,"Community, Education",,https://www.instagram.com/heritageweekly.example/,,Verified,${checked},Desk address confirmed.,https://heritageweekly.example/contact`,
    `Sample Borough Paper,Local newspaper,Brooklyn,desk@boroughpaper.example; tips form,718-555-0102,boroughpaper.example,,A,FALSE,"Community, Events",,,,Partly verified,${checked},,`,
    'Demo City Radio,Citywide radio,Citywide,\u2014,646-555-0103,https://cityradio.example,,B,FALSE,Transit,,,,Not re-checked,,,'
  ].join('\r\n');
  await media.page.setInputFiles('#gc-contacts-file', { name: 'contacts.csv', mimeType: 'text/csv', buffer: Buffer.from(`\ufeff${sheet}`, 'utf8') });
  await media.page.waitForSelector('.cimport [data-act="contacts-import-run"]');
  assert.match(await media.page.locator('.cimport').innerText(), /^Import contacts\.csv\s+3 outlets found: 3 to add\.\s+Import 3 outlets\s*Cancel$/, 'every column was understood, with nothing to note');
  assert.deepEqual(await onList(), [], 'nothing is saved until Import is pressed');
  await media.page.locator('.cimport').getByRole('button', { name: 'Import 3 outlets' }).click();
  await toast(media.page, /^Imported: 3 added, 0 updated\.$/);
  await media.page.waitForSelector('.clist .contact');
  assert.deepEqual(await outlets(media.page), ['Example Heritage Weekly', 'Sample Borough Paper', 'Demo City Radio'], 'Tier A first');
  const saved = await server.sql('select outlet, emails, website, tier, black_owned, status, checked_on, check_notes, updated_by from public.cal_contacts order by lower(outlet)');
  assert.deepEqual(saved, [
    { outlet: 'Demo City Radio', emails: null, website: 'https://cityradio.example', tier: 'B', black_owned: false, status: 'unchecked', checked_on: null, check_notes: null, updated_by: staffUser.id },
    { outlet: 'Example Heritage Weekly', emails: 'editors@heritageweekly.example', website: 'https://heritageweekly.example', tier: 'A', black_owned: true, status: 'verified', checked_on: checked, check_notes: 'Desk address confirmed.', updated_by: staffUser.id },
    { outlet: 'Sample Borough Paper', emails: 'desk@boroughpaper.example; tips form', website: 'https://boroughpaper.example', tier: 'A', black_owned: false, status: 'partly', checked_on: checked, check_notes: null, updated_by: staffUser.id }
  ]);
  assert.match(await media.page.locator('#gc-csum').innerText(), /^3 outlets: 1 verified, 1 partly verified, 1 not checked\. The oldest check on the list is from /);
  await shot(media.page, 'contacts');

  step('a chair on the media committee gets no Contacts tab, and the Data API gives him no row and takes no change');
  const asked = [];
  const listen = (r) => { if (/cal_contact/.test(r.url())) asked.push(r.url()); };
  phone.page.on('request', listen);
  await reload(phone.page);
  assert.equal(await phone.page.locator('.tab[data-view="contacts"]').isHidden(), true);
  await phone.page.goto(`${server.origin}/calendar.html#contacts`);
  await reload(phone.page);
  await phone.page.waitForSelector('#gc-view .row, #gc-view .agendabar, #gc-view .monthbar');
  assert.equal(await phone.page.locator('.contacts').count(), 0, 'the address of the tab opens the calendar for him');
  assert.deepEqual(asked, [], 'his page does not even ask for the contacts');
  phone.page.off('request', listen);
  const heritage = await one(`select id from public.cal_contacts where outlet = 'Example Heritage Weekly'`);
  const tries = [
    ['POST', 'cal_contacts', { outlet: 'Sneaky Outlet' }],
    ['PATCH', `cal_contacts?id=eq.${heritage.id}`, { phone: '000' }],
    ['DELETE', `cal_contacts?id=eq.${heritage.id}`],
    ['POST', 'rpc/cal_contact_save', { p_id: null, p: { outlet: 'Sneaky Outlet' } }],
    ['POST', 'rpc/cal_contact_save', { p_id: heritage.id, p: { phone: '000' } }],
    ['POST', 'rpc/cal_contact_delete', { p_id: heritage.id }],
    ['POST', 'rpc/cal_contacts_import', { p_rows: [{ outlet: 'Sneaky Outlet' }] }]
  ];
  const chair = await ask(phone.page, [['GET', 'cal_contacts?select=*'], ...tries]);
  assert.deepEqual(chair[0], { status: 200, body: [] }, 'the table reads as empty for him');
  for (const r of chair.slice(1, 4)) assert.deepEqual([r.status, /permission denied/.test(r.body.message)], [403, true], 'the table takes no direct write');
  for (const r of chair.slice(4)) assert.equal(r.body.message, 'Only the media team can do that.');
  // Someone with no sign-in at all is turned away at the table and at each function.
  const nobody = await ask(visitor.page, [['GET', 'cal_contacts?select=*'], ...tries]);
  for (const r of nobody) assert.deepEqual([r.status, /permission denied/.test(r.body.message)], [403, true]);
  // A media team login reads the list, and even he writes only through the functions.
  const team = await ask(media.page, [['GET', 'cal_contacts?select=outlet&order=outlet.asc'], ...tries.slice(0, 3)]);
  assert.deepEqual(team[0].body.map((r) => r.outlet), ['Demo City Radio', 'Example Heritage Weekly', 'Sample Borough Paper']);
  for (const r of team.slice(1)) assert.deepEqual([r.status, /permission denied/.test(r.body.message)], [403, true]);
  assert.deepEqual(await onList(), ['Demo City Radio', 'Example Heritage Weekly', 'Sample Borough Paper'], 'the list is untouched');
  assert.equal((await one(`select phone from public.cal_contacts where id = $1`, [heritage.id])).phone, '212-555-0101');
  await phone.page.goto(`${server.origin}/calendar.html`);
  await ready(phone.page);

  step('the media team edits a contact: the database has the last word, and a save that changes nothing writes nothing');
  await card(media.page, 'Demo City Radio').getByRole('button', { name: 'Edit Demo City Radio' }).click();
  await media.page.waitForSelector('#gc-drawer:not([hidden]) #k-outlet');
  await media.page.fill('#k-outlet', 'example heritage WEEKLY');
  await D(media.page).getByRole('button', { name: 'Save changes' }).click();
  await formError(media.page, /^example heritage WEEKLY is already on the list\.$/);
  await media.page.fill('#k-outlet', 'Demo City Radio');
  await media.page.fill('#k-emails', 'newsroom@cityradio.example');
  await media.page.selectOption('#k-status', 'verified');
  await D(media.page).getByRole('button', { name: 'Set to today' }).click();
  await D(media.page).getByRole('button', { name: 'Save changes' }).click();
  await toast(media.page, /^Contact saved$/);
  await closed(media.page);
  const radio = await one(`select id, emails, status, checked_on, updated_by, updated_at from public.cal_contacts where outlet = 'Demo City Radio'`);
  assert.deepEqual([radio.emails, radio.status, radio.checked_on, radio.updated_by], ['newsroom@cityradio.example', 'verified', nyDate(0), staffUser.id]);
  assert.equal(await card(media.page, 'Demo City Radio').locator('.ways a[href^="mailto:"]').innerText(), 'newsroom@cityradio.example');
  await card(media.page, 'Demo City Radio').getByRole('button', { name: 'Edit Demo City Radio' }).click();
  await media.page.waitForSelector('#gc-drawer:not([hidden]) #k-outlet');
  await D(media.page).getByRole('button', { name: 'Save changes' }).click();
  await toast(media.page, /^Contact saved$/);
  await closed(media.page);
  assert.equal((await one('select updated_at from public.cal_contacts where id = $1', [radio.id])).updated_at, radio.updated_at, 'the row was not written again');

  step('in a second tab, what another login changed arrives without a reload, and the search keeps its words and its place');
  {
    const tab = await media.ctx.newPage();
    tab.on('pageerror', (e) => errors.push(`contacts tab: ${e.message}`));
    await tab.route((url) => url.hostname !== 'localhost', (r) => r.abort());
    await tab.route(/fonts\.googleapis\.com|fonts\.gstatic\.com|googletagmanager\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await tab.goto(`${server.origin}/calendar.html#contacts`);
    await ready(tab);
    await tab.waitForSelector('.clist .contact');
    await tab.locator('#gc-cq').click();
    await tab.keyboard.type('heritage');
    assert.deepEqual(await outlets(tab), ['Example Heritage Weekly']);
    // The page refreshes itself quietly when its tab gets the focus back, at most every 30 seconds.
    // The clock is one for all of this login's tabs, and the second tab above left it set ahead, so
    // each refresh here moves it a minute on from where this tab has it.
    const refreshed = async () => {
      const read = tab.waitForResponse((r) => /\/rest\/v1\/cal_contacts/.test(r.url()));
      await tab.clock.setFixedTime(new Date(await tab.evaluate(() => Date.now()) + 60000));
      await tab.evaluate(() => window.dispatchEvent(new Event('focus')));
      await read;
      await tab.waitForTimeout(300);
    };
    // A refresh that finds nothing new leaves the page alone: the card is the same one, not a copy
    // drawn over it, and the address someone was copying is still selected.
    await tab.evaluate(() => {
      const first = document.querySelector('.clist .contact');
      first.dataset.kept = 'yes';
      getSelection().selectAllChildren(first.querySelector('.ways a[href^="mailto:"]'));
    });
    await refreshed();
    assert.deepEqual(await tab.evaluate(() => [document.querySelector('.clist .contact').dataset.kept, getSelection().toString()]), ['yes', 'editors@heritageweekly.example'],
      'nothing was redrawn');
    // Another media team login adds an outlet and changes one, written straight to the database.
    await tab.locator('#gc-cq').focus();
    await tab.evaluate(() => document.querySelector('#gc-cq').setSelectionRange(3, 3));
    await server.sql(`insert into public.cal_contacts (outlet, tier) values ('Another Heritage Paper', 'A')`);
    await server.sql(`update public.cal_contacts set phone = '212-555-0199' where outlet = 'Example Heritage Weekly'`);
    await refreshed();
    await tab.waitForFunction(() => document.querySelectorAll('.clist .contact').length === 2);
    assert.deepEqual(await outlets(tab), ['Another Heritage Paper', 'Example Heritage Weekly'], 'the new outlet is there, still under the search');
    assert.equal(await card(tab, 'Example Heritage Weekly').locator('.ways a[href^="tel:"]').innerText(), '212-555-0199');
    assert.equal(await tab.locator('.clist .contact[data-kept]').count(), 0, 'this time the list was drawn again');
    assert.deepEqual(await tab.evaluate(() => { const box = document.querySelector('#gc-cq'); return [document.activeElement === box, box.value, box.selectionStart, box.selectionEnd]; }), [true, 'heritage', 3, 3],
      'the search box was redrawn with its words, its focus, and its caret');
    assert.equal(await tab.locator('#gc-ccount').innerText(), 'Showing 2 of 4 outlets.');
    // A refresh that cannot reach the database leaves the list on the page as it is.
    await tab.route(/\/rest\/v1\/cal_contacts/, (r) => r.abort());
    const failed = tab.waitForEvent('requestfailed', (r) => /\/rest\/v1\/cal_contacts/.test(r.url()));
    await tab.clock.setFixedTime(new Date(await tab.evaluate(() => Date.now()) + 60000));
    await tab.evaluate(() => window.dispatchEvent(new Event('focus')));
    await failed;
    await tab.waitForTimeout(300);
    assert.deepEqual(await outlets(tab), ['Another Heritage Paper', 'Example Heritage Weekly'], 'the list is still there');
    assert.equal(await tab.locator('.contacts .empty').count(), 0, 'with no message in its place');
    await tab.close();
  }

  step('a contact removed elsewhere says so when it is saved here, and the media team removes one');
  await reload(media.page);
  await media.page.waitForSelector('.clist .contact');
  assert.deepEqual(await outlets(media.page), ['Another Heritage Paper', 'Example Heritage Weekly', 'Sample Borough Paper', 'Demo City Radio']);
  await card(media.page, 'Another Heritage Paper').getByRole('button', { name: 'Edit Another Heritage Paper' }).click();
  await media.page.waitForSelector('#gc-drawer:not([hidden]) #k-outlet');
  await server.sql(`delete from public.cal_contacts where outlet = 'Another Heritage Paper'`);
  await media.page.fill('#k-phone', '212-555-0100');
  await D(media.page).getByRole('button', { name: 'Save changes' }).click();
  await toast(media.page, /^That contact is no longer on the list\.$/);
  await closed(media.page);
  assert.deepEqual(await outlets(media.page), ['Example Heritage Weekly', 'Sample Borough Paper', 'Demo City Radio'], 'its card is gone with it');
  await card(media.page, 'Sample Borough Paper').getByRole('button', { name: 'Edit Sample Borough Paper' }).click();
  await media.page.waitForSelector('#gc-drawer:not([hidden]) #k-outlet');
  await D(media.page).getByRole('button', { name: 'Delete' }).click();
  await D(media.page).getByRole('button', { name: 'Remove contact' }).click();
  await toast(media.page, /^Sample Borough Paper removed$/);
  await closed(media.page);
  assert.deepEqual(await onList(), ['Demo City Radio', 'Example Heritage Weekly']);

  step('an import with a row the database refuses saves nothing and names the row; put right, it updates and adds');
  const csv = (rows) => ({ name: 'second.csv', mimeType: 'text/csv', buffer: Buffer.from(['Outlet,Phone,Priority Tier', ...rows].join('\r\n'), 'utf8') });
  await media.page.setInputFiles('#gc-contacts-file', csv(['Placeholder TV 9,212-555-0104,A', 'X,212-555-0105,B', 'demo city radio,646-555-0103,A']));
  await media.page.waitForSelector('.cimport [data-act="contacts-import-run"]');
  assert.match(await media.page.locator('.cimport').innerText(), /3 outlets found: 2 to add, 1 already on the list \(1 would change\)\./);
  await media.page.locator('.cimport [data-act="contacts-import-run"]').click();
  await media.page.waitForSelector('.cimport [role="alert"]');
  assert.equal(await media.page.locator('.cimport [role="alert"]').innerText(), 'Row 2 (X): Give the outlet a name.');
  assert.deepEqual(await onList(), ['Demo City Radio', 'Example Heritage Weekly'], 'the row before the bad one was not kept either');
  assert.equal(await media.page.locator('.cimport [data-act="contacts-import-run"]').isEnabled(), true);
  await media.page.locator('.cimport').getByRole('button', { name: 'Cancel' }).click();
  await media.page.setInputFiles('#gc-contacts-file', csv(['Placeholder TV 9,212-555-0104,A', 'demo city radio,646-555-0103,A', 'Example Heritage Weekly,212-555-0199,A']));
  await media.page.waitForSelector('.cimport [data-act="contacts-import-run"]');
  assert.match(await media.page.locator('.cimport').innerText(), /3 outlets found: 1 to add, 2 already on the list \(1 would change\)\./);
  await media.page.locator('.cimport [data-act="contacts-import-run"]').click();
  await toast(media.page, /^Imported: 1 added, 1 updated\. 1 already matched\.$/);
  assert.deepEqual(await outlets(media.page), ['Demo City Radio', 'Example Heritage Weekly', 'Placeholder TV 9'], 'the radio station moved up to Tier A, under its own spelling');
  const after = await one(`select tier, phone, emails, updated_by from public.cal_contacts where id = $1`, [radio.id]);
  assert.deepEqual(after, { tier: 'A', phone: '646-555-0103', emails: 'newsroom@cityradio.example', updated_by: staffUser.id }, 'a column the sheet lacks left its field alone');
  await media.page.locator(`.tab[data-view="${viewBeforeContacts}"]`).click();
}

// ------------------------------------------------------------------ a second device
step('signing in on a laptop needs the right PIN, and signs out the phone');
const laptop = await open('laptop', DESKTOP);
await laptop.page.locator('#gc-actions').getByRole('button', { name: 'Sign in' }).click();
await laptop.page.locator('.modes .seg', { hasText: "I've signed in before" }).click();
await laptop.page.fill('#s-name', 'jean louis');
await laptop.page.fill('#s-pin', '11111');
await D(laptop.page).getByRole('button', { name: 'Sign in', exact: true }).click();
await formError(laptop.page, /PIN does not match/);
await laptop.page.fill('#s-pin', '24680');
await D(laptop.page).getByRole('button', { name: 'Sign in', exact: true }).click();
await toast(laptop.page, /Signed in as Jean Louis/);
await laptop.page.waitForSelector('#gc-actions >> text=Request a post');
await phone.page.reload();
await toast(phone.page, /signed out on this device/);
await phone.page.locator('#gc-actions').getByRole('button', { name: 'Sign in' }).click();
assert.match(await D(phone.page).innerText(), /signed in on another phone or computer/);
assert.equal(await phone.page.inputValue('#s-name'), 'Jean Louis');
await phone.page.keyboard.press('Escape');

step('the media team resets his PIN; the new PIN works on the phone');
await media.page.getByRole('button', { name: 'Manage access' }).click();
await media.page.waitForSelector('.person:has-text("Jean Louis")');
await media.page.locator('.person', { hasText: 'Jean Louis' }).getByRole('button', { name: 'Reset PIN' }).click();
await media.page.locator('.person input[type=password]').fill('1357');
await D(media.page).getByRole('button', { name: 'Save PIN' }).click();
await toast(media.page, /PIN reset/);
await phone.page.locator('#gc-actions').getByRole('button', { name: 'Sign in' }).click();
await phone.page.fill('#s-pin', '1357');
await D(phone.page).getByRole('button', { name: 'Sign in', exact: true }).click();
await toast(phone.page, /Signed in as Jean Louis/);

step('the media team makes him a viewer again; he can no longer request');
await media.page.locator('.person', { hasText: 'Jean Louis' }).getByRole('button', { name: 'Make viewer' }).click();
await toast(media.page, /no longer sends requests/);
await reload(phone.page);
await phone.page.waitForSelector('#gc-view .row, #gc-view .monthbar');
assert.equal(await phone.page.locator('#gc-actions').getByRole('button', { name: 'Request a post' }).count(), 0);
assert.equal(await phone.page.locator('[data-act="add-event"]').count(), 0, 'or add events');
assert.match(await phone.page.locator('#gc-work [data-work="mine"]').innerText(), /Assigned to me\s*2/, 'he keeps what is assigned to him');

step('the media team removes him; his request, files, and event stay, and his assignments go');
await media.page.locator('.person', { hasText: 'Jean Louis' }).getByRole('button', { name: 'Remove', exact: true }).click();
assert.match(await media.page.locator('.person', { hasText: 'Jean Louis' }).innerText(), /His requests and events stay\. Anything assigned to him comes off\./);
await media.page.locator('.person', { hasText: 'Jean Louis' }).getByRole('button', { name: 'Remove', exact: true }).click();
await toast(media.page, /removed/);
assert.equal((await one(`select count(*)::int as n from public.cal_members`)).n, 0);
assert.equal((await one(`select contact_name from public.cal_requests where title = 'Alpha Academy college tour'`)).contact_name, 'Jean Louis');
assert.deepEqual(await one(`select member_id, contact_name from public.cal_events where title = 'Alpha Academy campus visit'`), { member_id: null, contact_name: 'Jean Louis' },
  'his event stays, with his name on it');
assert.deepEqual(await server.sql('select assignee_name, event_id from public.cal_assignments'), [{ assignee_name: 'Eugene Aiken', event_id: social.id }],
  'what he had is free again, and the media team keeps its own');
await reload(phone.page);
await phone.page.waitForSelector('.empty h2:has-text("Sign in to see the calendar")');

step('the media team changes the chapter code');
await media.page.fill('#gc-new-code', 'Spring 2027 code');
await D(media.page).getByRole('button', { name: 'Change code' }).click();
await toast(media.page, /Chapter code changed/);
await media.page.keyboard.press('Escape');

step('the media team signs out and back in with email and password');
await media.page.locator('.who').getByRole('button', { name: 'Sign out' }).click();
await toast(media.page, /Signed out/);
await media.page.locator('#gc-actions').getByRole('button', { name: 'Sign in' }).click();
await media.page.locator('.modes .seg', { hasText: 'Media team' }).click();
await media.page.fill('#s-email', 'eugene@example.org');
await media.page.fill('#s-password', 'wrong password');
await D(media.page).getByRole('button', { name: 'Sign in', exact: true }).click();
await formError(media.page, /email and password do not match/);
await media.page.fill('#s-password', 'black and gold 1906');
await D(media.page).getByRole('button', { name: 'Sign in', exact: true }).click();
await toast(media.page, /Signed in as Eugene Aiken/);

// ------------------------------------------------------------------ results
step('Results starts with nothing connected');
// Two calendar posts on quiet days in the past, and what Instagram and Threads will report.
const quiet = [];
for (let i = 12; quiet.length < 3 && i < 300; i++) {
  const d = nyDate(-i);
  if (!(await one('select count(*)::int as n from public.cal_posts where date = $1', [d])).n) quiet.push(d);
}
// The unmatched post goes on the latest day: the list covers days since the calendar's first post.
const [dayC, dayA, dayB] = quiet;
await server.sql(`insert into public.cal_posts (id, date, title, category, platforms, status) values
  ('p-results-a', $1, 'Results post A', 'chapter', '{instagram,threads}', 'posted'), ('p-results-b', $2, 'Results post B', 'program', '{instagram}', 'posted')`, [dayA, dayB]);
server.meta.add('instagram', '1801', `${dayA}T22:00:00+0000`,
  { caption: 'Results post A on Instagram', media_type: 'IMAGE', media_product_type: 'FEED', permalink: 'https://www.instagram.com/p/A1/', like_count: 80, comments_count: 6 },
  { views: 900, reach: 700, likes: 80, comments: 6, saved: 9, shares: 12, total_interactions: 107 });
server.meta.add('instagram', '1802', `${dayC}T21:00:00+0000`,
  { caption: 'Thank you to everyone who came out', media_type: 'IMAGE', media_product_type: 'FEED', permalink: 'https://www.instagram.com/p/A2/', like_count: 30, comments_count: 2 },
  { views: 300, reach: 250, likes: 30, comments: 2, saved: 1, shares: 3, total_interactions: 36 });
server.meta.add('threads', '3101', `${dayA}T23:00:00+0000`,
  { text: 'Results post A on Threads', permalink: 'https://www.threads.com/@gil1906/post/T1', media_type: 'TEXT_POST', is_quote_post: false },
  { views: 200, likes: 10, replies: 2, reposts: 1, quotes: 0, shares: 1 });
// The Edge Function sends the browser to Instagram's or Threads' sign-in, which this test plays:
// it checks where the function sent the browser, then goes straight on to the callback with a code.
const signIns = [];
await media.page.route(/\/functions\/v1\/calendar-social\/connect/, async (route) => {
  const res = await route.fetch({ maxRedirects: 0 });
  const to = new URL(res.headers().location);
  signIns.push(to);
  const code = to.host === 'www.instagram.com' ? 'ig-code-1' : 'th-code-1';
  await route.fulfill({ status: 302, headers: { location: `${to.searchParams.get('redirect_uri')}?code=${code}&state=${to.searchParams.get('state')}` } });
});
await media.page.locator('.tab', { hasText: 'Results' }).click();
await media.page.waitForSelector('.results .acct');
assert.match(await media.page.locator('#gc-view').innerText(), /Connect the chapter's accounts/);

step('the media team connects Instagram through the Edge Function, and the first sync matches by date');
await media.page.locator('.acct', { hasText: 'Instagram' }).getByRole('button', { name: 'Connect Instagram' }).click();
await media.page.waitForSelector('.rnote:has-text("Instagram is connected")', { timeout: 15000 });
assert.equal(new URL(media.page.url()).search, '', 'the note from Connect leaves the address');
assert.equal(signIns[0].origin + signIns[0].pathname, 'https://www.instagram.com/oauth/authorize');
assert.equal(signIns[0].searchParams.get('redirect_uri'), `${server.origin}/functions/v1/calendar-social/callback`);
await server.settle();
assert.deepEqual(await one(`select username, account_id from public.cal_social_accounts where platform = 'instagram'`), { username: 'gil1906', account_id: '17841400000000001' });
assert.deepEqual(await server.sql(`select media_id, post_id, match_source from public.cal_social_posts order by media_id`), [
  { media_id: '1801', post_id: 'p-results-a', match_source: 'date' },
  { media_id: '1802', post_id: null, match_source: null }
]);
await reload(media.page);
await media.page.waitForSelector('.results .kpis');
await media.page.locator('.seg[data-period="all"]').click();
assert.match(await media.page.locator('.card', { hasText: 'Top posts' }).innerText(), /Results post A/);
assert.match(await media.page.locator('.card', { has: media.page.locator('h3', { hasText: 'Not matched yet' }) }).innerText(), /Thank you to everyone who came out/);
await shot(media.page, 'results');

step('he matches the other post by hand');
await media.page.locator('.card', { has: media.page.locator('h3', { hasText: 'Not matched yet' }) }).locator('.row').first().click();
await media.page.selectOption('#gc-social-post', 'p-results-b');
await D(media.page).getByRole('button', { name: 'Save match' }).click();
await toast(media.page, /Matched to Results post B/);
assert.deepEqual(await one(`select post_id, match_source from public.cal_social_posts where media_id = '1802'`), { post_id: 'p-results-b', match_source: 'manual' });
await media.page.keyboard.press('Escape');

step('the media team connects Threads too');
await media.page.locator('.acct', { hasText: 'Threads' }).getByRole('button', { name: 'Connect Threads' }).click();
await media.page.waitForSelector('.rnote:has-text("Threads is connected")', { timeout: 15000 });
assert.equal(signIns[1].origin + signIns[1].pathname, 'https://threads.com/oauth/authorize');
await server.settle();
assert.deepEqual(await one(`select post_id, match_source from public.cal_social_posts where media_id = '3101'`), { post_id: 'p-results-a', match_source: 'date' });

step('Refresh now asks the Edge Function to sync, the way the nightly job does');
await reload(media.page);
await media.page.getByRole('button', { name: 'Refresh now' }).click();
await toast(media.page, /Refreshing/);
const call = await one('select url, headers from net.http_calls order by id desc limit 1');
assert.equal(call.url, `${server.origin}/functions/v1/calendar-social/sync`);
server.meta.numbers.set('1801', { views: 1250, reach: 900, likes: 95, comments: 7, saved: 10, shares: 15, total_interactions: 127 });
const synced = await fetch(call.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-sync-key': call.headers['x-sync-key'] }, body: '{}' });
assert.equal(synced.status, 202);
await server.settle();
assert.equal((await one(`select views::int from public.cal_social_posts where media_id = '1801'`)).views, 1250);

step("the post's drawer on the calendar shows its results");
await reload(media.page);
await media.page.locator('.seg[data-period="all"]').click();
await media.page.locator('.postbtn', { hasText: 'Results post A' }).first().click();
await D(media.page).locator('.resline [data-act="post"]').click();
await media.page.waitForSelector('#gc-drawer h4:has-text("Results")');
assert.match(await D(media.page).locator('.block', { hasText: 'Results' }).innerText(), /1,250\s+views/);
await media.page.keyboard.press('Escape');

step('when Meta blocks the calendar, Results says the numbers stopped, why, and not to disconnect');
const card = (label) => media.page.locator('.acct', { has: media.page.locator('.acct-name', { hasText: label }) });
const igCard = () => card('Instagram');
const thCard = () => card('Threads');
const nightly = async () => {
  const res = await fetch(call.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-sync-key': call.headers['x-sync-key'] }, body: '{}' });
  assert.equal(res.status, 202, 'the function answers 202 whether or not the sync then works');
  await server.settle();
};
await reload(media.page);
await media.page.locator('.tab', { hasText: 'Results' }).click();
assert.equal(await media.page.locator('.acct .pill', { hasText: 'Connected' }).count(), 2);
assert.equal(await media.page.locator('.results > .rnote').count(), 0);
// A sync that saves but leaves a note (Instagram asked it to slow down) is still a good night.
server.meta.rateLimitAfter = server.meta.insightCalls;
await nightly();
server.meta.rateLimitAfter = Infinity;
await reload(media.page);
await media.page.locator('.tab', { hasText: 'Results' }).click();
await media.page.waitForSelector('.acct .hint');
assert.equal(await media.page.locator('.acct .pill', { hasText: 'Connected' }).count(), 2);
assert.match(await igCard().locator('.hint').innerText(), /^Instagram asked the calendar to slow down\./);
assert.equal(await igCard().locator('.hint.warn').count(), 0, 'a note, not a warning');
assert.match(await igCard().innerText(), /@gil1906\. Last sync today at \d/);
// The last sync that saved was weeks ago, and tonight's gets Meta's refusal.
await server.sql(`update public.cal_social_accounts set last_sync_at = now() - interval '26 days'`);
server.meta.blocked = true;
await nightly();
assert.deepEqual((await one(`select last_error_detail from public.cal_social_accounts where platform = 'instagram'`)).last_error_detail,
  { kind: 'blocked', request: 'GET graph.instagram.com/v25.0/me', status: 400, code: 200, subcode: 5258005, type: 'OAuthException', trace: 'AbCdEfGh1234567' });
await reload(media.page);
await media.page.locator('.tab', { hasText: 'Results' }).click();
await media.page.waitForSelector('.acct .pill:has-text("Not updating")');
assert.equal(await media.page.locator('.acct .pill', { hasText: 'Not updating' }).count(), 2);
assert.equal(await media.page.locator('.acct .pill', { hasText: 'Connected' }).count(), 0);
assert.match(await igCard().innerText(), /@gil1906\. Numbers last updated \w+ \d+(, \d{4})? \(2\d days ago\)\. Last try today at \d/);
assert.match(await igCard().locator('.hint.warn').innerText(), /^Instagram is refusing the calendar's requests \(Meta says: API access blocked\)\. Signing in again won't fix this\./);
assert.equal(await igCard().getByRole('button', { name: 'Reconnect' }).count(), 0, 'signing in again is not offered: it would not help');
assert.match(await media.page.locator('.results > .rnote').innerText(), /^Instagram and Threads haven't sent new numbers since \w+ \d+(, \d{4})? \(2\d days ago\)\. What's below is from then\./);
await shot(media.page, 'results-not-updating');
await igCard().getByRole('button', { name: 'Disconnect' }).click();
assert.match(await igCard().innerText(), /Disconnect Instagram\? That won't bring the numbers back, and connecting again may not work while the problem lasts\. Left connected, the sync picks up on its own once it clears\./);
await igCard().getByRole('button', { name: 'Cancel' }).click();
assert.equal((await one(`select count(*)::int as n from public.cal_social_accounts`)).n, 2);

step('once Meta lets the calendar back in, the next sync clears it with nothing to do');
server.meta.blocked = false;
await nightly();
await reload(media.page);
await media.page.locator('.tab', { hasText: 'Results' }).click();
await media.page.waitForSelector('.acct .pill:has-text("Connected")');
assert.equal(await media.page.locator('.acct .pill', { hasText: 'Connected' }).count(), 2);
assert.match(await igCard().innerText(), /@gil1906\. Last sync today at \d/);
assert.equal(await igCard().locator('.hint').count(), 0);
assert.equal(await media.page.locator('.results > .rnote').count(), 0);

step('the media team disconnects Threads; its token is gone and its numbers stay');
await thCard().getByRole('button', { name: 'Disconnect' }).click();
await thCard().getByRole('button', { name: 'Disconnect' }).click();
await toast(media.page, /Threads disconnected/);
assert.equal((await one(`select count(*)::int as n from public.cal_social_accounts where platform = 'threads'`)).n, 0);
assert.equal((await one(`select count(*)::int as n from vault.secrets where name = 'calendar_threads_token'`)).n, 0);
assert.equal((await one(`select count(*)::int as n from public.cal_social_posts where platform = 'threads'`)).n, 1);

await browser.close();
await server.close();
if (errors.length) {
  console.error('Browser errors:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('Live mode passed: visitors locked out, the page before and after the events migration, a brother who views, a chair who requests with files and adds an event, coverage and assignments, the media playbook, the media contacts before and after their migration, the media team, and Results.');
