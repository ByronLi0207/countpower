# Contributing

Use Node.js 22 or newer. From the repository root, run:

```sh
npm ci
npm test
npm run demo
npm run check:release
npm run serve
```

If port 4173 is busy, use `npm run serve -- 0` and open the printed URL.
The demo and local server work from an extracted ZIP. The release scan needs
Git and a clone with full history. For a shallow checkout, run
`git fetch --unshallow --tags` and retry. The unit suite also uses Git for
its temporary release-scan test fixtures.

Install the browser binaries once, then run the suite:

```sh
npm exec -- playwright install --only-shell chromium firefox webkit
npm run test:browser
```

Chromium covers the desktop and phone workflows. Firefox and WebKit cover
calculation in the worker, audit focus, and CSV download. For a quick local
Chromium-only run, pass `--project=chromium --project=phone` after `--`.

If Playwright Firefox reports `Could not find profile folder` on macOS,
run it with a separate app-data directory. [Playwright issue](https://github.com/microsoft/playwright/issues/42768)

```sh
mkdir -p .playwright-cli/firefox-home
CFFIXED_USER_HOME="$PWD/.playwright-cli/firefox-home" npm run test:browser
```

The calculator and command-line example use only the shared source code.

The browser UI and the Node example import the same engine from
`site/power.js`. Keep the runtime dependency-free. When changing a rejection
rule or a probability calculation, add a regression case and explain its
expected cutoff, achieved alpha, and power. Include a small analytic case for
exact boundary comparisons.

Run `Rscript scripts/generate-reference.R` from the repository root to regenerate
the distribution fixtures. The committed fixture was verified with base R 4.5.2.
Consult the fixture diff before committing.
For UI changes, load both presets, try invalid inputs, and verify that the CSV
and displayed results agree.

Before publishing, fill in the approved public copyright and citation name in
the license, citation file, and README. Run `npm run check:release -- --publication`
to check the completed attribution and public URLs. Review the code, tests, and
documentation to confirm the README development attribution. Manually inspect
public names and contact details in files and Git metadata, and check the
visible content of screenshots before publishing.

For GitHub Pages, set the Pages source to **GitHub Actions** and run
**Publish GitHub Pages** on `main`. The workflow checks the full history and
attribution before packaging the `site/` folder. Verify the deployment URL and
add it above the README screenshot.
