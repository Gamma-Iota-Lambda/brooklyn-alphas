// The "For Brothers" band on the home page: two cards right under Chapter Meetings, one for the
// chapter's Brothers to sign in to the Brother Directory, one for visiting Brothers to add their
// details. Its links must go where the menus' Sign in links go.
// Run with the other tests: node --test "tests/calendar/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const css = readFileSync(join(root, 'style.css'), 'utf8');
const section = html.match(/<section id="brothers" aria-labelledby="brothers-heading">([\s\S]*?)<\/section>/);

// What a reader sees: the markup taken out, the entities turned back into their characters.
const ENTITIES = { '&#8594;': '→', '&nbsp;': ' ', '&amp;': '&', '&mdash;': '—', '&#8212;': '—', '&#x2014;': '—' };
const words = (markup) => markup.replace(/<[^>]+>/g, ' ').replace(/&[#\w]+;/g, (e) => ENTITIES[e] ?? e).replace(/\s+/g, ' ').trim();
const links = (markup) => [...markup.matchAll(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [words(m[2]).replace(/ →$/, ''), m[1]]);

// The cards, each cut out whole: a card holds one more <div>, around its buttons.
const cards = section ? [...section[1].matchAll(/<div class="brothers-card reveal">([\s\S]*?<\/div>)\s*<\/div>/g)].map((m) => m[1]) : [];
const part = (card, tag, cls) => words(card.match(new RegExp(`<${tag} class="${cls}">([\\s\\S]*?)</${tag}>`))[1]);

test('the For Brothers band comes right after Chapter Meetings, before the history', () => {
  assert.ok(section, 'the band');
  assert.equal(html.match(/<section id="brothers"/g).length, 1, 'only one of it');
  // Nothing but a comment stands between the end of the meeting section and the band.
  assert.match(html, /<section id="meeting"[^>]*>(?:(?!<section)[\s\S])*?<\/section>\s*(?:<!--(?:(?!-->)[\s\S])*-->\s*)?<section id="brothers"/, 'right after Chapter Meetings');
  assert.match(html, /<section id="brothers"[^>]*>(?:(?!<section)[\s\S])*?<\/section>\s*<section id="history"/, 'right before the history');
  assert.match(section[1], /<div class="section-label">For Brothers<\/div>/);
  const heading = section[1].match(/<h2 id="brothers-heading" class="section-title">([\s\S]*?)<\/h2>/);
  assert.ok(heading, 'a heading the section is named by');
  assert.ok(words(heading[1]).length > 0);
});

test('it has two cards: the Brother Directory for the chapter, and the form for visiting Brothers', () => {
  assert.equal(cards.length, 2);
  const [member, visitor] = cards;

  assert.equal(part(member, 'div', 'brothers-card-label'), 'Gamma Iota Lambda Brothers');
  assert.equal(part(member, 'h3', 'brothers-card-title'), 'Brother Directory');
  const how = part(member, 'p', 'brothers-card-text');
  assert.match(how, /birthdays and crossing anniversaries/);
  assert.match(how, /chapter code the first time, then with your name and PIN\./, 'how to sign in, as the directory itself says it');
  assert.deepEqual(links(member), [['Sign in', 'directory.html#signin'], ['Content calendar', 'calendar.html#signin']]);

  assert.equal(part(visitor, 'div', 'brothers-card-label'), 'Visiting Brothers');
  assert.equal(part(visitor, 'h3', 'brothers-card-title'), 'Add Your Information');
  assert.match(part(visitor, 'p', 'brothers-card-text'), /No sign-in needed\./);
  assert.deepEqual(links(visitor), [['Add your info', 'directory.html#guest']]);
});

test('its three links are the only ones, each button is a button, and each goes to a page that is there', () => {
  assert.deepEqual(links(section[1]).map((l) => l[1]), ['directory.html#signin', 'calendar.html#signin', 'directory.html#guest']);
  const classes = [...section[1].matchAll(/<a href="[^"]+" class="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(classes, ['btn-primary brothers-btn', 'brothers-more', 'btn-primary brothers-btn'], 'a main button in each card, and one quieter link');
  // The home page fades out and then goes to the address, so each must name its page in full.
  for (const [, href] of links(section[1])) {
    const [page, hash] = href.split('#');
    assert.ok(readFileSync(join(root, page), 'utf8').length > 0, page);
    assert.ok(['signin', 'guest'].includes(hash), href);
  }
  // The same places as the Sign in menu in the bar at the top of the page.
  const menu = html.match(/<ul class="nav-dropdown-menu nav-account-menu">([\s\S]*?)<\/ul>/);
  assert.ok(menu, 'the Sign in menu');
  assert.deepEqual(links(section[1]).map((l) => l[1]).sort(), links(menu[1]).map((l) => l[1]).sort());
});

test('it is written the way the site writes: no em dash, and Brother with a capital', () => {
  const text = words(section[1]);
  assert.doesNotMatch(text, /[—–]/, 'no dash standing in for punctuation');
  assert.doesNotMatch(section[1], /&mdash;|&ndash;|&#8212;|&#8211;|&#x2014;|&#x2013;/i, 'none written as an entity either');
  assert.doesNotMatch(text, /\bbros?\b/i, '"Brothers", never "bros"');
  assert.doesNotMatch(text, /\bbrothers?\b/, 'Brother, meaning a member, takes a capital');
  assert.match(text, /^For Brothers /);
});

test('the menus do not link to the band, and its styles are in style.css', () => {
  assert.doesNotMatch(html, /href="(?:index\.html)?#brothers"/, 'nothing links to it');
  assert.match(css, /\/\* ─── FOR BROTHERS \(HOME PAGE\) ─── \*\//, 'its own part of style.css');
  assert.ok(css.indexOf('FOR BROTHERS (HOME PAGE)') < css.indexOf('PAGE TRANSITION'), 'before the page transition rules');
  for (const cls of ['brothers-inner', 'brothers-grid', 'brothers-card', 'brothers-card-label', 'brothers-card-title', 'brothers-card-text', 'brothers-card-actions', 'brothers-btn', 'brothers-more', 'brothers-nowrap']) {
    assert.match(css, new RegExp(`\\.${cls}[\\s,{:]`), `.${cls} has a rule`);
  }
  // Every class the band uses that starts with "brothers-" has a rule, so none is a leftover.
  for (const cls of new Set([...section[1].matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1].split(' ')).filter((c) => c.startsWith('brothers-')))) {
    assert.match(css, new RegExp(`\\.${cls}[\\s,{:]`), `.${cls} is styled`);
  }
  // The labels and buttons name the stand-in font second, so they keep their width while the web font loads.
  const block = css.slice(css.indexOf('FOR BROTHERS (HOME PAGE)'), css.indexOf('PAGE TRANSITION'));
  const families = [...block.matchAll(/font-family:\s*([^;]+);/g)].map((m) => m[1]).filter((f) => f.includes('Barlow Condensed'));
  assert.ok(families.length >= 4);
  for (const f of families) assert.match(f, /^'Barlow Condensed', 'Barlow Condensed Fallback', sans-serif$/);
  assert.match(block, /\.brothers-btn:focus-visible, \.brothers-more:focus-visible \{ outline: 3px solid var\(--white\); outline-offset: 3px; \}/, 'a ring for the keyboard');
});

test('with scripts off the two cards still show', () => {
  // Each card is a .reveal block: invisible until a script sees it come on screen.
  assert.equal(cards.length, 2);
  assert.match(css, /\.reveal \{[^}]*opacity: 0;/, 'a .reveal block starts invisible');
  assert.match(html.split('</head>')[0], /<noscript><style>\.reveal \{ opacity:1; transform:none; \}<\/style><\/noscript>/, 'the rule in the head for readers with scripts off');
});

test('a card title that needs two lines breaks into even ones', () => {
  // On the narrowest phones "Add Your Information" cannot fit on one line.
  assert.match(css, /\.brothers-card-title \{[^}]*text-wrap: balance;/);
});
