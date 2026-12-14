// The brother directory's demo mode in a real browser: every role, claiming and editing a record,
// the media team's edit, import, messages, and phone layout.
//   node tests/calendar/directory-demo-smoke.mjs
// Optional: SCREENSHOTS=dir saves screenshots at desktop and phone widths.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startLiveServer } from './live-server.mjs';

const SHOTS = process.env.SCREENSHOTS || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const server = await startLiveServer({ port: 5183, demo: true });
const BASE = server.origin;
const step = (s) => console.log('·', s);
const shot = async (page, name, opts = {}) => { if (SHOTS) { await page.waitForTimeout(250); await page.screenshot({ path: `${SHOTS}/dir-${name}.png`, ...opts }); } };

const browser = await chromium.launch();
const errors = [];
async function open(viewport, hash = '') {
  const ctx = await browser.newContext({ viewport, timezoneId: 'America/New_York', acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.route(/fonts\.googleapis\.com|fonts\.gstatic\.com|googletagmanager\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.goto(`${BASE}/directory.html${hash}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#gc-view .dirbar, #gc-view .empty, #gc-view .mycard, #gc-view .ways');
  return { ctx, page };
}
const toastText = async (page) => { await page.waitForSelector('#gc-toast:not([hidden])'); return page.textContent('#gc-toast'); };
const drawer = (page) => page.locator('#gc-drawer');
const role = async (page, r) => { await page.click(`[data-act="demo-role"][data-role="${r}"]`); await page.waitForTimeout(150); };
// What the site menu's "#signin" and "#guest" links do on this page: change the hash and nothing else.
const goHash = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
const hashNow = (page) => page.evaluate(() => location.hash);
const tabsShown = (page) => page.locator('#gc-tabs .tab:visible').allInnerTexts();
const guestForm = '#gc-view #gc-form[data-kind="guest"]';

// ------------------------------------------------------------------ desktop, media team
{
  const { ctx, page } = await open({ width: 1380, height: 900 });
  await page.click('[data-act="demo-reset"]');
  await role(page, 'staff');
  step('media team: the directory lists sample brothers grouped by letter');
  assert.ok((await page.locator('.bro').count()) >= 12);
  assert.equal(await page.locator('.tab[data-view="manage"]').isHidden(), false);
  assert.equal(await page.locator('#gc-actions a.btn[href="calendar.html"]').innerText(), 'Content calendar');
  assert.equal(await page.locator('#main-nav .nav-dropdown-menu a[href="directory.html"]').count(), 1);
  await shot(page, 'desktop-directory', { fullPage: true });

  step('search and filters narrow the list');
  await page.fill('#gc-q', 'bell');
  assert.equal(await page.locator('.bro').count(), 1);
  await page.fill('#gc-q', '');
  await page.click('[data-act="filter"][data-filter="life"]');
  assert.equal(await page.locator('.bro').count(), 3);
  await page.click('[data-act="filter"][data-filter="all"]');

  step('a record opens with full details for the media team, then edits');
  await page.click('.bro:has-text("Marcus Bell")');
  await drawer(page).locator('h2:has-text("Marcus Bell")').waitFor();
  assert.match(await drawer(page).textContent(), /12 Hancock St/);
  await shot(page, 'desktop-record');
  await drawer(page).locator('[data-act="edit"]').click();
  await page.fill('#f-city', 'Queens');
  await page.selectOption('#f-life_member', 'true');
  await page.fill('#f-notes', 'Example note');
  await shot(page, 'desktop-edit');
  await drawer(page).locator('button[type="submit"]').click();
  assert.match(await toastText(page), /Saved/);
  assert.match(await drawer(page).textContent(), /Queens/);
  assert.match(await drawer(page).textContent(), /Example note/);
  await page.keyboard.press('Escape');

  step('a bad phone is refused with the database\'s wording');
  await page.click('[data-act="add"]');
  await page.fill('#f-first_name', 'Test');
  await page.fill('#f-last_name', 'Brother');
  await page.fill('#f-phone', '12345');
  await drawer(page).locator('button[type="submit"]').click();
  assert.match(await page.textContent('#gc-form-err'), /10-digit phone/);
  await page.fill('#f-phone', '718-555-0199');
  await drawer(page).locator('button[type="submit"]').click();
  assert.match(await toastText(page), /Test Brother added/);
  await page.keyboard.press('Escape');

  step('celebrations list the next 90 days');
  await page.click('.tab[data-view="celebrations"]');
  await page.waitForSelector('.cel');
  assert.ok((await page.locator('.cel').count()) >= 4);
  await shot(page, 'desktop-celebrations', { fullPage: true });

  step('messages: preview, save, test, run');
  await page.click('.tab[data-view="messages"]');
  await page.waitForSelector('#m-birthday_text');
  await page.click('[data-act="m-preview"][data-kind="anniversary"]');
  await page.waitForSelector('.pv');
  assert.match(await page.textContent('.pv'), /Charles Wesley|Brother Charles/);
  assert.match(await page.textContent('.pv'), /10 years/);
  await page.fill('#m-birthday_subject', 'Many happy returns, {first_name}');
  await page.click('#gc-form button[type="submit"]');
  assert.match(await toastText(page), /Settings saved/);
  await page.click('[data-act="m-test"][data-kind="birthday"]');
  assert.match(await toastText(page), /Test sent to media@example.org/);
  await page.click('[data-act="m-run"]');
  assert.match(await toastText(page), /Sent \d+, skipped \d+/);
  await page.waitForSelector('.rtable');
  await shot(page, 'desktop-messages', { fullPage: true });

  step('manage: import a CSV in the old spreadsheet\'s layout');
  await page.click('.tab[data-view="manage"]');
  await page.waitForSelector('#gc-import');
  const csv = ['Last Name,First Name,Current Bros,Life,E-Mail,Address,"City,State",Phone,Birthdate,Crossing Date,"Active/Inactive\n2023 -2024",Visiting Brother,Number of Years Alpha,Emergency Contact,Phone number',
    'Chambers Jr.,Romero,Current,,,1122 East 83rd St.,"Brooklyn, NY 11236",646-296-3529,,3/15/2008,Active,,18.6,,',
    'Bell,Marcus,Not Current,x,,,"Brroklyn NY 11233",,9/21/2019,10/20/2018,Avriel George (Mother),,8.0,,347-743-2624',
    'Lawson,Dwight,Not Current,,,643A Madison St. Apt 1A,Brooklyn NY 11221,614-448-7474,,spr09,,,#VALUE!,,'].join('\n');
  await page.setInputFiles('#gc-import', { name: 'roll.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.waitForSelector('[data-act="import-go"]');
  const ready = await page.textContent('.pv');
  assert.match(ready, /3 rows ready/);
  assert.match(ready, /looks like the day the row was entered/);
  assert.match(ready, /Spring 2009/);
  await shot(page, 'desktop-import');
  await page.click('[data-act="import-go"]');
  assert.match(await toastText(page), /1 added, 1 updated|2 added, 1 updated/);
  await page.click('.tab[data-view="directory"]');
  await page.fill('#gc-q', 'chambers');
  assert.match(await page.textContent('.bro'), /Romero Chambers Jr\./);
  await page.fill('#gc-q', 'bell');
  await page.click('.bro');
  const bell = await drawer(page).textContent();
  assert.match(bell, /Avriel George \(Mother\)/);
  assert.match(bell, /Brooklyn, NY, 11233/);
  assert.match(bell, /Life member/);
  assert.match(bell, /Not current/);
  await page.keyboard.press('Escape');
  await page.fill('#gc-q', '');

  step('export downloads a CSV');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act="export"]')]);
  assert.match(dl.suggestedFilename(), /^gil-directory-\d{4}-\d{2}-\d{2}\.csv$/);

  step('visitor: two cards, one to sign in and one for visiting Brothers, and nothing of the directory');
  await role(page, 'visitor');
  await page.waitForSelector('#gc-view .ways');
  assert.deepEqual(await page.locator('#gc-view .way h2').allInnerTexts(), ['Gamma Iota Lambda Brothers', 'Visiting Brothers']);
  const [gil, visiting] = [page.locator('#gc-view .way').nth(0), page.locator('#gc-view .way').nth(1)];
  assert.match(await gil.innerText(), /chapter code, your name, and a PIN you choose/);
  assert.match(await gil.innerText(), /same sign-in as the content calendar/);
  assert.match(await gil.innerText(), /Ask Bro\. Eugene Aiken, Associate Editor of the Sphinx for the code/);
  assert.deepEqual(await gil.locator('.btn').allInnerTexts(), ['Sign in', 'How it works']);
  assert.match(await visiting.innerText(), /from another chapter, or not affiliated with one yet/);
  assert.match(await visiting.innerText(), /No sign-in needed/i);
  assert.deepEqual(await visiting.locator('.btn').allInnerTexts(), ['Add your info']);
  const [left, right] = await page.locator('#gc-view .way').evaluateAll((cards) => cards.map((c) => c.getBoundingClientRect().toJSON()));
  assert.ok(right.left >= left.right && Math.abs(left.top - right.top) < 1 && Math.abs(left.height - right.height) < 1, 'side by side, the same height');
  assert.deepEqual(await page.locator('#gc-actions .btn').allInnerTexts(), ['Sign in', 'Visiting Brother? Add your info']);
  assert.deepEqual(await tabsShown(page), ['Directory', 'Visiting Brothers', 'How it works']);
  assert.equal(await page.locator('.tab[aria-selected="true"]').innerText(), 'Directory');
  assert.equal(await page.locator('.bro').count(), 0);
  assert.equal(await page.locator('#gc-actions a[href="calendar.html"]').count(), 0, 'the link to the calendar waits for a sign-in');
  await shot(page, 'desktop-visitor');

  step('visitor, keyboard: Escape closes the sign-in drawer, then the Sign in menu, and focus stays on Sign in');
  const signIn = '#main-nav .nav-account > a.nav-signin';
  const onSignIn = () => page.evaluate((sel) => document.activeElement === document.querySelector(sel), signIn);
  const menuShows = () => page.evaluate(() => getComputedStyle(document.querySelector('#main-nav .nav-account-menu')).visibility === 'visible');
  await page.locator(signIn).focus();
  await page.keyboard.press('Enter');
  await drawer(page).locator('#gc-form').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#gc-drawer').hidden);
  assert.equal(await onSignIn(), true, 'focus is back on the Sign in button');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  assert.equal(await onSignIn(), true, 'a second Escape leaves focus on it, not on the page body');
  assert.equal(await menuShows(), false, 'and its menu is shut while focus stays there');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await page.waitForTimeout(400);
  assert.equal(await menuShows(), true, 'the menu opens again once focus has left and come back');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  // Tab straight after Escape, from a row of the menu: the menu is gone at once, so focus goes to
  // the next stop in the bar and is not dropped a moment later.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await page.waitForTimeout(400);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => !!document.activeElement.closest('#main-nav .nav-account-menu')), true, 'focus is on a row of the Sign in menu');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(700);
  assert.deepEqual(await page.evaluate(() => [document.activeElement === document.body, !!document.activeElement.closest('#main-nav .nav-dropdown-menu')]), [false, false], 'Tab right after Escape lands on something that keeps focus, not on a row of the closing menu');
  assert.equal(await menuShows(), false);

  step('visitor: Sign in on the first card opens the drawer, and its line for visiting Brothers opens the form');
  await gil.locator('[data-act="signin"]').click();
  await drawer(page).locator('#gc-form').waitFor();
  assert.equal(await page.evaluate(() => document.querySelector('#gc-drawer').contains(document.activeElement)), true, 'focus moves into the drawer');
  assert.equal((await drawer(page).locator('.dalt').innerText()).replace(/\s+/g, ' '), 'Visiting from another chapter? Add your info instead');
  await shot(page, 'desktop-signin');
  await page.keyboard.press('Escape');
  assert.equal(await drawer(page).isHidden(), true);
  assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('#gc-view .way [data-act="signin"]')), true, 'focus goes back to the button that opened it');
  await gil.locator('[data-act="signin"]').click();
  await drawer(page).locator('.dalt button').click();
  await page.waitForSelector(guestForm);
  assert.equal(await drawer(page).isHidden(), true);
  assert.equal(await hashNow(page), '#guest');
  assert.equal(await page.locator('.tab[aria-selected="true"]').innerText(), 'Visiting Brothers');

  step('visitor: "#signin" from the site menu opens the sign-in drawer and comes off the address, twice in a row');
  await page.click('.tab[data-view="directory"]');
  await page.waitForSelector('#gc-view .ways');
  for (const time of ['the first time', 'the second time']) {
    await goHash(page, 'signin');
    await drawer(page).locator('#gc-form').waitFor();
    assert.equal(await hashNow(page), '', `no "#signin" left on the address, ${time}`);
    await page.keyboard.press('Escape');
    assert.equal(await drawer(page).isHidden(), true);
  }
  // The menu's own link: the page must not fade out, which every link to another page does.
  for (const time of ['the first time', 'the second time']) {
    await page.click('#main-nav a.nav-signin');
    await drawer(page).locator('#gc-form').waitFor();
    assert.equal(await page.evaluate(() => document.body.classList.contains('page-out')), false, `the page stays, ${time}`);
    assert.equal(await hashNow(page), '');
    await drawer(page).getByRole('button', { name: 'Cancel' }).click();
    assert.equal(await drawer(page).isHidden(), true);
    await page.mouse.move(700, 700);
  }

  step('visitor: "#guest" from the site menu shows the form, with the sign-in drawer open and after another tab');
  await page.click('#gc-actions [data-act="signin"]');
  await drawer(page).locator('#gc-form').waitFor();
  await goHash(page, 'guest');
  await page.waitForSelector(guestForm);
  assert.equal(await drawer(page).isHidden(), true, 'the drawer closes');
  await page.fill('#f-first_name', 'Kofi');
  await page.click('#gc-view [data-act="signin"]');
  await drawer(page).locator('.dalt button').click();
  assert.equal(await page.inputValue('#f-first_name'), 'Kofi', 'coming back from the drawer keeps what was typed');
  assert.equal(await hashNow(page), '#guest');
  await page.click('.tab[data-view="guide"]');
  await page.waitForSelector('.guide');
  assert.match(await page.textContent('.guide'), /Sign in button at the top of every page/);
  assert.match(await page.textContent('.guide'), /Sign in, then Visiting Brothers; or Chapter, then Visiting Brothers/);
  assert.match(await page.textContent('.guide'), /gil1906\.org\/directory#guest/);
  await goHash(page, 'guest');
  await page.waitForSelector(guestForm);

  step('visitor: Add your info on the second card opens the visiting-brother form');
  await page.click('.tab[data-view="directory"]');
  await page.waitForSelector('#gc-view .ways');
  await page.click('#gc-view .way [data-act="view"][data-view="guest"]');
  await page.waitForSelector(guestForm);
  assert.match(await page.textContent('#gc-form .formfoot'), /Already a GIL brother\? Sign in instead/);
  await page.fill('#f-first_name', 'Kofi');
  await page.fill('#f-last_name', 'Mensah');
  await page.click('#gc-form button[type="submit"]');
  assert.match(await page.textContent('#gc-form-err'), /email or a phone number/);

  step('visitor: what he has typed is still there after Back and Forward and after another tab, and is saved nowhere');
  const typed = () => page.evaluate(() => ['f-first_name', 'f-last_name', 'f-city'].map((id) => document.getElementById(id).value).concat(document.getElementById('f-greetings').checked));
  await page.fill('#f-city', 'Accra');
  // The switch is turned with the keyboard. A click is aimed at a place on screen, and the page
  // can still be scrolling the form into view at that moment.
  const greetings = async (on) => {
    await page.locator('#f-greetings').focus();
    await page.keyboard.press('Space');
    assert.equal(await page.locator('#f-greetings').isChecked(), on);
  };
  await greetings(false);
  await page.goBack();
  await page.waitForSelector('#gc-view .ways');
  await page.goForward();
  await page.waitForSelector(guestForm);
  assert.deepEqual(await typed(), ['Kofi', 'Mensah', 'Accra', false], 'after Back and Forward');
  await page.click('.tab[data-view="guide"]');
  await page.waitForSelector('.guide');
  await page.click('.tab[data-view="guest"]');
  await page.waitForSelector(guestForm);
  assert.deepEqual(await typed(), ['Kofi', 'Mensah', 'Accra', false], 'after another tab');
  // Personal details, on a device that may be shared: they stay in the open page and nowhere else.
  const saved = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), document.cookie, location.href, history.state]));
  assert.doesNotMatch(saved, /Kofi|Mensah|Accra/, 'nothing typed is in storage, a cookie or the address');
  await page.fill('#f-city', '');
  await greetings(true);

  await page.fill('#f-email', 'kofi@example.org');
  await page.fill('#f-initiation_chapter', 'Kappa Chapter');
  await page.fill('#f-home_chapter', 'Zeta Chapter');
  await page.fill('#f-crossing_date', '2012-03-10');
  await page.fill('#f-guest_note', 'Visited for Founders Day.');
  await shot(page, 'desktop-guest', { fullPage: true });
  await page.click('#gc-form button[type="submit"]');
  await page.waitForSelector('.thanks');
  assert.match(await page.textContent('.thanks'), /Thank you, Kofi Mensah/);
  step('visitor: a form that was sent is not kept, so "Add another brother" starts empty');
  await page.click('[data-act="guest-again"]');
  await page.waitForSelector(guestForm);
  assert.deepEqual(await typed(), ['', '', '', true]);
  await role(page, 'staff');
  await page.waitForSelector('.bro');
  await page.click('.tab[data-view="manage"]');
  await page.waitForSelector('.person');
  assert.match(await page.textContent('.person:has-text("Kofi Mensah")'), /Visiting/);
  await page.click('.tab[data-view="directory"]');
  await page.click('[data-act="filter"][data-filter="visiting"]');
  assert.equal(await page.locator('.bro').count(), 2);
  await page.click('.bro:has-text("Kofi Mensah")');
  const kofi = await drawer(page).textContent();
  assert.match(kofi, /Visited for Founders Day/);
  assert.match(kofi, /Zeta Chapter/);
  await page.keyboard.press('Escape');
  await page.click('[data-act="filter"][data-filter="all"]');
  await ctx.close();
}

// ------------------------------------------------------------------ phone, brother
{
  const { ctx, page } = await open({ width: 390, height: 844 });
  await role(page, 'member');
  step('brother: shared details only, and a nudge to claim');
  await page.waitForSelector('.bro');
  assert.equal(await page.locator('#gc-actions a.btn[href="calendar.html"]').count(), 1, 'brothers get the link to the calendar');
  await page.click('.bro:has-text("Marcus Bell")');
  const txt = await drawer(page).textContent();
  assert.doesNotMatch(txt, /12 Hancock St/, 'no street address for other brothers');
  assert.doesNotMatch(txt, /Example note/, 'no notes');
  assert.match(txt, /Birthday/);
  await page.keyboard.press('Escape');
  await page.click('.bro:has-text("Theo Mason")');
  assert.doesNotMatch(await drawer(page).textContent(), /555-0105/, 'a brother who does not share contact details');
  await page.keyboard.press('Escape');
  await shot(page, 'phone-directory', { fullPage: true });

  step('claim: wrong digits, then the right ones, then edit');
  await page.click('.tab[data-view="me"]');
  await page.waitForSelector('.matches');
  await shot(page, 'phone-find');
  await page.click('.match:has-text("Example Brother")');
  await page.fill('#f-check', '9999');
  await page.click('#gc-form button[type="submit"]');
  assert.match(await page.textContent('#gc-form-err'), /do not match/);
  await page.fill('#f-check', '0100');
  await page.click('#gc-form button[type="submit"]');
  assert.match(await toastText(page), /yours now/);
  await page.waitForSelector('#f-email');
  await page.fill('#f-email', 'me@example.org');
  await page.fill('#f-birth_date', '1990-06-15');
  await page.uncheck('#f-share_contact');
  await shot(page, 'phone-myrecord', { fullPage: true });
  await page.click('#gc-form button[type="submit"]');
  assert.match(await toastText(page), /saved/);
  await page.click('.tab[data-view="directory"]');
  await page.waitForSelector('.bro.mine');
  assert.match(await page.textContent('.bro.mine'), /Your record/);
  assert.doesNotMatch(await page.textContent('.bro.mine'), /555-0100/, 'contact hidden after unsharing');

  step('escape closes the drawer and the toast clears');
  await page.click('.bro.mine');
  await drawer(page).locator('[data-act="view"][data-view="me"]').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await drawer(page).isHidden(), true);

  step('signed in: "#signin" says so and leaves him where he is; "#guest" still opens the form, with a way back');
  await page.click('.tab[data-view="me"]');
  await page.waitForSelector('#gc-form[data-kind="me"]');
  await page.fill('#f-city', 'Not saved yet');
  await goHash(page, 'signin');
  await page.waitForFunction(() => !document.querySelector('#gc-toast').hidden && /already signed in/.test(document.querySelector('#gc-toast').textContent));
  assert.equal(await drawer(page).isHidden(), true, 'no sign-in drawer for a Brother who is signed in');
  assert.equal(await page.locator('.tab[aria-selected="true"]').getAttribute('data-view'), 'me', 'he stays on My record');
  assert.equal(await page.inputValue('#f-city'), 'Not saved yet', 'what he typed is still there');
  assert.equal(await hashNow(page), '#me', '"#signin" comes off the address and his view goes back on it');
  assert.equal(await page.locator('.tab[data-view="guest"]').isHidden(), true, 'no Visiting Brothers tab once signed in');
  await goHash(page, 'guest');
  await page.waitForSelector(guestForm);
  assert.equal(await page.locator('.tab[data-view="guest"]').getAttribute('aria-selected'), 'true', 'the tab shows while he is on the form');
  assert.match(await page.textContent('#gc-form .formfoot'), /You are signed in\. This form is for visiting Brothers\./);
  assert.doesNotMatch(await page.textContent('#gc-form .formfoot'), /Sign in instead/);
  await page.click('#gc-form .formfoot [data-act="view"][data-view="directory"]');
  await page.waitForSelector('.bro');
  assert.equal(await page.locator('.tab[data-view="guest"]').isHidden(), true);

  step('phone, visitor: the two cards stack, and Sign in in the phone menu opens the drawer');
  await role(page, 'visitor');
  await page.waitForSelector('#gc-view .ways');
  const [first, second] = await page.locator('#gc-view .way').evaluateAll((cards) => cards.map((c) => c.getBoundingClientRect().toJSON()));
  assert.ok(second.top >= first.bottom && Math.abs(first.left - second.left) < 1, 'one above the other');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, 'no sideways scroll');
  await shot(page, 'phone-visitor', { fullPage: true });
  await page.click('#hamburger');
  await page.click('#mobile-menu a.mobile-signin');
  await drawer(page).locator('#gc-form').waitFor();
  assert.equal(await page.locator('#mobile-menu.open').count(), 0, 'the phone menu closes');
  assert.equal(await hashNow(page), '');
  await shot(page, 'phone-signin');
  await drawer(page).locator('.dalt button').click();
  await page.waitForSelector(guestForm);
  // On a phone the masthead and the tabs fill most of the first screen, so the page brings the
  // form up: its heading ends in the top half of the screen, below the site's menu.
  await page.waitForFunction(() => {
    const top = document.querySelector('#gc-form h2').getBoundingClientRect().top;
    return top > document.querySelector('#main-nav').getBoundingClientRect().bottom && top < window.innerHeight / 2;
  }, null, { timeout: 5000 });
  await shot(page, 'phone-guest');
  await ctx.close();
}

// ------------------------------------------------------------------ small screens, visitor, keyboard
for (const viewport of [{ width: 320, height: 460 }, { width: 390, height: 600 }]) {
  const { ctx, page } = await open(viewport);
  await role(page, 'visitor');
  step(`${viewport.width}x${viewport.height}, visitor: sent with Enter the instant focus reaches Send, the thank-you heading ends up on screen`);
  await goHash(page, 'guest');
  await page.waitForSelector(guestForm);
  await page.fill('#f-first_name', 'Sample');
  await page.fill('#f-last_name', 'Visitor');
  await page.fill('#f-email', 'sample.visitor@example.org');
  // Focus on the button starts a smooth scroll down to it, and Enter lands while the page is still moving.
  await page.locator('#gc-form button[type="submit"]').focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('.thanks h2');
  await page.waitForTimeout(1500);
  const at = await page.evaluate(() => {
    const heading = document.querySelector('.thanks h2');
    const box = heading.getBoundingClientRect();
    return { top: Math.round(box.top), bottom: Math.round(box.bottom), bar: Math.round(document.querySelector('#main-nav').getBoundingClientRect().bottom), screen: window.innerHeight, focused: document.activeElement === heading };
  });
  assert.ok(at.top >= at.bar - 1 && at.bottom <= at.screen, `the heading is between the menu bar and the bottom of the screen: ${JSON.stringify(at)}`);
  assert.equal(at.focused, true, 'and focus is on it');
  await ctx.close();
}

// ------------------------------------------------------------------ touch screen, the bar's menus
{
  step('touch screen, 1180 wide: a menu that a swipe closed opens again on the next tap, and the tap after that follows the link');
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true, timezoneId: 'America/New_York' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.route((url) => url.origin !== BASE, (r) => r.abort());
  await page.goto(`${BASE}/events.html`, { waitUntil: 'load' });
  await page.waitForTimeout(600);
  const label = page.locator('#main-nav .nav-dropdown > a', { hasText: 'Scholarship' });
  const box = await label.boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const state = () => page.evaluate(() => {
    const d = [...document.querySelectorAll('#main-nav .nav-dropdown')].find((el) => /Scholarship/.test(el.querySelector(':scope > a').textContent));
    return { page: location.pathname.split('/').pop() + location.hash, shows: getComputedStyle(d.querySelector('.nav-dropdown-menu')).visibility === 'visible', focusOnLabel: document.activeElement === d.querySelector(':scope > a') };
  });
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(500);
  assert.deepEqual(await state(), { page: 'events.html', shows: true, focusOnLabel: true }, 'the first tap opens the menu');
  // A finger drags the page up. No tap comes of it, so focus stays on the label.
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 590, y: 560, id: 1 }] });
  for (let i = 1; i <= 12; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 590, y: 560 - i * 25, id: 1 }] }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(900);
  assert.ok(await page.evaluate(() => window.scrollY) > 100, 'the swipe scrolled the page');
  assert.deepEqual(await state(), { page: 'events.html', shows: false, focusOnLabel: true }, 'the swipe closed the menu and left focus on its label');
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(900);
  assert.deepEqual(await state(), { page: 'events.html', shows: true, focusOnLabel: true }, 'the next tap opens the menu again and stays on the page');
  await page.touchscreen.tap(x, y);
  await page.waitForURL(/index\.html#scholarship$/);
  await ctx.close();
}

await browser.close();
await server.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('directory demo smoke test passed');
