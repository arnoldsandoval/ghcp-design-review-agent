---
name: design-with-system
description: Build or change an interface with the project's design system. Use before writing or editing any screen, dialog or component, so it uses the right components, tokens and rules from the start.
---

# Design with the system

1. Find the pack. Use the one the person names. Otherwise look in `packs/`; if there are several, ask which one.
2. Read its guidance:

   ```sh
   node bin/design-review.mjs guide --pack packs/<name>
   ```

3. Build with it:
   - Use a component from the pack before writing your own.
   - Use tokens for color, type, spacing and radius. Don't write raw values.
   - Follow every rule. If two conflict, accessibility comes first, then the pack.
   - If the pack has nothing that fits, say so and explain what you did instead. Don't present a new pattern as part of the system.
4. Finish with the `design-review` skill. Don't approve your own work from memory.
