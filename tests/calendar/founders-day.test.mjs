// The Founders' Day banner on the home page: it is in the page, out of sight, and the small script
// under it shows it from the start of Dec. 4 to the end of Dec. 6, 2026, New York time.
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
