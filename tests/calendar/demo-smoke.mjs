// Demo mode in a real browser: every role, the drawers, writes, exports, and phone layout,
// with events, coverage requests, and assignments.
// The page runs on sample data in the browser (assets/calendar/api-demo.js); no database needed.
//
//   npm install --no-save playwright@1.56.0
//   npx playwright install chromium   (once)
//   node tests/calendar/demo-smoke.mjs
//
// Optional: SCREENSHOTS=dir saves screenshots at desktop and phone widths.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { startLiveServer } from './live-server.mjs';

const SHOTS = process.env.SCREENSHOTS || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const server = await startLiveServer({ port: 5182, demo: true });
const BASE = server.origin;
const step = (s) => console.log('·', s);
const shot = async (page, name, opts = {}) => { if (SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: `${SHOTS}/demo-${name}.png`, ...opts }); } };

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// The sample calendar is the 2026-2027 year, so the page's clock is set inside it.
const TODAY = '2026-10-13T16:00:00Z'; // noon in New York, two days before the sample calendar's first post
const inDays = (n) => { const d = new Date(TODAY); d.setDate(d.getDate() + n); return iso(d); };
const longDay = (n) => { const d = new Date(TODAY); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'America/New_York' }); };

const browser = await chromium.launch();
const errors = [];
async function open(viewport) {
  const ctx = await browser.newContext({ viewport, timezoneId: 'America/New_York', acceptDownloads: true });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date(TODAY));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.route(/fonts\.googleapis\.com|fonts\.gstatic\.com|googletagmanager\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.goto(`${BASE}/calendar.html`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#gc-view .monthbar, #gc-view .agendabar');
  return { ctx, page };
}
const toastText = async (page) => { await page.waitForSelector('#gc-toast:not([hidden])'); return page.textContent('#gc-toast'); };
// Waits for the toast to say this, since the toast from the step before may still be showing.
const toastSays = async (page, text) => {
  await page.waitForFunction((t) => { const el = document.querySelector('#gc-toast'); return el && !el.hidden && el.textContent.includes(t); }, text);
  return page.textContent('#gc-toast');
};
const drawer = (page) => page.locator('#gc-drawer');

// ------------------------------------------------------------------ desktop, media team
{
  const { ctx, page } = await open({ width: 1440, height: 900 });
  step('loads as the media team in the demo');
  assert.match(await page.textContent('.who'), /Media team \(demo\)/);
  assert.equal(await page.locator('.tab[aria-selected="true"]').textContent(), 'Calendar');
  assert.equal(await page.locator('#gc-req-badge').textContent(), '1');

  step('Sign in on the menu, for someone already signed in, says so and leaves the view named on the address');
  {
    // The menu's link on this page is "#signin" alone, and a click on it is acted on directly.
    const signinLink = () => page.evaluate(() => document.querySelector('a[href="#signin"]').click());
    await page.locator('.tab', { hasText: 'Agenda' }).click();
    await page.waitForSelector('.agendabar');
    const entries = await page.evaluate(() => history.length);
    await signinLink();
    assert.equal(await toastSays(page, 'already signed in'), 'You are already signed in.');
    assert.deepEqual(await page.evaluate(() => [location.hash, history.length]), ['#agenda', entries], 'a reload lands on the Agenda again, and Back has nothing new to go through');
    assert.equal(await page.locator('.tab[aria-selected="true"]').textContent(), 'Agenda');
    await page.locator('.tab', { hasText: 'Calendar' }).click();
    await page.waitForSelector('.monthbar');
    await signinLink();
    assert.equal(await page.evaluate(() => location.hash), '#calendar', 'the Calendar keeps its name too, so a phone reloads onto it and not onto the Agenda');
  }

  step('a post opens in a drawer fixed to the screen, even after scrolling');
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(400);
  await page.locator('.chip', { hasText: 'GIL brothers in NYACOA' }).click();
  await page.waitForSelector('#gc-drawer:not([hidden]) .dhead');
  await page.waitForTimeout(350); // let the slide-in finish
  const box = await drawer(page).boundingBox();
  assert.equal(Math.round(box.y), 0, 'drawer top sits at the top of the screen');
  assert.equal(Math.round(box.x + box.width), 1440);
  assert.equal(Math.round(box.height), 900);
  await shot(page, 'flow-post-drawer');

  step('quick status, edit, and save');
  await page.selectOption('#gc-quick-status', 'in-design');
  assert.match(await toastText(page), /Marked in design/);
  assert.match(await drawer(page).locator('.tags').textContent(), /In design/);
  await drawer(page).getByRole('button', { name: 'Edit' }).click();
  await page.fill('#p-title', 'GIL brothers in NYACOA leadership, confirmed');
  await drawer(page).getByRole('button', { name: 'Save changes' }).click();
  assert.match(await toastText(page), /Post saved/);
  assert.equal(await page.textContent('#gc-drawer-title'), 'GIL brothers in NYACOA leadership, confirmed');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#gc-drawer', { state: 'hidden' });

  step('add a post with a bad link, then fix it');
  await page.getByRole('button', { name: 'Add post' }).first().click();
  await page.fill('#p-title', 'Smoke test post');
  await page.fill('#p-date', inDays(20));
  await page.fill('#p-link', 'javascript:alert(1)');
  await drawer(page).getByRole('button', { name: 'Add to calendar' }).click();
  assert.match(await page.textContent('#gc-form-err'), /https/);
  await page.fill('#p-link', 'https://gil1906.org/rsvp');
  await drawer(page).getByRole('button', { name: 'Add to calendar' }).click();
  assert.match(await toastText(page), /Post added/);

  step('add an event that needs photos and video, and find it on its day');
  await page.locator('.tab', { hasText: 'Calendar' }).click();
  await page.locator('#gc-actions').getByRole('button', { name: 'Add event' }).click();
  await page.waitForSelector('#e-title');
  await drawer(page).getByRole('button', { name: 'Add event' }).click();
  assert.equal(await page.textContent('#gc-form-err'), "Add the event's name.");
  await page.fill('#e-title', 'Smoke test event');
  await page.fill('#e-date', inDays(4));
  await page.fill('#e-end', '21:00');
  await drawer(page).getByRole('button', { name: 'Add event' }).click();
  assert.equal(await page.textContent('#gc-form-err'), 'Add a start time, or clear the end time.');
  await page.fill('#e-start', '18:30');
  await page.fill('#e-location', 'Example Hall, Brooklyn');
  await page.selectOption('#e-committee', 'Education');
  await page.fill('#e-name', 'Example Staffer');
  assert.equal(await page.locator('#gc-coverage-box').isVisible(), false, 'coverage questions wait for the tick');
  await page.check('#e-coverage');
  await drawer(page).getByRole('button', { name: 'Add event' }).click();
  assert.equal(await page.textContent('#gc-kinds-err'), 'Choose what you need: photos, video, or both.');
  assert.equal(await page.evaluate(() => `${document.activeElement.name}=${document.activeElement.value}`), 'e-kinds=photo', 'focus moves to the first box to tick');
  // The button was clicked with the mouse, so no focus ring points at the boxes. The message sits
  // right under them, on screen, it is announced, and it is the only message showing.
  assert.deepEqual(await page.evaluate(() => {
    const showing = [...document.querySelectorAll('#gc-drawer .err')].filter((p) => !p.hidden && p.getClientRects().length);
    const at = showing[0].getBoundingClientRect(), body = document.querySelector('#gc-drawer .dbody').getBoundingClientRect();
    const boxes = document.querySelector('#gc-coverage-box .checks').getBoundingClientRect();
    return { showing: showing.map((p) => `${p.id}, role ${p.getAttribute('role')}`), onScreen: at.top >= body.top && at.bottom <= body.bottom + 1 && at.bottom <= innerHeight, underTheBoxes: at.top >= boxes.bottom && at.top - boxes.bottom < 40 };
  }), { showing: ['gc-kinds-err, role alert'], onScreen: true, underTheBoxes: true });
  await page.check('input[name="e-kinds"][value="photo"]');
  await page.check('input[name="e-kinds"][value="video"]');
  await page.fill('#e-note', 'Example note: the awards and a group photo.');
  await shot(page, 'flow-event-form');
  await drawer(page).getByRole('button', { name: 'Add event' }).click();
  assert.equal(await toastSays(page, 'Event added'), 'Event added. The media team will hear that it needs coverage.');
  await page.waitForSelector('#gc-drawer', { state: 'hidden' });
  const eventChip = () => page.locator('.chip.ev', { hasText: 'Smoke test event' });
  assert.equal(await eventChip().count(), 1, 'the event sits on the month grid, marked as an event');
  assert.equal(await eventChip().locator('.cam').count(), 1, 'its chip carries the camera');
  assert.match(await page.textContent('#gc-daypanel h3'), new RegExp(longDay(4)));
  const dayRow = await page.locator('#gc-daypanel .row', { hasText: 'Smoke test event' }).innerText();
  assert.match(dayRow, /Event/);
  assert.match(dayRow, /6:30 PM to 9:00 PM/);
  assert.match(dayRow, /Example Hall, Brooklyn/);
  assert.match(dayRow, /Needs coverage/);
  assert.match(await page.locator('.cat-toggle.ev').innerText(), /Events\s*4/, 'the Events toggle counts it');
  await shot(page, 'flow-calendar-events', { fullPage: true });

  step('open the event, assign coverage, and see it Covered');
  await eventChip().click();
  await page.waitForSelector('#gc-drawer:not([hidden]) #gc-assign');
  assert.match(await drawer(page).locator('.tags').textContent(), /Event.*Needs coverage/s);
  assert.match(await drawer(page).innerText(), /Education asked the media committee for photos and video\./);
  await drawer(page).getByRole('button', { name: 'Assign', exact: true }).click();
  assert.equal(await toastSays(page, 'Choose someone'), 'Choose someone to assign.');
  await page.selectOption('#gc-assign-who', { label: 'Example Videographer (no email on file)' });
  await drawer(page).getByRole('button', { name: 'Assign', exact: true }).click();
  assert.equal(await toastSays(page, 'Example Videographer'), 'Assigned to Example Videographer. No email on file, so let him know.');
  await page.selectOption('#gc-assign-who', { label: 'Example Photographer' });
  await page.fill('#gc-assign-note', 'Example note: arrive early.');
  await drawer(page).getByRole('button', { name: 'Assign', exact: true }).click();
  assert.equal(await toastSays(page, 'Example Photographer'), 'Assigned to Example Photographer. He gets an email.');
  assert.match(await drawer(page).locator('.tags').textContent(), /Covered/);
  assert.equal(await drawer(page).locator('.assignee').count(), 2, 'more than one person can have it');
  await shot(page, 'flow-event-drawer');
  await drawer(page).getByRole('button', { name: 'Remove Example Videographer' }).click();
  assert.equal(await toastSays(page, 'no longer'), 'Example Videographer no longer has this one.');
  assert.equal(await drawer(page).locator('.assignee').count(), 1);
  assert.match(await drawer(page).locator('.assignee').innerText(), /Example Photographer\s+Example note: arrive early\./);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#gc-drawer', { state: 'hidden' });
  assert.equal(await page.locator('.chip.ev.needs', { hasText: 'Smoke test event' }).count(), 0, 'the chip stops asking');

  step('assign a post, and see who has it');
  await page.locator('.chip', { hasText: 'GIL brothers in NYACOA' }).click();
  await page.waitForSelector('#gc-drawer:not([hidden]) #gc-assign');
  assert.match(await drawer(page).locator('.assignee').innerText(), /Media team \(demo\)\s+Assigned to you/i);
  await page.selectOption('#gc-assign-who', { label: 'Example Designer' });
  await drawer(page).getByRole('button', { name: 'Assign', exact: true }).click();
  assert.equal(await toastSays(page, 'Example Designer'), 'Assigned to Example Designer. He gets an email.');
  assert.equal(await drawer(page).locator('.assignee').count(), 2);
  await drawer(page).getByRole('button', { name: 'Edit' }).click();
  await drawer(page).getByRole('button', { name: 'Save changes' }).click();
  await toastSays(page, 'Post saved');
  assert.equal(await drawer(page).locator('.assignee').count(), 2, 'saving the post leaves its assignments alone');
  await shot(page, 'flow-post-assigned');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#gc-drawer', { state: 'hidden' });
  assert.match(await page.textContent('#gc-mine'), /GIL brothers in NYACOA leadership, confirmed/, 'the rail lists what the media team login has');

  step('Needs coverage lists an event until someone has it');
  assert.equal(await page.locator('#gc-req-badge').textContent(), '1', 'coverage does not count as a request');
  assert.match(await page.textContent('#gc-desk-cover'), /1 event needs coverage/);
  await page.locator('#gc-desk-cover button').click();
  await page.waitForSelector('.agendabar');
  assert.equal(await page.getAttribute('#gc-work [data-work="cover"]', 'aria-pressed'), 'true');
  assert.match(await page.textContent('#gc-view h2'), /Needs coverage/);
  assert.equal(await page.locator('#gc-view .row').count(), 1);
  assert.equal(await page.locator('.cat-toggle').first().isDisabled(), true, 'a work list sets the category filters aside');
  await shot(page, 'flow-needs-coverage');
  await page.locator('#gc-view .row', { hasText: 'Example: Alpha Academy campus visit' }).click();
  await page.waitForSelector('#gc-drawer:not([hidden]) #gc-assign');
  await page.selectOption('#gc-assign-who', { label: 'Example Photographer' });
  await drawer(page).getByRole('button', { name: 'Assign', exact: true }).click();
  await toastSays(page, 'Assigned to Example Photographer');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#gc-drawer', { state: 'hidden' });
  assert.equal(await page.locator('#gc-view .row').count(), 0, 'it leaves the list once someone has it');
  assert.match(await page.textContent('#gc-view'), /Nothing needs coverage/);
  assert.match(await page.textContent('#gc-desk-cover'), /No upcoming events are waiting on coverage\./);
  await page.locator('#gc-work [data-work="cover"]').click();
  assert.equal(await page.getAttribute('#gc-work [data-work="cover"]', 'aria-pressed'), 'false');

  step('agenda shows posts and events, and both exports download');
  await page.locator('.tab', { hasText: 'Agenda' }).click();
  await page.waitForSelector('.agendabar');
  assert.ok(await page.locator('.row', { hasText: 'Smoke test post' }).count() === 1);
  assert.match(await page.locator('.row', { hasText: 'Smoke test event' }).innerText(), /Event[\s\S]*Assigned to Example Photographer[\s\S]*Covered/);
  const rows = await page.locator('#gc-view .row').count();
  const [csvDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Spreadsheet' }).click()]);
  assert.equal(csvDl.suggestedFilename(), 'gil-content-calendar.csv');
  const csv = readFileSync(await csvDl.path(), 'utf8');
  assert.ok(csv.startsWith('﻿Date,Title,Category'));
  assert.equal(csv.trim().split('\r\n').length, rows + 1, 'one CSV row per agenda row');
  assert.match(csv, /Smoke test post/);
  assert.match(csv.split('\r\n')[0], /,Time,Place,Coverage,Assigned to$/, 'the new columns sit at the end');
  const eventLine = csv.split('\r\n').find((l) => l.includes('Smoke test event'));
  assert.ok(eventLine.startsWith(`${inDays(4)},Smoke test event,Event,`), 'an event is a row with Event as its category');
  assert.match(eventLine, /6:30 PM to 9:00 PM,"Example Hall, Brooklyn",/);
  assert.match(eventLine, /Example Photographer$/);
  const [icsDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Calendar file' }).click()]);
  const ics = readFileSync(await icsDl.path(), 'utf8');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, rows);
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, `ICS line too long: ${line}`);
  assert.match(ics, /SUMMARY:Smoke test post/);
  assert.match(ics, /URL:https:\/\/gil1906.org\/rsvp/);
  const vevent = ics.split('BEGIN:VEVENT').find((v) => v.includes('SUMMARY:Smoke test event'));
  const stamp = inDays(4).replace(/-/g, '');
  assert.match(vevent, new RegExp(`DTSTART:${stamp}T183000\r\n`), 'an event with a start time is a timed entry');
  assert.match(vevent, new RegExp(`DTEND:${stamp}T210000\r\n`));
  assert.match(vevent, /LOCATION:Example Hall\\, Brooklyn/);

  step('choosing a status or a program sets the Events toggle aside, and clearing it brings the events back');
  const eventsToggle = page.locator('.cat-toggle.ev');
  const eventRows = () => page.locator('#gc-view .row:has(.mark)').count();
  const eventsShown = await eventRows();
  assert.ok(eventsShown > 0);
  for (const pick of ['#gc-f-status', '#gc-f-program']) {
    await page.selectOption(pick, { index: 1 });
    assert.equal(await eventsToggle.isDisabled(), true, 'an event has no status and no program, so the toggle steps aside at once');
    assert.match(await eventsToggle.getAttribute('title'), /Clear those two filters to see events\./);
    assert.equal(await eventRows(), 0);
    await page.selectOption(pick, '');
    assert.equal(await eventsToggle.isDisabled(), false, 'and it comes back with the filter cleared');
    assert.equal(await eventsToggle.getAttribute('aria-pressed'), 'true');
    assert.equal(await eventRows(), eventsShown, 'with the events, and no reload');
  }

  step('an event that is over and asked for coverage does not say it needs it, and no one is told the media team will hear');
  await page.locator('#gc-actions').getByRole('button', { name: 'Add event' }).click();
  await page.waitForSelector('#e-title');
  await page.fill('#e-title', 'Smoke test past event');
  await page.fill('#e-date', inDays(-6));
  await page.selectOption('#e-committee', 'Education');
  await page.fill('#e-name', 'Example Staffer');
  await page.check('#e-coverage');
  await page.check('input[name="e-kinds"][value="photo"]');
  await drawer(page).getByRole('button', { name: 'Add event' }).click();
  assert.equal(await toastSays(page, 'Event added'), 'Event added', 'the media team is not emailed about a day that has passed');
  await page.waitForSelector('#gc-drawer', { state: 'hidden' });
  await page.check('#gc-past');
  const pastRow = page.locator('#gc-view .row', { hasText: 'Smoke test past event' });
  assert.doesNotMatch(await pastRow.innerText(), /Needs coverage|Covered/, 'no pill: it is over, and no one had it');
  assert.match(await page.locator('#gc-work [data-work="cover"]').innerText(), /Needs coverage\s*0/, 'and it is not counted as waiting');
  await pastRow.click();
  await page.waitForSelector('#gc-drawer:not([hidden]) #gc-assign');
  assert.doesNotMatch(await drawer(page).locator('.tags').textContent(), /Needs coverage/);
  await page.selectOption('#gc-assign-who', { label: 'Example Photographer' });
  await drawer(page).getByRole('button', { name: 'Assign', exact: true }).click();
  await toastSays(page, 'Assigned to Example Photographer');
  assert.match(await drawer(page).locator('.tags').textContent(), /Covered/, 'once someone had it, it says Covered');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#gc-drawer', { state: 'hidden' });
  await page.uncheck('#gc-past');

  step('a crowded day keeps a post among its chips, and the exports take a name that starts like a formula and an event with no length');
  // Two more events on a day that has one event and one post. The first is named like a
  // spreadsheet formula and ends when it starts.
  for (const [title, at] of [['=2+2 Smoke test formula', '19:00'], ['Smoke test crowded day', '20:00']]) {
    await page.locator('#gc-actions').getByRole('button', { name: 'Add event' }).click();
    await page.waitForSelector('#e-title');
    await page.fill('#e-title', title);
    await page.fill('#e-date', inDays(9));
    await page.fill('#e-start', at);
    await page.fill('#e-end', at);
    await page.selectOption('#e-committee', 'Education');
    await page.fill('#e-name', 'Example Staffer');
    await drawer(page).getByRole('button', { name: 'Add event' }).click();
    await toastSays(page, 'Event added');
    await page.waitForSelector('#gc-drawer', { state: 'hidden' });
  }
  const [csvDl2] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Spreadsheet' }).click()]);
  const csv2 = readFileSync(await csvDl2.path(), 'utf8').split('\r\n');
  assert.ok(csv2.find((l) => l.includes('Smoke test formula')).startsWith(`${inDays(9)},'=2+2 Smoke test formula,Event,`), 'a single quote keeps a spreadsheet from running it');
  assert.ok(csv2.find((l) => l.includes('NYACOA')).startsWith(`${inDays(2)},"GIL brothers in NYACOA leadership, confirmed",Chapter events,`), 'and every other cell is written as before');
  const [icsDl2] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Calendar file' }).click()]);
  const noLength = readFileSync(await icsDl2.path(), 'utf8').split('BEGIN:VEVENT').find((v) => v.includes('Smoke test formula'));
  assert.match(noLength, new RegExp(`DTSTART:${inDays(9).replace(/-/g, '')}T190000\r\n`));
  assert.doesNotMatch(noLength, /DTEND/, 'an end at the start is left out, so it is not a 24 hour entry');
  await page.locator('.tab', { hasText: 'Calendar' }).click();
  await page.waitForSelector('.monthbar');
  const crowded = page.locator(`.cell:has(.daynum[data-date="${inDays(9)}"]) .chips > *`);
  assert.deepEqual(await crowded.evaluateAll((nodes) => nodes.map((n) => (n.classList.contains('more') ? n.textContent : n.classList.contains('ev') ? 'event' : 'post'))),
    ['event', 'event', 'post', '+1 more'], 'three events do not push the day\'s post off the grid');
  const nameBox = await page.locator('.chip.ev .tt', { hasText: 'Smoke test formula' }).evaluate((n) => ({ lines: Math.round(n.getBoundingClientRect().height / parseFloat(getComputedStyle(n).lineHeight)), wraps: getComputedStyle(n).whiteSpace !== 'nowrap' }));
  assert.deepEqual(nameBox, { lines: 2, wraps: true }, 'an event\'s name wraps to a second line, as a post\'s title does');
  await page.locator('.tab', { hasText: 'Agenda' }).click();
  await page.waitForSelector('.agendabar');

  step('requests: approve the example request onto the calendar');
  await page.locator('.tab', { hasText: 'Requests' }).click();
  await page.waitForSelector('.reqhead');
  await shot(page, 'flow-requests-staff');
  await page.locator('.req', { hasText: 'Wine and Chill' }).getByRole('button', { name: 'Open' }).click();
  await drawer(page).getByRole('button', { name: 'Add to calendar' }).click();
  assert.equal(await page.inputValue('#p-title'), 'Example: Wine and Chill flyer');
  assert.equal(await page.inputValue('#p-committee'), 'Social & Fundraising');
  await drawer(page).getByRole('button', { name: 'Add to calendar' }).click();
  assert.match(await toastText(page), /Request added to the calendar/);
  await page.locator('.seg', { hasText: 'On the calendar' }).click();
  assert.equal(await page.locator('.req', { hasText: 'Wine and Chill' }).count(), 1);
  assert.equal(await page.locator('#gc-req-badge').isHidden(), true, 'no new requests left');

  step('ask for info, decline, and reopen');
  await page.locator('.seg', { hasText: 'Needs info' }).click();
  await page.locator('.req', { hasText: 'Alpha Academy recap' }).getByRole('button', { name: 'Open' }).click();
  await drawer(page).getByRole('button', { name: 'Decline' }).click();
  await drawer(page).getByRole('button', { name: 'Decline request' }).click();
  assert.match(await toastText(page), /Write a note/);
  await page.fill('#gc-review-note', 'Example: we covered this event last week.');
  await drawer(page).getByRole('button', { name: 'Decline request' }).click();
  assert.match(await toastText(page), /Request declined/);
  await drawer(page).getByRole('button', { name: 'Reopen' }).click();
  assert.match(await toastText(page), /Request reopened/);
  await drawer(page).getByRole('button', { name: 'Ask for info' }).click();
  await page.fill('#gc-review-note', 'Send three curated photos.');
  await drawer(page).getByRole('button', { name: 'Send question' }).click();
  assert.match(await toastText(page), /Question sent/);
  await page.keyboard.press('Escape');

  step('manage access: make chair, make viewer, PIN reset, removal, chapter code');
  await page.getByRole('button', { name: 'Manage access' }).click();
  await page.waitForSelector('.people');
  await shot(page, 'flow-access');
  assert.equal(await page.locator('#gc-set-public').count(), 0, 'there is no public calendar switch');
  const brotherRow = () => page.locator('.person', { hasText: 'Example Brother' });
  await brotherRow().getByRole('button', { name: 'Make chair' }).click();
  await brotherRow().getByRole('button', { name: 'Make chair' }).click();
  assert.match(await toastText(page), /Choose the committee/);
  await page.selectOption('.person select', 'Membership');
  await brotherRow().getByRole('button', { name: 'Make chair' }).click();
  assert.equal(await toastSays(page, 'Example Brother can now'), 'Example Brother can now send requests and add events for Membership.');
  await page.waitForSelector('.person:has-text("Example Brother") .pill:has-text("Chair")');
  await brotherRow().getByRole('button', { name: 'Make viewer' }).click();
  assert.match(await toastText(page), /no longer sends requests/);
  await page.waitForSelector('.person:has-text("Example Brother") .pill:has-text("Viewer")');
  const social = page.locator('.person', { hasText: 'Example Social Chair' });
  await social.getByRole('button', { name: 'Reset PIN' }).click();
  await page.locator('.person input[type=password]').fill('12');
  await drawer(page).getByRole('button', { name: 'Save PIN' }).click();
  assert.match(await toastText(page), /4 to 6 digits/);
  await page.locator('.person input[type=password]').fill('2468');
  await drawer(page).getByRole('button', { name: 'Save PIN' }).click();
  assert.match(await toastText(page), /PIN reset/);
  await page.locator('.person', { hasText: 'Example Social Chair' }).getByRole('button', { name: 'Remove' }).click();
  await page.locator('.person', { hasText: 'Example Social Chair' }).getByRole('button', { name: 'Remove' }).click();
  assert.match(await toastText(page), /removed/);
  assert.equal(await page.locator('.person', { hasText: 'Example Social Chair' }).count(), 0);
  await brotherRow().getByRole('button', { name: 'Add to media committee' }).click();
  assert.equal(await toastSays(page, 'can now be assigned'), 'Example Brother can now be assigned posts and coverage.');
  await page.waitForSelector('.person:has-text("Example Brother") .pill:has-text("Media committee")');
  await shot(page, 'flow-access-media');
  await brotherRow().getByRole('button', { name: 'Remove from media committee' }).click();
  assert.equal(await toastSays(page, 'off the media committee'), 'Example Brother is off the media committee.');
  assert.equal(await brotherRow().locator('.pill', { hasText: 'Media committee' }).count(), 0);
  await page.fill('#gc-new-code', 'abc');
  await drawer(page).getByRole('button', { name: 'Change code' }).click();
  assert.match(await page.textContent('#gc-code-err'), /at least 6/);
  await page.fill('#gc-new-code', 'Brooklyn 2027');
  await drawer(page).getByRole('button', { name: 'Change code' }).click();
  assert.match(await toastText(page), /Chapter code changed/);
  await page.keyboard.press('Escape');

  step('view as a brother: the calendar only, no requests');
  await page.locator('.demo .seg', { hasText: 'Brother' }).click();
  await page.waitForFunction(() => /Example Brother/.test(document.querySelector('.who')?.textContent || ''));
  assert.equal(await page.locator('.tab[data-view="requests"]').isHidden(), true, 'no Requests tab for brothers');
  assert.equal(await page.locator('.tab[data-view="results"]').isHidden(), true, 'no Results tab for brothers');
  assert.equal(await page.locator('.tab[data-view="playbook"]').isHidden(), true, 'no Playbook tab for brothers');
  assert.equal(await page.locator('.tab[data-view="contacts"]').isHidden(), true, 'no Contacts tab for brothers');
  assert.equal(await page.locator('#gc-actions').getByRole('button', { name: 'Request a post' }).count(), 0);
  assert.match(await page.textContent('#gc-rail'), /Requests come from committee chairs/);
  assert.equal(await page.locator('[data-act="add-post"]').count(), 0, 'brothers cannot add posts');

  step('a Brother sees the event and who has it, with nothing to add or assign');
  assert.equal(await page.locator('[data-act="add-event"]').count(), 0, 'Brothers cannot add events');
  assert.equal(await page.locator('#gc-work').isHidden(), true, 'no work lists for a Brother with nothing assigned');
  await page.locator('.tab', { hasText: 'Agenda' }).click();
  await page.waitForSelector('.agendabar');
  await page.locator('#gc-view .row', { hasText: 'Smoke test event' }).click();
  await page.waitForSelector('#gc-drawer:not([hidden]) .dhead');
  assert.match(await drawer(page).locator('.tags').textContent(), /Covered/);
  assert.match(await drawer(page).innerText(), /Example Hall, Brooklyn/);
  assert.match(await drawer(page).locator('.assignee').innerText(), /Example Photographer/);
  assert.equal(await drawer(page).locator('#gc-assign, [data-act="assign"], [data-act="unassign"], [data-act="edit-event"]').count(), 0);
  await page.keyboard.press('Escape');
  await page.locator('#gc-view .row', { hasText: 'GIL brothers in NYACOA leadership, confirmed' }).click();
  await page.waitForSelector('#gc-drawer:not([hidden]) .dhead');
  assert.equal(await drawer(page).locator('.assignee').count(), 2, 'he sees who has a post');
  assert.equal(await drawer(page).locator('#gc-assign, [data-act="assign"], [data-act="unassign"]').count(), 0);
  await page.keyboard.press('Escape');

  step('view as a chair: request a post with files, and edit it');
  await page.locator('.demo .seg', { hasText: 'Chair' }).click();
  await page.waitForFunction(() => /Example Chair/.test(document.querySelector('.who')?.textContent || ''));
  assert.equal(await page.locator('.tab[data-view="results"]').isHidden(), true, 'no Results tab for chairs');
  assert.equal(await page.locator('.tab[data-view="playbook"]').isHidden(), true, 'no Playbook tab for chairs');
  assert.equal(await page.locator('.tab[data-view="contacts"]').isHidden(), true, 'no Contacts tab for chairs');
  await page.locator('.tab', { hasText: 'Requests' }).click();
  assert.equal(await page.locator('.req .yours').count(), 1);
  await page.locator('#gc-view').getByRole('button', { name: 'Request a post' }).click();
  assert.equal(await page.inputValue('#r-name'), 'Example Chair');
  assert.equal(await page.inputValue('#r-committee'), 'Education');
  assert.equal(await page.locator('input[name="r-platforms"][value="facebook"]').count(), 0, 'Facebook is not offered');
  await page.setInputFiles('#r-files', [{ name: 'clip.mov', mimeType: 'video/quicktime', buffer: Buffer.alloc(16) }, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }]);
  await page.waitForSelector('#gc-files-err:not([hidden])');
  assert.match(await page.textContent('#gc-files-err'), /notes\.txt isn't a photo, video, or PDF/);
  await page.setInputFiles('#r-files', [{ name: 'flyer.png', mimeType: 'image/png', buffer: readFileSync(new URL('../../gil-crest.png', import.meta.url)) }]);
  await page.waitForFunction(() => document.querySelectorAll('#gc-filelist .filerow').length === 2);
  await page.fill('#r-title', 'Smoke test request');
  await page.fill('#r-date', inDays(10));
  assert.match(await page.textContent('#r-date-hint'), /Short notice/);
  await page.fill('#r-date', inDays(30));
  assert.match(await page.textContent('#r-date-hint'), /meets the three-week lead time/);
  await page.fill('#r-about', 'Who, what, when, and where for the smoke test.');
  await page.check('#r-youth');
  await drawer(page).getByRole('button', { name: 'Send request' }).click();
  assert.match(await page.textContent('#gc-form-err'), /media releases/);
  await page.check('#r-releases');
  await drawer(page).getByRole('button', { name: 'Send request' }).click();
  assert.match(await toastText(page), /Request sent/);
  assert.equal(await page.locator('.req .yours').count(), 2);
  assert.match(await page.locator('.req', { hasText: 'Smoke test request' }).textContent(), /2 files attached/);
  await page.locator('.req', { hasText: 'Smoke test request' }).getByRole('button', { name: 'Open' }).click();
  await page.waitForFunction(() => {
    const img = document.querySelector('#gc-drawer .thumb.k-image img');
    return img && img.complete && img.naturalWidth > 0;
  });
  await drawer(page).getByRole('button', { name: 'Edit request' }).click();
  await page.fill('#r-title', 'Smoke test request, updated');
  await drawer(page).getByRole('button', { name: 'Update request' }).click();
  assert.match(await toastText(page), /Request updated/);
  await shot(page, 'flow-requests-chair');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#gc-drawer', { state: 'hidden' });

  step("a chair adds his committee's event with coverage, and cannot change someone else's");
  await page.locator('#gc-actions').getByRole('button', { name: 'Add event' }).click();
  await page.waitForSelector('#e-title');
  assert.equal(await page.inputValue('#e-committee'), 'Education');
  assert.equal(await page.inputValue('#e-name'), 'Example Chair');
  await page.fill('#e-title', 'Smoke test chair event');
  await page.fill('#e-date', inDays(-1));
  await drawer(page).getByRole('button', { name: 'Add event' }).click();
  assert.equal(await page.textContent('#gc-form-err'), 'That date has passed. Choose today or a later date.');
  await page.fill('#e-date', inDays(6));
  await page.check('#e-coverage');
  await page.check('input[name="e-kinds"][value="photo"]');
  await drawer(page).getByRole('button', { name: 'Add event' }).click();
  assert.equal(await toastSays(page, 'Event added'), 'Event added. The media team will hear that it needs coverage.');
  await page.waitForSelector('#gc-view .monthbar');
  assert.equal(await page.locator('.tab[aria-selected="true"]').textContent(), 'Calendar', 'a new event shows on the calendar');
  await page.locator('.chip.ev', { hasText: 'Smoke test chair event' }).click();
  await page.waitForSelector('#gc-drawer:not([hidden]) .dhead');
  assert.match(await drawer(page).locator('.tags').textContent(), /Needs coverage/);
  assert.equal(await drawer(page).locator('#gc-assign, [data-act="assign"]').count(), 0, 'a chair asks, the media team assigns');
  await drawer(page).getByRole('button', { name: 'Edit' }).click();
  await page.fill('#e-title', 'Smoke test chair event, moved');
  await page.fill('#e-date', inDays(7));
  await drawer(page).getByRole('button', { name: 'Save changes' }).click();
  await toastSays(page, 'Event saved');
  assert.equal(await page.textContent('#gc-drawer-title'), 'Smoke test chair event, moved');
  await drawer(page).getByRole('button', { name: 'Edit' }).click();
  await drawer(page).getByRole('button', { name: 'Delete', exact: true }).click();
  assert.match(await page.textContent('#gc-dfoot'), /Delete this event for everyone\?/);
  await drawer(page).getByRole('button', { name: 'Keep it' }).click();
  assert.equal(await page.inputValue('#e-title'), 'Smoke test chair event, moved');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#gc-drawer', { state: 'hidden' });
  await page.locator('.chip.ev', { hasText: 'Smoke test event' }).click();
  await page.waitForSelector('#gc-drawer:not([hidden]) .dhead');
  assert.match(await drawer(page).innerText(), /Added by\s+Example Staffer/);
  assert.equal(await drawer(page).locator('[data-act="edit-event"], [data-act="delete-event"]').count(), 0, 'no Edit on an event he did not add');
  await page.keyboard.press('Escape');

  step('view as a Brother on the media committee: what is assigned to him, and no media team powers');
  await page.locator('.demo .seg', { hasText: 'Media committee' }).click();
  await page.waitForFunction(() => /Example Photographer/.test(document.querySelector('.who')?.textContent || ''));
  assert.equal(await page.locator('[data-act="add-post"], [data-act="add-event"], [data-act="access"]').count(), 0);
  assert.equal(await page.locator('.tab[data-view="requests"]').isHidden(), true);
  assert.equal(await page.locator('.tab[data-view="results"]').isHidden(), true);
  assert.equal(await page.locator('.tab[data-view="playbook"]').isHidden(), true, 'the playbook is for media team logins only');
  assert.equal(await page.locator('.tab[data-view="contacts"]').isHidden(), true, 'and so are the media contacts');
  assert.match(await page.textContent('#gc-mine'), /Smoke test event/);
  assert.match(await page.locator('#gc-work [data-work="cover"]').innerText(), /Needs coverage\s*1/, 'he sees what still needs someone');
  await page.locator('#gc-work [data-work="mine"]').click();
  await page.locator('.tab', { hasText: 'Agenda' }).click();
  await page.waitForSelector('.agendabar');
  assert.match(await page.textContent('#gc-view h2'), /Assigned to you/);
  const mine = await page.locator('#gc-view .row').count();
  assert.equal(mine, 4, 'two sample assignments and the two made above');
  assert.equal(await page.locator('#gc-view .row .yours').count(), mine, 'each row says it is his');
  await shot(page, 'flow-assigned-to-me');
  await page.locator('#gc-view .row', { hasText: 'Smoke test event' }).click();
  await page.waitForSelector('#gc-drawer:not([hidden]) .dhead');
  assert.match(await drawer(page).locator('.assignee').innerText(), /Example Photographer\s+Assigned to you\s+Example note: arrive early\./i);
  assert.equal(await drawer(page).locator('#gc-assign, [data-act="assign"], [data-act="unassign"], [data-act="edit-event"]').count(), 0);
  await page.keyboard.press('Escape');
  await page.locator('#gc-work [data-work="mine"]').click();
  assert.equal(await page.getAttribute('#gc-work [data-work="mine"]', 'aria-pressed'), 'false');

  step('view as a visitor: only the sign-in prompt, then sign in as a brother');
  await page.locator('.demo .seg', { hasText: 'Visitor' }).click();
  await page.waitForSelector('.empty h2:has-text("Sign in to see the calendar")');
  await shot(page, 'flow-visitor-private');
  // The Sign in menu on every page links to calendar.html#signin. On this page the link is
  // "#signin" alone, so it arrives as a change of hash, and it has to work twice in a row. The
  // page was on the Agenda, and the address goes back to saying so.
  for (const time of ['the first time', 'the second time']) {
    await page.evaluate(() => { location.hash = 'signin'; });
    await drawer(page).locator('#gc-form').waitFor();
    assert.equal(await page.evaluate(() => location.hash), '#agenda', `"#signin" comes off the address and the view's name goes back on, ${time}`);
    await page.keyboard.press('Escape');
    await drawer(page).waitFor({ state: 'hidden' });
  }
  await page.locator('#gc-view').getByRole('button', { name: 'Sign in' }).click();
  await page.locator('.modes .seg', { hasText: 'First time here' }).click();
  await shot(page, 'flow-signin');
  await page.fill('#s-code', 'anything');
  await page.fill('#s-name', 'Test Brother');
  await page.fill('#s-pin', '12');
  await drawer(page).getByRole('button', { name: 'Sign in', exact: true }).click();
  assert.match(await page.textContent('#gc-form-err'), /4 to 6 digits/);
  await page.fill('#s-pin', '1906');
  await drawer(page).getByRole('button', { name: 'Sign in', exact: true }).click();
  assert.match(await toastText(page), /Signed in as Test Brother/);
  await page.waitForSelector('.monthbar, .agendabar');

  step('sign out, then sign back in by name and PIN, then as the media team');
  await page.locator('.who').getByRole('button', { name: 'Sign out' }).click();
  assert.match(await toastText(page), /Signed out/);
  await page.locator('#gc-actions').getByRole('button', { name: 'Sign in' }).click();
  assert.equal(await page.getAttribute('.modes .seg[data-mode="rejoin"]', 'aria-pressed'), 'true');
  assert.equal(await page.inputValue('#s-name'), 'Test Brother');
  await page.fill('#s-pin', '1906');
  await drawer(page).getByRole('button', { name: 'Sign in', exact: true }).click();
  assert.match(await toastText(page), /Signed in as Test Brother/);
  await page.locator('.who').getByRole('button', { name: 'Sign out' }).click();
  await page.locator('#gc-actions').getByRole('button', { name: 'Sign in' }).click();
  await page.locator('.modes .seg', { hasText: 'Media team' }).click();
  await page.fill('#s-email', 'media@example.org');
  await page.fill('#s-password', 'a long password');
  await drawer(page).getByRole('button', { name: 'Sign in', exact: true }).click();
  assert.match(await toastText(page), /Signed in as Media team/);

  step('guide renders');
  await page.locator('.tab', { hasText: 'How it works' }).click();
  await page.waitForSelector('.guide h2');
  await shot(page, 'flow-guide', { fullPage: true });

  step('playbook: the media team adds the PDF, opens it, and replaces it');
  {
    const pdf = (words) => Buffer.from(`%PDF-1.4\n% ${words}\n%%EOF\n`);
    const reads = (link, words) => page.evaluate(async ([u, w]) => (await (await fetch(u)).text()).includes(w), [link, words]);
    await page.locator('.tab', { hasText: 'Playbook' }).click();
    await page.waitForSelector('.pbook .empty');
    assert.match(await page.locator('.pbook').innerText(), /Media team only[\s\S]*No playbook here yet/i);
    await page.setInputFiles('#gc-playbook-file', { name: 'playbook.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('not a pdf') });
    await page.waitForSelector('.pbook [role="alert"]');
    assert.match(await page.locator('.pbook [role="alert"]').innerText(), /playbook\.docx isn't a PDF/);
    assert.equal(await page.locator('.pbook-file').count(), 0);
    // The button opens the computer's file picker.
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.pbook').getByRole('button', { name: 'Add the PDF' }).click()]);
    await chooser.setFiles({ name: 'GIL Media Infrastructure Playbook.pdf', mimeType: 'application/pdf', buffer: pdf('first edition') });
    assert.match(await toastSays(page, 'Playbook added'), /The media team can open it from this tab/);
    await page.waitForSelector('.pbook-file');
    assert.match(await page.locator('.pbook-file').innerText(), /Media Infrastructure Playbook\s+1 KB · Added October 13, 2026/);
    assert.equal(await page.locator('.pbook [role="alert"]').count(), 0, 'the earlier message is gone');
    const openLink = page.locator('.pbook-file a', { hasText: 'Open the playbook' });
    const first = await openLink.getAttribute('href');
    assert.match(first, /^blob:/);
    assert.equal(await openLink.getAttribute('target'), '_blank');
    assert.equal(await reads(first, 'first edition'), true, 'the link opens the file that was added');
    assert.equal(await page.locator('.pbook-file a[download]').getAttribute('download'), 'GIL Media Infrastructure Playbook.pdf');
    await shot(page, 'flow-playbook');
    await page.setInputFiles('#gc-playbook-file', { name: 'second edition.pdf', mimeType: 'application/pdf', buffer: pdf('second edition') });
    assert.match(await toastSays(page, 'Playbook replaced'), /sees the new file now/);
    await page.waitForFunction((old) => { const a = document.querySelector('.pbook-file a.primary'); return !!a && a.getAttribute('href') !== old; }, first);
    assert.equal(await reads(await openLink.getAttribute('href'), 'second edition'), true);
    assert.equal(await page.locator('.pbook').getByRole('button', { name: 'Replace the file' }).isEnabled(), true);
  }

  // Every outlet, address, and number in these steps is made up.
  {
    const SAMPLE = ['Demo City Radio', 'Example Heritage Weekly', 'Placeholder TV 9', 'Sample Borough Paper', 'Example Schools Report', 'Sample Queens Ledger'];
    const outlets = () => page.locator('.clist .contact h3').allInnerTexts();
    const card = (name) => page.locator('.clist .contact').filter({ has: page.locator('h3', { hasText: new RegExp(`^${name}$`) }) });
    const focusOn = () => page.evaluate(() => { const a = document.activeElement; return a.id || a.dataset.act || a.tagName; });

    step('contacts: the media team sees the outlets, Tier A first, with what was confirmed and when a re-check is due');
    await page.locator('.tab', { hasText: 'Contacts' }).click();
    await page.waitForSelector('.clist .contact');
    assert.match(await page.locator('.contacts .rhead').innerText(), /Media team only\s+Media contacts\s+The outlets the chapter pitches\./i);
    assert.deepEqual(await outlets(), SAMPLE);
    assert.equal(await page.locator('#gc-ccount').innerText(), '6 outlets, Tier A first.');
    assert.equal(await page.locator('#gc-csum').innerText(),
      `6 outlets: 3 verified, 1 partly verified, 1 not confirmed, 1 not checked. The oldest check on the list is from ${longDay(-120)}, 2026. The playbook calls for a re-check every quarter, so one is due now.`);
    const heritage = card('Example Heritage Weekly');
    assert.deepEqual(await heritage.locator('.tags > *').allInnerTexts(), ['Tier A', 'Verified', 'Black-owned or centric']);
    assert.equal(await heritage.locator('.ways a[href^="mailto:"]').getAttribute('href'), 'mailto:editors@heritageweekly.example');
    assert.equal(await heritage.locator('.ways a[href^="tel:"]').getAttribute('href'), 'tel:+12125550101');
    assert.deepEqual(await heritage.locator('.ways a[target="_blank"]').evaluateAll((links) => links.map((a) => [a.textContent, a.getAttribute('href'), a.rel])), [
      ['heritageweekly.example', 'https://heritageweekly.example/', 'noopener'],
      ['Instagram', 'https://www.instagram.com/heritageweekly.example/', 'noopener']
    ]);
    assert.equal(await heritage.locator('.hint').innerText(), `Checked ${longDay(-24)}, 2026. Desk address confirmed on the contact page. Source`);
    // A cell with words besides the address: the address is the link, and the words stay.
    const borough = card('Sample Borough Paper');
    assert.deepEqual(await borough.locator('.ways a[href^="mailto:"]').allInnerTexts(), ['desk@boroughpaper.example']);
    assert.match(await borough.locator('.ways').innerText(), /desk@boroughpaper\.example; tips form on the site/);
    await shot(page, 'flow-contacts');

    step('contacts: search and filters narrow the list, and each control keeps the focus');
    await page.locator('#gc-cq').click();
    await page.keyboard.type('education CITYWIDE');
    assert.deepEqual(await outlets(), ['Example Heritage Weekly', 'Example Schools Report'], 'every word has to appear, whatever the capitals');
    assert.equal(await page.locator('#gc-ccount').innerText(), 'Showing 2 of 6 outlets.');
    assert.equal(await focusOn(), 'gc-cq', 'typing redraws the list and leaves the box alone');
    await page.locator('[data-act="c-tier"][data-tier="B"]').click();
    assert.deepEqual(await outlets(), ['Example Schools Report']);
    assert.deepEqual(await page.evaluate(() => [document.activeElement.dataset.tier, document.activeElement.getAttribute('aria-pressed'), document.querySelector('#gc-cq').value]), ['B', 'true', 'education CITYWIDE'],
      'the button pressed keeps the focus, and the search keeps its words');
    await page.selectOption('#gc-c-status', 'verified');
    await page.waitForSelector('.contacts .empty');
    assert.match(await page.locator('.contacts .empty').innerText(), /No outlet matches\s+Change the search or the filters to see more\./);
    assert.equal(await page.locator('#gc-ccount').innerText(), 'Showing 0 of 6 outlets.');
    await page.locator('.contacts .empty').getByRole('button', { name: 'Clear the filters' }).click();
    assert.deepEqual(await outlets(), SAMPLE);
    assert.deepEqual(await page.evaluate(() => [document.activeElement.id, document.querySelector('#gc-cq').value, document.querySelector('#gc-c-status').value]), ['gc-cq', '', '']);
    await page.selectOption('#gc-c-place', 'Brooklyn');
    assert.deepEqual(await outlets(), ['Sample Borough Paper']);
    await page.selectOption('#gc-c-place', '');
    await page.selectOption('#gc-c-beat', 'Events');
    assert.deepEqual(await outlets(), ['Sample Borough Paper', 'Sample Queens Ledger']);
    await page.selectOption('#gc-c-beat', '');
    await page.locator('[data-act="c-black"]').click();
    assert.deepEqual(await outlets(), ['Example Heritage Weekly']);
    await page.locator('[data-act="c-black"]').click();
    assert.deepEqual(await outlets(), SAMPLE);

    step('contacts: a new outlet is checked before it is saved, in the words the database uses');
    await page.getByRole('button', { name: 'Add a contact' }).click();
    await page.waitForSelector('#gc-drawer:not([hidden]) #k-outlet');
    assert.equal(await page.textContent('#gc-drawer-title'), 'Add a contact');
    const add = drawer(page).getByRole('button', { name: 'Add contact', exact: true });
    await add.click();
    assert.equal(await page.textContent('#gc-form-err'), 'Give the outlet a name.');
    assert.equal(await focusOn(), 'k-outlet', 'focus goes to the box to fix');
    await page.fill('#k-outlet', 'sample borough PAPER');
    await page.fill('#k-website', 'not a link');
    await add.click();
    assert.equal(await page.textContent('#gc-form-err'), 'The website must be a link, like https://example.org.');
    assert.equal(await focusOn(), 'k-website');
    await page.fill('#k-website', 'newoutlet.example/tips');
    await add.click();
    await page.waitForFunction(() => /already on the list/.test(document.querySelector('#gc-form-err')?.textContent || ''));
    assert.equal(await page.textContent('#gc-form-err'), 'sample borough PAPER is already on the list.');
    await page.fill('#k-outlet', 'New Example Outlet');
    await page.fill('#k-kind', 'Digital newsroom');
    await page.fill('#k-reach', 'Bronx');
    await page.fill('#k-emails', 'hello@newoutlet.example');
    await page.fill('#k-phone', '(347) 555-0107');
    await page.selectOption('#k-tier', 'B');
    await page.fill('#k-beats', 'Housing, Community');
    await page.check('#k-black');
    await page.fill('#k-pitch', 'Pitch by email, a week ahead.');
    await page.selectOption('#k-status', 'verified');
    await drawer(page).getByRole('button', { name: 'Set to today' }).click();
    assert.equal(await page.inputValue('#k-checked'), inDays(0));
    await shot(page, 'flow-contact-form');
    await add.click();
    assert.equal(await toastSays(page, 'New Example Outlet'), 'New Example Outlet added');
    await page.waitForSelector('#gc-drawer', { state: 'hidden' });
    assert.deepEqual(await outlets(), [...SAMPLE.slice(0, 5), 'New Example Outlet', 'Sample Queens Ledger'], 'it sits with Tier B, by name');
    assert.equal(await focusOn(), 'contact-add', 'focus returns to the button that opened the form');
    const fresh = card('New Example Outlet');
    assert.deepEqual(await fresh.locator('.tags > *').allInnerTexts(), ['Tier B', 'Verified', 'Black-owned or centric']);
    assert.equal(await fresh.locator('.csub').innerText(), 'Digital newsroom · Bronx');
    assert.equal(await fresh.locator('.ways a[href^="tel:"]').getAttribute('href'), 'tel:+13475550107');
    assert.equal(await fresh.locator('.ways a[target="_blank"]').getAttribute('href'), 'https://newoutlet.example/tips', 'a bare address is saved with https:// in front');
    assert.equal(await fresh.locator('.hint').innerText(), `Checked ${longDay(0)}, 2026.`);
    assert.deepEqual(await page.locator('#gc-c-place option').allInnerTexts(), ['Everywhere', 'Brooklyn', 'Queens', 'Bronx', 'Citywide'], 'the filters learn its borough');
    assert.ok((await page.locator('#gc-c-beat option').allInnerTexts()).includes('Housing'), 'and its beat');
    assert.match(await page.locator('#gc-csum').innerText(), /^7 outlets: 4 verified, /);

    step('contacts: an outlet is edited, and removed only after a second yes');
    await fresh.getByRole('button', { name: 'Edit New Example Outlet' }).click();
    await page.waitForSelector('#gc-drawer:not([hidden]) #k-outlet');
    assert.equal(await page.textContent('#gc-drawer-title'), 'New Example Outlet');
    assert.deepEqual([await page.inputValue('#k-website'), await page.isChecked('#k-black'), await page.inputValue('#k-tier'), await page.inputValue('#k-checked')], ['https://newoutlet.example/tips', true, 'B', inDays(0)]);
    await page.selectOption('#k-status', 'partly');
    await page.fill('#k-check-notes', 'The phone number is not confirmed.');
    await drawer(page).getByRole('button', { name: 'Save changes' }).click();
    assert.equal(await toastSays(page, 'Contact saved'), 'Contact saved');
    await page.waitForSelector('#gc-drawer', { state: 'hidden' });
    assert.equal(await fresh.locator('.pill').innerText(), 'Partly verified');
    assert.equal(await fresh.locator('.hint').innerText(), `Checked ${longDay(0)}, 2026. The phone number is not confirmed.`);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Edit New Example Outlet', 'focus returns to the card that was edited, which the save redrew');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#gc-drawer:not([hidden]) #k-outlet');
    await drawer(page).getByRole('button', { name: 'Delete' }).click();
    assert.match(await page.locator('#gc-dfoot .confirm').innerText(), /Remove this outlet from the list\?/);
    assert.equal(await focusOn(), 'keep-contact', 'the safe answer has the focus');
    await page.keyboard.press('Enter');
    assert.equal(await focusOn(), 'delete-contact');
    assert.equal(await drawer(page).getByRole('button', { name: 'Save changes' }).count(), 1, 'the form is as it was');
    assert.equal((await outlets()).length, 7);
    await drawer(page).getByRole('button', { name: 'Delete' }).click();
    await drawer(page).getByRole('button', { name: 'Remove contact' }).click();
    assert.equal(await toastSays(page, 'removed'), 'New Example Outlet removed');
    await page.waitForSelector('#gc-drawer', { state: 'hidden' });
    assert.deepEqual(await outlets(), SAMPLE);

    step('contacts: a spreadsheet is read and shown before anything is saved, then imported');
    // A workbook is turned away, with how to save its sheet as a CSV.
    await page.setInputFiles('#gc-contacts-file', { name: 'Example Contacts Master.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('PK not a csv') });
    await page.waitForSelector('.cimport [role="alert"]');
    assert.match(await page.locator('.cimport').innerText(), /Example Contacts Master\.xlsx\s+That is a spreadsheet workbook\. Open it, go to its Contacts sheet, and save that sheet as a CSV/);
    await page.locator('.cimport').getByRole('button', { name: 'Close' }).click();
    assert.equal(await page.locator('.cimport').count(), 0);
    assert.equal(await focusOn(), 'contacts-import');
    // The button opens the computer's file picker. The file is the kind Excel's plain "CSV" writes:
    // Windows text, with one byte for an accent and one for the dash that stands for "none".
    const sheet = [
      'Outlet,Ownership/Type,Borough/Reach,Email(s),Website,Priority Tier,Verification Status,Last Checked,Verification Notes,Mail Merge',
      'demo city radio,,,newsroom@cityradio.example,cityradio.example/contact,A,Verified,10/01/2026,Newsroom address confirmed.,x',
      'Caf\u00e9 Example Paper,Local weekly,Manhattan,\u0097,cafepaper.example,D,Partly verified,2026-10-01,,y',
      'Imported Example Wire,Wire service,National,desk@examplewire.example,not a link,B,Not re-checked,,,z'
    ].join('\r\n');
    const file = { name: 'contacts.csv', mimeType: 'text/csv', buffer: Buffer.from(sheet, 'latin1') };
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Import a spreadsheet' }).click()]);
    await chooser.setFiles(file);
    await page.waitForSelector('.cimport details');
    const preview = page.locator('.cimport');
    assert.match(await preview.innerText(), /^Import contacts\.csv\s+3 outlets found: 2 to add, 1 already on the list \(1 would change\)\.\s+What would change on the list \(1 outlet\)\s+Columns not used: Mail Merge\.\s+This file is not saved as UTF-8, so it was read as Windows text\. If an accent or a dash comes out wrong on the list, save the sheet as CSV UTF-8 and import it again\.\s+2 notes on what was read\s+Import 3 outlets\s*Cancel$/);
    for (const fold of await preview.locator('summary').all()) await fold.click();
    assert.deepEqual(await preview.locator('details li').allInnerTexts(), [
      'Demo City Radio: Ownership/Type, Borough/Reach, Email(s), Website, Status, Date Checked, Notes',
      'Caf\u00e9 Example Paper: tier "D" is not A, B, or C, so it is left out',
      'Imported Example Wire: website "not a link" is not a link, so it is left out'
    ]);
    assert.deepEqual(await outlets(), SAMPLE, 'nothing is saved until Import is pressed');
    assert.equal(await card('Demo City Radio').locator('.ways a[href^="mailto:"]').innerText(), 'tips@cityradio.example');
    await shot(page, 'flow-contacts-import');
    await preview.getByRole('button', { name: 'Import 3 outlets' }).click();
    assert.equal(await toastSays(page, 'Imported'), 'Imported: 2 added, 1 updated.');
    await page.waitForFunction(() => !document.querySelector('.cimport'));
    assert.deepEqual(await outlets(), [...SAMPLE.slice(0, 5), 'Imported Example Wire', 'Sample Queens Ledger', 'Caf\u00e9 Example Paper'], 'an outlet with no tier comes last');
    const radio = card('Demo City Radio');
    assert.equal(await radio.locator('.pill').innerText(), 'Verified');
    assert.equal(await radio.locator('.ways a[href^="mailto:"]').innerText(), 'newsroom@cityradio.example');
    assert.equal(await radio.locator('.ways a[target="_blank"]').getAttribute('href'), 'https://cityradio.example/contact');
    assert.equal(await radio.locator('.ways a[href^="tel:"]').innerText(), '646-555-0103', 'a column the sheet lacks leaves its field alone');
    assert.equal(await radio.locator('.csub').count(), 0, 'an empty cell in a column the sheet has clears the field');
    assert.equal(await radio.locator('.hint').innerText(), 'Checked October 1, 2026. Newsroom address confirmed.');
    const cafe = card('Caf\u00e9 Example Paper');
    assert.deepEqual(await cafe.locator('.tags > *').allInnerTexts(), ['Partly verified'], 'the tier that could not be read was left out');
    assert.equal(await cafe.locator('.ways a[href^="mailto:"]').count(), 0, 'the dash read as "none"');
    assert.equal(await card('Imported Example Wire').locator('.ways a[target="_blank"]').count(), 0, 'and so was the website that was not a link');

    step('contacts: the same file again has nothing to import, and the list downloads as a CSV that imports back');
    await page.setInputFiles('#gc-contacts-file', file);
    await page.waitForSelector('.cimport');
    assert.match(await page.locator('.cimport').innerText(), /^contacts\.csv\s+3 outlets found: 0 to add, 3 already on the list \(none would change\)\.\s+The list already matches this file, so there is nothing to import\./);
    assert.equal(await page.locator('.cimport [data-act="contacts-import-run"]').count(), 0);
    await page.locator('.cimport').getByRole('button', { name: 'Close' }).click();
    const [listDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()]);
    assert.equal(listDl.suggestedFilename(), `gil-media-contacts-${inDays(0)}.csv`);
    const listCsv = readFileSync(await listDl.path(), 'utf8');
    assert.ok(listCsv.startsWith('\ufeffOutlet,Ownership/Type,Borough/Reach,Email(s),Phone,Website,Pitch Notes,Priority Tier,Black-Owned/Centric,Beats,X/Twitter,Instagram,Facebook,Status,Date Checked,Notes,Source\r\n'));
    assert.equal(listCsv.split('\r\n').length, 9, 'the headings and one row per outlet');
    assert.ok(listCsv.includes('\r\nCaf\u00e9 Example Paper,Local weekly,Manhattan,,,https://cafepaper.example,,,FALSE,,,,,Partly verified,2026-10-01,,'));
    await page.setInputFiles('#gc-contacts-file', { name: 'downloaded.csv', mimeType: 'text/csv', buffer: Buffer.from(listCsv, 'utf8') });
    await page.waitForSelector('.cimport');
    assert.match(await page.locator('.cimport').innerText(), /8 outlets found: 0 to add, 8 already on the list \(none would change\)\./, 'the download is the list, cell for cell');
    assert.doesNotMatch(await page.locator('.cimport').innerText(), /Windows text/, 'and it is UTF-8, so nothing is said about how it was read');
    await page.locator('.cimport').getByRole('button', { name: 'Close' }).click();
    assert.deepEqual(errors, [], 'no browser errors');
  }

  step('results: connected accounts, numbers, and charts with a readout');
  await page.locator('.tab', { hasText: 'Results' }).click();
  await page.waitForSelector('.results .kpis');
  assert.equal(await page.locator('.acct .pill', { hasText: 'Connected' }).count(), 2);
  assert.match(await page.locator('.kpi').first().innerText(), /Posts\s+\d+/);
  assert.ok(await page.locator('.viz[data-viz="months"] .viz-band path').count() > 0, 'the month chart draws its columns');
  assert.equal(await page.locator('.viz[data-viz="followers-instagram"] .viz-line').count(), 1);
  assert.ok(await page.locator('.hbar').count() > 0, 'what performs has bars');
  await page.locator('.viz[data-viz="months"] .viz-hit').last().hover();
  await page.waitForSelector('.viz[data-viz="months"] .viz-tip:not([hidden])');
  assert.match(await page.locator('.viz[data-viz="months"] .viz-tip').innerText(), /Planned/);
  await shot(page, 'flow-results', { fullPage: true });

  step('results: filters, the table view, and keyboard steps through the followers chart');
  await page.locator('.seg[data-platform="threads"]').click();
  assert.equal(await page.locator('.viz[data-viz="followers-instagram"]').count(), 0, 'Instagram leaves the followers card');
  assert.equal(await page.locator('.viz[data-viz="followers-threads"]').count(), 1);
  await page.locator('.seg[data-platform="all"]').click();
  await page.locator('[data-act="r-table"][data-chart="months"]').click();
  assert.equal(await page.locator('.card', { hasText: 'Planned and posted' }).locator('table').count(), 1);
  await page.locator('[data-act="r-table"][data-chart="months"]').click();
  await page.locator('.seg[data-measure="interactions"]').click();
  assert.match(await page.locator('.card', { hasText: 'Top posts' }).innerText(), /By interactions/);
  await page.locator('.seg[data-measure="views"]').click();
  await page.locator('.viz[data-viz="followers-instagram"] .viz-hit').focus();
  await page.keyboard.press('ArrowLeft');
  assert.match(await page.locator('.viz[data-viz="followers-instagram"] .viz-tip').innerText(), /followers/);

  step('results: match a post by hand, go back to matching by date, then mark it as not on the calendar');
  const unmatched = () => page.locator('.card', { has: page.locator('h3', { hasText: 'Not matched yet' }) }).locator('.row');
  const firstKey = await unmatched().first().getAttribute('data-id');
  await unmatched().first().click();
  await page.waitForSelector('#gc-social-post');
  await drawer(page).getByRole('button', { name: 'Save match' }).click();
  assert.match(await toastText(page), /Choose the calendar post/);
  await page.selectOption('#gc-social-post', { index: 1 });
  await drawer(page).getByRole('button', { name: 'Save match' }).click();
  assert.match(await toastText(page), /Matched to/);
  assert.match(await drawer(page).innerText(), /Matched by hand to/);
  await drawer(page).getByRole('button', { name: 'Match by date instead' }).click();
  assert.match(await toastText(page), /Matching by date again/);
  await drawer(page).getByRole('button', { name: 'Not on the calendar' }).click();
  assert.match(await toastText(page), /Marked as not on the calendar/);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(`.row[data-id="${firstKey}"]`).count(), 0, 'it leaves the list');

  step("results: a calendar post's drawer shows how it did");
  await page.locator('.card', { hasText: 'Top posts' }).locator('.postbtn').filter({ has: page.locator('.tag') }).first().click();
  await drawer(page).locator('.resline [data-act="post"]').click();
  await page.waitForSelector('#gc-drawer h4:has-text("Results")');
  assert.match(await drawer(page).locator('.block', { hasText: 'Results' }).innerText(), /views/);
  await page.keyboard.press('Escape');

  step('results: disconnect, connect again, and refresh now');
  const igCard = () => page.locator('.acct', { hasText: 'Instagram' });
  await igCard().getByRole('button', { name: 'Disconnect' }).click();
  await igCard().getByRole('button', { name: 'Disconnect' }).click();
  assert.match(await toastText(page), /Instagram disconnected/);
  await igCard().getByRole('button', { name: 'Connect Instagram' }).click();
  await page.waitForSelector('.rnote:has-text("Instagram is connected")');
  await page.getByRole('button', { name: 'Refresh now' }).click();
  assert.match(await toastText(page), /Refreshing/);
  await ctx.close();
}

// ------------------------------------------------------------------ phone
{
  const { ctx, page } = await open({ width: 390, height: 844 });
  step('phone: agenda first, then the month grid and a day');
  assert.equal(await page.locator('.tab[aria-selected="true"]').textContent(), 'Agenda');
  await page.locator('.tab', { hasText: 'Calendar' }).click();
  await page.waitForSelector('.cellhit');
  const day = page.locator('.cellhit', { hasText: '16' }).first();
  await day.click();
  await page.waitForTimeout(600);
  await shot(page, 'phone-calendar-day');
  assert.match(await page.textContent('#gc-daypanel h3'), /October 16/);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.equal(over, 0, 'no sideways scroll');

  step('phone: post drawer fills the screen');
  await page.locator('#gc-daypanel .row').first().click();
  await page.waitForSelector('#gc-drawer:not([hidden]) .dhead');
  await page.waitForTimeout(350); // let the slide-in finish
  const box = await drawer(page).boundingBox();
  assert.deepEqual([Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)], [0, 0, 390, 844]);
  await shot(page, 'phone-post-drawer');
  await drawer(page).getByRole('button', { name: 'Close' }).last().click();

  step('phone: the event form fits the screen');
  await page.locator('#gc-actions').getByRole('button', { name: 'Add event' }).click();
  await page.waitForSelector('#e-title');
  await page.waitForTimeout(350); // let the slide-in finish
  await page.fill('#e-title', 'Smoke test phone event Supercalifragilisticexpialidocious-Homecoming-Gala');
  await page.fill('#e-date', inDays(1));
  await page.fill('#e-start', '10:00');
  await page.selectOption('#e-committee', 'Education');
  await page.fill('#e-name', 'Example Staffer');
  await page.check('#e-coverage');
  await page.check('input[name="e-kinds"][value="video"]');
  const fit = await page.evaluate(() => {
    const body = document.querySelector('#gc-drawer .dbody');
    const edge = (id) => document.getElementById(id).getBoundingClientRect();
    return {
      page: document.documentElement.scrollWidth - window.innerWidth,
      form: body.scrollWidth - body.clientWidth,
      widest: Math.max(...[...body.querySelectorAll('input, select, textarea, .checks, .hint')].map((n) => n.getBoundingClientRect().right)),
      timesShareARow: edge('e-start').top === edge('e-end').top,
      dateAbove: edge('e-date').bottom <= edge('e-start').top
    };
  });
  assert.equal(fit.page, 0, 'no sideways scroll on the page');
  assert.equal(fit.form, 0, 'no sideways scroll in the form');
  assert.ok(fit.widest <= 390, 'every control ends inside the screen');
  assert.ok(fit.timesShareARow && fit.dateAbove, 'the date sits above the two times');
  await shot(page, 'phone-event-form');
  await drawer(page).getByRole('button', { name: 'Add event' }).click();
  await toastSays(page, 'Event added');
  await page.waitForSelector('#gc-drawer', { state: 'hidden' });
  assert.equal(await page.locator(`.cellhit[data-date="${inDays(1)}"] .pips i.ev`).count(), 1, "the day's pip for an event is its own shape");
  await page.locator(`.cellhit[data-date="${inDays(1)}"]`).click();
  await page.locator('#gc-daypanel .row', { hasText: 'Smoke test phone event' }).click();
  await page.waitForSelector('#gc-drawer:not([hidden]) .dhead');
  await page.waitForTimeout(350); // let the slide-in finish
  const head = await page.evaluate(() => {
    const right = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().right);
    return { name: right('#gc-drawer .dhead h2'), close: right('#gc-drawer .dhead [data-act="close"]') };
  });
  assert.ok(head.name <= 390 && head.close <= 390, 'one long word in the name wraps, and Close stays on the screen');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#gc-drawer', { state: 'hidden' });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, 'no sideways scroll');

  step('phone: request form and sign-in drawer');
  await page.locator('.demo .seg', { hasText: 'Chair' }).click();
  await page.waitForFunction(() => /Example Chair/.test(document.querySelector('.who')?.textContent || ''));
  await page.locator('#gc-actions').getByRole('button', { name: 'Request a post' }).click();
  await page.waitForSelector('#r-title');
  await shot(page, 'phone-request-form');
  await page.keyboard.press('Escape');
  await page.locator('.demo .seg', { hasText: 'Visitor' }).click();
  await page.waitForSelector('.empty h2');
  await page.locator('#gc-actions').getByRole('button', { name: 'Sign in' }).click();
  await page.waitForSelector('#gc-drawer:not([hidden])');
  await shot(page, 'phone-signin');
  await page.keyboard.press('Escape');

  step('phone: results fit the screen');
  await page.locator('.demo .seg', { hasText: 'Media team' }).click();
  await page.waitForFunction(() => /Media team/.test(document.querySelector('.who')?.textContent || ''));
  await page.locator('.tab', { hasText: 'Results' }).click();
  await page.waitForSelector('.results .kpis');
  await page.waitForSelector('.viz[data-viz="months"] svg');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, 'no sideways scroll');
  await shot(page, 'phone-results', { fullPage: true });

  step('phone: the playbook fits the screen, empty and with its file');
  await page.locator('.tab', { hasText: 'Playbook' }).click();
  await page.waitForSelector('.pbook .empty');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, 'no sideways scroll');
  await page.setInputFiles('#gc-playbook-file', { name: 'playbook.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });
  await page.waitForSelector('.pbook-file');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, 'no sideways scroll');
  await shot(page, 'phone-playbook', { fullPage: true });

  step('phone: the contacts fit the screen, and so does the form');
  await page.locator('.tab', { hasText: 'Contacts' }).click();
  await page.waitForSelector('.clist .contact');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, 'no sideways scroll');
  assert.ok(await page.locator('.clist .contact').evaluateAll((cards) => cards.every((c) => c.scrollWidth <= c.clientWidth)), 'a long address wraps inside its card');
  await shot(page, 'phone-contacts', { fullPage: true });
  await page.locator('.clist .contact [data-act="contact-edit"]').first().click();
  await page.waitForSelector('#gc-drawer:not([hidden]) #k-outlet');
  await page.waitForTimeout(350); // let the slide-in finish
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('#gc-drawer input, #gc-drawer select, #gc-drawer textarea, #gc-drawer .dfoot button')].every((x) => { const r = x.getBoundingClientRect(); return r.left >= 0 && r.right <= 390; })), 'every box and button of the form is on the screen');
  await shot(page, 'phone-contact-form');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#gc-drawer', { state: 'hidden' });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, 'no sideways scroll');

  step('phone: the site menu still opens');
  await page.click('#hamburger');
  await page.waitForSelector('#mobile-menu.open');
  await page.click('#mobile-close');
  await ctx.close();
}

