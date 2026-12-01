# Contributing

Use Node.js 22 or newer. From the repository root, run:

```sh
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

## Browser tests

Install the development package and browser binaries, then run the suite:

```sh
npm ci
npm exec -- playwright install --only-shell chromium firefox webkit
npm run test:browser
```

On a fresh supported Linux machine, install browser system libraries with
`npm exec -- playwright install --with-deps --only-shell chromium firefox webkit`.

Chromium covers the desktop and phone workflows. Firefox and WebKit cover
calculation in the worker, audit focus, and JSON and CSV replay at a Pages-style
project subpath. For a quick local
Chromium-only run, pass `--project=chromium --project=phone` after `--`.

### Firefox on macOS

The tests give Firefox a temporary app-data directory on macOS by default.
An explicitly set `CFFIXED_USER_HOME` is respected. [Playwright issue](https://github.com/microsoft/playwright/issues/42768)

## Calculation and fixture changes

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

Regenerate the worked CSV with
`node examples/finite-lot.js --csv > docs/inspection-example.csv` when its
contents change. Git preserves its original line endings for byte comparisons.

Keep generated audits and private saved designs in the ignored `output/`
directory.

Before publishing, fill in the approved public copyright and citation name in
the license, citation file, and README. Add the canonical public GitHub
repository URL to `repository-code` in `CITATION.cff`. Run
`npm run check:release -- --publication` to check the attribution and repository
URL. Review the code, tests, and
documentation to confirm the README development attribution. Manually inspect
public names and contact details in files and Git metadata, and check the
visible content of screenshots before publishing.

For GitHub Pages, set the Pages source to **GitHub Actions** and run
**Publish GitHub Pages** on `main`. The workflow checks the full history and
attribution, then requires the committed `site/` tree to match the Git tag
named by the exported engine version, such as `v0.2.1`. A documentation-only
commit can share the same tag for its site. Run `node scripts/check-pages-source.js`
to check the match locally. The workflow extracts the committed site tree for
upload. Verify the deployment URL and add it above the README screenshot.
