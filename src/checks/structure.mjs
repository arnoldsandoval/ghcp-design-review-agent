// Runs the pack's own structural rules. "order": each part must sit fully below the one before it.
const bottom = (part) => Math.max(...part.elements.map((element) => element.box.y + element.box.height));

export function checkStructure(capture, pack) {
  const findings = [];
  for (const { id, containers } of capture.structure) {
    const rule = pack.rules.find((item) => item.id === id);
    for (const container of containers) {
      const present = container.parts.filter((part) => part.elements.length);
      for (let index = 1; index < present.length; index += 1) {
        const [before, after] = [present[index - 1], present[index]];
        const misplaced = after.elements.find((element) => element.box.y < bottom(before) - 1);
        if (!misplaced) continue;
        findings.push({
          check: 'structure',
          rule: rule.id,
          severity: rule.severity,
          element: misplaced.label,
          source: misplaced.source,
          box: misplaced.box,
          property: 'order',
          message: `The ${after.name} should come below the ${before.name}.`,
          why: rule.reason,
          fix: { text: `Move the ${after.name} below the ${before.name}. The order is ${rule.check.sequence.map((part) => part.name).join(', ')}.` },
        });
      }
    }
  }
  return { findings, unsure: [] };
}
