// The Seven Jewels banner on the fraternity history page: seven portraits in a row under the
// page's title, each with its name beneath, and one picture each in assets/jewels/.
// Run with the other tests: node --test "tests/calendar/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const html = readFileSync(join(root, 'fraternity-history.html'), 'utf8');
const section = html.match(/<section class="fh-jewels" aria-labelledby="fh-jewels-title">([\s\S]*?)<\/section>/);

// The seven founders, in the order the fraternity lists them (by surname).
const JEWELS = [
  ['Henry Arthur', 'Callis'],
  ['Charles Henry', 'Chapman'],
  ['Eugene Kinckle', 'Jones'],
  ['George Biddle', 'Kelley'],
  ['Nathaniel Allison', 'Murray'],
  ['Robert Harold', 'Ogle'],
  ['Vertner Woodson', 'Tandy']
];

const words = (markup) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// A JPEG says its own width and height in its first "start of frame" block.
function jpegSize(file) {
  const b = readFileSync(file);
  assert.equal(b.readUInt16BE(0), 0xffd8, `${file} is a JPEG`);
  let at = 2;
  while (at < b.length) {
    const marker = b.readUInt16BE(at);
    const length = b.readUInt16BE(at + 2);
    if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) {
      return { height: b.readUInt16BE(at + 5), width: b.readUInt16BE(at + 7) };
    }
    at += 2 + length;
  }
  throw new Error(`no size found in ${file}`);
}

test('the Seven Jewels banner sits between the title and the history', () => {
  assert.ok(section, 'the banner');
  assert.equal(html.match(/class="fh-jewels"/g).length, 1, 'only one of it');
  const at = html.indexOf('<section class="fh-jewels"');
  assert.ok(html.indexOf('class="fh-hero"') < at && at < html.indexOf('<div class="fh-content">'), 'after the title, before the history');
  assert.match(section[1], /<h2 class="fh-jewels-title" id="fh-jewels-title">The Seven Jewels<\/h2>/);
});

test('it shows the seven founders, each named under his own portrait', () => {
  const items = section[1].match(/<li class="fh-jewel">[\s\S]*?<\/li>/g);
  assert.equal(items.length, 7);
  items.forEach((item, i) => {
    const [given, family] = JEWELS[i];
    const name = `${given} ${family}`;
    // The name under the portrait is for the eye. A screen reader gets it once, from the picture.
    assert.equal(words(item.match(/<p class="fh-jewel-name" aria-hidden="true">([\s\S]*?)<\/p>/)[1]), name, 'the name under the portrait');
    assert.doesNotMatch(item, /<figure|<figcaption/, 'no second and third reading of the name');
    assert.equal(words(item.match(/<span class="fh-jewel-family">([\s\S]*?)<\/span>/)[1]), family);
    const img = item.match(/<img [^>]*>/)[0];
    assert.equal(img.match(/alt="([^"]*)"/)[1], `Painted portrait of ${name}`, 'the picture is described for people who cannot see it');
    assert.equal(img.match(/src="([^"]*)"/)[1], `assets/jewels/${family.toLowerCase()}.jpg`, 'the picture is filed under the surname');
  });
});

test("each portrait's file is there and is the size the page says", () => {
  const imgs = section[1].match(/<img [^>]*>/g);
  assert.equal(imgs.length, 7);
  assert.equal(new Set(imgs.map((img) => img.match(/src="([^"]*)"/)[1])).size, 7, 'seven different pictures');
  for (const img of imgs) {
    const size = jpegSize(join(root, img.match(/src="([^"]*)"/)[1]));
    assert.equal(Number(img.match(/width="(\d+)"/)[1]), size.width);
    assert.equal(Number(img.match(/height="(\d+)"/)[1]), size.height);
  }
});
