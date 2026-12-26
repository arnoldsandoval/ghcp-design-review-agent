// Loads and validates a design system pack. Nothing here may name a specific design system.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readContrast } from './checks/contrast.mjs';
import { readTokens, TokenError } from './tokens.mjs';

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

async function loadTokens(root, files, { groups, reference }) {
  const contents = [];
  for (const file of files) contents.push(await readJson(path.join(root, file)));
  try {
    const result = readTokens(contents, { groups, reference });
    if (!result.tokens.length) throw new TokenError(`No tokens found in ${files.join(', ')}. If your groups have other names, list them under "groups" in pack.json`);
    return result;
  } catch (error) {
    if (error instanceof TokenError) throw new PackError(error.message);
    throw error;
  }
}

function loadContrast(setting) {
  try {
    return readContrast(setting);
  } catch (error) {
    throw new PackError(error.message);
  }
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

  const { tokens, unreadable } = await loadTokens(root, files, manifest);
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
    contrast: loadContrast(manifest.contrast),
    exceptions: manifest.exceptions ?? [],
    tokens,
    unreadable,
    components,
    rules,
  };
}
