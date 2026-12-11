# Statistical method and usage

Run `npx` examples in an empty directory. Run `node` and `npm` commands from
the root of a cloned repository. Use decimal fractions for rates and whole
numbers for lot sizes and counts.

- [Power tests](#plan-a-test-for-a-finite-lot) and [test limits](#set-the-test-limits)
- [CSV output](#csv-reference) and [saved designs](#replay-a-saved-design)
- [Acceptance plans](#set-a-rule-for-one-lot) and [plan details](#see-how-a-plan-was-calculated)
- [Batch plans](#plan-several-lots-at-once), [standard input](#read-lots-from-standard-input) and [Export acceptance plans to a receiving sheet](#export-acceptance-plans-to-a-receiving-sheet)
- [Inspection sheets](#write-an-incoming-inspection-sheet) and [Plan work by receiving dock](#plan-work-by-receiving-dock)
- [Weekly sign-off, daily staffing and dock work orders](#refresh-sign-off-and-plan-dock-work)
- [Local calculator](#run-the-calculator-locally) and [JavaScript](#use-from-javascript)
- [SECOM case](case-secom.md) and [birth weight case](case-birthwt.md).
  See also the [Central Park hot-day case](case-central-park.md).

Let X be the count of successes in a fixed sample of n. A success can be a
defective item or any other outcome you decide to count before sampling.

- For independent trials with a common success probability p, use the
  binomial model.
- For a lot of N items with K marked items, use the hypergeometric model.
  Draw a simple random sample without replacement.

Alpha is the limit on the chance of a false alarm. The null boundary is the
rate or whole-lot count at the edge of the range you treat as no change.
That's where a false alarm is most likely. For example, to test for a rate
above `p0`, the tool checks the false-alarm rate at `p0`.

To detect a rise, the tool picks the lowest cutoff `c` that keeps the chance
of `X >= c` within alpha at the null boundary. Flag a rise if the final count
is `c` or more. To detect a fall, the tool picks the highest `c` that keeps
the chance of `X <= c` within alpha at that boundary. Flag a fall if the final
count is `c` or fewer.

Attained alpha is the false-alarm rate at the null boundary. Power is the
chance of detecting a change at the rate or count you plan for. If no sample
count can flag a change, both are zero. A full inspection can tell the two
whole-lot counts apart with a false-alarm rate of zero and power of one.

Choose n before seeing outcomes and apply the cutoff once. With p = 0.50
and alpha = 0.05, the cutoffs are 5 at n = 5 and 7 at n = 8. Checking both
and rejecting on either gives 13 of the 256 equally likely eight-trial
sequences, a false rejection rate of about 5.08%.

The tool checks every sample size from 1 up to the search limit. It reports
the smallest size that reaches the power target. If none does, it reports
the size with the highest power and picks the smaller size on an exact tie.
The cutoff can change as the sample grows, so power can drop.

## Worked designs in base R

For a lot of 120 items, plan to detect a rise from a boundary of 12
defective items to 24. Randomly select 47 distinct items, then flag the lot
if 8 or more of them are defective. The chance of a false flag at 12
defective items is 4.19%. The chance of flagging a lot with 24 is 81.20%.
It rises to 83.58% at n = 48, then drops to 72.47% at n = 49 as the cutoff
rises from 8 to 9.

For a survey, count responses within seven days and treat each invitee as
an independent trial. To test whether the response rate exceeds 0.20,
plan for a rate of 0.40. Sample 35 invitees and reject if 12 or more
respond. Attained alpha is about 0.034357 and power is about 0.804825.

Use the R code below to check both examples. It passes `c - 1` to
[pbinom][binomial] or [phyper][hypergeometric] to get the chance of `c` or
more. A cutoff of `n + 1` means no sample count can trigger a rejection.

```r
first_design <- function(null_tail, alternative_tail, max_n = 120L) {
  for (n in seq_len(max_n)) {
    counts <- 0:n
    cutoff <- min(c(counts[null_tail(counts, n) <= 0.05], n + 1L))
    power <- alternative_tail(cutoff, n)
    if (power >= 0.80) {
      return(data.frame(n, cutoff, attained_alpha = null_tail(cutoff, n), power))
    }
  }
}

first_design(
  function(c, n) phyper(c - 1L, 12, 108, n, lower.tail = FALSE),
  function(c, n) phyper(c - 1L, 24, 96, n, lower.tail = FALSE)
)
first_design(
  function(c, n) pbinom(c - 1L, n, 0.20, lower.tail = FALSE),
  function(c, n) pbinom(c - 1L, n, 0.40, lower.tail = FALSE)
)
```

## Acceptance sampling

Use a single acceptance plan when you need a release rule with limits on
rejecting a good lot and accepting a bad one. Fix the sample size n
before inspection and accept when the sample contains at most c defective
items. The producer's risk is the chance of rejecting at the acceptable
quality level (AQL). The consumer's risk is the chance of accepting at
the lot tolerance percent defective (LTPD). See the [NIST handbook][nist].

For a finite lot, multiply AQL and LTPD by the lot size. Round the AQL count
down and the LTPD count up to whole items. For a lot of 31, AQL 0.01 gives
0 defective items and LTPD 0.05 gives 2. The tool picks the smallest sample
with an acceptance number that meets both risk limits. The acceptance number
is the most defective items you can find in the sample and still accept the lot.

## CSV reference

Use **Download design CSV** for the selected row and **Download results CSV**
for the search across all sample sizes. The CLI's `--csv` writes the full
table to standard output.

Use `--design-csv` for the same two-line handoff as **Download design CSV**,
including with `--input`. If the search falls short, the CSV contains the
best candidate with `meets_target=false` and the command exits with status 1.
For a membership renewal pilot, export the selected design for the scheduling sheet.

```sh
node bin/countpower.js binomial --p0 0.18 --p1 0.30 --power 0.85 --max 160 --design-csv
```

```csv
model,direction,population_size,null_value,alternative_value,nominal_alpha,target_power,max_sample_size,sample_size,critical_count,comparison,attained_alpha,power,meets_target,attained_alpha_comparison
binomial,greater,,0.18,0.30,0.05,0.85,160,90,23,>=,0.046387308853340074,0.8500460690297578,true,below
```

```sh
node bin/countpower.js lot --size 120 --k0 12 --k1 24 --csv
```

To save the same output to a file, redirect it.

```sh
node bin/countpower.js lot --size 120 --k0 12 --k1 24 --csv > power-by-size.csv
```

The row for n = 47 is line 48, counting the header.

```csv
hypergeometric,greater,120,12,24,0.05,0.80,120,47,8,>=,0.041919173501238825,0.8120321153151056,true,true,false,false,true,0.2.2,1,below
```

| Fields | Meaning |
| --- | --- |
| `model`, `direction` | `binomial` or `hypergeometric` and `greater` or `less`. |
| `population_size`, `null_value`, `alternative_value` | Lot size and two whole-lot counts. For binomial trials, the lot size is blank and the inputs are probabilities. |
| `nominal_alpha`, `target_power`, `max_sample_size` | Requested thresholds and search limit. |
| `sample_size`, `critical_count`, `comparison` | Sample size and inclusive cutoff. Blank cutoff and comparison mean no result can reject the null. |
| `attained_alpha`, `power` | Modeled probabilities from 0 to 1. |
| `meets_target`, `attained_alpha_comparison` | Exact verdict and exact comparison with nominal alpha (`below` or `equal`). |
| `first_meeting`, `selected_design` | In the full table, mark the first qualifying row and the result shown to the user. If the search falls short, the highest-power row has `selected_design=true` and `meets_target=false`. |
| `attained_alpha_rounded_endpoint`, `power_rounded_endpoint` | In the full table, `true` means the exact probability is greater than 0 and less than 1, and rounds to 0 or 1 in the CSV. |
| `engine_version`, `csv_schema_version` | In the full table, report the declared engine and column-layout versions. See [Run a fixed source revision](#run-a-fixed-source-revision) to reproduce an export. |

Use `meets_target` to see whether power reaches the target. The tool uses
exact fractions for that decision and rounds the probabilities shown on
screen and in the CSV. The browser shows the decision in the result summary
and for each sample size.

## Replay a saved design

Use **Save design JSON** after calculating. Open that file with **Open
design JSON** or pass it to the CLI. Both calculate the same design from
the same file. The browser accepts files up to 16 KiB.

```sh
node bin/countpower.js --input examples/custom-design.json
```

```text
Target power met. Sample size: 25.
Reject the null if the sample has 4 or fewer marked items.
Hypergeometric model with lot size 60, null boundary k0 = 18, and planning alternative k1 = 8.
Power: 0.81591 (target 0.80). Attained significance level: 0.0412459 (limit 0.05).
Use --csv for results by sample size.
```

Use `--input -` to read design JSON from standard input.

Add `--csv` and redirect the output to save the full search.

```sh
node bin/countpower.js --input examples/custom-design.json --csv > lower-count.csv
node bin/countpower.js --input examples/custom-binomial.json --csv > response.csv
```

The selected design is on line 26 of `lower-count.csv`.

```csv
hypergeometric,less,60,18,8,0.05,0.80,45,25,4,<=,0.041245936924550836,0.8159100337510148,true,true,false,false,true,0.2.2,1,below
```

The [lower-count example](../examples/custom-design.json) takes 25 items
from a lot of 60 and rejects at 4 or fewer marked items. The two tails can
be checked with `phyper(4, 18, 42, 25)` and `phyper(4, 8, 52, 25)`.
The [binomial example](../examples/custom-binomial.json) reproduces the
survey result above.

Save the design as a UTF-8 JSON file with the keys below. The tool rejects
unknown or repeated keys. Use up to 12 decimal places for probabilities.
To keep trailing zeros in the CSV, write the probability in quotes, such as
`"0.050"`.

| JSON key | Type and allowed values |
| --- | --- |
| `schemaVersion` | Optional integer `1`. |
| `model`, `direction` | `binomial` or `hypergeometric` and `greater` or `less`. |
| `populationSize` | Whole lot size from 1 to 1,000,000. Include only for the finite-lot model. |
| `nullValue`, `alternativeValue` | Whole-lot counts or independent-trial probabilities. The alternative must be strictly on the selected side of the null boundary. |
| `alpha`, `targetPower` | Probabilities with 0 < alpha < 1 and 0 < target power <= 1. |
| `maxSampleSize` | Integer from 1 to 500, bounded by the lot size for a finite lot. |

## Plan a test for a finite lot

For sampling without replacement from a finite lot, give the lot size and the two counts in the whole lot.

```sh
node bin/countpower.js lot --size 120 --k0 12 --k1 24
```

For the same calculation with `npx`, run this command.

```sh
npx github:ByronLi0207/countpower lot --size 120 --k0 12 --k1 24
```

```text
Target power met. Sample size: 47.
Reject the null if the sample has 8 or more marked items.
Hypergeometric model with lot size 120, null boundary k0 = 12, and planning alternative k1 = 24.
Power: 0.812032 (target 0.80). Attained significance level: 0.0419192 (limit 0.05).
Use --csv for results by sample size.
```

The test is one-sided. Its direction follows from whether the rate or count to detect is above or below the null boundary. Choose the sample size before observing outcomes.

When a collections audit has exactly 49 checks booked from a roster of 120
records, use `--sample-size 49` in the lot text summary to check the booked
size directly. Exit status 1 means that size falls short of the power target.

```sh
node bin/countpower.js lot --size 120 --k0 12 --k1 24 --sample-size 49
```

```text
Fixed sample size: 49. Target power not met.
Reject the null if the sample has 9 or more marked items.
Hypergeometric model with lot size 120, null boundary k0 = 12, and planning alternative k1 = 24.
Power: 0.724724 (target 0.80). Attained significance level: 0.0132796 (limit 0.05).
Use --max 49 --csv in place of --sample-size for results by sample size.
```

For a permit audit handoff, combine `--sample-size` with `--design-csv` to
export the booked number of reviews as one data row. A quota below the power
target still produces the row with `meets_target=false` and exits with status 1.

```sh
node bin/countpower.js lot --size 120 --k0 12 --k1 24 --sample-size 49 --design-csv
```

```csv
model,direction,population_size,null_value,alternative_value,nominal_alpha,target_power,max_sample_size,sample_size,critical_count,comparison,attained_alpha,power,meets_target,attained_alpha_comparison
hypergeometric,greater,120,12,24,0.05,0.80,49,49,9,>=,0.01327956744184709,0.724724244213838,false,below
```

## Set the test limits

| Option | Meaning | Default |
| --- | --- | --- |
| `--alpha` | significance level | 0.05 |
| `--power` | target power | 0.80 |
| `--max` | largest sample size to check | 500, or the lot size if smaller |
| `--sample-size` | evaluate exactly this many trials or draws in the text summary or a lot design CSV | |
| `--csv` | write all results by sample size to standard output | |
| `--design-csv` | write the selected result to standard output as one CSV data row | |
| `--input` | read design JSON from a file or use `-` for standard input | |
| `--per-week` | expected enrollments per week as a positive whole number, for the binomial text summary | |

Tests check at most 500 draws. Finite lots can contain up to 1,000,000 items. In a search, exit status 1 means no sample size met the target, including in CSV output. The search summary shows the best candidate within the limit. Exit status 2 means an input error.

For example, set the target power to 0.90 and check up to 120 draws.

```sh
npx github:ByronLi0207/countpower binomial --p0 0.20 --p1 0.40 --alpha 0.05 --power 0.90 --max 120
```

```text
Target power met. Sample size: 47.
Reject the null if the sample has 15 or more occurrences of the counted event.
Binomial model with null boundary p0 = 0.20 and planning alternative p1 = 0.40.
Power: 0.901226 (target 0.90). Attained significance level: 0.0366369 (limit 0.05).
Use --csv for results by sample size.
```

For `--p0`, `--p1`, `--alpha`, and `--power`, you can copy percentage values
such as `24.5%` from a worksheet. In a binomial text summary, `--per-week`
rounds the required enrollment time up to whole weeks when the design meets
target power. Use the expected number of trials you will enroll each week.

For a claims routing pilot, the agreed ceiling for manual reassignments is
24.5%, the planning rate is 14.5%, and 45 claims enter the pilot each week.
Apply the cutoff once after collecting the full sample.

```sh
node bin/countpower.js binomial --p0 '24.5%' --p1 '14.5%' --alpha '5%' --power '80%' --per-week 45
```

```text
Target power met. Sample size: 100.
Reject the null if the sample has 17 or fewer occurrences of the counted event.
Binomial model with null boundary p0 = 0.245 and planning alternative p1 = 0.145.
Power: 0.805645 (target 0.8). Attained significance level: 0.0477591 (limit 0.05).
Estimated enrollment: 3 weeks at 45 trials per week.
Use --csv without --per-week for results by sample size.
```

Use `--sample-size` with explicit binomial parameters to check a booked review
quota, such as 120 support accounts with a seven-day repeat-contact boundary of
30% and a planning rate of 20%. Exit status 1 means the quota misses the
target power.

```sh
node bin/countpower.js binomial --p0 '30%' --p1 '20%' --sample-size 120
```

```text
Fixed sample size: 120. Target power not met.
Reject the null if the sample has 27 or fewer occurrences of the counted event.
Binomial model with null boundary p0 = 0.3 and planning alternative p1 = 0.2.
Power: 0.790211 (target 0.80). Attained significance level: 0.0424797 (limit 0.05).
Use --max 120 --csv in place of --sample-size for results by sample size.
```

## Set a rule for one lot

Enter AQL and LTPD as decimal fractions or use a percent sign on either value.
Add `--percent` to read bare values as percentage points. Producer and consumer
risk limits use decimal fractions and default to 0.05 and 0.10.

```sh
node bin/countpower.js acceptance --size 31 --percent --aql 1.0 --ltpd 5%
```

For the same calculation with `npx`, run this command.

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

## Set a rule for independent trials

Leave out the lot size to plan for independent trials.

```sh
node bin/countpower.js acceptance --aql 0.01 --ltpd 0.05
```

This `npx` example sets the same risk limits explicitly with `--alpha` and `--beta`.

```sh
npx github:ByronLi0207/countpower acceptance --aql 0.01 --ltpd 0.05 --alpha 0.05 --beta 0.10
```

```text
Plan meets both risk limits.
Sample 132 items. Accept the lot if at most 3 sampled items are defective.
Risk of rejecting at AQL (1% defective): 4.4252506%.
Risk of accepting at LTPD (5% defective): 9.9228304%.
Use --details for inputs and acceptance probabilities.
```

## See how a plan was calculated

Use `--details` to show the inputs and the probability of acceptance at
each quality level.

```sh
npx github:ByronLi0207/countpower acceptance --size 31 --aql 0.01 --ltpd 0.05 --details
```

```text
Plan meets both risk limits.
Sample 21 items. Accept the lot only if none of the sampled items are defective.
Risk of rejecting at AQL (0/31 defective, 0%): 0%.
Risk of accepting at LTPD (2/31 defective, 6.45%): 9.6774194%.
Model: hypergeometric
Lot size: 31
AQL 0.01, LTPD 0.05, alpha 0.05, beta 0.10
point,defective_fraction,defective_count,acceptance_probability
AQL,0,0,1
Midpoint,0.032258065,1,0.32258065
LTPD,0.064516129,2,0.096774194
```

## Plan several lots at once

Save a UTF-8 CSV with one plan per row. Use one header per field. Header case
and surrounding spaces do not matter.

| Field | Accepted headers | Required? | Example |
| --- | --- | --- | --- |
| AQL | `aql`, `AQL %` | Yes | `0.01` or `1%` |
| LTPD | `ltpd`, `LTPD %` | Yes | `0.05` or `5%` |
| Total pieces in the lot | `Lot Size`, `lot_size`, `Received Qty` with `--received-qty` | For a shipment | `"1,200"` |
| Producer risk limit | `Producer Risk`, `producer_risk`, `alpha`, `Producer Risk %` | Optional | `0.05` or `5%` |
| Consumer risk limit | `Consumer Risk`, `consumer_risk`, `beta`, `Consumer Risk %` | Optional | `0.10` or `10%` |
| Part | `part`, `Item` | Optional | `M8 flange bolt` |
| Lot ID | `Lot ID`, `lot_id`, `Lot Number` | Optional | `FB-261210-07` |

In `AQL` and `LTPD`, enter decimal fractions or add a percent sign to each
percentage. With `--percent` or a percent header (`AQL %` or `LTPD %`, with or
without the space), a bare number such as `0.65` means 0.65%. In CSV risk
columns, use a decimal fraction or a percent suffix. When the standard risk
column is absent, `Producer Risk %` or `Consumer Risk %` also accepts bare
percentage points. A blank risk uses its default. Use a decimal point and
quote any number with thousands separators, such as `"1,200"`.

Enter the shipment's total pieces in `Lot Size`. Add `--received-qty` when
`Received Qty` gives that total. For independent trials without a lot-size
column, omit `--received-qty`. `Lot Size`, `AQL`, `LTPD`, `Part` and `Lot ID`
take precedence over their export aliases. A value in `Quantity`, `Qty`,
`Received Quantity`, `Received Qty (pcs)` or `Lot Size (pcs)` prompts for a
lot size if one is missing. For independent trials, leave the lot size and
quantity cells blank or omit them. The tool names the source columns it uses
when adapting an export.

Run from the cloned repository root. [The example](../examples/receiving-lots.csv) uses two synthetic shipments.

```sh
node bin/countpower.js acceptance --input examples/receiving-lots.csv
```

For a recurring digital proofing policy, save the following as `accessibility-policy.csv`
and draw independent checks from the work stream.

```csv
Part,AQL,LTPD,Producer Risk %,Consumer Risk %
"Navigation, e-book",1%,5%,2.5,7.5
```

```sh
node bin/countpower.js acceptance --input accessibility-policy.csv --csv
```

```csv
status,part,lot_id,input_line,lot_size,sample_size,acceptance_number,aql_defective_count,producer_risk,ltpd_defective_count,consumer_risk
met,"Navigation, e-book",,2,,194,5,,0.013991850708205357,,0.0741384132000683
```

For a UTF-8 tab-separated export, use `--tsv` with `--input` or `--input -`.
Use the same headers and decimal formats, quote text containing tabs or line breaks,
and double quotes inside quoted fields. The `--csv` option writes comma-separated results.

Run this example from the clone to prepare two label lots for a weekly purchase-order review.

```sh
printf '%b\n' \
  'Part\tLot Number\tReceived Qty\tAQL %\tLTPD %\tPO Number\tSupplier' \
  'Berry label, 170 g\t000240\t240\t0.65\t6.5%\t00080211\tSupplier 004' \
  'Salad sleeve, 350 g\t000800\t800\t0.5\t2%\t00080213\tSupplier 008' > label-receipts.tsv
node bin/countpower.js acceptance --input label-receipts.tsv --tsv --received-qty --max 75 --csv
```

```csv
status,part,lot_id,input_line,lot_size,sample_size,acceptance_number,aql_defective_count,producer_risk,ltpd_defective_count,consumer_risk,PO Number,Supplier
met,"Berry label, 170 g",000240,2,240,53,1,1,0,16,0.09427774043256792,00080211,Supplier 004
infeasible,"Salad sleeve, 350 g",000800,3,800,,,4,,16,,00080213,Supplier 008
```

### Read lots from standard input

Use `--input -` to read the same CSV from standard input.

```sh
node bin/countpower.js acceptance --input - < examples/receiving-lots.csv
```

Both commands print the same plans.

```text
Plan meets both risk limits (CSV line 2).
Sample 128 items. Accept the lot if at most 3 sampled items are defective.
Risk of rejecting at AQL (12/1200 defective, 1%): 3.0981159%.
Risk of accepting at LTPD (60/1200 defective, 5%): 9.9499582%.
Use --details for inputs and acceptance probabilities.

Plan meets both risk limits (CSV line 3).
Sample 296 items. Accept the lot if at most 3 sampled items are defective.
Risk of rejecting at AQL (4/800 defective, 0.5%): 1.8502512%.
Risk of accepting at LTPD (16/800 defective, 2%): 9.9440249%.
Use --details for inputs and acceptance probabilities.
```

### Export acceptance plans to a receiving sheet

Use `--csv` to export calculated risks, one row per specification. The search
checks up to 5,000 items or the lot size if smaller. Use `--max` to lower the limit.

```sh
node bin/countpower.js acceptance --input examples/receiving-lots.csv --max 150 --csv
```

```csv
status,part,lot_id,input_line,lot_size,sample_size,acceptance_number,aql_defective_count,producer_risk,ltpd_defective_count,consumer_risk
met,M8 flange bolt,FB-261210-07,2,1200,128,3,12,0.030981159010953867,60,0.09949958188048064
infeasible,EPDM seal,ES-261210-14,3,800,,,4,,16,
```

The export keeps optional `part` and `lot_id` values and appends any `Supplier`,
`PO` or `PO Number` columns in input order. Other extra columns are ignored.
Match by a unique `lot_id`, such as `FB-261210-07`, when copying a plan back to
the receiving sheet.
Without an ID, `input_line` tells you where the lot starts in the original CSV.
It counts from the first line of the file, including blank lines and line breaks
inside cells.
Risks are decimal fractions. The lot size and defect counts are blank for the binomial model.
The sample size, acceptance number and risks are blank when no plan meets both limits within the search.
Exit status 1 means at least one plan fell short, as in this export. Exit status 2 means an input error.
Add `--details` to print the inputs and acceptance probabilities to standard error while keeping standard output as CSV.

Use the [ERP receiving example](../examples/receiving-erp.csv) to read percentage
headers and keep the purchase order number. The source column message goes to
standard error.

```sh
node bin/countpower.js acceptance --input examples/receiving-erp.csv --received-qty --csv
```

```text
Input columns used: AQL="AQL %", LTPD="LTPD %", lot size="Received Qty", part="Item", lot ID="Lot Number".
```

```csv
status,part,lot_id,input_line,lot_size,sample_size,acceptance_number,aql_defective_count,producer_risk,ltpd_defective_count,consumer_risk,PO Number
met,SEAL-8,000031,2,31,21,0,0,0,2,0.0967741935483871,PO-1042
met,GASKET-2,000240,3,240,53,1,1,0,16,0.09427774043256792,PO-1043
```

## Write an incoming inspection sheet

From the cloned repository root, use [the example CSV](../examples/receiving-handoff.csv)
with two synthetic receipts. Give `--handoff` a new `.md` path for a short
table for receiving staff or a new `.csv` path for the receiving records and
plan inputs. Both formats show the sample size and decision counts for ready lots.

```sh
node bin/countpower.js acceptance --input examples/receiving-handoff.csv --max 180 --handoff inspection.csv
```

```text
1 lot ready. 1 lot on hold. Sample 128 pcs from ready lots.
Inspection sheet written to "inspection.csv".
```

Use this command to write the short table.

```sh
node bin/countpower.js acceptance --input examples/receiving-handoff.csv --max 180 --handoff inspection.md
```

Sample cap: 180 pcs per lot. Sample and defect counts are in pieces.
For ready lots, draw a random sample without replacement and apply the accept or reject count.
Send held lots to a quality supervisor. A minimum above the cap needs approval.
A blank minimum for a held lot means no plan met both risk limits through 5,000 pieces or the lot size, whichever is smaller.

| Inspection Lot | Spec Revision | Status | Random Sample | Accept At Most | Reject At Least | Minimum Sample | Extra Sample Above Cap |
| --- | --- | --- | --- | --- | --- | --- | --- |
| L2611-001 | Rev 2 | Ready | 128 | 3 | 4 |  |  |
| L2611-002 | Rev 3 | Hold |  |  |  | 296 | 116 |

Use one row per lot with a unique lot ID in all receiving reports. The tool
ignores spaces around the ID when checking for duplicates. Give each row an
`Inspection Lot`, `Received Qty (pcs)`, `AQL` and `LTPD`. `Lot ID`, `Lot Number`,
`Receipt Line` and `Receipt Line Number` also identify the lot. `Lot Size`,
`Lot Size (pcs)`, `Received Quantity [EA]` and `Received Quantity (EA)` also
give the lot size in pieces. If both forms are present, `--handoff` and
`--dock-summary` use the existing lot ID and quantity columns ahead of the
receiving export aliases.

Rates and risk limits are decimal fractions, such as `0.05` for 5%. Use
`Producer Risk` and `Consumer Risk` or the usual `alpha` and `beta` columns.
Blank risks use the usual defaults.
If the input includes `Inspection Instruction`, the sheet copies it as written
next to `Inspection Lot`. A wholly blank instruction column is omitted. The CSV
also carries `PO Number`, `Supplier Batch`, `Receiving Dock`, `Spec Revision`,
`Part` and `Receipt Date` when present. Use `Part Number` or `SKU` for `Part`
and `Spec Version` for `Spec Revision`. Dates pass through as written, such as
`2026-11-01` and `11/01/2026`. Header case and extra spaces are ignored.

`--max` is the largest sample you allow per lot. A lot is ready if a plan fits
within that cap and meets both risk limits. Otherwise, the lot is on hold. The
command writes the sheet and exits with status 1 if any lot is on hold.

The Markdown sheet lists the sample cap, units and tool version above the table.
In the CSV example, `Sample Cap (pcs)` is `180` for both lots. The cap defaults
to `5000` when `--max` is omitted. The CSV omits columns that are blank across
all rows and uses UTF-8 with a byte-order mark for Excel. To keep leading zeros
and date spelling in Excel, import the CSV with
**From Text/CSV** and set those columns to **Text**. [Excel CSV import guide](https://support.microsoft.com/en-us/excel/get-started/import-or-export-text-txt-or-csv-files)

### Include work instructions

The [receiving example](../examples/receiving-instructions.csv) contains four
synthetic lots for two docks. Its instructions and identifiers are sample data.
Use the instruction from the applicable part and spec revision in your export.

```sh
node bin/countpower.js acceptance --input examples/receiving-instructions.csv --max 180 --handoff inspection-with-instructions.md
```

```text
3 lots ready. 1 lot on hold. Sample 348 pcs from ready lots.
Inspection sheet written to "inspection-with-instructions.md".
```

The table starts with these rows.

| Inspection Lot | Inspection Instruction | Spec Revision | Status | Random Sample | Accept At Most | Reject At Least | Minimum Sample | Extra Sample Above Cap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| IQ-2611-001 | WI-104 §3: Check threads with an M8 go/no-go gauge | Rev 2 | Ready | 125 | 3 | 4 |  |  |
| IQ-2611-002 | WI-318 §2, Shore A 65–75 | Rev 3 | Hold |  |  |  | 296 | 116 |

### Plan work by receiving dock

Add `Receiving Dock` and `Check (s/pc)` to each lot. Check time is the number
of seconds to inspect one piece. Use a decimal point for fractions. For each
dock, **Direct Check Time** adds up the sample size times the seconds per
piece for each ready lot. The report shows the total sample pieces and rounds
the time to two decimal places in hours. It counts held lots separately.

```sh
node bin/countpower.js acceptance --input examples/receiving-instructions.csv --max 180 --dock-summary dock-summary.md
```

```text
3 lots ready. 1 lot on hold. Sample 348 pcs from ready lots.
Dock summary written to "dock-summary.md".
```

| Receiving Dock | Sample (pcs) | Direct Check Time (hours) | Lots on Hold |
| --- | --- | --- | --- |
| Dock A | 253 | 1.56 | 0 |
| Dock B | 95 | 1.19 | 1 |

Use a new `.csv` path to open the same four columns in Excel. The command
writes the report and exits with status 1 if any lot is on hold.

### Review a weekly plan for sign-off

The [weekly receiving CSV](../examples/receiving-week.csv) has 72 synthetic
lots across three docks. It includes PO and batch IDs, part numbers, spec
revisions, quantities in pieces and check times in seconds per piece.
Use `--handoff` for the sign-off CSV. Add `--dock-summary` with its own new
path to get both reports from the same input and cap.

```sh
node bin/countpower.js acceptance --input examples/receiving-week.csv --max 180 --handoff week-handoff.csv --dock-summary week-docks.md
```

```text
69 lots ready. 3 lots on hold. Sample 6927 pcs from ready lots.
Inspection sheet written to "week-handoff.csv".
Dock summary written to "week-docks.md".
```

For each ready lot, `Producer Risk At AQL (fraction)` is the chance of rejecting
at AQL, and `Consumer Risk At LTPD (fraction)` is the chance of accepting at
LTPD. Compare them with the risk limits on the same row. The example keeps PO
`0019700` on lot `IQ-DEMO-001`, with a sample of 98, an accept count of 2,
and risks of about 0.028253 and 0.099555. Held lots have blank risks. Lot
`IQ-DEMO-008` needs at least 215 pieces, which is 35 above the 180-piece cap.

The dock report shows the direct check time for ready lots.

| Receiving Dock | Sample (pcs) | Direct Check Time (hours) | Lots on Hold |
| --- | --- | --- | --- |
| Dock A | 2291 | 35.70 | 1 |
| Dock B | 2421 | 37.63 | 1 |
| Dock C | 2215 | 34.36 | 1 |

The command exits with status 1 because three lots are on hold. Both reports
are ready to use. Choose a new name for each report when you rerun the command.

## Refresh sign-off and plan dock work

The [sample receiving export](../examples/receiving-schedule.csv) has six
synthetic hardware lots with their inspection specs already joined. Use one
row per lot. `Receipt Line` can give the inspection lot ID and
`Received Quantity [EA]` gives the lot size in pieces. Quote numbers with
thousands separators, such as `"1,250"`. Enter rates as decimal fractions.

### Keep the same sign-off columns

```sh
node bin/countpower.js acceptance --input examples/receiving-schedule.csv --max 150 --signoff signoff.csv
```

```text
5 lots ready. 1 lot on hold. Sample 475 pcs from ready lots.
Sign-off CSV written to "signoff.csv".
```

The UTF-8 CSV has 21 columns in a fixed order. `Minimum Sample (pcs)` and
`Extra Sample Above Cap (pcs)` stay in the header when every lot is ready.
Lot `GRN-DEMO-001` keeps PO `00052020` and spec `Rev 4`. It needs 89 pieces
and accepts at most 2 defective pieces. The consumer risk is about 0.095673.
Lot `GRN-DEMO-003` is on hold. It needs at least 215 pieces, 65 above the cap.

For Power Query, use **From Text/CSV** with type detection turned off. Keep
lot, PO, batch, part and receipt date as text to preserve their spelling.
Assign number types to sample sizes and risks before using them in formulas.
Archive last week's CSV first if the query reads a fixed path.
[Power Query Text/CSV guide](https://learn.microsoft.com/en-us/power-query/connectors/text-csv)

### Plan staffing by day and dock

Give each lot a `Receipt Date`, `Receiving Dock` and `Check (s/pc)`.
Use `Receiving Date` only if the `Receipt Date` header is absent.
Use dates such as `2026-12-07`, `2026/12/7` or `12/7/2026`. When the year
comes last, the month comes first, so `7/12/2026` means July 12. Month-first
dates also take hyphens. For a day-first export, pass `--date-order day-first`
or use `YYYY-MM-DD` in the source. `--date-order month-first` explicitly
selects the default order. Put minutes per lot in `Setup (min/lot)` when
available. Missing setup time counts as zero. The report adds up check and
setup time for ready lots and lists held lots separately.

```sh
node bin/countpower.js acceptance --input examples/receiving-schedule.csv --max 150 --daily-dock-summary daily-docks.md
```

| Receipt Date | Receiving Dock | Sample (pcs) | Check Time (hours) | Setup Time (hours) | Lots on Hold |
| --- | --- | --- | --- | --- | --- |
| 2026-12-07 | Dock A | 169 | 1.88 | 0.18 | 0 |
| 2026-12-07 | Dock B | 0 | 0.00 | 0.00 | 1 |
| 2026-12-08 | Dock A | 117 | 1.76 | 0.00 | 0 |
| 2026-12-08 | Dock B | 189 | 3.19 | 0.28 | 0 |

Use a `.csv` path to load the summary in a spreadsheet.

Save this sample depot export as `depot-receipts.csv`.

```csv
Receipt Line,Received Quantity [EA],AQL,LTPD,Receipt Date,Receiving Dock,Check (s/pc),Setup (min/lot)
RAIL-0701,265,1%,5%,07/12/2026,Bay 2,42,6
RAIL-0702,400,0.5%,2%,07/12/2026,Bay 3,49,7
RAIL-0801,315,1%,6%,08/12/2026,Bay 2,48,5
```

```sh
node bin/countpower.js acceptance --input depot-receipts.csv --max 150 --daily-dock-summary staffing.csv --date-order day-first
```

```csv
Receipt Date,Receiving Dock,Sample (pcs),Check Time (hours),Setup Time (hours),Lots on Hold
2026-12-07,Bay 2,89,1.04,0.10,0
2026-12-07,Bay 3,0,0.00,0.00,1
2026-12-08,Bay 2,80,1.07,0.08,0
```

### Send work orders by dock

Give each lot a `Receiving Dock`, `Part` (or `Part Number` or `SKU`),
`Spec Revision` and `Inspection Instruction`. To group work orders by date
and dock, give every lot a `Receipt Date` or `Receiving Date`. The command
uses `Date` only if neither receipt date header is present. Check the terminal
output or the Markdown file for the column used. Omit all three date headers
to group work orders by dock alone.

Use `YYYY-MM-DD` to make the date order clear. Work orders also accept dates
with slashes or hyphens and a four-digit year. With the year last, use
`--date-order day-first` for dates such as `13/12/2026` and
`--date-order month-first` for dates such as `12/10/2026`. The flag sets the
order for every year-last date in the selected column, with either slashes or
hyphens. Without it, the command stops on day-first dates and dates with two
possible meanings, even if another row uses an unambiguous date.

```sh
node bin/countpower.js acceptance --input examples/receiving-schedule.csv --max 150 --dock-work-orders dock-work-orders.md --date-order month-first
```

```text
5 lots ready. 1 lot on hold. Sample 475 pcs from ready lots.
Grouped by date from column "Receipt Date".
Dock work orders written to "dock-work-orders.md".
```

The Markdown file sorts dated sections by date, then by dock, so `Dock 9`
comes before `Dock 10` on the same day. Send the section for each shift to
the receiving team. The file keeps the inspection lot, part and
spec revision as entered. The file lists the input name, tool version,
sample cap and units once at the top. In the example, sample and defect
counts are in pieces and the cap is 150 pieces per lot.

The first section is headed `2026-12-07 - Dock A` and starts with these rows.

| Inspection Lot | Part | Spec Revision | Inspection Instruction | Random Sample | Accept At Most | Reject At Least |
| --- | --- | --- | --- | --- | --- | --- |
| GRN-DEMO-001 | BLT-M8 | Rev 4 | WI-104: Check M8 threads with a go/no-go gauge | 89 | 2 | 3 |
| GRN-DEMO-002 | NUT-M6 | Rev 2 | WI-120: Check M6 threads with a go/no-go gauge | 80 | 2 | 3 |

Under `2026-12-07 - Dock B`, the `Lots on hold` table gives the supervisor
the lot to review.

| Inspection Lot | Part | Spec Revision |
| --- | --- | --- |
| GRN-DEMO-003 | WSH-08 | Rev 3 |

Each command writes its report and exits with status 1 when a lot is on hold.
Choose a new output name each time.

### Merge receiving and inspection exports

Use [the receipt export](../examples/receiving-merge-receipts.csv) and
[the spec export](../examples/receiving-merge-specs.csv) to practice. Both
files are synthetic. Use one row per receipt and one spec per part and
revision. The join matches both fields as written, including leading zeros.

In Excel Power Query, create a blank query called `ReceivingMerge`. Paste
this code into the Advanced Editor and set both paths to your local CSVs.
Keep your export headers as shown in the examples. The query reads the
cells as text to keep PO numbers and revisions such as `00084200` and `04`.
[Power Query editor guide](https://learn.microsoft.com/en-us/power-query/share-query)

```powerquery
let
    ReadCsv = (path as text) as table =>
        let
            Csv = Csv.Document(File.Contents(path), [Delimiter = ",", Encoding = 65001, QuoteStyle = QuoteStyle.Csv]),
            Headers = Table.TransformColumnNames(Table.PromoteHeaders(Csv), each Text.Lower(Text.Trim(_), "en-US")),
            Rows = Table.SelectRows(Headers, each List.AnyTrue(List.Transform(
                Record.FieldValues(_), (cell) => cell <> null and Text.Trim(cell) <> "")))
        in
            Table.TransformColumnTypes(Rows, List.Transform(Table.ColumnNames(Rows), each {_, type text})),
    Receipts = ReadCsv("C:\work\countpower\examples\receiving-merge-receipts.csv"),
    Specs = Table.SelectRows(ReadCsv("C:\work\countpower\examples\receiving-merge-specs.csv"),
        each not List.ContainsAny(List.Transform({[part number], [spec revision]}, Text.Trim), {null, ""})),
    Keys = {"part number", "spec revision"},
    Joined = Table.NestedJoin(Receipts, Keys, Specs, Keys, "Spec", JoinKind.LeftOuter)
in
    Table.AddColumn(Joined, "Spec Matches", each Table.RowCount([Spec]), Int64.Type)
```

Create another blank query called `AcceptanceInput`. Export its table.
Rates such as `0.5%` become decimal text such as `0.005`. Use a decimal
point and up to 12 decimal places for fractions or 10 for percentages.

```powerquery
let
    SpecFields = {"aql", "ltpd", "check (s/pc)", "setup (min/lot)", "inspection instruction"},
    Matched = Table.SelectRows(ReceivingMerge, each [Spec Matches] = 1),
    Expanded = Table.ExpandTableColumn(Matched, "Spec", SpecFields),
    Rate = (value as nullable text) as nullable text =>
        let
            Raw = Text.Trim(value),
            IsPercent = Raw <> null and Text.EndsWith(Raw, "%"),
            Digits = if IsPercent then Text.Trim(Text.Start(Raw, Text.Length(Raw) - 1)) else "",
            Parts = Text.Split(Digits, ".")
        in
            if not IsPercent then Raw
            else if Digits <> Text.Select(Digits, {"0".."9", "."}) or List.Count(Parts) > 2
                or (List.Count(Parts) = 2 and Text.Length(Parts{1}) > 10)
            then error "Enter a percentage like 0.5% with at most 10 decimal places."
            else Number.ToText(Percentage.From(Raw, "en-US"), "0.############", "en-US")
in
    Table.TransformColumns(Table.RemoveColumns(Expanded, {"Spec Matches"}),
        {{"aql", Rate, type text}, {"ltpd", Rate, type text}})
```

Create a third query called `SpecReview` and load it on its own sheet.
Zero matches means the spec is missing. More than one means the spec table
has duplicate keys. Send these receipt lines to quality for review before
dispatch. In the sample, `BLT-M8` exists, but revision `06` is missing.

```powerquery
Table.SelectColumns(Table.SelectRows(ReceivingMerge, each [Spec Matches] <> 1),
    {"receipt line", "part number", "spec revision", "Spec Matches"})
```

| Receipt Line | Part Number | Spec Revision | Spec Matches |
| --- | --- | --- | --- |
| JOIN-DEMO-004 | BLT-M8 | 06 | 0 |

Load `AcceptanceInput` on a sheet and save a copy of that active sheet as
`incoming-week.csv` with **CSV UTF-8 (Comma delimited)**. Check that the
header uses commas. Keep the Excel workbook and replace the two source
files at the same paths each week. Use **Refresh All**, check `SpecReview`,
and export the fresh input. [Excel CSV export guide](https://support.microsoft.com/en-us/excel/get-started/import-or-export-text-txt-or-csv-files)

Save the example export to the cloned repository root, then run this command
from that directory.

```sh
node bin/countpower.js acceptance --input incoming-week.csv --max 150 --signoff joined-signoff.csv
```

```text
2 lots ready. 1 lot on hold. Sample 169 pcs from ready lots.
Sign-off CSV written to "joined-signoff.csv".
```

The sign-off keeps PO `00084200` and revision `04` on lot
`JOIN-DEMO-001`. It calls for 89 pieces and accepts at most 2 defective
pieces. `JOIN-DEMO-003` needs 215 pieces, so it is on hold.

## Use the calculator in a browser

[Open the calculator](https://byronli0207.github.io/countpower/) to plan a test and plot power by sample size.

## Run the calculator locally

Start the calculator on a free port.

```sh
npm start -- 0
```

Open the address it prints. The port number varies.

```text
CountPower is available at http://127.0.0.1:64436/
```

Use `npm start` for port 4173.

```text
CountPower is available at http://127.0.0.1:4173/
```

Any web server can serve the `site/` folder.

## Run a fixed source revision

To reproduce an export, save the commit ID with it. The same version number
can appear on several commits. In `npx github:ByronLi0207/countpower#<commit>`,
replace `<commit>` with that ID. To find the commit of a clone, run this in
its root.

```sh
git rev-parse HEAD
```

## Use from JavaScript

Save this as `design.mjs` in the cloned repository root.

```js
import { analyzeDesign } from "./site/power.js";

const design = analyzeDesign({
  model: "binomial", direction: "greater",
  nullValue: "0.20", alternativeValue: "0.40",
  alpha: "0.05", targetPower: "0.80", maxSampleSize: 120,
});
console.log(design.firstMeeting);
```

```sh
node design.mjs
```

```text
{
  sampleSize: 35,
  criticalCount: 12,
  achievedAlpha: 0.034357400695492944,
  power: 0.8048254965693624,
  meetsTarget: true
}
```

## For maintainers

### Probability calculations

The engine sums exact integer weights with a common denominator. For a
binomial `p = a/b`, the denominator is `b^n` and the weight at `k` is
`choose(n, k) a^k (b-a)^(n-k)`. For a finite lot, the denominator is
`choose(N, n)` and the weight is `choose(K, k) choose(N-K, n-k)`.
Threshold and ranking decisions compare exact fractions. The engine rounds
probability results to IEEE 754 binary64 for display and CSV export. The
tests compare both tails against base R and check exact boundary cases.

### Release history

Engine version `0.2.2` spans multiple commits. The `v0.2.2` tag predates the CLI.

### Run browser tests

For browser tests, run `npm ci`, install the [Playwright browsers](https://playwright.dev/docs/browsers), then run `npm run test:browser`.

With Chrome already installed, use it for the desktop and phone projects.

```sh
COUNTPOWER_BROWSER_CHANNEL=chrome npm run test:browser -- --project=chromium --project=phone
```

[binomial]: https://stat.ethz.ch/R-manual/R-devel/library/stats/html/Binomial.html
[hypergeometric]: https://stat.ethz.ch/R-manual/R-devel/library/stats/html/Hypergeometric.html
[nist]: https://www.itl.nist.gov/div898/handbook/pmc/section2/pmc22.htm
