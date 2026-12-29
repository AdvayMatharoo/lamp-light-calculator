# Contributing

Thanks for helping improve Lumen Field. Keep changes focused and keep the app as plain HTML, CSS and JavaScript with no build step or backend.

## Before opening a pull request

- Describe the user-visible change and any model assumptions it affects.
- Add or update focused tests for calculation behavior.
- Run `node --test` and check `node --check app.js`, `node --check math.js`, and `git diff --check`.
- If you change the UI, check that it remains usable at phone widths and works with keyboard focus.
- Update the README or [How it works](./how-it-works.html) when behavior or assumptions change.

## Reporting a bug or suggesting a feature

Use the GitHub issue templates where possible. For calculation reports, include the inputs, units, steps to reproduce and expected behavior. Do not present simulated values as meter measurements or make accuracy claims without evidence.

## Scope

This is an exploratory direct-light estimate, not compliance software. Changes should preserve that limitation, avoid adding a backend or runtime dependency, and keep user-entered designs in the browser unless a proposal explains otherwise.
