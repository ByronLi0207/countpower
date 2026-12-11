# countpower

CountPower helps quality engineers and analysts decide how many items to sample
and what count should trigger a decision. Use it to plan a test for a change in
a count or to set a rule for accepting a shipment.

[Open the calculator](https://byronli0207.github.io/countpower/).

![The calculator showing the finite-lot example with 47 items and 81.2% power](docs/countpower.png)

## Command line

Use Node.js 22 or newer. Install Git and make sure it is on your `PATH`. The CLI has no runtime dependencies, and `npx` fetches it from GitHub.

```sh
npx github:ByronLi0207/countpower binomial --p0 0.20 --p1 0.40
```

```text
Target power met. Sample size: 35.
Reject the null if the sample has 12 or more occurrences of the counted event.
Binomial model with null boundary p0 = 0.20 and planning alternative p1 = 0.40.
Power: 0.804825 (target 0.80). Attained significance level: 0.0343574 (limit 0.05).
Use --csv for results by sample size.
```

## More commands

Run the `npx` example above in an empty directory. Clone this repository and run the commands below from its root.

| Task | Command |
| --- | --- |
| [Plan a finite-lot test](docs/method.md#plan-a-test-for-a-finite-lot) | `node bin/countpower.js lot --size 120 --k0 12 --k1 24` |
| [Set a lot acceptance rule](docs/method.md#set-a-rule-for-one-lot) | `node bin/countpower.js acceptance --size 31 --aql 0.01 --ltpd 0.05` |
| [Plan for independent trials](docs/method.md#set-a-rule-for-independent-trials) | `node bin/countpower.js acceptance --aql 0.01 --ltpd 0.05` |
| [Plan several lots](docs/method.md#plan-several-lots-at-once) | `node bin/countpower.js acceptance --input examples/receiving-lots.csv` |
| [Export power by sample size](docs/method.md#csv-reference) | `node bin/countpower.js lot --size 120 --k0 12 --k1 24 --csv` |
| [Reuse a saved design](docs/method.md#replay-a-saved-design) | `node bin/countpower.js --input examples/custom-design.json` |
| [Plan with real line-test data](docs/case-secom.md#run-the-prepared-design) | `node bin/countpower.js --input examples/secom-design.json` |

The [usage guide](docs/method.md) has the full examples and their output.
For receiving handoff, [write an incoming inspection sheet](docs/method.md#write-an-incoming-inspection-sheet), [plan work by receiving dock](docs/method.md#plan-work-by-receiving-dock) or [review a weekly plan for sign-off](docs/method.md#review-a-weekly-plan-for-sign-off). [Refresh sign-off and plan dock work](docs/method.md#refresh-sign-off-and-plan-dock-work). [Send work orders by day and dock](docs/method.md#send-work-orders-by-dock).

## Limits and assumptions

See the [sampling method](docs/method.md#statistical-method-and-usage) and [test limits](docs/method.md#set-the-test-limits).

## Tests

Run `npm test` to check the calculations.

Released under the [MIT license](LICENSE).

Developed with AI coding assistants under the author's direction.
