# Contributing

Use Node.js 22 or newer. From the repository root, run:

```sh
npm ci
npm test
npm run demo
npm run check:release
npm run serve
```

The browser UI and the Node example import the same engine from
`site/power.js`. Keep the runtime dependency-free. When changing a rejection
rule or a probability calculation, add a regression case and explain its
expected cutoff, achieved alpha, and power. Include a small analytic case for
exact boundary comparisons.

Run `Rscript scripts/generate-reference.R` from the repository root to regenerate
the distribution fixtures with base R. Consult the fixture diff before committing.
For UI changes, load both presets, try invalid inputs, and verify that the CSV
and displayed results agree.

Before publishing, replace `{{AUTHOR}}` in the license and citation and
`{{GITHUB_USER}}` in publication URLs. Review the code, tests, and documentation
to confirm the README development attribution. If publishing a GitHub Pages
demo, set the Pages source to **GitHub Actions** and run **Publish GitHub Pages**
on `main`. Its artifact contains only the `site/` folder.
