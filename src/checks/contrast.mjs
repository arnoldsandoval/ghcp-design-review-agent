// Text contrast. Every design system gets WCAG 2.2 level AA. A pack can ask for more, but not less.
export const LEVELS = {
  AA: { text: 4.5, large: 3, rule: 'WCAG 2.2 1.4.3' },
  AAA: { text: 7, large: 4.5, rule: 'WCAG 2.2 1.4.6' },
};

// Accepts "AA", "AAA" or { "text": 5, "large": 3.5 }. Throws an explanation when the setting makes no sense.
export function readContrast(setting = 'AA') {
  if (typeof setting === 'string') {
    if (!Object.hasOwn(LEVELS, setting)) throw new Error(`"contrast" is "${setting}"; use AA, AAA or { "text": 5, "large": 3.5 }`);
    return LEVELS[setting];
  }
  const { text = LEVELS.AA.text, large = LEVELS.AA.large, ...rest } = setting ?? {};
  const unknown = Object.keys(rest);
  if (unknown.length) throw new Error(`"contrast" has "${unknown[0]}"; use "text" and "large"`);
  for (const [name, value] of Object.entries({ text, large })) {
    if (typeof value !== 'number' || !(value <= 21)) throw new Error(`"contrast.${name}" must be a number up to 21`);
    if (value < LEVELS.AA[name]) throw new Error(`"contrast.${name}" is ${value}, below the WCAG AA minimum of ${LEVELS.AA[name]}`);
  }
  return { text, large, rule: 'Design system contrast' };
}

const over = (top, bottom) => {
  const alpha = top[3] + bottom[3] * (1 - top[3]);
  if (!alpha) return [0, 0, 0, 0];
  const mix = (index) => (top[index] * top[3] + bottom[index] * bottom[3] * (1 - top[3])) / alpha;
  return [mix(0), mix(1), mix(2), alpha];
};

const luminance = ([r, g, b]) => {
  const channel = (value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

export function contrastRatio(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

export function requiredRatio({ fontSize, fontWeight }, contrast = LEVELS.AA) {
  const large = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
  return large ? contrast.large : contrast.text;
}

const WHITE = [255, 255, 255, 1];

export function checkContrast(capture, pack, color) {
  const findings = [];
  const unsure = [];
  const candidates = pack.suggest.text
    .map((name) => pack.tokens.find((token) => token.group === 'color' && token.name === name))
    .filter(Boolean);

  for (const element of capture.elements) {
    if (!element.text || element.disabled) continue;
    if (element.uncertain) {
      unsure.push({ label: element.label, source: element.source, why: 'Its background uses an image, gradient or opacity' });
      continue;
    }
    const background = element.backgrounds.map(color).reduceRight((below, layer) => over(layer, below), WHITE);
    const ratio = contrastRatio(over(color(element.textColor), background), background);
    const required = requiredRatio(element.style, pack.contrast);
    if (ratio >= required) continue;
    // The quietest token that still passes changes the design least.
    const better = candidates
      .map((token) => ({ token, ratio: contrastRatio(over(color(token.value), background), background) }))
      .filter((option) => option.ratio >= required)
      .sort((x, y) => x.ratio - y.ratio)[0];
    findings.push({
      check: 'contrast',
      rule: ratio < requiredRatio(element.style) ? LEVELS.AA.rule : pack.contrast.rule,
      severity: 'error',
      element: element.label,
      source: element.source,
      box: element.box,
      property: 'color',
      // Rounded down, so 4.49 never reads as a pass.
      message: `Text contrast is ${(Math.floor(ratio * 100) / 100).toFixed(2)}:1. It needs at least ${required}:1.`,
      why: 'People with low vision, or anyone in bright light, may not be able to read it.',
      fix: better
        ? { text: `Use ${better.token.css} for the text (${(Math.floor(better.ratio * 100) / 100).toFixed(2)}:1).`, value: better.token.css }
        : { text: 'Darken the text or lighten the background until the ratio passes.' },
    });
  }
  return { findings, unsure };
}
