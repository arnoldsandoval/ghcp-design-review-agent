// Reads design tokens into the four things the checks compare: color, font-size, radius and space.
// Understands the Design Tokens Community Group format and older Tokens Studio files.
export class TokenError extends Error {}

export const JOBS = {
  color: { label: 'colors', type: 'color', names: ['color', 'colors', 'colour', 'colours', 'palette'] },
  'font-size': { label: 'text sizes', type: 'dimension', names: ['fontsize', 'fontsizes', 'textsize'] },
  radius: { label: 'corner radii', type: 'dimension', names: ['radius', 'radii', 'borderradius', 'cornerradius'] },
  space: { label: 'spacing', type: 'dimension', names: ['space', 'spaces', 'spacing'] },
};

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const plain = (name) => name.toLowerCase().replace(/[^a-z]/g, '');

function flatten(node, trail = [], inherited, out = new Map()) {
  const older = !('$value' in node) && 'value' in node && typeof node.type === 'string';
  const type = older ? node.type : (node.$type ?? inherited);
  if ('$value' in node || older) {
    const token = { path: trail, name: trail.at(-1), type, raw: older ? node.value : node.$value, description: node.$description ?? node.description };
    // A later file wins, so a theme can override the shared values.
    out.set(trail.join('.'), token);
    return out;
  }
  for (const [key, child] of Object.entries(node)) {
    if (!key.startsWith('$') && isObject(child)) flatten(child, [...trail, key], type, out);
  }
  return out;
}

// Follows aliases such as "{color.ink}", also inside a composite value.
function follow(token, all, seen = []) {
  const id = token.path.join('.');
  if (seen.includes(id)) throw new TokenError(`Tokens point to each other in a circle: ${[...seen, id].join(' > ')}`);
  const find = (name) =>
    // Tokens Studio leaves the name of the token set out of its aliases.
    all.get(name) ?? [...all.values()].find((other) => other.path.slice(1).join('.') === name);
  const read = (value) => {
    const alias = typeof value === 'string' && /^\{([^{}]+)\}$/.exec(value.trim());
    if (alias) {
      const target = find(alias[1]);
      if (!target) throw new TokenError(`Token ${id} points to "${alias[1]}", which doesn't exist`);
      const found = follow(target, all, [...seen, id]);
      return { value: found.raw, type: found.type };
    }
    if (isObject(value)) return { value: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, read(item).value])) };
    return { value };
  };
  const { value, type } = read(token.raw);
  return { ...token, raw: value, type: token.type ?? type };
}

const PERCENT = { hsl: [1, 2], hwb: [1, 2] };
const FUNCTIONS = ['hsl', 'hwb', 'lab', 'lch', 'oklab', 'oklch'];

function toColor(value) {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value?.components) || typeof value.colorSpace !== 'string') return null;
  const parts = value.components.map((part, index) => (PERCENT[value.colorSpace]?.includes(index) && part !== 'none' ? `${part}%` : part)).join(' ');
  const alpha = value.alpha ?? 1;
  return FUNCTIONS.includes(value.colorSpace) ? `${value.colorSpace}(${parts} / ${alpha})` : `color(${value.colorSpace} ${parts} / ${alpha})`;
}

// Plain numbers are pixels. Relative units such as em depend on where they are used, so they can't be compared.
function toPixels(value) {
  const { value: amount, unit = 'px' } = isObject(value) ? value : (/^(?<value>-?\d*\.?\d+)(?<unit>[a-z%]*)$/i.exec(String(value).trim())?.groups ?? {});
  const number = Number(amount);
  if (amount === undefined || !Number.isFinite(number)) return null;
  if (unit === 'px' || unit === '') return number;
  return unit === 'rem' ? number * 16 : null;
}

function inGroup(token, group) {
  const parts = group.split('.');
  return parts.every((part, index) => token.path[index] === part);
}

function findJob(token, groups) {
  for (const [job, wanted] of Object.entries(groups)) if (wanted.some((group) => inGroup(token, group))) return job;
  const guess = (job) => !groups[job];
  if (token.type === 'color') return guess('color') ? 'color' : null;
  const words = [token.type ?? '', ...token.path.slice(0, -1)].map(plain);
  return Object.keys(JOBS).find((job) => guess(job) && job !== 'color' && JOBS[job].names.some((name) => words.includes(name))) ?? null;
}

export function readTokens(files, { groups = {}, reference = {} } = {}) {
  const wanted = {};
  for (const [job, value] of Object.entries(groups)) {
    if (!JOBS[job]) throw new TokenError(`"groups" has "${job}"; use ${Object.keys(JOBS).join(', ')}`);
    wanted[job] = [value].flat();
  }
  const all = new Map();
  for (const file of files) flatten(file, [], undefined, all);
  for (const [job, list] of Object.entries(wanted)) {
    for (const group of list) if (![...all.values()].some((token) => inGroup(token, group))) throw new TokenError(`"groups" sends ${job} to "${group}", but no tokens are there`);
  }

  const tokens = [];
  const unreadable = [];
  const add = (token, group, value) => {
    if (value === null) {
      unreadable.push(token.path.join('.'));
      return;
    }
    const template = reference[group] ?? reference[token.path[0]] ?? reference.default ?? 'var(--{path})';
    tokens.push({ ...token, group, value, css: template.replace('{path}', token.path.join('-')).replace('{name}', token.name) });
  };
  for (const original of all.values()) {
    const token = follow(original, all);
    // A text style bundles several values. Its size is the part the checks compare.
    if (plain(token.type ?? '') === 'typography') {
      if (token.raw?.fontSize !== undefined) add(token, 'font-size', toPixels(token.raw.fontSize));
      continue;
    }
    const job = findJob(token, wanted);
    if (job) add(token, job, job === 'color' ? toColor(token.raw) : toPixels(token.raw));
  }
  return { tokens, unreadable };
}

// What the checks can't compare because the pack has nothing, or nothing readable, for it.
export function describeGaps({ tokens, unreadable }) {
  const missing = Object.entries(JOBS).filter(([job]) => !tokens.some((token) => token.group === job));
  const shown = unreadable.slice(0, 5).join(', ');
  return [
    ...(missing.length ? [`Off-system ${missing.map(([, { label }]) => label).join(', ')}, because the pack has no tokens for them`] : []),
    ...(unreadable.length ? [`${unreadable.length} token${unreadable.length > 1 ? 's' : ''} the agent couldn't read: ${shown}${unreadable.length > 5 ? ', and more' : ''}`] : []),
  ];
}
