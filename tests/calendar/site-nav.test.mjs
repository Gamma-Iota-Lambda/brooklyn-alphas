// The site's menus, which every page repeats by hand. A page added or edited without one of these
// links fails here. Run with the other tests: node --test "tests/calendar/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pages = readdirSync(root).filter((f) => f.endsWith('.html')).sort();
const read = (page) => readFileSync(join(root, page), 'utf8');

// The two copies of the menu in a page: the bar at the top, and the full-screen phone menu.
const bar = (html, page) => {
  const m = html.match(/<nav id="main-nav"[^>]*>([\s\S]*?)<\/nav>/);
  assert.ok(m, `${page}: the menu bar`);
  return m[1];
};
const phoneMenu = (html, page) => {
  const at = html.indexOf('<div class="nav-mobile-menu"');
  const foot = html.indexOf('<div class="mobile-menu-foot">', at);
  const end = html.indexOf('\n  </div>\n', foot);
  assert.ok(at > 0 && foot > at && end > foot, `${page}: the phone menu`);
  return html.slice(at, end);
};

// A link to the page it is on is written as the "#..." part alone. Every page fades out before
// following a link, and a link back to the same page with only a new "#..." never loads again,
// so the page would stay blank.
const to = (page, target) => (target.startsWith(`${page}#`) ? target.slice(page.length) : target);

// The small triangle after a label that has a menu, as it is written in a page and in a pattern.
const TRIANGLE = '<span aria-hidden="true">&#9662;</span>';
const TRI = '<span aria-hidden="true">&#9662;<\\/span>';

test('every page lists the Chapter pages, in the top menu and the phone menu', () => {
  assert.ok(pages.length >= 12, `found ${pages.length} pages`);
  const labels = ['Executive Board', 'Meetings', 'Brother Directory', 'Visiting Brothers'];
  for (const page of pages) {
    const html = read(page);

    const top = html.match(new RegExp(`<a href="[^"]*">Chapter ${TRI}<\\/a>\\s*<ul class="nav-dropdown-menu">([\\s\\S]*?)<\\/ul>`));
    assert.ok(top, `${page}: the Chapter dropdown in the top menu`);
    const topLinks = [...top[1].matchAll(/<li><a href="([^"]+)">([^<]+)<\/a><\/li>/g)].map((m) => [m[2], m[1]]);
    assert.deepEqual(topLinks.map((l) => l[0]), labels, `${page}: top menu`);
    assert.equal(topLinks[2][1], 'directory.html', `${page}: top menu, Brother Directory`);
    assert.equal(topLinks[3][1], to(page, 'directory.html#guest'), `${page}: top menu, Visiting Brothers`);

    const phone = html.match(/<div class="mobile-menu-links">([\s\S]*?)<\/div>/);
    assert.ok(phone, `${page}: the phone menu`);
    const links = [...phone[1].matchAll(/<a href="([^"]+)" class="mobile-nav-link( mobile-nav-sub)?[^"]*">([^<]+)<\/a>/g)].map((m) => ({ href: m[1], sub: !!m[2], label: m[3] }));
    const at = links.findIndex((l) => !l.sub && l.label === 'Chapter');
    assert.ok(at >= 0, `${page}: Chapter in the phone menu`);
    const under = [];
    for (let i = at + 1; i < links.length && links[i].sub; i += 1) under.push(links[i]);
    assert.deepEqual(under.map((l) => l.label), labels, `${page}: phone menu`);
    assert.equal(under[2].href, 'directory.html', `${page}: phone menu, Brother Directory`);
    assert.equal(under[3].href, to(page, 'directory.html#guest'), `${page}: phone menu, Visiting Brothers`);
  }
});

