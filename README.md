# CountPower

CountPower plans exact, fixed-sample, one-sided tests for binomial and finite-population counts. It finds the first sample size that meets the power target within the configured search, up to 500 draws.

[Run the calculator locally](#run-the-calculator-locally) · [Run the tests](#verify-a-local-copy) · [View the worked CSV](docs/inspection-example.csv)

When planning a binary-outcome study or a finite-lot inspection, a single sample-size estimate can hide a change in the rejection threshold. CountPower shows the cutoff, attained significance level, and power at every candidate sample size. The plot marks the selected design, and the full search is available as a CSV. The calculator uses no third-party runtime packages or external data.

## Run the calculator locally

Use Node.js 22 or newer. If you are on GitHub, use the repository's **Code** menu to copy its clone URL or download its ZIP. Open a terminal in the cloned or extracted folder, then run:

```sh
npm run serve
```

Open the URL printed by the server, `http://127.0.0.1:4173/` by default, to load the same inspection preset that `npm run demo` prints in the terminal. If port 4173 is busy, use `npm run serve -- 0`. The local server and command-line examples work from an extracted ZIP. The release checks require Git and a checkout with history. [Contributing and release checks](CONTRIBUTING.md)

For static hosting, serve the `site/` directory over HTTP or HTTPS. Use a browser with module workers, BigInt, `ResizeObserver`, `Array.prototype.at`, `Object.hasOwn`, `String.prototype.matchAll`, `Blob.arrayBuffer()`, and `TextDecoder`. The calculator shows a startup message if initialization fails. Node.js runs the local server, CLI, and tests.

![Finite-lot design inputs beside the CountPower result and power curve, with the 47-draw audit row selected. Reject at 8 or more, with 4.19% attained alpha and 81.2% power.](docs/countpower.png)

[View the audit screenshot at a larger scale](docs/inspection-audit.png)

## Verify a local copy

With Node.js 22 or newer and Git installed, run these commands from the project root:

```sh
npm test
npm run demo
```

The unit suite and demo use Node's built-in modules. To run the browser suite, install Playwright and its test browsers first:

```sh
npm ci
npm exec -- playwright install --only-shell chromium firefox webkit
npm run test:browser
```

Playwright is a browser-test dependency. On a fresh supported Linux machine, add `--with-deps` to the browser installation command to install its system libraries. See [browser setup](CONTRIBUTING.md#browser-tests) and [Firefox on macOS](CONTRIBUTING.md#firefox-on-macos).

## One-command example

From the repository root, run `npm run demo`. In this example you inspect a simple random sample from a lot of 120 items, without replacement. The null hypothesis allows at most 12 defective items in the lot. Plan for 24 defective items as the alternative, a significance level of 0.05, and target power of 0.80. The browser opens with this inspection example loaded. Editing its model, direction, or lot parameters switches the results to generic success counts.

```text
Finite-lot inspection: 120 items, null boundary 12 defective, alternative 24 defective
Requested alpha: 0.05 | Target power: 0.80
Minimum sample size: 47
Reject when the sample contains at least 8 defective items.
Attained alpha at 12 defects: 0.041919 | Power at 24 defects: 0.812032
```

Number the 120 items, shuffle their labels uniformly, and inspect the items corresponding to the first 47 labels. Eight or more defective items trigger rejection. The model gives a 4.19% false-alert chance at 12 defective items and an 81.20% detection chance at 24 defective items, leaving an 18.80% chance of missing a lot with 24 defects. See the [inspection and export notes](docs/method.md#inspection-and-csv-export).

The same test rule illustrates why the audit checks every sample size. Increasing the inspection from 48 to 49 raises the cutoff from 8 to 9, and power at 24 defective items drops from 83.58% to 72.47%.

Fix the sample size before observing any outcomes. If the planned size changes before inspection, use the new audit row to recheck both cutoff and power. Repeatedly applying cutoffs during sampling can raise the overall false-alert rate. For a formal lot-release decision with prescribed producer and consumer risks, use an acceptance-sampling plan that meets those requirements.

In the browser, select a model and direction, enter the null boundary and point alternative, then choose **Calculate design**. Use **View in audit** to focus the selected row, whether it is the first to meet the target or the highest-power row when the target is out of reach. **Download CSV** exports the full search with the selected design, inclusive rejection rules, probabilities, and target decisions.

To regenerate the worked audit byte for byte, run `node examples/finite-lot.js --csv`. The browser and CLI use the same serializer. Each row records `engine_version` and `csv_schema_version`. Engine version `0.2.1` corresponds to source tag `v0.2.1`.

### Replay a custom design

Use **Save design JSON** to keep the settings behind a calculated audit. Use
**Open design JSON** to recalculate them in the browser. The browser reads
files up to 16 KiB locally. The save and CSV buttons require results that
match the current settings. A saved inspection reopens with the same numeric
design and generic success-count labels.

From the project root, run either saved example and write the audit to the
ignored `output/` directory:

```sh
mkdir -p output
node examples/custom-design.js examples/custom-design.json > output/custom-design.csv
node examples/custom-design.js examples/custom-binomial.json > output/binomial-design.csv
```

The lower-tail finite-lot design compares a null boundary of 18 marked items
with an alternative of 8 in a lot of 60. The first qualifying sample size is
**25**, with rejection at **4 or fewer** marked items. The binomial JSON gives
the 35-trial design below. Use decimal strings to preserve your intended
probabilities. [Finite-lot JSON](examples/custom-design.json) · [Binomial JSON](examples/custom-binomial.json) · [JSON and CSV field guide](docs/method.md#replaying-a-saved-design)

### Binomial example

Suppose a team measures whether invitees respond within seven days, with one independent trial per invitee. Set the null boundary at a 20% response rate and plan for 40%, an illustrative improvement large enough to matter to the team. Choose **Binomial**, then **Load example** for these settings. At alpha 0.05 and target power 0.80, the earliest qualifying design is **35 invitees** and rejects the null of at most 20% if **12 or more** respond. This gives about 3.44% attained alpha at 20% and 80.48% power at 40%. [Binomial design notes](docs/method.md#binomial-response-example)

## How it works

For each sample size, CountPower chooses the most inclusive one-sided count tail whose probability under the null boundary is at most the requested alpha. It computes power for that same tail under the entered alternative. Every integer sample size through the search limit is checked because power can drop when the rejection cutoff changes. The reported minimum is the first size that reaches the target. If the target is out of reach, the result shows the highest exact power achieved, taking the smaller sample size on a tie.

For example, a binomial test with a null probability of 0.05, an alternative of 0.20, and alpha of 0.025 has 81.79% power at 33 draws and 70.04% at 34. The minimum rejection count changes from 5 to 6. See the [calculation method and reference distributions](docs/method.md).

`npm test` checks both models and directions against reference values generated independently with base R. Analytic cases test equality at the significance and power cutoffs. `npm run test:browser` runs desktop and phone-emulation tests in headless Chromium 159.0.8154.6 and smoke tests in Firefox 159.0 and WebKit 27.2. [Test and contribution instructions](CONTRIBUTING.md)

## Scope and limitations

- Fixed sample size, binary outcomes, and a one-sided, nonrandomized test. The planner covers a single point alternative and a user-selected search bound.
- Enter probabilities as decimals, such as `0.05` for 5%. Alpha is strictly between zero and one, and target power is greater than zero and may equal one. The point alternative must be strictly above the null boundary for a greater test or strictly below it for a less test.
- The binomial model assumes independent trials with a common success probability. The hypergeometric model assumes a simple random sample without replacement from a known lot size and requires integer null and alternative success counts.
- The search is capped at 500 draws, or the population size if smaller. A full-lot census is available for lots up to 500 items. Finite populations may contain up to 1,000,000 items. Probability inputs support up to 12 decimal places.
- The calculator shows the current legal sample limit. The untouched default adjusts to fit a smaller lot. Use **Use limit** to set the search bound explicitly.
- Rejection rules, target decisions, and power rankings use exact integer arithmetic. The plot uses rounded values, so the selected point can appear to reach the target line even when its exact power falls short. Use **Target met** on the chart or in the audit table for the exact verdict. A display of `≈0%` or `≈100%` identifies an interior probability that rounded to a binary64 endpoint. The CSV stores probabilities from 0 to 1, includes endpoint flags, and preserves the exact verdict in `meets_target`.

## Related tools

The linked capability descriptions were checked on December 1, 2026.

| Tool | What it covers | CountPower's focus |
| --- | --- | --- |
| Keio jsN | Exact and normal-approximation methods for binomial [sample size](https://nshi.jp/jsn/en/onebinom/) and [power](https://nshi.jp/jsn/en/onebinompow/). | One-sided exact tests for binomial or finite-lot data, with an audit row per sample size. |
| Apple Research sampleplan | Python implementations of [single, double, and sequential acceptance plans and confidence intervals](https://github.com/apple-aiml-research/ml-sampleplan/blob/f1c04614e9833a1e59c2bac8285a5dc72c2e5056/README.md#usage). | A browser interface for fixed one-sample tests with explicit direction, integer lot counts, and per-size power. |
| Blendex Labs | [Attribute acceptance sampling](https://sampling.blendexlab.com/) with producer and consumer risk constraints, risk analysis, and plan comparison. | A fixed one-sample hypothesis-testing workflow with attained alpha and the complete sample-size scan. |

## Cite

`{{AUTHOR}}. (2026). CountPower (version 0.2.1) [Computer software].`

Citation metadata is provided in [CITATION.cff](CITATION.cff). Code and examples are available under the [MIT License](LICENSE).

## Development note

This project was developed with AI coding assistants under the author's direction; the author reviewed the code, tests and documentation.
