// Accessibility checks from axe-core, limited to WCAG 2.2 level A and AA.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// Plain-language versions of the findings people meet most. Everything else uses axe's own words.
const PLAIN = {
  'button-name': ['This button has no name.', 'Screen readers only say "button", so people can\'t tell what it does.', 'Add visible text, or an aria-label if it only shows an icon.'],
  'link-name': ['This link has no name.', 'Screen readers only say "link", so people can\'t tell where it goes.', 'Add text that says where the link goes.'],
  label: ['This field has no label.', 'Screen reader and voice control users can\'t tell what to enter.', 'Connect a visible label to the field.'],
  'image-alt': ['This image has no text alternative.', 'People who can\'t see it get nothing, or hear the file name.', 'Add alt text, or alt="" if it is only decoration.'],
  'target-size': ['This control is too small, or too close to another one.', 'It is hard to hit by touch, or with limited hand control.', 'Make it at least 24 by 24 pixels, or add space around it.'],
  'document-title': ['This page has no title.', 'People can\'t tell it apart from other tabs, and screen readers have nothing to announce.', 'Add a title that says what the page is.'],
  'html-has-lang': ['This page does not say what language it is in.', 'Screen readers may read it with the wrong pronunciation.', 'Add a lang attribute to the html element, such as lang="en".'],
  'aria-dialog-name': ['This dialog has no name.', 'Screen reader users don\'t hear what just opened.', 'Give the dialog a title, or an aria-label.'],
};

export async function runAxe(page) {
  // Evaluated instead of added as a script tag, so a page's content security policy can't block it.
  await page.evaluate(await readFile(AXE, 'utf8'));
  return page.evaluate(async (tags) => {
    const { violations, incomplete } = await window.axe.run(document, {
      runOnly: tags,
      resultTypes: ['violations', 'incomplete'],
      elementRef: true,
      iframes: false,
    });
    const upward = (element, selector) => {
      for (let node = element; node; node = node.getRootNode().host) {
        const match = node.closest(selector);
        if (match) return match;
      }
      return null;
    };
    const read = (rule, node) => {
      const { element } = node;
      const box = element.getBoundingClientRect();
      const kind = element.getAttribute('role') || element.dataset?.slot || element.localName;
      const whole = ['html', 'body'].includes(element.localName);
      const name = whole ? '' : element.getAttribute('aria-label') || element.innerText?.trim().replace(/\s+/g, ' ').slice(0, 60);
      return {
        rule: rule.id,
        impact: node.impact ?? rule.impact,
        help: rule.help,
        description: rule.description,
        url: rule.helpUrl,
        details: node.failureSummary ?? '',
        label: name ? `${kind} "${name}"` : kind,
        source: upward(element, '[data-source]')?.dataset.source ?? null,
        box: { x: box.x, y: box.y, width: box.width, height: box.height },
        inShadow: element.getRootNode() instanceof ShadowRoot,
        hidden: Boolean(upward(element, '[aria-hidden="true"], [inert]')),
      };
    };
    const list = (rules) => rules.flatMap((rule) => rule.nodes.map((node) => read(rule, node)));
    return { failed: list(violations), unsure: list(incomplete) };
  }, TAGS);
}

// Our own contrast check covers the page, because axe silently skips text
// in a fixed dialog when the page behind it is locked with overflow: hidden, as most dialog libraries do.
// It can't see into shadow DOM, so axe's contrast results are kept there.
const wanted = (item) => item.rule !== 'color-contrast' || item.inShadow;

function readDetails(details) {
  const lines = details.split('\n').map((line) => line.trim()).filter((line) => line && !/^Fix (any|all) of the following/.test(line));
  return lines[0] ?? '';
}

export function checkAccessibility(capture) {
  const findings = capture.axe.failed.filter(wanted).map((item) => {
    const [message, why, fix] = PLAIN[item.rule] ?? [`${item.help}.`, `${item.description}.`, `${readDetails(item.details)}. More: ${item.url}`];
    return {
      check: 'accessibility',
      rule: `axe ${item.rule}`,
      severity: ['critical', 'serious'].includes(item.impact) ? 'error' : 'warning',
      element: item.label,
      source: item.source,
      box: item.box,
      property: item.rule,
      message,
      why,
      fix: { text: fix },
    };
  });
  // Hidden content is already listed as not reviewed. Dialog libraries put focus guards there on purpose.
  const unsure = capture.axe.unsure
    .filter((item) => wanted(item) && !item.hidden)
    .map((item) => ({ label: item.label, source: item.source, why: `${item.help}: axe could not tell` }));
  return { findings, unsure };
}