test('every page has the Sign in control in the bar, between the icons and RSVP Meeting', () => {
  for (const page of pages) {
    const nav = bar(read(page), page);
    const m = nav.match(new RegExp(`<div class="nav-dropdown nav-account">\\s*<a href="([^"]+)" class="nav-signin">Sign in ${TRI}<\\/a>\\s*<ul class="nav-dropdown-menu nav-account-menu">([\\s\\S]*?)<\\/ul>\\s*<\\/div>`));
    assert.ok(m, `${page}: the Sign in control`);
    assert.equal(m[1], to(page, 'directory.html#signin'), `${page}: the Sign in button`);
    const items = [...m[2].matchAll(/<li><a href="([^"]+)">([^<]+)<\/a><\/li>/g)].map((x) => [x[2], x[1]]);
    assert.deepEqual(items, [
      ['Brother Directory', to(page, 'directory.html#signin')],
      ['Content Calendar', to(page, 'calendar.html#signin')],
      ['Visiting Brothers: Add Your Info', to(page, 'directory.html#guest')]
    ], `${page}: the Sign in menu`);
    assert.equal(nav.match(/class="nav-signin"/g).length, 1, `${page}: one Sign in button`);
    const order = ['class="nav-links"', 'class="nav-social"', 'class="nav-dropdown nav-account"', 'class="nav-cta"', 'class="nav-hamburger"'].map((s) => nav.indexOf(s));
    assert.ok(order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1])), `${page}: links, icons, Sign in, RSVP Meeting, menu button, in that order`);
    assert.doesNotMatch(nav, /has-signin/, `${page}: no page-only Sign in styling`);
  }
  assert.doesNotMatch(readFileSync(join(root, 'style.css'), 'utf8'), /has-signin/, 'style.css: no home-page-only Sign in rules');
});

