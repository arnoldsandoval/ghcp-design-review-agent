import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { openBrowser } from '../src/browser.mjs';
import { loadPack, PackError } from '../src/pack.mjs';
import { review } from '../src/review.mjs';
import { describeGaps, readTokens } from '../src/tokens.mjs';

const values = (file, options) => Object.fromEntries(readTokens([file].flat(), options).tokens.map((token) => [`${token.group}:${token.path.join('.')}`, token.value]));
const size = (value) => ({ space: { $type: 'dimension', a: { $value: value } } });

describe('sizes', () => {
  it('reads pixels, rem, plain numbers and value objects', () => {
    for (const [value, pixels] of [['8px', 8], ['0.5rem', 8], [8, 8], ['8', 8], ['.5rem', 8], [{ value: 8, unit: 'px' }, 8], [0, 0]]) {
      assert.deepEqual(values(size(value)), { 'space:space.a': pixels });
    }
  });
  it('lists sizes it cannot compare instead of failing', () => {
    for (const value of ['1em', '50%', '{a} * 2', 'auto']) assert.deepEqual(readTokens([size(value)]).unreadable, ['space.a']);
  });
});

describe('colors', () => {
  const color = (value) => values({ color: { $type: 'color', a: { $value: value } } })['color:color.a'];
  it('writes each color space the way CSS expects', () => {
    assert.equal(color('#fff'), '#fff');
    assert.equal(color({ colorSpace: 'srgb', components: [1, 0, 0], alpha: 0.5 }), 'color(srgb 1 0 0 / 0.5)');
    assert.equal(color({ colorSpace: 'oklch', components: [0.7, 0.1, 200] }), 'oklch(0.7 0.1 200 / 1)');
    assert.equal(color({ colorSpace: 'hsl', components: ['none', 60, 50] }), 'hsl(none 60% 50% / 1)');
    assert.equal(color({ colorSpace: 'display-p3', components: [1, 0, 0] }), 'color(display-p3 1 0 0 / 1)');
  });
});

describe('aliases', () => {
  it('follows them, takes their type and lets a theme override the target', () => {
    const base = { color: { $type: 'color', ink: { $value: '#000' } }, text: { main: { $value: '{color.ink}' } } };
    assert.equal(values(base)['color:text.main'], '#000');
    assert.equal(values([base, { color: { ink: { $value: '#eee', $type: 'color' } } }])['color:text.main'], '#eee');
  });
  it('explains a missing or circular alias', () => {
    const pair = (a, b) => ({ color: { $type: 'color', a: { $value: a }, b: { $value: b } } });
    assert.throws(() => readTokens([pair('{color.c}', '#000')]), /color\.a points to "color\.c", which doesn't exist/);
    assert.throws(() => readTokens([pair('{color.b}', '{color.a}')]), /circle: color\.a > color\.b > color\.a/);
  });
});

describe('finding the right groups', () => {
  it('recognizes common names, at any depth', () => {
    const dimension = (value) => ({ $type: 'dimension', a: { $value: value } });
    assert.deepEqual(values({ theme: { spacing: dimension('8px') }, borderRadius: dimension('4px'), fontSizes: dimension('14px') }), {
      'space:theme.spacing.a': 8,
      'radius:borderRadius.a': 4,
      'font-size:fontSizes.a': 14,
    });
  });
  it('takes the size from a text style, and ignores tokens it does not check', () => {
    const file = {
      type: { $type: 'typography', body: { $value: { fontSize: '14px', lineHeight: 1.4 } } },
      motion: { $type: 'duration', fast: { $value: '100ms' } },
      control: { $type: 'dimension', height: { $value: '38px' } },
    };
    assert.deepEqual(values(file), { 'font-size:type.body': 14 });
  });
  it('uses the names given in the pack', () => {
    const file = { gutters: { $type: 'dimension', a: { $value: '8px' } }, spacing: { $type: 'dimension', b: { $value: '9px' } } };
    assert.deepEqual(values(file, { groups: { space: 'gutters' } }), { 'space:gutters.a': 8 });
    assert.throws(() => readTokens([file], { groups: { space: 'gaps' } }), /no tokens are there/);
    assert.throws(() => readTokens([file], { groups: { shadow: 'gutters' } }), /use color, font-size, radius, space/);
  });
  it('reads Tokens Studio files', () => {
    const file = {
      global: {
        ink: { value: '#111111', type: 'color' },
        text: { value: '{ink}', type: 'color', description: 'Body text' },
        md: { value: '16', type: 'spacing' },
        round: { value: '8px', type: 'borderRadius' },
        body: { value: { fontSize: '14', fontFamily: 'Inter' }, type: 'typography' },
      },
      $themes: [],
    };
    assert.deepEqual(values(file), { 'color:global.ink': '#111111', 'color:global.text': '#111111', 'space:global.md': 16, 'radius:global.round': 8, 'font-size:global.body': 14 });
  });
});

describe('gaps are never silent', () => {
  let browser;
  let directory;
  before(async () => {
    browser = await openBrowser();
    directory = await mkdtemp(path.join(tmpdir(), 'design-review-'));
    await writeFile(path.join(directory, 'pack.json'), JSON.stringify({ name: 'Gap', version: '1', themes: { a: ['tokens.json'] }, defaultTheme: 'a' }));
    await writeFile(path.join(directory, 'page.html'), '<!doctype html><html lang="en"><title>Test</title><style>*{margin:0}body{color:#36c;background:hsl(0 0% 100%)}</style><p>Hi</p>');
  });
  after(async () => {
    await browser?.close();
    if (directory) await rm(directory, { recursive: true });
  });
  const save = (tokens) => writeFile(path.join(directory, 'tokens.json'), JSON.stringify(tokens));

  it('names what has no tokens and what could not be read', () => {
    const [missing, unreadable] = describeGaps(readTokens([size('1em')]));
    assert.match(missing, /colors, text sizes, corner radii, spacing/);
    assert.match(unreadable, /1 token the agent couldn't read: space\.a/);
  });
  it('refuses a pack without any usable tokens', async () => {
    await save({ stuff: { a: { $value: '1', $type: 'number' } } });
    await assert.rejects(loadPack(directory), (error) => error instanceof PackError && /No tokens found.*"groups"/.test(error.message));
  });
  it('matches a color however it is written, and reports one Chrome cannot read', async () => {
    await save({ color: { $type: 'color', link: { $value: { colorSpace: 'hsl', components: [220, 60, 50] } }, paper: { $value: '#fff' }, fade: { $value: 'linear-gradient(red, blue)' } } });
    const result = await review(browser, path.join(directory, 'page.html'), await loadPack(directory));
    assert.deepEqual(result.findings, []);
    assert.match(result.coverage.notReviewed.join('\n'), /color\.fade/);
  });
});