// ------------------------------------------------------------------ the Playbook tab's address
{
  const { ctx, page } = await open({ width: 1280, height: 800 });
  step("playbook: the tab's address opens it for the media team, and opens the calendar for a brother");
  await page.goto(`${BASE}/calendar.html#playbook`);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.pbook .empty');
  assert.equal(await page.locator('.tab[aria-selected="true"]').textContent(), 'Playbook');
  await page.locator('.demo .seg', { hasText: 'Brother' }).click();
  await page.waitForFunction(() => /Example Brother/.test(document.querySelector('.who')?.textContent || ''));
  assert.equal(await page.locator('.pbook').count(), 0, 'the view goes when the tab does');
  assert.equal(await page.locator('.tab[aria-selected="true"]').textContent(), 'Calendar');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('#gc-view .monthbar');
  assert.equal(await page.locator('.pbook').count(), 0);
  assert.equal(await page.locator('.tab[data-view="playbook"]').isHidden(), true);

  step("contacts: the tab's address opens it for the media team, and nothing of the list is on the page for anyone else");
  await page.locator('.demo .seg', { hasText: 'Media team' }).click();
  await page.waitForFunction(() => /Media team/.test(document.querySelector('.who')?.textContent || ''));
  await page.goto(`${BASE}/calendar.html#contacts`);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.clist .contact');
  assert.equal(await page.locator('.tab[aria-selected="true"]').textContent(), 'Contacts');
  for (const who of ['Chair', 'Media committee', 'Brother', 'Visitor']) {
    await page.locator('.demo .seg', { hasText: who }).click();
    await page.waitForFunction(() => !document.querySelector('.contacts'));
    assert.equal(await page.locator('.tab[data-view="contacts"]').isHidden(), true, `${who}: no Contacts tab`);
    assert.equal(await page.evaluate(() => /heritageweekly|cityradio|Placeholder TV/.test(document.body.innerHTML)), false, `${who}: no outlet anywhere on the page`);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('#gc-view .monthbar, #gc-view .agendabar, #gc-view .empty');
    assert.equal(await page.locator('.contacts').count(), 0, `${who}: the address of the tab opens something else`);
    assert.equal(await page.evaluate(() => /heritageweekly|cityradio|Placeholder TV/.test(document.body.innerHTML)), false, `${who}: still none after a reload`);
    await page.locator('.demo .seg', { hasText: 'Media team' }).click();
    await page.waitForFunction(() => /Media team/.test(document.querySelector('.who')?.textContent || ''));
    await page.locator('.tab', { hasText: 'Contacts' }).click();
    await page.waitForSelector('.clist .contact');
  }
  assert.deepEqual(errors, [], 'no browser errors');
  await ctx.close();
}