test('every page has Sign in, RSVP Meeting and the two smaller links at the foot of the phone menu', () => {
  for (const page of pages) {
    const menu = phoneMenu(read(page), page);
    const actions = menu.match(/<div class="mobile-menu-actions">([\s\S]*?)<\/div>/);
    assert.ok(actions, `${page}: the phone menu's buttons`);
    const buttons = [...actions[1].matchAll(/<a href="([^"]+)"[^>]*class="([^"]+)">([^<]+)<\/a>/g)].map((x) => [x[3], x[2], x[1]]);
    assert.equal(buttons.length, 2, `${page}: two buttons`);
    assert.deepEqual(buttons[0], ['Sign in', 'mobile-signin', to(page, 'directory.html#signin')], `${page}: phone menu Sign in`);
    assert.deepEqual(buttons[1].slice(0, 2), ['RSVP Meeting', 'mobile-cta'], `${page}: phone menu RSVP Meeting`);
    const more = menu.match(/<div class="mobile-menu-more">([\s\S]*?)<\/div>/);
    assert.ok(more, `${page}: the smaller links under the buttons`);
    assert.ok(menu.indexOf('class="mobile-menu-more"') > menu.indexOf('class="mobile-menu-actions"'), `${page}: the smaller links come after the buttons`);
    assert.deepEqual([...more[1].matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((x) => [x[2], x[1]]), [
      ['Visiting Brother? Add your info', to(page, 'directory.html#guest')],
      ['Content calendar', to(page, 'calendar.html#signin')]
    ], `${page}: the smaller links`);
  }
});

test('no menu link points at the page it is on with a "#..." on the end', () => {
  for (const page of pages) {
    const html = read(page);
    for (const [where, part] of [['bar', bar(html, page)], ['phone menu', phoneMenu(html, page)]]) {
      const own = [...part.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).filter((h) => h.startsWith(`${page}#`));
      assert.deepEqual(own, [], `${page}: ${where}: write these as the "#..." part alone, or the page fades out and stays blank`);
    }
  }
});

test('the logo and the Programs label are marked up so the bar can shorten them on smaller screens', () => {
  const css = readFileSync(join(root, 'style.css'), 'utf8');
  for (const page of pages) {
    const nav = bar(read(page), page);
    assert.match(nav, /<div class="nav-logo-text">\s*<span>Gamma Iota Lambda<\/span>\s*<span>The Brooklyn Alphas<span class="nav-logo-est"> · Chartered 1945<\/span><\/span>\s*<\/div>/, `${page}: the logo's two lines`);
    assert.match(nav, new RegExp(`<a href="[^"]*#programs">Programs<span class="nav-wide"> &amp; Initiatives<\\/span> ${TRI}<\\/a>`), `${page}: the Programs label`);
  }
  // The second line holds a span of its own, so the two lines are picked out as children only.
  assert.match(css, /\.nav-logo-text > span:first-child \{/, 'style.css: the first line is styled as a child');
  assert.match(css, /\.nav-logo-text > span:last-child \{/, 'style.css: the second line is styled as a child');
  assert.doesNotMatch(css, /\.nav-logo-text span:(first|last)-child/, 'style.css: no rule that would also catch the span inside the second line');
  assert.match(css, /\.nav-wide \{ display: none; \}/, 'style.css: the long Programs label can be hidden');
  assert.match(css, /\.nav-logo-est \{ display: none; \}/, 'style.css: the end of the second line can be hidden');
});

// The five marks, from Simple Icons 16.40.0 (CC0), drawn in a 24 by 24 box.
const ICONS = [
  ['Instagram', 'https://www.instagram.com/gil1906/', 'M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077'],
  ['Threads', 'https://www.threads.com/gil1906', 'M18.263 11.097c-.03-3.486-1.92-5.586-5.111-5.586-2.13 0-3.922.963-4.863 2.499l2.062 1.438c.535-.843 1.272-1.543 2.628-1.543 1.528 0 2.318.85 2.544 2.431a15 15 0 0 0-2.236-.173c-4.125 0-6.068 1.867-6.068 4.336s1.943 3.99 4.804 3.99c3.139 0 5.013-2.115 5.781-4.735.798.361 1.348 1.204 1.348 2.47 0 3.387-3.907 5.232-7.22 5.232-4.885 0-8.077-3.207-8.077-8.424 0-6.392 4.223-10.487 9.9-10.487 3.808 0 5.69 1.671 6.97 3.914l2.108-1.475C21.44 2.078 18.331 0 13.663 0 6.227 0 1.168 5.277 1.168 12.934c0 7 4.953 11.066 10.856 11.066 4.878 0 9.809-2.846 9.809-7.716 0-2.545-1.46-4.231-3.569-5.187m-6.33 4.855c-1.077 0-2.026-.512-2.026-1.453 0-1.483 1.822-1.934 3.606-1.934.678 0 1.34.045 1.927.173-.422 1.927-1.671 3.215-3.508 3.214Z'],
  ['Facebook', 'https://www.facebook.com/blkAlphas', 'M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z'],
  ['X', 'https://x.com/gil1906', 'M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z'],
  ['Substack', 'https://substack.com/gil1906', 'M22.539 8.242H1.46V5.406h21.08v2.836zM1.46 10.812V24L12 18.11 22.54 24V10.812H1.46zM22.54 0H1.46v2.836h21.08V0z']
];
const ICON_LINK = /<a href="([^"]+)" target="_blank" rel="noopener noreferrer" aria-label="([^"]+)"><svg viewBox="0 0 24 24" xmlns="http:\/\/www\.w3\.org\/2000\/svg"><path d="([^"]+)"\/><\/svg><\/a>/g;

test('the five social icons are the current marks, in the bar and the phone menu of every page', () => {
  for (const page of pages) {
    const html = read(page);
    const inBar = bar(html, page).match(/<div class="nav-social"[^>]*>([\s\S]*?)<\/div>/);
    const inPhone = phoneMenu(html, page).match(/<div class="mobile-social-row">([\s\S]*?)<\/div>/);
    assert.ok(inBar, `${page}: the icons in the bar`);
    assert.ok(inPhone, `${page}: the icons in the phone menu`);
    for (const [where, part] of [['bar', inBar[1]], ['phone menu', inPhone[1]]]) {
      const found = [...part.matchAll(ICON_LINK)].map((m) => [m[2], m[1], m[3]]);
      assert.equal(found.length, 5, `${page}: five icons in the ${where}`);
      ICONS.forEach((icon, i) => assert.deepEqual(found[i], icon, `${page}: ${icon[0]} in the ${where}`));
    }
  }
});

test('the broken Threads mark, and the other marks it came with, are in no page', () => {
  // Pieces of the old drawings. The first two are the Threads one that drew a blob.
  const old = ['M12.186 24h-.007c-3.581', '2.581.188v-.592', 'M12 2.163c3.204', 'M24 12.073c0-6.627', 'M18.244 2.25h3.308', 'L12 17.764 22.54 24'];
  for (const page of pages) {
    const html = read(page);
    for (const piece of old) assert.ok(!html.includes(piece), `${page}: still has an old icon ("${piece}")`);
    assert.doesNotMatch(html, /aria-label="X \(Twitter\)"/, `${page}: the X icon is labelled "X" in both menus`);
  }
});

test('the triangle on each of the five menu labels is hidden from screen readers', () => {
  for (const page of pages) {
    const html = read(page);
    const nav = bar(html, page);
    const labels = [...nav.matchAll(/<a href="[^"]+"(?: class="nav-signin")?>([^\n]*?) <span aria-hidden="true">&#9662;<\/span><\/a>\s*<ul class="nav-dropdown-menu/g)].map((m) => m[1].replace(/<[^>]+>/g, '').replace('&amp;', '&'));
    assert.deepEqual(labels, ['History', 'Chapter', 'Programs & Initiatives', 'Scholarship', 'Sign in'], `${page}: the five labels, each read without its triangle`);
    assert.equal(html.split('&#9662;').length - 1, 5, `${page}: five triangles`);
    assert.equal(html.split(TRIANGLE).length - 1, 5, `${page}: each one inside a span a screen reader skips`);
  }
});

