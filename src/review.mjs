import { capture, normalizeColors } from './browser.mjs';
import { checkContrast } from './checks/contrast.mjs';
import { checkStructure } from './checks/structure.mjs';
import { checkTokens } from './checks/tokens.mjs';

const CHECKS = [checkContrast, checkTokens, checkStructure];

export async function review(browser, target, pack, options = {}) {
  const page = await capture(browser, target, { pack, ...options });
  const used = page.elements.flatMap((element) => [element.textColor, element.style.backgroundColor, ...element.style.borders, ...element.backgrounds]);
  const list = [...new Set([...used, ...pack.tokens.filter((token) => token.type === 'color').map((token) => token.value)])];
  const parsed = await normalizeColors(browser, list);
  const colors = new Map(list.map((value, index) => [value, parsed[index]]));
  const color = (value) => {
    const rgba = colors.get(value);
    if (!rgba) throw new Error(`Can't read the color "${value}"`);
    return rgba;
  };

  const results = CHECKS.map((check) => check(page, pack, color));
  return {
    page: target,
    pack: { name: pack.name, version: pack.version, theme: pack.theme },
    findings: results.flatMap((result) => result.findings).map((finding, index) => ({ id: index + 1, ...finding })),
    unsure: results.flatMap((result) => result.unsure),
    coverage: {
      viewport: `${page.width}x${page.height}`,
      elements: page.elements.length,
      hiddenRegions: page.hidden,
      notReviewed: [
        ...(page.hidden ? ['Content hidden from assistive technology, such as the page behind an open dialog'] : []),
        ...(page.closedOff.shadow.length ? [`Inside web components that use shadow DOM: ${page.closedOff.shadow.join(', ')}`] : []),
        ...(page.closedOff.frames ? [`Inside ${page.closedOff.frames} embedded frame${page.closedOff.frames > 1 ? 's' : ''}`] : []),
        'Other screen sizes, themes and states',
        'Meaning, wording and whether the pattern suits the task',
      ],
    },
    // Rules a person or model has to judge. The checks above can't answer them.
    judge: pack.rules.filter((rule) => rule.layer === 'review').map(({ id, statement, reason, good, bad }) => ({ id, statement, reason, good, bad })),
  };
}
