// A self-contained page that shows each finding on a picture of the design.
const escape = (text) => String(text).replace(/[&<>"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]);

function markers(result) {
  const [width, height] = result.coverage.viewport.split('x').map(Number);
  const placed = [];
  return result.findings
    .map(({ id, severity, box }) => {
      // Numbers sit to the left of the element, and step further left when they would cover each other.
      const taken = placed.filter((other) => Math.abs(other.x - box.x) < 45 && Math.abs(other.y - box.y) < 45).map((other) => other.step);
      let step = 0;
      while (taken.includes(step)) step += 1;
      placed.push({ x: box.x, y: box.y, step });
      const style = `left:${(box.x / width) * 100}%;top:${(box.y / height) * 100}%;width:${(box.width / width) * 100}%;height:${(box.height / height) * 100}%`;
      return `<a class="mark ${severity}" href="#finding-${id}" style="${style}" aria-label="Finding ${id}"><b style="left:${-36 - step * 26}px">${id}</b></a>`;
    })
    .join('');
}

function finding(item) {
  return `<li id="finding-${item.id}" class="${item.severity}">
  <b class="number">${item.id}</b>
  <div>
    <h3>${escape(item.message)}</h3>
    <p>${escape(item.why)}</p>
    <p><strong>Fix:</strong> ${escape(item.fix.text)}</p>
    <p class="where">${escape(item.source ?? item.element)}</p>
  </div>
</li>`;
}

function section({ title, note, result, image }) {
  const count = result.findings.length;
  return `<section>
  <header><h2>${escape(title)}</h2><p>${count ? `${count} to fix` : 'Nothing found by the code checks'}${note ? `. ${escape(note)}` : ''}</p></header>
  <div class="columns">
    <figure><img src="data:image/png;base64,${image.toString('base64')}" alt="${escape(title)}">${markers(result)}</figure>
    <div>
      ${count ? `<ol>${result.findings.map(finding).join('')}</ol>` : ''}
      ${result.unsure.length ? `<h3>Could not be measured</h3><ul>${result.unsure.map((item) => `<li>${escape(item.label)}: ${escape(item.why)}</li>`).join('')}</ul>` : ''}
      <details><summary>What this did not review</summary><ul>${result.coverage.notReviewed.map((item) => `<li>${escape(item)}</li>`).join('')}</ul>
      ${result.judge.length ? `<p>These rules need judgment:</p><ul>${result.judge.map((rule) => `<li>${escape(rule.statement)}</li>`).join('')}</ul>` : ''}</details>
    </div>
  </div>
</section>`;
}

export function renderReport(items, { heading = 'Design review', intro = '' } = {}) {
  const { pack } = items[0].result;
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${escape(heading)}</title>
<style>
:root { color-scheme: light dark; --page: light-dark(#fff, #161719); --text: light-dark(#1b1c1f, #eeeff1); --quiet: light-dark(#5c5f66, #a5a8af); --line: light-dark(#dcdde1, #34363b); --error: light-dark(#b3261e, #ff8f85); --warning: light-dark(#8a5300, #f0bd5a); }
* { box-sizing: border-box; }
body { margin: 0; padding: 40px clamp(16px, 4vw, 56px) 80px; background: var(--page); color: var(--text); font: 16px/1.5 system-ui, sans-serif; }
h1 { margin: 0; font-size: 28px; line-height: 1.2; } h2 { margin: 0; font-size: 20px; } h3 { margin: 0; font-size: 16px; line-height: 1.4; } p { margin: 4px 0 0; }
body > p, section > header p, .where, details { color: var(--quiet); }
section { margin-top: 48px; padding-top: 24px; border-top: 1px solid var(--line); }
.columns { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 32px; margin-top: 20px; align-items: start; }
figure { position: sticky; top: 24px; margin: 0; border: 1px solid var(--line); } img { display: block; width: 100%; }
.mark { position: absolute; outline: 2px solid #b3261e; outline-offset: 2px; } .mark.warning { outline-color: #8a5300; }
.mark b, .number { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; background: #b3261e; color: #fff; font-size: 13px; line-height: 1; }
.warning > b { background: #8a5300; } .mark b { position: absolute; top: -4px; }
ol { margin: 0 0 20px; padding: 0; list-style: none; } ol li { display: grid; grid-template-columns: 24px 1fr; gap: 12px; padding: 14px 0; border-bottom: 1px solid var(--line); scroll-margin: 20px; } ol li:first-child { padding-top: 0; } ol li:target h3 { text-decoration: underline; }
.where { font: 13px/1.5 ui-monospace, monospace; overflow-wrap: anywhere; } ul { padding-left: 20px; } a:focus-visible, summary:focus-visible { outline: 3px solid #2f6fed; }
@media (max-width: 860px) { .columns { grid-template-columns: 1fr; } figure { position: relative; top: 0; } .mark b { transform: scale(.7); transform-origin: right; } }
</style>
<h1>${escape(heading)}</h1>
<p>${intro ? `${escape(intro)} ` : ''}Checked against ${escape(pack.name)} ${escape(pack.version)}, ${escape(pack.theme)} theme.</p>
${items.map(section).join('\n')}
</html>
`;
}
