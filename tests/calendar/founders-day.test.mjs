// The Founders' Day banner on the home page: it is in the page, out of sight, and the small script
// under it shows it from the start of Dec. 4 to the end of Dec. 6, 2026, New York time.
// And the greeting that pops up over the page on those days, once for each browser.
// Run with the other tests: node --test "tests/calendar/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const section = html.match(/<section id="founders-day"[^>]*>([\s\S]*?)<\/section>\s*<script>([\s\S]*?)<\/script>/);

// Runs the banner's own script as a browser would, at a given moment and address.
function shownAt(iso, search = '') {
  const banner = { hidden: true };
  const classes = [];
  const sandbox = {
    document: { getElementById: (id) => (id === 'founders-day' ? banner : null), body: { classList: { add: (c) => classes.push(c) } } },
    location: { search },
    Date: class extends Date { static now() { return new Date(iso).getTime(); } }
  };
  vm.runInNewContext(section[2], sandbox);
  assert.equal(classes.includes('has-founders-day'), !banner.hidden, 'the page is told exactly when the banner is up');
  return !banner.hidden;
}

test("the Founders' Day banner is in the home page, out of sight until its script shows it", () => {
  assert.ok(section, 'the banner and its script');
  assert.match(html, /<section id="founders-day" class="fd-banner" aria-labelledby="fd-heading" hidden>/);
  const text = section[1].replace(/<[^>]+>/g, ' ').replace(/&#8594;/g, '').replace(/\s+/g, ' ').trim();
  assert.match(text, /Founders' Day December 4, 2026/);
  assert.match(text, /120 Years of Alpha Phi Alpha/);
  assert.match(text, /On December 4, 1906, seven men founded Alpha Phi Alpha at Cornell University\./);
  // The count is right for the year the banner names, and every place that says either agrees.
  const [, year] = text.match(/Founders' Day December 4, (\d{4})/);
  const [, count] = text.match(/(\d+) Years of Alpha Phi Alpha/);
  assert.equal(Number(year) - 1906, Number(count));
  assert.match(section[1], new RegExp(`<div class="fd-mark" aria-hidden="true">${count}</div>`), 'the large number behind the banner');
  assert.match(text, new RegExp(`1906 ${year}$`), 'the two years under the names');
  assert.match(text, /carried on in Brooklyn since 1945\./);
  assert.match(text, /The Chapter's Story Since 1945/);
  // The seven Jewels, each once, in the order the fraternity lists them.
  const names = [...section[1].matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]);
  assert.deepEqual(names, ['Henry Arthur Callis', 'Charles Henry Chapman', 'Eugene Kinckle Jones', 'George Biddle Kelley', 'Nathaniel Allison Murray', 'Robert Harold Ogle', 'Vertner Woodson Tandy']);
  // Its links go to pages that are there.
  const links = [...section[1].matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(links, ['fraternity-history.html', 'chapter-history.html']);
  for (const page of links) assert.ok(readFileSync(join(root, page), 'utf8').length > 0, page);
});

test("the banner is up from the start of Dec. 4 to the end of Dec. 6, 2026, by New York's clock, wherever the visitor is", () => {
  // New York is five hours behind universal time in December.
  assert.equal(shownAt('2026-12-03T12:00:00-05:00'), false, 'the day before');
  assert.equal(shownAt('2026-12-03T23:59:59-05:00'), false, 'a second before midnight');
  assert.equal(shownAt('2026-12-04T00:00:00-05:00'), true, 'midnight, as Founders\' Day begins');
  assert.equal(shownAt('2026-12-04T12:00:00-05:00'), true, 'Founders\' Day');
  assert.equal(shownAt('2026-12-05T09:00:00-05:00'), true, 'Saturday');
  assert.equal(shownAt('2026-12-06T23:59:59-05:00'), true, 'the last second of Sunday');
  assert.equal(shownAt('2026-12-07T00:00:00-05:00'), false, 'Monday');
  assert.equal(shownAt('2027-12-04T12:00:00-05:00'), false, 'a year on: this banner says 120 years');
  // The same moments, said as a visitor in Los Angeles or London would have them.
  assert.equal(shownAt('2026-12-03T21:00:00-08:00'), true, '9 PM on Dec. 3 in Los Angeles is Dec. 4 in New York');
  assert.equal(shownAt('2026-12-04T04:59:59Z'), false, 'London, a second before New York\'s midnight');
  assert.equal(shownAt('2026-12-04T05:00:00Z'), true);
});

test('?founders=1 shows the banner on any day, and ?founders=0 hides it on its own days', () => {
  assert.equal(shownAt('2026-11-01T12:00:00-05:00', '?founders=1'), true);
  assert.equal(shownAt('2026-11-01T12:00:00-05:00', '?utm_source=x&founders=1'), true);
  assert.equal(shownAt('2026-11-01T12:00:00-05:00', '?founders=1&utm_source=x'), true);
  assert.equal(shownAt('2026-12-04T12:00:00-05:00', '?founders=0'), false);
  // Anything else is not an answer, and the calendar decides.
  assert.equal(shownAt('2026-11-01T12:00:00-05:00', '?founders=yes'), false);
  assert.equal(shownAt('2026-11-01T12:00:00-05:00', '?founders=10'), false);
  assert.equal(shownAt('2026-11-01T12:00:00-05:00', '?cofounders=1'), false);
  assert.equal(shownAt('2026-12-04T12:00:00-05:00', '?founders=2'), true);
});

// ─── The greeting that pops up ───

const pop = html.match(/<dialog id="founders-pop"[^>]*>([\s\S]*?)<\/dialog>\s*<script>([\s\S]*?)<\/script>/);
const KEPT = 'gil-founders-day-2026';

// Runs the pop-up's own script as a browser would. `up` is whether the banner's script has put
// the banner up; `seen` is whether this browser has closed the greeting before.
function greeting({ up = true, search = '', seen = false, storage = true, modal = true, loading = false } = {}) {
  const listeners = {};
  const calls = [];
  const kept = new Map(seen ? [[KEPT, '1']] : []);
  const pictures = [...pop[1].matchAll(/<img src="([^"]+)"/g)].map((m) => ({ getAttribute: () => m[1] }));
  const dialog = {
    open: false,
    addEventListener: (type, fn) => { listeners[type] = fn; },
    querySelectorAll: () => pictures,
    close() { this.open = false; listeners.close(); }
  };
  if (modal) dialog.showModal = function () { this.open = true; calls.push('showModal'); };
  const onPage = new Set();
  const asked = [];
  const timers = [];
  const whenParsed = [];
  const onWindow = {};
  const sandbox = {
    window: { addEventListener: (type, fn) => { onWindow[type] = fn; } },
    document: {
      readyState: loading ? 'loading' : 'interactive',
      getElementById: (id) => (id === 'founders-pop' ? dialog : id === 'fd-pop-title' ? { focus: () => calls.push('focus') } : null),
      addEventListener: (type, fn) => { if (type === 'DOMContentLoaded') whenParsed.push(fn); },
      body: { classList: { contains: (c) => up && c === 'has-founders-day' } },
      documentElement: { classList: { add: (c) => onPage.add(c), remove: (c) => onPage.delete(c) } }
    },
    location: { search },
    localStorage: storage
      ? { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => { kept.set(k, v); } }
      : { getItem() { throw new Error('storage is blocked'); }, setItem() { throw new Error('storage is blocked'); } },
    Image: class { constructor() { asked.push(this); } },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); }
  };
  vm.runInNewContext(pop[2], sandbox);
  return { dialog, listeners, calls, kept, onPage, asked, timers, whenParsed, onWindow };
}
const arrive = (g, how = 'onload') => g.asked.forEach((picture) => picture[how]());

test("the greeting is in the home page, under the banner, and wishes the Brothers a happy 120th", () => {
  assert.ok(pop, 'the pop-up and its script');
  assert.ok(html.indexOf('<dialog id="founders-pop"') > html.indexOf('<section id="founders-day"'), 'after the banner, whose script it relies on');
  assert.match(html, /<dialog id="founders-pop" class="fd-pop" aria-labelledby="fd-pop-title" aria-describedby="fd-pop-text">/);
  const text = pop[1].replace(/<[^>]+>/g, ' ').replace(/&middot;/g, '·').replace(/&#10005;/g, '').replace(/\s+/g, ' ').trim();
  assert.match(text, /Happy 120th Founders' Day, Brothers/);
  assert.match(text, /On December 4, 1906, the seven Jewels founded Alpha Phi Alpha at Cornell University\./);
  assert.match(text, /120 years of manly deeds, scholarship, and love for all mankind\./);
  assert.match(text, /First of All, Servants of All, We Shall Transcend All/);
  assert.match(text, /The Brothers of Gamma Iota Lambda Chapter/);
  // It says the same number of years as the banner.
  const [, banner] = section[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').match(/(\d+) Years of Alpha Phi Alpha/);
  assert.match(text, new RegExp(`Happy ${banner}th Founders' Day`));
  assert.match(text, new RegExp(`celebrate ${banner} years`));
  assert.doesNotMatch(text, /—/, 'no long dashes in the site\'s words');
  // The heading can take the focus, so a screen reader starts at the top of the greeting.
  assert.match(pop[1], /<h2 id="fd-pop-title" class="fd-pop-title" tabindex="-1">/);
  assert.match(pop[1], /<p id="fd-pop-text" /);
  // Two ways to close it and one way on to the history.
  assert.equal(pop[1].match(/<button type="button"[^>]*data-fd-close/g).length, 2);
  assert.match(pop[1], /<button type="button" class="fd-pop-x" data-fd-close aria-label="Close">/);
  assert.deepEqual([...pop[1].matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]), ['fraternity-history.html']);
});

test("the greeting shows the seven Jewels' portraits, named together for a screen reader", () => {
  const strip = pop[1].match(/<div class="fd-pop-jewels" role="img" aria-label="([^"]+)">([\s\S]*?)<\/div>/);
  assert.ok(strip, 'the strip of portraits');
  assert.equal(strip[1], 'Painted portraits of the seven Jewels: Henry Arthur Callis, Charles Henry Chapman, Eugene Kinckle Jones, George Biddle Kelley, Nathaniel Allison Murray, Robert Harold Ogle and Vertner Woodson Tandy');
  const imgs = strip[2].match(/<img [^>]*>/g);
  assert.deepEqual(imgs.map((img) => img.match(/src="([^"]*)"/)[1]), ['callis', 'chapman', 'jones', 'kelley', 'murray', 'ogle', 'tandy'].map((n) => `assets/jewels/${n}.jpg`));
  for (const img of imgs) {
    assert.match(img, / alt="" /, 'the strip as a whole carries the names');
    assert.match(img, / loading="lazy" /, 'not fetched on the days the greeting stays shut');
    assert.match(img, / width="402" height="511" /);
    assert.ok(readFileSync(join(root, img.match(/src="([^"]*)"/)[1])).length > 10000, 'the picture is there');
  }
});

test('the greeting opens only on the days the banner is up, and waits for its portraits', () => {
  const off = greeting({ up: false });
  assert.equal(off.asked.length, 0, 'no pictures fetched');
  assert.deepEqual(off.listeners, {});
  assert.equal(off.dialog.open, false);

  const on = greeting();
  assert.equal(on.asked.length, 7);
  assert.deepEqual(on.asked.map((p) => p.src), ['callis', 'chapman', 'jones', 'kelley', 'murray', 'ogle', 'tandy'].map((n) => `assets/jewels/${n}.jpg`));
  assert.equal(on.dialog.open, false, 'not before the portraits are here');
  on.asked.slice(0, 6).forEach((p) => p.onload());
  assert.equal(on.dialog.open, false, 'six of seven');
  on.asked[6].onload();
  assert.equal(on.dialog.open, true);
  assert.deepEqual(on.calls, ['showModal', 'focus'], 'opened as a modal, then the heading takes the focus');
  assert.ok(on.onPage.has('fd-pop-open'), 'the page behind is held still');
});

test('a portrait that fails or a slow connection does not hold the greeting back', () => {
  const broken = greeting();
  broken.asked.slice(0, 6).forEach((p) => p.onload());
  broken.asked[6].onerror();
  assert.equal(broken.dialog.open, true);

  const slow = greeting();
  assert.deepEqual(slow.timers.map((t) => t.ms), [3000]);
  slow.timers[0].fn();
  assert.equal(slow.dialog.open, true, 'after three seconds it opens anyway');
  arrive(slow);
  assert.deepEqual(slow.calls, ['showModal', 'focus'], 'and only once');

  // The page is still being read when the script runs: it starts once the page is all there.
  const early = greeting({ loading: true });
  assert.equal(early.asked.length, 0);
  early.whenParsed.forEach((fn) => fn());
  assert.equal(early.asked.length, 7);
});

test('closing the greeting is remembered, so each browser sees it once', () => {
  const first = greeting();
  arrive(first);
  assert.equal(first.kept.has(KEPT), false, 'not before it is closed');
  first.dialog.close();
  assert.equal(first.kept.get(KEPT), '1');
  assert.equal(first.onPage.has('fd-pop-open'), false, 'the page is let go');

  const again = greeting({ seen: true });
  assert.equal(again.asked.length, 0);
  assert.equal(again.dialog.open, false);

  // ?founders=1 is for looking at it: it opens every time, and closing it there is not
  // remembered, so a look ahead of the day does not use up the day's own showing.
  const look = greeting({ seen: true, search: '?founders=1' });
  arrive(look);
  assert.equal(look.dialog.open, true);
  const ahead = greeting({ search: '?founders=1' });
  arrive(ahead);
  ahead.dialog.close();
  assert.equal(ahead.kept.has(KEPT), false);
  assert.equal(ahead.onPage.has('fd-pop-open'), false);
  assert.equal(greeting({ seen: true, search: '?utm_source=x&founders=1' }).asked.length, 7);
  assert.equal(greeting({ seen: true, search: '?founders=10' }).asked.length, 0);
});

test('a click on the dark area or a Close button closes it; a click on the words does not', () => {
  const part = (found) => ({ closest: (selector) => (found.includes(selector) ? {} : null) });
  const words = part([]);
  const g = greeting();
  arrive(g);
  g.listeners.mousedown({ target: words });
  g.listeners.click({ target: words });
  assert.equal(g.dialog.open, true, 'a click on the words');
  // Selecting the words and letting go outside the card: the press began on the card.
  g.listeners.mousedown({ target: words });
  g.listeners.click({ target: g.dialog });
  assert.equal(g.dialog.open, true, 'a drag that ends on the dark area');
  assert.equal(g.kept.has(KEPT), false);
  g.listeners.mousedown({ target: g.dialog });
  g.listeners.click({ target: g.dialog });
  assert.equal(g.dialog.open, false, 'a click on the dark area around the card');
  assert.equal(g.kept.get(KEPT), '1');

  const h = greeting();
  arrive(h);
  h.listeners.mousedown({ target: part(['[data-fd-close]']) });
  h.listeners.click({ target: part(['[data-fd-close]']) });
  assert.equal(h.dialog.open, false, 'a Close button');
  assert.equal(h.kept.get(KEPT), '1');
});

test('its link is remembered at once, and the greeting stays up while the page behind fades out', () => {
  const g = greeting();
  arrive(g);
  g.listeners.mousedown({ target: { closest: (selector) => (selector === 'a' ? {} : null) } });
  g.listeners.click({ target: { closest: (selector) => (selector === 'a' ? {} : null) } });
  assert.equal(g.dialog.open, true, 'no flash of the bright page under it');
  assert.equal(g.kept.get(KEPT), '1');
  // Back from the history page, where the browser kept this page as it was left: shut.
  g.onWindow.pageshow({ persisted: false });
  assert.equal(g.dialog.open, true, 'an ordinary showing of the page changes nothing');
  g.onWindow.pageshow({ persisted: true });
  assert.equal(g.dialog.open, false);
  assert.equal(g.onPage.has('fd-pop-open'), false, 'and the page can scroll again');
});

test('a browser too old for dialogs never shows the greeting in the page', () => {
  const css = readFileSync(join(root, 'style.css'), 'utf8');
  assert.match(css, /\.fd-pop:not\(\[open\]\) \{ display: none; \}/);
});

test('a browser that blocks storage or has no modal dialogs is left in peace', () => {
  const blocked = greeting({ storage: false });
  arrive(blocked);
  assert.equal(blocked.dialog.open, true, 'it still opens');
  assert.doesNotThrow(() => blocked.dialog.close());

  const old = greeting({ modal: false });
  assert.equal(old.asked.length, 0);
  assert.deepEqual(old.listeners, {});
});
