import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { openBrowser } from './browser.mjs';
import { loadPack, PackError } from './pack.mjs';
import { renderReport } from './report.mjs';
import { review } from './review.mjs';

const HELP = `design-review: review an interface against a design system pack

  design-review check <page> --pack <folder>   run the code checks on a URL or HTML file
  design-review guide --pack <folder>          print the pack as guidance for whoever is building

Options
  --theme <name>       use one of the pack's themes
  --json <file>        save the full result; use - to print it
  --screenshot <file>  save a picture of the page
  --report <file>      save a web page that shows the findings on the design
  --width, --height    size of the browser window (default 1200 x 800)

Exit code: 0 when nothing was found, 1 when there are findings, 2 when the review could not run.`;

export function formatReview(result) {
  const lines = [`${result.pack.name} ${result.pack.version} (${result.pack.theme})  ${result.page}`, ''];
  for (const finding of result.findings) {
    lines.push(
      `${finding.id}. [${finding.severity}] ${finding.message}`,
      `   ${finding.element}${finding.source ? `  ${finding.source}` : ''}`,
      `   Why: ${finding.why}`,
      `   Fix: ${finding.fix.text}`,
      '',
    );
  }
  lines.push(result.findings.length ? `${result.findings.length} to fix.` : 'The code checks found nothing to fix.');
  if (result.unsure.length) lines.push(`${result.unsure.length} could not be measured: ${result.unsure.map((item) => item.label).join(', ')}`);
  lines.push('', 'Not reviewed', ...result.coverage.notReviewed.map((item) => `- ${item}`));
  if (result.judge.length) lines.push('', 'Still needs judgment', ...result.judge.map((rule) => `- ${rule.statement} (${rule.id})`));
  return lines.join('\n');
}

export function formatGuide(pack) {
  const lines = [`# Building with ${pack.name} ${pack.version}`, ''];
  if (pack.framework) lines.push(`Write components for ${pack.framework}.`, '');
  lines.push(`Text contrast must be at least ${pack.contrast.text}:1, or ${pack.contrast.large}:1 for large text.`, '');
  if (pack.components.length) {
    lines.push('## Components', '');
    for (const item of pack.components) lines.push(`- **${item.name}** (\`${item.import}\`): ${item.use}${item.props ? ` Props: ${item.props}` : ''}`);
    lines.push('');
  }
  if (pack.rules.length) {
    lines.push('## Rules', '');
    for (const rule of pack.rules) {
      lines.push(`- **${rule.statement}** ${rule.reason}${rule.good ? ` Good: ${rule.good}.` : ''}${rule.bad ? ` Bad: ${rule.bad}.` : ''}`);
    }
    lines.push('');
  }
  lines.push(`## Tokens (${pack.theme})`, '');
  for (const token of pack.tokens) {
    const value = token.group === 'color' ? '' : ` ${token.value}px`;
    lines.push(`- \`${token.css}\`${value}${token.description ? `: ${token.description}` : ''}`);
  }
  return lines.join('\n');
}

export async function main(argv) {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        pack: { type: 'string' },
        theme: { type: 'string' },
        json: { type: 'string' },
        screenshot: { type: 'string' },
        report: { type: 'string' },
        width: { type: 'string', default: '1200' },
        height: { type: 'string', default: '800' },
        help: { type: 'boolean', short: 'h' },
      },
    });
    const [command, page] = positionals;
    if (values.help || !command) {
      console.log(HELP);
      return 0;
    }
    if (!values.pack) throw new Error('Choose a design system with --pack <folder>');
    const pack = await loadPack(values.pack, { theme: values.theme });
    if (command === 'guide') {
      console.log(formatGuide(pack));
      return 0;
    }
    if (command !== 'check' || !page) throw new Error(`Unknown command. Run design-review --help`);

    const [width, height] = [Number(values.width), Number(values.height)];
    if (!(width > 0 && height > 0)) throw new Error('--width and --height must be positive numbers');
    const browser = await openBrowser();
    const temporary = await mkdtemp(path.join(tmpdir(), 'design-review-'));
    try {
      const screenshot = values.screenshot ?? path.join(temporary, 'page.png');
      const result = await review(browser, page, pack, { width, height, screenshot });
      if (values.report) await writeFile(values.report, renderReport([{ title: page, result, image: await readFile(screenshot) }]));
      const json = `${JSON.stringify(result, null, 2)}\n`;
      if (values.json === '-') process.stdout.write(json);
      else {
        if (values.json) await writeFile(values.json, json);
        console.log(formatReview(result));
      }
      return result.findings.length ? 1 : 0;
    } finally {
      await browser.close();
      await rm(temporary, { recursive: true });
    }
  } catch (error) {
    console.error(error instanceof PackError ? `Invalid pack: ${error.message}` : error.message);
    return 2;
  }
}