// The lines every page's own script carries for the menus, cut out whole.
const menuLines = (html) => {
  const last = "      label.parentElement.classList.add('open');\n    }, true);\n";
  const at = html.indexOf('    // Escape closes the phone menu');
  const end = html.indexOf(last, at);
  return at > 0 && end > at ? html.slice(at, end + last.length) : '';
};

test('every page carries the same lines for Escape, Tab in the phone menu, and taps on a touch screen', () => {
  const first = menuLines(read(pages[0]));
  assert.ok(first.length > 1500, `${pages[0]}: the lines`);
  // Escape closes the phone menu the way its button does, and focus goes back to that button.
  assert.match(first, /if \(e\.key === 'Escape' && menuOpen\) \{ hamburger\.click\(\); hamburger\.focus\(\); return; \}/);
  // Escape closes a dropdown in the bar whatever holds it open. A tap: "open" comes off. The
  // keyboard: focus goes to the dropdown's own label, never to the page body, and "shut" keeps
  // the menu closed until focus leaves the dropdown. The pointer: "shut-hover" keeps it closed
  // until the pointer leaves. Focus moves before the menu is hidden.
  assert.match(first, /if \(e\.key === 'Escape'\) \{\s*const at = e\.target\.closest && e\.target\.closest\('#main-nav \.nav-dropdown'\);\s*\/\/[^\n]*\n\s*if \(at\) at\.querySelector\(':scope > a'\)\.focus\(\);\s*dropdowns\.forEach\(d => \{\s*d\.classList\.remove\('open'\);\s*if \(d === at\) d\.classList\.add\('shut'\);\s*if \(d\.matches\(':hover'\)\) d\.classList\.add\('shut-hover'\);\s*\}\);\s*return;/);
  assert.doesNotMatch(first, /\.blur\(\)/, 'Escape leaves focus on something');
  assert.match(first, /const dropdowns = document\.querySelectorAll\('#main-nav \.nav-dropdown'\);/);
  assert.match(first, /d\.addEventListener\('focusout', e => \{ if \(!d\.contains\(e\.relatedTarget\)\) d\.classList\.remove\('shut'\); \}\);/, '"shut" comes off when focus leaves the dropdown, not when it moves inside it');
  assert.match(first, /d\.addEventListener\('mouseleave', \(\) => d\.classList\.remove\('shut-hover'\)\);/, '"shut-hover" comes off when the pointer leaves');
  // Tab goes round inside the open phone menu.
  assert.match(first, /const stops = \[\.\.\.mobileMenu\.querySelectorAll\('a\[href\], button'\)\];/);
  assert.match(first, /if \(next >= 0\) \{ e\.preventDefault\(\); stops\[next\]\.focus\(\); \}/);
  // Whether a tap is a first tap is read from what holds the menu open as the finger comes down:
  // "open", the pointer, or focus inside that came from the keyboard. Whether the menu can be
  // seen does not say, because a menu fades for a quarter of a second after it has closed. Focus
  // a tap left on the label does not count: a swipe closes the menu and leaves that focus there.
  assert.match(first, /try \{ byFocus = inside\.matches\(':focus-within:not\(\.shut\):has\(:focus-visible\)'\); \}\s*catch \{ byFocus = inside\.matches\(':focus-within:not\(\.shut\)'\); \}/, 'focus holds a menu open only when it came from the keyboard, as in style.css');
  assert.match(first, /firstTap = label && !\(inside\.matches\('\.open, :hover:not\(\.shut-hover\)'\) \|\| byFocus\) \? label : null;/);
  assert.doesNotMatch(first, /getComputedStyle|visibility/, 'the fading menu is not asked');
  assert.match(first, /dropdowns\.forEach\(d => d\.classList\.remove\('shut-hover'\)\);\s*\}, true\);/, 'a tap or a click starts afresh after Escape');
  // The first tap opens a menu only where there is no hover, and never for the keyboard (detail 0).
  assert.match(first, /const opens = label && label === firstTap && e\.detail !== 0 && window\.matchMedia\('\(hover: none\)'\)\.matches;/);
  assert.match(first, /if \(!opens\) return;\s*e\.preventDefault\(\);\s*e\.stopImmediatePropagation\(\);\s*label\.parentElement\.classList\.add\('open'\);\s*\}, true\);/, 'the first tap is kept from the link, and from every later listener');
  for (const page of pages) {
    const html = read(page);
    assert.equal(menuLines(html), first, `${page}: the same lines as ${pages[0]}`);
    // They have to be in place before the listener that fades the page out and follows the link.
    const fade = html.indexOf("document.body.classList.add('page-out')");
    if (fade > 0) assert.ok(html.indexOf(first) < fade, `${page}: before the fade`);
  }
  const css = readFileSync(join(root, 'style.css'), 'utf8');
  assert.match(css, /\.nav-dropdown:hover:not\(\.shut-hover\) \.nav-dropdown-menu,\s*\.nav-dropdown:focus-within:not\(\.shut\) \.nav-dropdown-menu,\s*\.nav-dropdown\.open \.nav-dropdown-menu \{\s*visibility: visible;/, 'style.css: "open" shows a menu, as hover and focus do, and Escape\'s two marks switch those two off');
  assert.match(css, /\.nav-dropdown:focus-within:not\(:hover\):not\(\.open\):not\(:has\(:focus-visible\)\) \.nav-dropdown-menu \{/, 'style.css: a menu a tap opened is not hidden again');
  assert.match(css, /\.nav-dropdown\.shut:not\(\.open\) \.nav-dropdown-menu,\s*\.nav-dropdown\.shut-hover:not\(\.open\) \.nav-dropdown-menu \{\s*transition-duration: 0s;/, 'style.css: a menu Escape shut does not fade, so its rows cannot take focus on the way out');
});

test('every page that fades out before following a link shows itself again when Back returns to it', () => {
  // Browsers keep a page in memory as it was left, faded out and dead to clicks, and bring it back
  // that way on Back. "pageshow" fires then, and on every ordinary load.
  const fading = pages.filter((page) => read(page).includes("document.body.classList.add('page-out')"));
  assert.ok(fading.length >= 12, `found ${fading.length} pages that fade out`);
  for (const page of fading) {
    assert.match(read(page), /window\.addEventListener\('pageshow', \(\) => \{ document\.body\.classList\.remove\('page-out'\); \}\);/, `${page}: takes "page-out" off again on pageshow`);
  }
  for (const page of pages.filter((p) => !fading.includes(p))) assert.doesNotMatch(read(page), /page-out/, `${page}: does not fade, so has nothing to undo`);
});

test('with scripts off, a page that reveals its blocks on scroll shows them all', () => {
  // .reveal starts invisible and a script makes each block visible as it comes on screen.
  const css = readFileSync(join(root, 'style.css'), 'utf8');
  assert.match(css, /\.reveal \{[^}]*opacity: 0;/, 'style.css: .reveal starts invisible');
  const revealing = pages.filter((page) => /class="[^"]*\breveal\b/.test(read(page)));
  assert.ok(revealing.includes('index.html') && revealing.length >= 10, `found ${revealing.length} pages with .reveal blocks`);
  for (const page of revealing) {
    const head = read(page).split('</head>')[0];
    assert.match(head, /<noscript><style>\.reveal \{ opacity:1; transform:none; \}<\/style><\/noscript>/, `${page}: the rule for readers with scripts off`);
    assert.ok(head.indexOf('<noscript><style>.reveal') > head.indexOf('href="style.css"'), `${page}: after style.css, so it wins`);
  }
});

