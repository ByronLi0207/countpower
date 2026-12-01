# CountPower

CountPower is a browser calculator for exact one-sided power and minimum sample size with binomial and finite-population counts.

![CountPower running the finite-lot example with a minimum sample size of 47, an attained alpha of 4.19%, and power of 81.20%.](docs/countpower.png)

When planning a binary-outcome study or a finite-lot inspection, a single sample-size estimate can hide a change in the rejection threshold. CountPower shows the cutoff, attained significance level, and power at every candidate sample size. The plot marks the first crossing, and the full search is available as a CSV. The calculator runs locally without an account, API key, runtime dependencies, or external data.

## Install and run

Use Node.js 22 or newer. Clone the repository or download and extract its ZIP, then open a terminal at the repository root.

```sh
git clone https://github.com/{{GITHUB_USER}}/countpower.git
cd countpower
npm ci
npm run serve
```

Open `http://127.0.0.1:4173/` to load the default design. The calculator can also be hosted from the static `site/` directory. See the [GitHub Pages instructions](CONTRIBUTING.md).

## One-command example

From the repository root, run `npm run demo`. The example compares a null boundary of 12 marked items with an alternative of 24 marked items in a fixed lot of 120. The sample is drawn without replacement. The requested significance level is 0.05 and the target power is 0.80.

```text
Finite lot: N = 120, null count = 12, alternative count = 24
Requested alpha: 0.05 | Target power: 0.80
Minimum sample size: 47
Reject when the observed count is at least 8.
Achieved alpha: 0.041919 | Power: 0.812032
```

In the browser, select a model and direction, enter the null boundary and point alternative, then choose **Calculate design**. **Download CSV** exports the settings, inclusive rejection rules, probabilities, and exact target decisions for the full search. The inputs in this example were chosen for illustration.

## How it works

For each sample size, CountPower chooses the largest one-sided rejection region whose probability under the null boundary is at most the requested alpha. It computes power for that same region under the entered alternative. Every integer sample size through the search limit is checked because power can drop when the rejection cutoff changes. The reported minimum is the first size that reaches the target.

For example, a binomial test with a null probability of 0.05, an alternative of 0.20, and alpha of 0.025 has 81.79% power at 33 draws and 70.04% at 34. The minimum rejection count changes from 5 to 6. See the [calculation method and reference distributions](docs/method.md).

`npm test` checks both models and directions against reference values generated independently with base R. Analytic cases test equality at the significance and power cutoffs. R is needed only to regenerate the committed reference fixture. See the [test and contribution instructions](CONTRIBUTING.md).

## Scope and limitations

- Fixed sample size, binary outcomes, and a one-sided, nonrandomized test. The planner covers a single point alternative and a user-selected search bound.
- The binomial model assumes independent trials with a common success probability. The hypergeometric model assumes a simple random sample without replacement from a known lot size and requires integer null and alternative success counts.
- The search is capped at 500 draws, or the population size if smaller. Finite populations may contain up to 1,000,000 items. Probability inputs support up to 12 decimal places.
- The comparisons against alpha and target power use exact integer arithmetic. The displayed and exported probabilities are rounded, so tiny positive values may appear as zero and values very close to one may appear as one. Use the target-decision column to check whether a candidate meets the target.

## Related tools

| Tool | What it covers | CountPower's focus |
| --- | --- | --- |
| [Keio jsN](https://nshi.jp/jsn/en/onebinom/) | Browser-based binomial sample-size planning with exact and approximate methods. | Adds finite-lot design and a per-size audit. The scope is exact one-sided tests. |
| [Apple Research sampleplan](https://github.com/apple-aiml-research/ml-sampleplan) | Python design tools for binomial and hypergeometric acceptance sampling, sequential plans, and confidence intervals. | A static browser interface for fixed one-sample tests with explicit direction, integer lot counts, and power at every candidate size. |
| [Blendex Labs](https://sampling.blendexlab.com/) | Browser-based attribute acceptance sampling, plan design, and risk analysis. | A hypothesis-testing workflow with an explicit choice of sampling model, attained alpha, and the complete sample-size scan. |

## Cite

`{{AUTHOR}}. (2026). CountPower (version 0.1.0) [Computer software].`

Citation metadata is provided in [CITATION.cff](CITATION.cff). Code and examples are available under the [MIT License](LICENSE).

## Development note

This project was developed with AI coding assistants under the author's direction; the author reviewed the code, tests and documentation.
