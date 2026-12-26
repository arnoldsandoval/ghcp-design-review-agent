import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { openBrowser, toUrl } from '../src/browser.mjs';
import { runAxe } from '../src/checks/accessibility.mjs';
import { contrastRatio, readContrast, requiredRatio } from '../src/checks/contrast.mjs';
import { formatGuide, main } from '../src/cli.mjs';
import { loadPack, PackError } from '../src/pack.mjs';
import { review } from '../src/review.mjs';

const PACK = 'test/fixtures/acorn-pack';
let browser;
let directory;
let pack;

before(async () => {
  browser = await openBrowser();
  directory = await mkdtemp(path.join(tmpdir(), 'design-review-'));
  pack = await loadPack(PACK);
});
after(async () => {
  await browser?.close();
  if (directory) await rm(directory, { recursive: true });
});

async function axeContrast(file) {
  const page = await browser.newPage();
  await page.goto(toUrl(file));
  const { failed, unsure } = await runAxe(page);
  await page.close();
  return [...failed, ...unsure].filter((item) => item.rule === 'color-contrast').length;
}

async function run(body, using = pack) {
  const file = path.join(directory, `${Math.random().toString(36).slice(2)}.html`);
  await writeFile(file, `<!doctype html><html lang="en"><title>Test</title><style>*{margin:0}body{font:16px sans-serif;color:#3b2a1a;background:#fffdf7}</style>${body}`);
  return review(browser, file, using);
}
const kinds = (result) => result.findings.map((finding) => `${finding.check}:${finding.property}`);

