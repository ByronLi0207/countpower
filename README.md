# countpower

Sample size and power for an exact one-sided test on a count. It covers two cases: a binomial count from independent trials, and the number of marked items in a sample drawn without replacement from a finite lot.

Calculator: https://byronli0207.github.io/countpower/

![The calculator showing the finite-lot example: sample size 47, power 81.2%, attained alpha 4.19%](docs/countpower.png)

With exact tests on small counts, power does not rise smoothly with sample size. Each time the rejection cutoff moves up by one, power drops, so a larger sample can be worse than a smaller one. The calculator checks every sample size up to a limit and reports the first one that reaches the target power, together with its rejection rule and attained significance level. The full table can be downloaded as CSV.

## Command line

Needs Node.js 22 or newer. There are no dependencies to install.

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

The direction of the test follows from whether the value to detect is above or below the null value.

| Option | Meaning | Default |
| --- | --- | --- |
| `--alpha` | significance level | 0.05 |
| `--power` | target power | 0.80 |
| `--max` | largest sample size to check | 500, or the lot size if smaller |
| `--csv` | print one row per sample size instead of the summary | |

## Run the calculator locally

```sh
git clone https://github.com/ByronLi0207/countpower.git
cd countpower
npm start
```

Then open the address it prints. The page is static, so the `site/` folder can also be served by any web server.

## Use from JavaScript

```js
import { analyzeDesign } from "./site/power.js";

const design = analyzeDesign({
  model: "binomial", direction: "greater",
  nullValue: "0.20", alternativeValue: "0.40",
  alpha: "0.05", targetPower: "0.80", maxSampleSize: 120,
});
console.log(design.firstMeeting);
// { sampleSize: 35, criticalCount: 12, achievedAlpha: 0.0343..., power: 0.8048..., meetsTarget: true }
```

`design.rows` holds the same fields for every sample size from 1 to `maxSampleSize`.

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

Use `--size` for a finite lot or `--input file.csv` to read specifications (`aql`, `ltpd`, and optional `lot_size`, `alpha`, and `beta` columns).
The risk limits default to 0.05 and 0.10, and the search checks up to 5,000 items or the lot size if smaller.

## Limits

- One-sided, fixed-sample tests only. No two-sided tests, no sequential or group-sequential designs.
- Sample sizes up to 500; lots up to 1,000,000 items.
- The rejection rule is not randomized, so the attained significance level is usually below the nominal one.
- For lot acceptance with stated producer and consumer risks, use an acceptance sampling plan instead.

## Tests

`npm test` checks the engine against values computed independently in base R (`scripts/generate-reference.R`) for both models and both directions. `npm run test:browser` runs the page in Playwright.

The calculation is described in [docs/method.md](docs/method.md). MIT license.

Developed with AI coding assistants under the author's direction.
