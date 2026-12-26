# Design review agent

Reviews an interface against a design system, explains what is off and suggests fixes. Any design system for the web can plug in as a **pack**, whatever framework it uses. The agent itself has no rules that belong to one system, apart from accessibility checks that run for all of them.

It works in two layers:

1. **Code checks** give the same answer every time: accessibility, text contrast, off-system values, and structural rules from the pack.
2. **AI review** judges what code can't, such as whether a button's label says what will happen. It runs in GitHub Copilot through the skills in `.github/skills/`.

## Try it

You need Node 22 or later and Google Chrome. If Chrome is somewhere unusual, set `CHROME_PATH`.

```sh
npm install
npm test
npm run example      # reviews a small page with issues planted in it
```

`npm run example` exits with 1 because it finds those issues.

To review your own page:

```sh
node bin/design-review.mjs check http://localhost:3000 --pack packs/<name> --report review.html
```

In Copilot, open this folder and ask: "Review `examples/oak-card.html` with the pack in `test/fixtures/acorn-pack`." The `design-review` skill does the rest. `design-with-system` guides Copilot while it builds.

## What's in a pack

| File | What it holds |
| --- | --- |
| `pack.json` | Name, version, themes, an optional framework hint, how tokens are written in code, and known exceptions with reasons |
| `tokens/` | Colors, text sizes, spacing and corner radii. See [token formats](#token-formats) |
| `components.json` | Components and when to use them |
| `rules.json` | Rules, each with a reason, a severity and the layer that enforces it |

`test/fixtures/acorn-pack` is a tiny made-up system. The tests and the example use it. Put your own pack in `packs/`.

If the app adds `data-source="file:line"` to its elements, findings point to the code, and values inside the system's own components are left alone. `examples/source-runtime.js` shows how in React. Other frameworks need their own version. Without the markers, findings name the element instead, and a component's own spacing may be flagged.

### Text contrast

Every system is checked against WCAG 2.2 level AA. A pack can ask for more in `pack.json`:

```json
"contrast": "AAA"
```

Or set your own ratios with `"contrast": { "text": 5, "large": 3.5 }`. A pack can't go below AA.

### Accessibility

[axe-core](https://github.com/dequelabs/axe-core) checks names, labels, text alternatives, ARIA and target size against WCAG 2.2 A and AA. Text contrast uses the agent's own check, because it can suggest a token and because axe skips text in a fixed dialog while the page behind it can't scroll. Inside shadow DOM, contrast comes from axe.

### Token formats

The agent reads Design Tokens Community Group files and older Tokens Studio files. It follows aliases, and it doesn't matter whether a color is written as hex, HSL, OKLCH or something else.

It recognizes common group names, such as `spacing` or `borderRadius`. If yours are different, name them in `pack.json`:

```json
"groups": { "space": "gutters", "color": ["brand", "neutral"] }
```

Relative sizes such as `em` can't be compared with what's on screen. Anything the agent can't read, or has no tokens for, is listed under "Not reviewed". A pack with no usable tokens is refused.

## Limits

- This is an early version. The checks are tested on small made-up pages, not on real products, and the Copilot skills have not been evaluated yet.
- The checks see one screen size, theme and state at a time. `--theme` picks the tokens to compare with, so the page must be showing the same theme.
- It checks accessibility inside open shadow DOM, but not design system values. It can't see into closed shadow DOM or embedded frames. All of these are listed as not reviewed.
- It doesn't test keyboard use: tab order, or whether focus is visible.
- It reviews web pages only, not native iOS or Android apps.
- An off-system check can't tell when a real token is used for the wrong job.
- Passing the checks does not make a screen accessible.

## License

[MIT](LICENSE). axe-core, a dependency, is under the Mozilla Public License 2.0.
