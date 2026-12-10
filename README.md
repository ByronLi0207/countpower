# countpower

CountPower helps quality engineers and analysts decide how many items to sample
and what count should trigger a decision. Use it to plan a test for a change in
a count or to set a rule for accepting a shipment.

[Open the calculator](https://byronli0207.github.io/countpower/).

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

Sample 35 items and reject the null if 12 or more are successes.
At a success rate of 0.40, the chance of rejecting is about 80.5%.
At the null rate of 0.20, the chance of rejecting is about 3.44%.

## More commands

For direct Node and npm commands, use the cloned repository. The linked
sections explain inputs and show where to put any example files.

| Task | Command | How to use it |
| --- | --- | --- |
| Plan a test for a finite lot | `npx github:ByronLi0207/countpower lot --size 120 --k0 12 --k1 24` | [Finite lot test](docs/method.md#plan-a-test-for-a-finite-lot) |
| Set the test limits | `npx github:ByronLi0207/countpower binomial --p0 0.20 --p1 0.40 --alpha 0.05 --power 0.90 --max 120` | [Test options](docs/method.md#set-the-test-limits) |
| Export power by sample size | `node bin/countpower.js lot --size 120 --k0 12 --k1 24 --csv > inspection.csv` | [CSV reference](docs/method.md#csv-reference) |
| Reuse a saved test design | `node bin/countpower.js --input examples/custom-design.json --csv > lower-count.csv` | [Saved design JSON](docs/method.md#replay-a-saved-design) |
| Set a rule for accepting a finite lot | `npx github:ByronLi0207/countpower acceptance --size 31 --aql 0.01 --ltpd 0.05` | [One lot](docs/method.md#set-a-rule-for-one-lot) |
| Set a rule for independent trials | `npx github:ByronLi0207/countpower acceptance --aql 0.01 --ltpd 0.05 --alpha 0.05 --beta 0.10` | [Independent trials](docs/method.md#set-a-rule-for-independent-trials) |
| Inspect the inputs and acceptance probabilities | `npx github:ByronLi0207/countpower acceptance --size 31 --aql 0.01 --ltpd 0.05 --details` | [Plan details](docs/method.md#see-how-a-plan-was-calculated) |
| Plan several lots from a file | `npx github:ByronLi0207/countpower acceptance --input receiving-inspection.csv` | [Batch planning](docs/method.md#plan-several-lots-at-once) |
| Read lot specifications from standard input | `npx github:ByronLi0207/countpower acceptance --input - < receiving-inspection.csv` | [Standard input](docs/method.md#read-lots-from-standard-input) |
| Export plans to a receiving sheet | `npx github:ByronLi0207/countpower acceptance --input examples/receiving-lots.csv --max 150 --csv` | [Receiving sheet](docs/method.md#export-acceptance-plans-to-a-receiving-sheet) |
| Run the calculator on your computer | `npm start -- 0` or `npm start` | [Local calculator](docs/method.md#run-the-calculator-locally) |
| Call the engine from JavaScript | `node design.mjs` | [JavaScript example](docs/method.md#use-from-javascript) |

## Inputs

- For independent trials, give two success rates as decimal fractions.
- For a finite lot test, give the lot size and two whole-lot counts.
- For an acceptance plan, give AQL and LTPD as decimal fractions.
- For a batch of acceptance plans, use a CSV with `aql` and `ltpd` headers.
- To reopen a test design, pass its JSON file with `--input`.

See the [batch CSV headers](docs/method.md#plan-several-lots-at-once) and
[saved design fields](docs/method.md#replay-a-saved-design) for the full formats.

## Limits and assumptions

- Tests are one-sided. The direction follows from which side of the null
  boundary the rate or count to detect is on.
- Choose the sample size before observing outcomes. For finite-lot tests,
  draw a simple random sample without replacement.
- Tests check at most 500 draws. Finite lots can contain up to 1,000,000 items.
- Acceptance sampling checks up to 5,000 items or the lot size if smaller.
- Exit status 1 means no sample size met the power target or at least one
  acceptance plan fell short within the search limit.
- Exit status 2 means an input error.

## Tests

Run `npm test` to check the engine, CLI and CSV exports. Both sampling models are checked against probabilities computed in base R.
See the [browser test setup](docs/method.md#run-browser-tests) to check the calculator.

See the [method and reproducible examples](docs/method.md). Released under the [MIT license](LICENSE).

Developed with AI coding assistants under the author's direction.