describe('contrast', () => {
  it('matches known ratios', () => {
    assert.equal(contrastRatio([0, 0, 0], [255, 255, 255]).toFixed(2), '21.00');
    assert.equal(contrastRatio([119, 119, 119], [255, 255, 255]).toFixed(2), '4.48');
  });
  it('asks less of large text only', () => {
    assert.equal(requiredRatio({ fontSize: 24, fontWeight: 400 }), 3);
    assert.equal(requiredRatio({ fontSize: 19, fontWeight: 700 }), 3);
    assert.equal(requiredRatio({ fontSize: 19, fontWeight: 600 }), 4.5);
  });
  it('flags faint text and suggests the quietest token that passes', async () => {
    const { findings } = await run('<p style="color:#bbb">Faint</p>');
    const finding = findings.find((item) => item.check === 'contrast');
    assert.match(finding.message, /needs at least 4\.5:1/);
    assert.equal(finding.fix.value, 'var(--acorn-color-moss)');
  });
  it('lets a pack ask for more', async () => {
    const page = '<p style="color:#6b5b4b">Fine for AA only</p>';
    const contrast = (result) => result.findings.filter((item) => item.check === 'contrast');
    assert.equal(contrast(await run(page)).length, 0);
    const [finding] = contrast(await run(page, { ...pack, contrast: readContrast('AAA') }));
    assert.match(finding.message, /needs at least 7:1/);
    assert.equal(finding.rule, 'WCAG 2.2 1.4.6');
    // Both text tokens are tried against the stricter ratio.
    assert.equal(finding.fix.value, 'var(--acorn-color-bark)');
  });
  it('fills in a partial setting, and never goes below AA', () => {
    assert.deepEqual(readContrast({ text: 5 }), { text: 5, large: 3, rule: 'Design system contrast' });
    assert.throws(() => readContrast({ text: 3 }), /below the WCAG AA minimum of 4\.5/);
    assert.throws(() => readContrast({ large: 2 }), /below the WCAG AA minimum of 3/);
    for (const setting of ['A', { body: 7 }, { text: '7' }, { text: 30 }]) assert.throws(() => readContrast(setting), /"contrast/);
  });
  it('blends see-through layers', async () => {
    const { findings } = await run('<div style="background:rgba(0,0,0,.6)"><p>Dark on dark</p></div>');
    assert.ok(findings.some((item) => item.check === 'contrast' && item.element.includes('Dark on dark')));
  });
  it('checks placeholders, and skips disabled controls', async () => {
    const result = await run('<style>::placeholder{color:#ccc}</style><input placeholder="Name"><input disabled placeholder="Off">');
    assert.equal(result.findings.filter((item) => item.check === 'contrast').length, 1);
  });
  it('says it is unsure over an image instead of guessing', async () => {
    const result = await run('<div style="background:linear-gradient(red,blue)"><p>Over a gradient</p></div>');
    assert.equal(result.unsure.length, 1);
  });
});

describe('accessibility', () => {
  const axe = (result) => result.findings.filter((item) => item.check === 'accessibility').map((item) => item.property);
  it('finds what axe finds, in plain language, with the source', async () => {
    const result = await run('<div data-source="App.jsx:9"><button><svg width="20" height="20"></svg></button></div><input><img src="data:," width="20" height="20">');
    assert.deepEqual(axe(result).sort(), ['button-name', 'image-alt', 'label']);
    const button = result.findings.find((item) => item.property === 'button-name');
    assert.equal(button.message, 'This button has no name.');
    assert.equal(button.severity, 'error');
    assert.equal(button.source, 'App.jsx:9');
  });
  it('checks target size', async () => {
    const small = '<button style="width:16px;height:16px;padding:0;border:0" aria-label="Go"></button>';
    assert.deepEqual(axe(await run(`<div>${small}${small}</div>`)), ['target-size', 'target-size']);
  });
  it("falls back to axe's own words for other rules", async () => {
    const result = await run('<p role="checkbox" tabindex="0">Tick</p>');
    const finding = result.findings.find((item) => item.check === 'accessibility');
    assert.match(finding.fix.text, /https:\/\/dequeuniversity\.com/);
    assert.doesNotMatch(finding.fix.text, /Fix (any|all)|undefined/);
  });
  it('reports faint text once on the page, and also inside shadow DOM', async () => {
    const result = await run(`<p style="color:#bbb">Page</p><oak-note></oak-note><script>
      customElements.define('oak-note', class extends HTMLElement {
        connectedCallback() { this.attachShadow({ mode: 'open' }).innerHTML = '<p style="color:#bbb">Shadow</p>'; }
      });</script>`);
    assert.deepEqual(axe(result), ['color-contrast']);
    assert.equal(result.findings.filter((item) => item.check === 'contrast').length, 1);
  });
  it('catches faint text in a dialog that locks scrolling, which axe skips', async () => {
    const result = await run('<style>body{overflow:hidden}</style><div><div style="position:fixed;inset:0"><div role="dialog" aria-label="Note" style="background:#fffdf7"><p style="color:#bbb">Faint</p></div></div></div>');
    assert.equal(result.findings.filter((item) => item.check === 'contrast').length, 1);
    // If this fails after an axe update, axe no longer skips the text and its contrast check may be enough.
    assert.equal(await axeContrast(result.page), 0);
  });
  it('works on a page that blocks added scripts', async () => {
    const result = await run('<meta http-equiv="Content-Security-Policy" content="script-src \'none\'"><input>');
    assert.deepEqual(axe(result), ['label']);
  });
});

describe('off-system values', () => {
  it('accepts tokens, auto margins and full rounding', async () => {
    const result = await run('<div style="width:200px;margin:0 auto;padding:15px;border-radius:9999px;background:#3b2a1a"></div>');
    assert.deepEqual(kinds(result), []);
  });
  it('flags each kind of stray value once per element', async () => {
    const result = await run('<div style="padding:18px;border-radius:4px;background:#eef;font-size:17px">Stray</div>');
    assert.deepEqual(kinds(result), ['off-system:fontSize', 'off-system:backgroundColor', 'off-system:borderRadius', 'off-system:padding']);
  });
  it('suggests a background from the tokens meant for backgrounds', async () => {
    const result = await run('<div style="height:20px;background:#40301f"></div>');
    assert.equal(result.findings[0].fix.value, 'var(--acorn-color-paper)');
  });
  it('trusts component internals when the app marks its source', async () => {
    const result = await run('<div data-source="App.jsx:3"><b style="padding:18px">Inside a component</b></div>');
    assert.deepEqual(kinds(result), []);
  });
  it('reports the marked source', async () => {
    const result = await run('<div data-source="App.jsx:3" style="padding:18px">Mine</div>');
    assert.equal(result.findings[0].source, 'App.jsx:3');
  });
  it("honours the pack's exceptions", async () => {
    assert.deepEqual(kinds(await run('<div class="leaf" style="padding:7px">Leaf</div>')), []);
  });
});

describe('structure', () => {
  const card = (parts) => `<article>${parts}</article>`;
  const picture = '<div data-picture style="height:30px;background:#3b2a1a"></div>';
  it('accepts the right order', async () => {
    assert.deepEqual(kinds(await run(card(`${picture}<h2 style="font-size:28px">Oak</h2>`))), []);
  });
  it('flags the wrong order as people see it, not as the code is written', async () => {
    const result = await run(`<style>article{display:flex;flex-direction:column-reverse}</style>${card(`${picture}<h2>Oak</h2>`)}`);
    assert.ok(result.findings.some((item) => item.rule === 'card-order'));
  });
});

describe('coverage', () => {
  it('leaves out hidden content and says so', async () => {
    const result = await run('<p>Shown</p><div aria-hidden="true"><p style="color:#eee">Behind</p></div>');
    assert.deepEqual(kinds(result), []);
    assert.match(result.coverage.notReviewed[0], /hidden/);
  });
  it('names web components and frames it could not see into', async () => {
    const result = await run(`<p>Hi</p><oak-open></oak-open><oak-closed></oak-closed><iframe srcdoc="<p>Framed</p>"></iframe>
      <script>
        for (const [name, mode] of [['oak-open', 'open'], ['oak-closed', 'closed']]) {
          customElements.define(name, class extends HTMLElement {
            connectedCallback() { this.attachShadow({ mode }).innerHTML = '<style>:host{display:block}</style><p style="color:#eee">Faint</p>'; }
          });
        }
      </script>`);
    const skipped = result.coverage.notReviewed.join('\n');
    assert.match(skipped, /shadow DOM: oak-open$/m);
    assert.match(skipped, /closed web components: oak-closed/);
    assert.match(skipped, /Inside 1 embedded frame/);
  });
  it('does not mention web components it can read', async () => {
    const result = await run('<oak-plain style="display:block"><p>Readable</p></oak-plain>');
    assert.doesNotMatch(result.coverage.notReviewed.join(), /shadow DOM/);
  });
  it('lists the rules it could not judge', async () => {
    assert.deepEqual((await run('<p>Hi</p>')).judge.map((rule) => rule.id), ['plain-words']);
  });
  it('refuses to review a broken or empty page', async () => {
    await assert.rejects(run('<p>Hi</p><script>throw new Error("boom")</script>'), /boom/);
    await assert.rejects(run(''), /Nothing is visible/);
  });
});

describe('packs and command line', () => {
  it('explains what is wrong with a pack', async () => {
    await assert.rejects(loadPack(directory), PackError);
    await assert.rejects(loadPack(PACK, { theme: 'night' }), /Unknown theme "night"; this pack has day/);
  });
  it('treats the framework as an optional hint', async () => {
    assert.equal(pack.framework, null);
    assert.doesNotMatch(formatGuide(pack), /Write components for/);
    assert.match(formatGuide({ ...pack, framework: 'Vue' }), /Write components for Vue\./);
  });
  it('exits with 2 when the review could not run', async (context) => {
    context.mock.method(console, 'error', () => {});
    assert.equal(await main(['check', 'missing.html', '--pack', PACK]), 2);
    assert.equal(await main(['check', 'missing.html']), 2);
  });
});