// ------------------------------------------------------------------ a browser that used the demo before events
{
  const { ctx, page } = await open({ width: 1440, height: 900 });
  step('demo state saved before the calendar had events still opens, and gains the sample events');
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('gilcal-demo:v2'));
    delete state.events;
    delete state.assignments;
    delete state.contacts; // and before it had the media contacts
    state.members = state.members.filter((m) => !m.media).map(({ media, hasEmail, ...m }) => m);
    localStorage.setItem('gilcal-demo:v2', JSON.stringify(state));
    localStorage.setItem('gilcal:cats', JSON.stringify(['chapter'])); // a category choice saved back then
    localStorage.removeItem('gilcal:events');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('#gc-view .monthbar');
  assert.deepEqual(errors, [], 'no browser errors');
  assert.equal(await page.getAttribute('.cat-toggle.ev', 'aria-pressed'), 'true', 'old category choices do not hide events');
  assert.match(await page.locator('.cat-toggle.ev').innerText(), /Events\s*3/);
  assert.equal(await page.locator('.chip.ev').count(), 3);
  assert.equal(await page.locator('.chip:not(.ev)').evaluateAll((chips) => chips.every((c) => c.classList.contains('k-chapter'))), true, 'the saved category choice still holds');
  await page.locator('.chip.ev').first().click();
  await page.waitForSelector('#gc-drawer:not([hidden]) #gc-assign');
  await page.selectOption('#gc-assign-who', { label: 'Example Videographer (no email on file)' });
  await drawer(page).getByRole('button', { name: 'Assign', exact: true }).click();
  await toastSays(page, 'Assigned to Example Videographer');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Manage access' }).click();
  await page.waitForSelector('.people');
  assert.equal(await page.locator('.person .pill', { hasText: 'Media committee' }).count(), 2, 'the sample media committee joins the saved list');
  await page.keyboard.press('Escape');
  await page.locator('.tab', { hasText: 'Contacts' }).click();
  await page.waitForSelector('.clist .contact');
  assert.equal(await page.locator('.clist .contact').count(), 6, 'and the sample contacts are there');
  assert.deepEqual(errors, [], 'no browser errors');
  await ctx.close();
}

await browser.close();
await server.close();
if (errors.length) { console.error('Browser errors:\n' + errors.join('\n')); process.exit(1); }
console.log('Demo mode passed: media team, chair, media committee, brother, and visitor at desktop and phone widths, events with coverage and assignments, the Results tab, the Playbook tab, and the Contacts tab.');
