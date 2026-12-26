---
name: design-review
description: Review a screen against the project's design system and accessibility basics, explain what is wrong in plain language, and suggest fixes. Use when someone asks for a design review, asks whether a screen follows the system, or has just finished building one.
---

# Design review

Review what is on the screen, not what the code intends. If the project keeps an answer key for test screens, don't read it.

## 1. Run the code checks

Build the page, or get its address, then run:

```sh
node bin/design-review.mjs check <page> --pack packs/<name> --json review.json --screenshot review.png
```

Exit code 1 means there are findings. Exit code 2 means the review did not run: fix the cause and don't report a result.

Treat these findings as measured. Don't drop or soften one. If you think one is wrong, say why and leave it in.

## 2. Judge what code can't

Look at `review.png`, then go through each rule under `judge` in `review.json`. For each problem, name the rule and the element. Read the words on the screen together: a status that contradicts the text beside it is a problem even when each looks right alone.

Only report a problem that a rule in the pack covers. Mention anything else once, separately, as a question.

If you can't tell, write "Ask a designer" and the exact question to ask.

## 3. Report

Put the most serious first. For each finding:

- **What** is wrong, in words that don't need design knowledge
- **Why** it matters to the person using the screen
- **Fix:** the smallest code change, with the file and line
- **From:** "code check" or "AI review"

The closest token is a suggestion based on value. Check that its description fits before you recommend it.

End with what was not reviewed, using `coverage.notReviewed`. Never say a screen is approved or accessible. Say what was checked.

## 4. Fix, if asked

Change only what the person accepts. Then rebuild and run the check again, and report the new result.
