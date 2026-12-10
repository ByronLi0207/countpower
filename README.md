# countpower

CountPower helps quality engineers and analysts decide how many items to sample and what count should trigger a decision. Use it to plan a test for a change in a count or to set a rule for accepting a shipment.

[Open the calculator](https://byronli0207.github.io/countpower/) to plan a test and plot power by sample size. Download the selected design as one CSV row or download the full search. A larger sample can have lower power when the cutoff changes.

![The calculator showing the finite-lot example with 47 items and 81.2% power](docs/countpower.png)

## Command line

Use Node.js 22 or newer. The CLI has no runtime dependencies, and `npx` fetches it from GitHub.

```sh
npx github:ByronLi0207/countpower binomial --p0 0.20 --p1 0.40
```

```text
Target power met. Sample size: 35.
Reject the null if the sample has 12 or more successes.
Power: 0.804825 (target 0.80). Attained significance level: 0.0343574 (limit 0.05).
Use --csv for results by sample size.
```

For sampling without replacement from a finite lot, give the lot size and the two counts in the whole lot.

```sh
npx github:ByronLi0207/countpower lot --size 120 --k0 12 --k1 24
```

```text
Target power met. Sample size: 47.
Reject the null if the sample has 8 or more marked items.
Power: 0.812032 (target 0.80). Attained significance level: 0.0419192 (limit 0.05).
Use --csv for results by sample size.
```

The test is one-sided. Its direction follows from whether the rate or count to detect is above or below the null boundary. Choose the sample size before observing outcomes.

| Option | Meaning | Default |
| --- | --- | --- |
| `--alpha` | significance level | 0.05 |
| `--power` | target power | 0.80 |
| `--max` | largest sample size to check | 500, or the lot size if smaller |
| `--csv` | write all results by sample size to standard output | |
| `--input` | open a saved design JSON file in place of entering a model and its flags | |

Tests check at most 500 draws. Finite lots can contain up to 1,000,000 items. Exit status 1 means no sample size met the target, including with `--csv`. The summary shows the best candidate within the search limit. Exit status 2 means an input error.

### Acceptance sampling

Use `acceptance` when you need a rule for releasing a lot with limits on rejecting a good lot and accepting a bad lot. Enter the acceptable quality level (AQL) and the lot tolerance percent defective (LTPD) as decimal fractions. Producer and consumer risk limits default to 0.05 and 0.10.

```sh
npx github:ByronLi0207/countpower acceptance --size 31 --aql 0.01 --ltpd 0.05
```

```text
Plan meets both risk limits.
Sample 21 items. Accept the lot only if none of the sampled items are defective.
Risk of rejecting at AQL (0/31 defective, 0%): 0%.
Risk of accepting at LTPD (2/31 defective, 6.45%): 9.6774194%.
Use --details for inputs and acceptance probabilities.
```

The risk points for a finite lot round down at AQL and up at LTPD to whole numbers of defective items. Omit `--size` for independent trials. Use `--details` to see the inputs and the modeled acceptance probabilities.

To plan several lots at once, give a CSV with one specification per row. With [examples/receiving-inspection.csv](examples/receiving-inspection.csv) saved in the working directory:

```sh
npx github:ByronLi0207/countpower acceptance --input receiving-inspection.csv
```

```text
Plan meets both risk limits (CSV line 2).
Sample 128 items. Accept the lot if at most 3 sampled items are defective.
Risk of rejecting at AQL (12/1200 defective, 1%): 3.0981159%.
Risk of accepting at LTPD (60/1200 defective, 5%): 9.9499582%.
Use --details for inputs and acceptance probabilities.
```

A CSV has one plan specification per row. The required headers are `aql` and `ltpd`. The optional headers are `lot_size`, `alpha` and `beta`. Headers ignore case and surrounding spaces. `lot size` also works. Quote counts such as `"1,200"` and leave the lot size blank for the binomial model. A blank risk uses its default. Extra columns do not affect the plan. Use `--input -` to read from standard input.

The search checks up to 5,000 items or the lot size if smaller. Use `--max` for a lower limit. Exit status 1 means at least one plan fell short within the search limit. Exit status 2 means an input error.

#### Export acceptance plans to a receiving sheet

Run from the cloned repository root. [The example](examples/receiving-lots.csv) uses two synthetic shipments.

```sh
npx github:ByronLi0207/countpower acceptance --input examples/receiving-lots.csv --max 150 --csv
```

```csv
status,part,lot_id,input_line,lot_size,sample_size,acceptance_number,aql_defective_count,producer_risk,ltpd_defective_count,consumer_risk
met,M8 flange bolt,FB-261210-07,2,1200,128,3,12,0.030981159010953867,60,0.09949958188048064
infeasible,EPDM seal,ES-261210-14,3,800,,,4,,16,
```

The export keeps optional `part` and `lot_id` values. Use `input_line` to match rows without IDs. A plan entered with flags uses line 1.
Risks are decimal fractions. The lot size and defect counts are blank for the binomial model.
The sample size, acceptance number and risks are blank when no plan meets both limits within the search. This example exits with status 1.
Add `--details` to print the inputs and acceptance probabilities to standard error while keeping standard output as CSV.

## Run the calculator locally

From the cloned repository, run `npm start -- 0` and open the address it prints. Port 0 selects a free port. Use `npm start` for port 4173. Any web server can serve the `site/` folder.

## Run a fixed source revision

Add a commit after the repository name, as in `npx github:ByronLi0207/countpower#<commit>`. Record the Git commit alongside an export when you need to reproduce it later. The engine version column alone identifies several source revisions.

## Use from JavaScript

Save this as `design.mjs` in the cloned repository root and run `node design.mjs`.

```js
import { analyzeDesign } from "./site/power.js";

const design = analyzeDesign({
  model: "binomial", direction: "greater",
  nullValue: "0.20", alternativeValue: "0.40",
  alpha: "0.05", targetPower: "0.80", maxSampleSize: 120,
});
console.log(design.firstMeeting);
```

## Tests

Run `npm test` to check the engine, CLI and CSV exports. Both sampling models are checked against probabilities computed in base R.
For browser tests, run `npm ci`, install the [Playwright browsers](https://playwright.dev/docs/browsers), then run `npm run test:browser`.

See the [method and reproducible examples](docs/method.md). Released under the [MIT license](LICENSE).

Developed with AI coding assistants under the author's direction.
