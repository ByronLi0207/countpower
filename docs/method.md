# Statistical method

Let X be the count of successes in a fixed sample of n. Choose the meaning of
"success" before designing the test.

- **Binomial.** X has the binomial distribution with parameters n and p. The
  model assumes independent trials with a common success probability.
- **Hypergeometric.** X has the hypergeometric distribution with lot size N,
  integer lot success count K, and sample size n. The model assumes simple
  random sampling without replacement from a lot of fixed composition.

For a greater alternative, the rejection rule is X >= c, where c is the
smallest count in 0 through n whose inclusive upper tail under the null
boundary is at most alpha. For a less alternative, use the largest c whose
inclusive lower tail satisfies the same bound and reject for X <= c. This
chooses the most inclusive one-sided count tail satisfying the bound.
Monotone ordering makes the boundary the
worst-case null for the corresponding one-sided composite null. For example,
in a greater binomial test the null is p <= p0 and the boundary is p0.

An empty rejection region has achieved alpha and power zero. A cutoff outside
the null distribution's support can still have power under the alternative.
At a census, distinct null and alternative counts are distinguishable with
achieved alpha zero and power one. The 500-draw search limit permits a census
for lots of at most 500 items.

At each n, the achieved alpha is the rejection-region probability at the
null boundary. Power is the same probability at the entered point alternative.
Fix n before observing any outcomes. Each cutoff controls alpha for a single
test at its fixed n. Repeatedly checking the audit cutoffs creates additional
chances to reject. For example, at a binomial null of 0.5 and nominal alpha
0.05, the audit gives cutoffs of 5 at n = 5 and 7 at n = 8. Under the null,
checking both and rejecting on either gives 13 of the 256 equally likely
eight-trial sequences, about 5.08%.

The program evaluates every n from 1 through the search cap and reports the
first n with power at least the target. If no candidate meets the target, the
calculator reports the maximum exact power across the same range and keeps
the smaller n on an exact tie. For example, with p0 = 0.05,
p1 = 0.20 and alpha = 0.025, power is about 81.79% at n = 33 and 70.04% at n =
34. The required success count rises from 5 to 6, so a search that assumes power
increases with n can skip a valid design.

Discrete masses are evaluated as exact integer weights on a common
denominator. For p = a/b the binomial denominator is b^n and the weight at k
is choose(n, k) a^k (b-a)^(n-k). The hypergeometric denominator is choose(N, n)
and the weight is choose(K, k) choose(N-K, n-k). The engine forms the top
weight and uses adjacent-mass ratios to sum tails. It uses the same upper-tail
code on failures for a less alternative. Alpha comparisons, target decisions,
and power rankings use integer cross-products, including exact equality.
Probability outputs use the nearest IEEE 754 binary64 value, with ties
rounded to the even significand. These values are used in the plot and CSV.
Endpoint flags identify positive values that round to zero and values below
one that round to one. The browser can show an inequality for a nonendpoint
value that is too close to a threshold or an endpoint for a short percentage.
Near the target line, the plotted point can coincide visually with the line.
Use the exact target decision shown at the marker, in the audit, or in the CSV.

The test fixtures compare the inclusive cutoffs and both probabilities
against base R's [pbinom][binomial] and [phyper][hypergeometric]. Separate
analytic cases exercise exact equality and small changes around a boundary.

## Inspection and CSV export

Assign one label to each item in the lot. Randomly permute the labels with
equal probability for each ordering and inspect the items corresponding to the
first 47 labels. At 24 defective items, the chance of missing the lot is
1 minus 0.812032, or about 18.80%. If an inspection procedure specifies producer
and consumer risks or a formal lot-release rule, use an acceptance-sampling
plan that meets those requirements.

The rejection rule at 47 draws is X >= 8. To reproduce the attained alpha and
power in base R, use `phyper(7, 12, 108, 47, lower.tail = FALSE)` and
`phyper(7, 24, 96, 47, lower.tail = FALSE)`, respectively. The upper tail
excludes 7 and includes 8. At 48 draws the cutoff remains 8 and power is
83.58%. At 49 draws the cutoff of 8 would exceed the 0.05 alpha bound, so
the cutoff rises to 9 and power drops to 72.47%.

At the fixed 47-draw design and cutoff of 8, detection power depends on how
many defective items are actually in the lot.

| Defective items in the lot of 120 | 20 | 22 | 24 | 26 | 28 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Detection power | 56.14% | 70.21% | 81.20% | 88.95% | 93.93% |

Each CSV row describes one candidate sample size and repeats the design
inputs. Read probabilities on the 0-to-1 scale. The [worked CSV](inspection-example.csv)
contains the full search. Regenerate it with `node examples/finite-lot.js --csv`.
For the 47-item inspection row, the following probabilities are shown to six decimals.

