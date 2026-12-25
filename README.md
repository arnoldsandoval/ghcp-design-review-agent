# Design review agent

Reviews an interface against a design system, explains what is off and suggests fixes. Any design system for the web can plug in as a **pack**, whatever framework it uses. The agent itself has no rules that belong to one system, apart from accessibility checks that run for all of them.

It works in two layers:

1. **Code checks** give the same answer every time: text contrast, off-system values, and structural rules from the pack.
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
| `tokens/` | Tokens in the Design Tokens Community Group format, in groups named `color`, `font-size`, `space` and `radius` |
| `components.json` | Components and when to use them |
| `rules.json` | Rules, each with a reason, a severity and the layer that enforces it |

`test/fixtures/acorn-pack` is a tiny made-up system. The tests and the example use it. Put your own pack in `packs/`.

If the app adds `data-source="file:line"` to its elements, findings point to the code, and values inside the system's own components are left alone. `examples/source-runtime.js` shows how in React. Other frameworks need their own version. Without the markers, findings name the element instead, and a component's own spacing may be flagged.

## Limits

- This is an early version. The checks are tested on small made-up pages, not on real products, and the Copilot skills have not been evaluated yet.
- The checks see one screen size, theme and state at a time. `--theme` picks the tokens to compare with, so the page must be showing the same theme.
- It can't see inside shadow DOM or embedded frames. It lists them as not reviewed.
- It reviews web pages only, not native iOS or Android apps.
- An off-system check can't tell when a real token is used for the wrong job.
- Passing the checks does not make a screen accessible.

## License

[MIT](LICENSE)
