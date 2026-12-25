// Loads and validates a design system pack. Nothing here may name a specific design system.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export class PackError extends Error {}

const LAYERS = ['component', 'check', 'review'];
const CHECK_TYPES = ['order'];

async function readJson(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    throw new PackError(`Missing file: ${file}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new PackError(`Invalid JSON in ${file}: ${error.message}`);
  }
}

function colorToCss(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value?.components)) {
    const alpha = value.alpha ?? 1;
    return `color(${value.colorSpace} ${value.components.join(' ')} / ${alpha})`;
  }
  return null;
}

function dimensionToPx(value) {
  const { value: number, unit } = typeof value === 'object' ? value : parseDimension(value);
  if (!Number.isFinite(number)) return null;
  if (unit === 'px') return number;
  return unit === 'rem' ? number * 16 : null;
}

function parseDimension(text) {
  const match = /^(-?[\d.]+)(px|rem)$/.exec(String(text));
  return match ? { value: Number(match[1]), unit: match[2] } : {};
}

// Design Tokens Community Group format: groups nest, tokens have $value, $type is inherited.
function flattenTokens(node, trail = [], type, out = []) {
  const inherited = node.$type ?? type;
  if ('$value' in node) {
    out.push({ path: trail, name: trail.at(-1), type: inherited, raw: node.$value, description: node.$description });
    return out;
  }
  for (const [key, child] of Object.entries(node)) {
    if (!key.startsWith('$') && child && typeof child === 'object') flattenTokens(child, [...trail, key], inherited, out);
  }
  return out;
}

// `reference` says how to write a token in code. It can differ by group, such as a type style that is a class.
function resolveTokens(list, reference) {
  return list.map((token) => {
    const value = token.type === 'color' ? colorToCss(token.raw) : dimensionToPx(token.raw);
    if (value === null) throw new PackError(`Token ${token.path.join('.')} has a value the agent can't read`);
    const template = reference[token.path[0]] ?? reference.default ?? 'var(--{path})';
    return { ...token, group: token.path[0], value, css: template.replace('{path}', token.path.join('-')).replace('{name}', token.name) };
  });
}

function validateRule(rule, index) {
  const label = rule.id ?? `#${index + 1}`;
  for (const field of ['id', 'statement', 'reason', 'severity', 'layer']) {
    if (!rule[field]) throw new PackError(`Rule ${label} is missing "${field}"`);
  }
  if (!LAYERS.includes(rule.layer)) throw new PackError(`Rule ${label} has layer "${rule.layer}"; use ${LAYERS.join(', ')}`);
  if (rule.layer !== 'check') return;
  if (!CHECK_TYPES.includes(rule.check?.type)) throw new PackError(`Rule ${label} needs a check of type ${CHECK_TYPES.join(', ')}`);
  if (!rule.check.within || !(rule.check.sequence?.length > 1)) throw new PackError(`Rule ${label} needs "within" and a "sequence" of two or more parts`);
}

export async function loadPack(directory, { theme } = {}) {
  const root = path.resolve(directory);
  const manifest = await readJson(path.join(root, 'pack.json'));
  for (const field of ['name', 'version', 'themes', 'defaultTheme']) {
    if (!manifest[field]) throw new PackError(`pack.json is missing "${field}"`);
  }
  const themeName = theme ?? manifest.defaultTheme;
  const files = manifest.themes[themeName];
  if (!files) throw new PackError(`Unknown theme "${themeName}"; this pack has ${Object.keys(manifest.themes).join(', ')}`);

  const tokens = [];
  for (const file of files) tokens.push(...flattenTokens(await readJson(path.join(root, file))));
  const components = manifest.components ? await readJson(path.join(root, manifest.components)) : [];
  const rules = manifest.rules ? await readJson(path.join(root, manifest.rules)) : [];
  rules.forEach(validateRule);

  return {
    root,
    name: manifest.name,
    version: manifest.version,
    // Only a hint for whoever writes the code. The checks read the rendered page, so they work with any web framework.
    framework: manifest.framework ?? null,
    theme: themeName,
    suggest: { text: [], background: [], ...manifest.suggest },
    exceptions: manifest.exceptions ?? [],
    tokens: resolveTokens(tokens, manifest.reference ?? {}),
    components,
    rules,
  };
}