| CSV fields | Meaning | Inspection row |
| --- | --- | --- |
| `model`, `direction` | Sampling distribution and the direction of the point alternative from the null boundary. The models are `binomial` and `hypergeometric`. Directions are `greater` and `less`. | `hypergeometric`, `greater` |
| `population_size` | Total items in a finite lot. This field is blank for binomial designs. | `120` |
| `null_value`, `alternative_value` | Null boundary and planning alternative. These are whole-lot success counts for a hypergeometric design and success probabilities from 0 to 1 for a binomial design. | `12`, `24` |
| `max_sample_size` | Highest candidate sample size included in the audit. | `120` |
| `sample_size`, `comparison`, `critical_count` | Sample size and inclusive rejection rule. Blank comparison and cutoff mean the rejection region is empty. | `47`, `>=`, `8` |
| `nominal_alpha`, `target_power` | Requested thresholds. | `0.05`, `0.80` |
| `attained_alpha`, `power` | Modeled rejection probabilities at the null boundary and alternative. | `0.041919`, `0.812032` |
| `meets_target`, `first_meeting` | Exact target decision and marker for the first qualifying row. | `true`, `true` |
| `selected_design` | Marks the row shown in the result card. For an unmet target this is the earliest row with the highest exact power. | `true` |
| `attained_alpha_rounded_endpoint`, `power_rounded_endpoint` | True if conversion to a JavaScript number rounded a probability strictly between zero and one to either endpoint. On-screen percent formatting is separate. | `false`, `false` |
| `engine_version`, `csv_schema_version` | Engine version and CSV field-layout version. Engine `0.2.0` identifies source tag `v0.2.0`. Earlier exports without the version columns predate schema 1. | `0.2.0`, `1` |
| `attained_alpha_comparison` | Exact comparison to the nominal alpha, recorded as `below` or `equal` before conversion to a numeric CSV value. | `below` |

## Replaying a saved design

Use **Save design JSON** for a calculated design, then **Open design JSON** in
the browser or pass the same settings file to the CLI. Both routes use the same
settings validator and calculation engine. The CLI writes the versioned CSV.
The browser accepts files up to 16 KiB.
Opening a saved inspection restores its numeric design and uses generic
success-count labels.

```sh
mkdir -p output
node examples/custom-design.js examples/custom-design.json > output/custom-design.csv
node examples/custom-design.js examples/custom-binomial.json > output/binomial-design.csv
```

The file is a single JSON object. Unknown and duplicate keys are rejected.
Each applicable field below is required except `schemaVersion`, which can be
absent in older files. Integer fields accept integer-valued JSON numbers or
strings of digits. Fractional values are rejected before rounding. CSV
integer fields use canonical numeric spelling, so a lot size of `"060"`
exports as `60`.

Use decimal strings such as `"0.050"` to preserve the entered spelling.
Probability strings allow up to 12 decimal places. A JSON number is read from
its original token and must have an exact decimal representation within 12
places, including when written in exponent notation. For example, `5e-2` is
accepted, while `0.050000000000000001` exceeds the precision limit.

| JSON key | Type and allowed values |
| --- | --- |
| `schemaVersion` | Optional integer `1`. Newly saved files include it. |
| `model` | String. Use `binomial` for independent trials or `hypergeometric` for a finite lot. |
| `direction` | String. Use `greater` when the planning alternative is above the null boundary or `less` when it is below. |
| `populationSize` | Finite-lot integer from 1 through 1,000,000. Omit for `binomial`. |
| `nullValue`, `alternativeValue` | For a finite lot, integer success counts from 0 through `populationSize`. For binomial trials, success probabilities from 0 through 1. The alternative must be strictly on the selected side of the null boundary. |
| `alpha` | Probability strictly between 0 and 1. |
| `targetPower` | Probability greater than 0 and at most 1. |
| `maxSampleSize` | Integer from 1 through 500, also no greater than `populationSize` for a finite lot. |

The [saved example](../examples/custom-design.json) specifies a finite lot of
60, a lower alternative, 18 marked items at the null boundary, 8 at the
planning alternative, and a search through 45 draws. Alpha is 0.05 and target
power is 0.80. The first qualifying row has n = 25 and rejects at a count of
4 or fewer. Base R gives attained alpha of about 0.041246 and power of about
0.815910 with `phyper(4, 18, 42, 25)` and `phyper(4, 8, 52, 25)`.
The [binomial JSON](../examples/custom-binomial.json) reproduces the response
example below.

## Binomial response example

Count a response within seven days as a success, with one independent trial per
invitee. Test whether the response probability exceeds 0.20, and use 0.40 as an
illustrative planning alternative. With alpha 0.05, target power 0.80, and
maximum sample size 120, the first qualifying size is n = 35. Reject if 12 or
more invitees respond. At a true response probability of 0.20, the chance of
rejecting is about 0.034357. At 0.40, it is about 0.804825.

In base R, `pbinom(11, 35, 0.20, lower.tail = FALSE)` and
`pbinom(11, 35, 0.40, lower.tail = FALSE)` compute the two tails for this cutoff.

[binomial]: https://stat.ethz.ch/R-manual/R-devel/library/stats/html/Binomial.html
[hypergeometric]: https://stat.ethz.ch/R-manual/R-devel/library/stats/html/Hypergeometric.html
