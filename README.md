# countpower

Sample size and power for an exact one-sided test on a count. It covers two cases: a binomial count from independent trials, and the number of marked items in a sample drawn without replacement from a finite lot.

Calculator: https://byronli0207.github.io/countpower/

![The calculator showing the finite-lot example: sample size 47, power 81.2%, attained alpha 4.19%](docs/countpower.png)

With exact tests on small counts, power does not rise smoothly with sample size. Each time the rejection cutoff moves up by one, power drops, so a larger sample can be worse than a smaller one. The calculator checks every sample size up to a limit and reports the first one that reaches the target power, together with its rejection rule and attained significance level. The full table can be downloaded as CSV.

## Command line

Needs Node.js 22 or newer. The commands below fetch countpower from GitHub. There are no runtime dependencies.

```sh
npx github:ByronLi0207/countpower binomial --p0 0.20 --p1 0.40
```

```text
Binomial: null rate at most 0.20, detect 0.40 (alpha 0.05, target power 0.80)
Sample size: 35
Reject the null if the sample has 12 or more successes.
Attained alpha 0.0344, power 0.8048
```

For a finite lot, give the lot size and the two counts in the whole lot:

```sh
npx github:ByronLi0207/countpower lot --size 120 --k0 12 --k1 24
```

```text
Lot of 120: null at most 12 marked items, detect 24 (alpha 0.05, target power 0.80)
Sample size: 47
Reject the null if the sample has 8 or more marked items.
Attained alpha 0.0419, power 0.8120
```

The direction of the test follows from whether the value to detect is above or below the null value. Enter counts without commas.

| Option | Meaning | Default |
| --- | --- | --- |
| `--alpha` | significance level | 0.05 |
| `--power` | target power | 0.80 |
| `--max` | largest sample size to check | 500, or the lot size if smaller |
| `--csv` | print one row per sample size instead of the summary | |

### Acceptance sampling

```sh
npx github:ByronLi0207/countpower acceptance --aql 0.01 --ltpd 0.05
```

```text
Model: binomial
AQL 0.01, LTPD 0.05, alpha 0.05, beta 0.10
Sample size n: 132
Acceptance number c: 3
Accept the lot if at most 3 sampled items are defective.
Producer risk at AQL: 0.044252506
Consumer risk at LTPD: 0.099228304
point,defective_fraction,acceptance_probability
AQL,0.01,0.95574749
Midpoint,0.03,0.4384354
LTPD,0.05,0.099228304
```

Use `--size` for a finite lot or `--input file.csv` to read one specification per row.
The `aql` and `ltpd` columns require decimal fractions such as `0.01`.
Headers ignore case and surrounding spaces. Extra columns are ignored.
The optional `lot_size` column also accepts the header `lot size`. Quote counts with commas, such as `"1,200"`.
A missing or blank lot size selects the binomial model. Missing or blank `alpha` and `beta` use 0.05 and 0.10.
The search checks up to 5,000 items or the lot size if smaller. Exit status 1 means a plan was infeasible within the search limit. Exit status 2 means an input error.

## Run the calculator locally

```sh
git clone https://github.com/ByronLi0207/countpower.git
cd countpower
npm start -- 0
```

Open the address it prints. Port 0 selects a free port. Use `npm start` for port 4173.
The page is static, so any web server can serve the `site/` folder.

To try the receiving inspection CSV from the cloned repository root, run:

```sh
node bin/countpower.js acceptance --input examples/receiving-inspection.csv
```

The lot has 1,200 items. The plan samples 128 and accepts at most 3 defective items.

## Use from JavaScript

Save this example as `design.mjs` in the cloned repository root and run `node design.mjs` there.

```js
import { analyzeDesign } from "./site/power.js";

const design = analyzeDesign({
  model: "binomial", direction: "greater",
  nullValue: "0.20", alternativeValue: "0.40",
  alpha: "0.05", targetPower: "0.80", maxSampleSize: 120,
});
console.log(design.firstMeeting);
```

The first qualifying design uses 35 trials and rejects at 12 or more successes.
`design.rows` holds one result for every sample size from 1 to `maxSampleSize`.

## Limits

- One-sided, fixed-sample tests only. No two-sided tests, no sequential or group-sequential designs.
- The `binomial` and `lot` commands check sample sizes up to 500. Finite lots can contain up to 1,000,000 items.
- The rejection rule is not randomized, so the attained significance level is usually below the nominal one.
- For lot acceptance with stated producer and consumer risks, use an acceptance sampling plan instead.

## Tests

`npm test` checks the engine against values computed independently in base R for both models and both directions.
For browser tests, run `npm ci`, install the matching Chromium, Firefox, and WebKit binaries using the [Playwright browser setup](https://playwright.dev/docs/browsers), then run `npm run test:browser`.

The calculation is described in [docs/method.md](docs/method.md). MIT license.

Developed with AI coding assistants under the author's direction.
