// Finds colors, type sizes, radii and spacing that are not in the pack.
const CLOSE = 0.75;

const sameColor = (a, b) => [0, 1, 2].every((index) => Math.abs(a[index] - b[index]) <= 1) && Math.abs(a[3] - b[3]) <= 0.01;
const colorDistance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2], (a[3] - b[3]) * 255);
// Suggests from the tokens the pack recommends for a job, or from all of them if it names none.
const recommended = (tokens, names) => {
  const picks = tokens.filter((token) => names?.includes(token.name));
  return picks.length ? picks : tokens;
};
const nearest = (tokens, distance) => tokens.reduce((best, token) => (distance(token) < distance(best) ? token : best));

const WORDS = {
  color: 'text color',
  backgroundColor: 'background color',
  borderColor: 'border color',
  fontSize: 'text size',
  borderRadius: 'corner radius',
  padding: 'padding',
  margin: 'margin',
  gap: 'gap',
};

function spacingValues(spacing) {
  const groups = {};
  for (const [property, value] of Object.entries(spacing)) {
    const family = property.startsWith('padding') ? 'padding' : property.startsWith('margin') ? 'margin' : 'gap';
    (groups[family] ??= new Set()).add(value);
  }
  return groups;
}

export function checkTokens(capture, pack, color) {
  const group = (name) => pack.tokens.filter((token) => token.group === name);
  const colors = group('color');
  // When the app marks its source, only what the builder wrote is judged. Component internals belong to the system.
  const marked = capture.elements.some((element) => element.authored);
  const findings = [];

  for (const element of capture.elements) {
    if (marked && !element.authored) continue;
    const allowed = (property, value) =>
      element.exceptions.some((index) => {
        const exception = pack.exceptions[index];
        return exception.property === property && exception.values.some((item) => Math.abs(item - value) <= CLOSE);
      });
    const report = (property, current, token) =>
      findings.push({
        check: 'off-system',
        rule: 'Design system tokens',
        severity: 'warning',
        element: element.label,
        source: element.source,
        box: element.box,
        property,
        message: `The ${WORDS[property]} ${current} is not in ${pack.name}.`,
        why: 'A one-off value will not follow theme or system changes, and it makes screens drift apart.',
        fix: { text: `The closest token is ${token.css}. Check that its meaning fits.`, value: token.css },
      });

    const testColor = (property, value, names) => {
      const rgba = color(value);
      if (!colors.length || rgba[3] === 0 || colors.some((token) => sameColor(color(token.value), rgba))) return;
      report(property, value, nearest(recommended(colors, names), (token) => colorDistance(color(token.value), rgba)));
    };
    const testNumber = (property, value, tokens) => {
      if (!tokens.length || value === 0 || allowed(property, value)) return;
      if (tokens.some((token) => Math.abs(token.value - value) < 0.05)) return;
      report(property, `${value}px`, nearest(tokens, (token) => Math.abs(token.value - value)));
    };

    if (element.text) {
      testColor('color', element.textColor, pack.suggest.text);
      testNumber('fontSize', element.style.fontSize, group('font-size'));
    }
    testColor('backgroundColor', element.style.backgroundColor, pack.suggest.background);
    new Set(element.style.borders).forEach((value) => testColor('borderColor', value));

    const radii = group('radius');
    const full = Math.max(...radii.map((token) => token.value));
    for (const radius of new Set(element.style.radii)) {
      const value = parseFloat(radius);
      if (!radius.includes('%') && value < full) testNumber('borderRadius', value, radii);
    }
    for (const [property, values] of Object.entries(spacingValues(element.style.spacing))) {
      values.forEach((value) => testNumber(property, value, group('space')));
    }
  }
  return { findings, unsure: [] };
}
