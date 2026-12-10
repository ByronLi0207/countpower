# Statistical method

Let X be the count of successes in a fixed sample of n. A success can be a
defective item or any other outcome you decide to count before sampling.

- For independent trials with a common success probability p, use the
  binomial model.
- For a lot of N items with K marked items, use the hypergeometric model.
  Draw a simple random sample without replacement.

For a greater alternative, reject when X >= c at the smallest cutoff c
whose inclusive upper tail at the null boundary is at most alpha. For a
less alternative, use the largest c whose inclusive lower tail is at most
alpha and reject when X <= c. The boundary gives the worst-case false
rejection probability for the composite null. For example, the boundary
for p <= p0 is p0.

Attained alpha is the chance of rejection at the null boundary. Power is
the chance of rejection at the planning alternative. An empty rejection
region gives both probabilities zero. A cutoff outside the null support
can still have power. A census can distinguish different whole-lot counts
with attained alpha zero and power one.

Choose n before seeing outcomes and apply the cutoff once. With p = 0.50
and alpha = 0.05, the cutoffs are 5 at n = 5 and 7 at n = 8. Checking both
and rejecting on either gives 13 of the 256 equally likely eight-trial
sequences, a false rejection rate of about 5.08%.

The engine checks every size from 1 through the search limit. It chooses
the first size that reaches the target. If none does, it reports the
highest exact power and takes the smaller size on a tie. The integer cutoff
can change as n increases, so power can fall as the sample grows.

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

This base R code checks both searches. Subtracting one from the cutoff in
[pbinom][binomial] or [phyper][hypergeometric] includes the cutoff in the
upper tail. A cutoff of n + 1 gives an empty rejection region.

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

For a finite lot, the two risk points are the greatest whole-lot defective
count at or below AQL and the smallest count at or above LTPD. For a lot of
31, AQL 0.01 and LTPD 0.05 therefore use 0 and 2 defective items. The search
chooses the smallest n for which an acceptance cutoff satisfies both limits.

## CSV reference

Use **Download design CSV** for the selected row and **Download results CSV**
for the search across all sample sizes. The CLI's `--csv` writes the full
table to standard output. For example, from the repository root:

```sh
node bin/countpower.js lot --size 120 --k0 12 --k1 24 --csv > inspection.csv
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
| `attained_alpha_rounded_endpoint`, `power_rounded_endpoint` | In the full table, flag a probability strictly between 0 and 1 that displays as zero or one after conversion. |
| `engine_version`, `csv_schema_version` | In the full table, report the declared engine and column-layout versions. Record the source commit separately. Engine version `0.2.2` is shared by multiple revisions, and tag `v0.2.2` predates the CLI. |

The engine sums exact integer weights on a common denominator. For a
binomial p = a/b, the denominator is b^n and the weight at k is
choose(n, k) a^k (b-a)^(n-k). For a finite lot, the denominator is
choose(N, n) and the weight is choose(K, k) choose(N-K, n-k).
Threshold and ranking decisions compare exact fractions. The displayed
probabilities and CSV numbers are rounded to IEEE 754 binary64, so use
`meets_target` to decide whether power reaches the target. The browser
also shows the decision in the result and by sample size. The included
tests compare both tails against base R and check exact boundary cases.

## Replay a saved design

Use **Save design JSON** after calculating. Open that file with **Open
design JSON** or pass it to the CLI. Both use the same validator and engine.
The browser accepts files up to 16 KiB.

```sh
node bin/countpower.js --input examples/custom-design.json --csv > lower-count.csv
node bin/countpower.js --input examples/custom-binomial.json --csv > response.csv
```

The [lower-count example](../examples/custom-design.json) takes 25 items
from a lot of 60 and rejects at 4 or fewer marked items. The two tails can
be checked with `phyper(4, 18, 42, 25)` and `phyper(4, 8, 52, 25)`.
The [binomial example](../examples/custom-binomial.json) reproduces the
survey result above.

Use a UTF-8 JSON object with an optional leading byte-order mark. Unknown
and duplicate keys are rejected. Integer fields also accept strings of
digits, and the CSV writes them without leading zeros. Use decimal strings
such as `"0.050"` to preserve spelling. Probabilities allow up to 12 decimal
places. Numeric tokens such as `5e-2` must have an exact representation
within that limit.

| JSON key | Type and allowed values |
| --- | --- |
| `schemaVersion` | Optional integer `1`. |
| `model`, `direction` | `binomial` or `hypergeometric` and `greater` or `less`. |
| `populationSize` | Whole lot size from 1 to 1,000,000. Include only for the finite-lot model. |
| `nullValue`, `alternativeValue` | Whole-lot counts or independent-trial probabilities. The alternative must be strictly on the selected side of the null boundary. |
| `alpha`, `targetPower` | Probabilities with 0 < alpha < 1 and 0 < target power <= 1. |
| `maxSampleSize` | Integer from 1 to 500, bounded by the lot size for a finite lot. |

[binomial]: https://stat.ethz.ch/R-manual/R-devel/library/stats/html/Binomial.html
[hypergeometric]: https://stat.ethz.ch/R-manual/R-devel/library/stats/html/Hypergeometric.html
[nist]: https://www.itl.nist.gov/div898/handbook/pmc/section2/pmc22.htm