test('the bar shows the social icons from 1280px up, and its steps are written in em', () => {
  const css = readFileSync(join(root, 'style.css'), 'utf8');
  const part = css.slice(css.indexOf('/* ─── RESPONSIVE ─── */'), css.indexOf('@media (max-width: 900px) {', css.indexOf('/* ─── RESPONSIVE ─── */')));
  const steps = [...part.matchAll(/@media \(max-width: ([\d.]+)(em|px)\) \{([\s\S]*?)\n\}/g)].map((m) => ({ px: m[2] === 'em' ? Number(m[1]) * 16 : Number(m[1]), unit: m[2], rules: m[3] }));
  // In em a step comes sooner for a reader whose browser text is set larger, and at the usual
  // 16px it is the same width as before.
  assert.deepEqual(steps.map((s) => s.px), [1559, 1439, 1339, 1279, 1199, 1100], 'the six steps, widest first');
  assert.ok(steps.every((s) => s.unit === 'em'), 'each one in em');
  const hides = steps.filter((s) => /\.nav-social \{ display: none; \}/.test(s.rules));
  assert.deepEqual(hides.map((s) => s.px), [1279], 'the icons leave the bar under 1280px, and at no other step');
  // From 1280 to 1339 the icons fit because the bar is already at its tighter spacing there.
  const tight = steps.find((s) => s.px === 1339).rules;
  assert.match(tight, /#main-nav \{ padding: 0\.5rem 1\.25rem; \}/);
  assert.match(tight, /\.nav-signin \{ padding: calc\(0\.6rem - 1px\) 0\.8rem; \}/);
  assert.match(tight, /\.nav-cta \{ padding: 0\.6rem 1rem; \}/);
  assert.doesNotMatch(css, /\.nav-social \{ display: none; \}[\s\S]*\.nav-social \{ display: none; \}/, 'style.css: hidden in one place only');
});

test('no invisible strip lies over a menu label', () => {
  // The strip that carries the pointer from a label to its menu belongs only to the Sign in
  // menu, which hangs 6px under its button, and it fills that gap and no more.
  const css = readFileSync(join(root, 'style.css'), 'utf8');
  assert.doesNotMatch(css, /\.nav-dropdown-menu::before/, 'the four link menus touch their labels and have no strip');
  assert.match(css, /\.nav-account-menu \{\s*top: calc\(100% \+ 6px\);/, 'the Sign in menu hangs 6px under its button');
  assert.match(css, /\.nav-account-menu::before \{\s*content: '';\s*position: absolute;\s*top: -6px;\s*left: 0;\s*right: 0;\s*height: 6px;\s*\}/, 'its strip is 6px tall');
  // A second strip helps the pointer reach the start of a menu row. It lies beside the button
  // (right: 100% starts it at the button's left edge), never over it. It is there under the
  // pointer only, not for a menu that a tap opened. Where the social icons show it is as wide as
  // the gap before them, which is the button's left margin, so it never lies over an icon.
  assert.match(css, /\.nav-account:hover::after \{[^}]*right: 100%;[^}]*width: 0\.75rem;[^}]*height: 6px;\s*\}/, 'the strip beside the Sign in button');
  assert.doesNotMatch(css, /\.nav-account\.open::after/, 'no strip for a menu that a tap opened');
  assert.match(css, /\.nav-account \{\s*flex: none;\s*margin-left: 0\.75rem;\s*\}/, 'the gap before the icons is as wide as the strip');
  const steps = css.slice(css.indexOf('/* ─── RESPONSIVE ─── */'));
  assert.match(steps, /@media \(max-width: 79\.9375em\) \{\s*\.nav-social \{ display: none; \}[^@]*\.nav-account:hover::after \{ width: 9rem; \}[^@]*\n\}/, 'longer only at the step where the icons leave the bar');
  assert.equal(css.split('width: 9rem;').length - 1, 1, 'and nowhere else');
  // Both strips are for a pointer that hovers. A touch screen gives a tap that lands close to a
  // strip to the strip, so with them there a tap low on a social icon would only close the menu.
  const hovering = css.slice(css.indexOf('@media (hover: hover) {', css.indexOf('.nav-account-menu {')));
  const block = hovering.slice(0, hovering.indexOf('\n}\n'));
  assert.match(block, /\.nav-account-menu::before \{/, 'the strip under the button, only where a pointer hovers');
  assert.match(block, /\.nav-account:hover::after \{/, 'the strip beside it, only where a pointer hovers');
  assert.equal(css.split('.nav-account-menu::before {').length - 1, 1, 'the strip under the button is written once');
});
