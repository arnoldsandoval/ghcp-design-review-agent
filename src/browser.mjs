// Opens a page and records what a reviewer would see: visible elements, their styles and their source.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { runAxe } from './checks/accessibility.mjs';

export function toUrl(target) {
  if (/^(https?|file):/.test(target)) return target;
  const file = path.resolve(target);
  if (!existsSync(file)) throw new Error(`No such page: ${target}`);
  return pathToFileURL(file).href;
}

export async function openBrowser() {
  const executablePath = process.env.CHROME_PATH;
  try {
    return await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
  } catch (error) {
    throw new Error(`Could not start Chrome. Install Google Chrome or set CHROME_PATH.\n${error.message}`);
  }
}

export async function capture(browser, target, { pack, width = 1200, height = 800, screenshot }) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
  try {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(toUrl(target), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    if (errors.length) throw new Error(`The page has errors, so it was not reviewed:\n${errors.join('\n')}`);
    const elements = await page.evaluate(collect, pack.exceptions.map((exception) => exception.selector));
    if (!elements.length) throw new Error('Nothing is visible on the page, so it was not reviewed');
    if (screenshot) await page.screenshot({ path: screenshot });
    const structure = await page.evaluate(collectParts, pack.rules.filter((rule) => rule.layer === 'check'));
    return { target, width, height, elements, structure, hidden: await page.evaluate(countHidden), closedOff: await page.evaluate(findClosedOff), axe: await runAxe(page) };
  } finally {
    await page.close();
  }
}

// Turns any CSS color into [r, g, b, a] with the browser's own parser.
export async function normalizeColors(browser, colors) {
  const page = await browser.newPage();
  try {
    return await page.evaluate((list) => {
      const context = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
      return list.map((color) => {
        if (!CSS.supports('color', color)) return null;
        const probe = document.createElement('i');
        probe.style.color = color;
        document.body.append(probe);
        const computed = getComputedStyle(probe).color;
        probe.remove();
        const match = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(computed);
        if (match) return [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4] ?? 1)];
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
        return [r, g, b, a / 255];
      });
    }, colors);
  } finally {
    await page.close();
  }
}

function countHidden() {
  return [...document.querySelectorAll('[aria-hidden="true"], [inert]')].filter((element) => {
    const box = element.getBoundingClientRect();
    return element.tagName !== 'svg' && element.innerText?.trim() && box.width > 1 && box.height > 1;
  }).length;
}

// Finds visible parts of the page that `collect` can't see into, so they are never skipped silently.
function findClosedOff() {
  const names = { shadow: new Set(), closed: new Set(), frames: 0 };
  for (const element of document.body.querySelectorAll('*')) {
    const box = element.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1 || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (element.closest('[aria-hidden="true"], [inert]')) continue;
    if (element.localName === 'iframe') names.frames += 1;
    // A closed shadow root can't be detected, so a custom element that shows something but has no content counts too.
    if (element.shadowRoot) names.shadow.add(element.localName);
    else if (element.localName.includes('-') && !element.childNodes.length) names.closed.add(element.localName);
  }
  return { shadow: [...names.shadow], closed: [...names.closed], frames: names.frames };
}

function collect(exceptionSelectors) {
  const visible = (element) => {
    const box = element.getBoundingClientRect();
    return box.width > 1 && box.height > 1 && element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const unavailable = (element) => element.closest('[aria-hidden="true"], [inert]');
  const describe = (element) => {
    const name = element.getAttribute('aria-label') || element.innerText?.trim().replace(/\s+/g, ' ').slice(0, 60);
    const kind = element.getAttribute('role') || element.dataset.slot || element.tagName.toLowerCase();
    return name ? `${kind} "${name}"` : kind;
  };
  const elements = [...document.body.querySelectorAll('*')].filter(
    (element) => !(element instanceof SVGElement) && visible(element) && !unavailable(element),
  );

  // Background colors from the element up to the first opaque one. `uncertain` when an image or blend is involved.
  const backgrounds = (element) => {
    const layers = [];
    let uncertain = false;
    for (let node = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.backgroundImage !== 'none' || Number(style.opacity) < 1) uncertain = true;
      layers.push(style.backgroundColor);
      if (/^rgb\(/.test(style.backgroundColor)) break;
    }
    return { layers, uncertain };
  };

    // An auto margin computes to pixels nobody chose, so it is left out.
  const length = (element, style, property) => {
    const name = property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    return element.computedStyleMap().get(name)?.toString() === 'auto' ? 0 : Math.abs(parseFloat(style[property]) || 0);
  };

  return elements.map((element) => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const ownText = [...element.childNodes].filter((node) => node.nodeType === 3).map((node) => node.data).join(' ').trim();
    const placeholder = element.matches('input, textarea') && !element.value ? element.placeholder : '';
    const value = element.matches('input:not([type=checkbox], [type=radio], [type=hidden]), textarea') ? element.value : '';
    const text = ownText || value || placeholder;
    const { layers, uncertain } = backgrounds(element);
    return {
      label: describe(element),
      source: element.closest('[data-source]')?.dataset.source ?? null,
      authored: element.hasAttribute('data-source'),
      box: { x: box.x, y: box.y, width: box.width, height: box.height },
      disabled: Boolean(element.closest(':disabled, [aria-disabled="true"]')),
      text: text.replace(/\s+/g, ' ').slice(0, 80),
      textColor: placeholder && !ownText ? getComputedStyle(element, '::placeholder').color : style.color,
      backgrounds: layers,
      uncertain,
      style: {
        fontSize: parseFloat(style.fontSize),
        fontWeight: Number(style.fontWeight),
        backgroundColor: style.backgroundColor,
        borders: ['Top', 'Right', 'Bottom', 'Left']
          .filter((side) => parseFloat(style[`border${side}Width`]) > 0 && style[`border${side}Style`] !== 'none')
          .map((side) => style[`border${side}Color`]),
        radii: ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((corner) => style[`border${corner}Radius`]),
        spacing: Object.fromEntries(
          ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'rowGap', 'columnGap'].map(
            (property) => [property, length(element, style, property)],
          ),
        ),
      },
      exceptions: exceptionSelectors.flatMap((selector, index) => (element.matches(selector) ? [index] : [])),
    };
  });
}

// Finds the parts each structural rule talks about, with their position on screen.
function collectParts(rules) {
  const shown = (element) => {
    const box = element.getBoundingClientRect();
    return box.width > 1 && box.height > 1 && element.checkVisibility({ visibilityProperty: true }) && !element.closest('[aria-hidden="true"], [inert]');
  };
  const read = (element) => {
    const box = element.getBoundingClientRect();
    return {
      label: element.getAttribute('aria-label') || element.innerText?.trim().replace(/\s+/g, ' ').slice(0, 60) || element.tagName.toLowerCase(),
      source: element.closest('[data-source]')?.dataset.source ?? null,
      box: { x: box.x, y: box.y, width: box.width, height: box.height },
    };
  };
  return rules.map((rule) => ({
    id: rule.id,
    containers: [...document.querySelectorAll(rule.check.within)].filter(shown).map((container) => ({
      ...read(container),
      parts: rule.check.sequence.map((part) => ({
        name: part.name,
        elements: [...container.querySelectorAll(part.selector)].filter(shown).map(read),
      })),
    })),
  }));
}
