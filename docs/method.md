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
inclusive lower tail satisfies the same bound and reject for X <= c. The
monotone ordering of these count distributions makes the boundary the
worst-case null for the corresponding one-sided composite null. For example,
in a greater binomial test the null is p <= p0 and the boundary is p0.

An empty rejection region has achieved alpha and power zero. A cutoff outside
the null distribution's support can still have power under the alternative.
At a census, distinct null and alternative counts are distinguishable with
achieved alpha zero and power one. The 500-draw search limit permits a census
for lots of at most 500 items.

At each n, the achieved alpha is the rejection-region probability at the
null boundary. Power is the same probability at the entered point alternative.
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
JavaScript numbers represent the probabilities returned to callers, the plot,
and the CSV. Endpoint flags identify positive values that round to zero and
values below one that round to one.

The test fixtures compare the inclusive cutoffs and both probabilities
against base R's [pbinom][binomial] and [phyper][hypergeometric]. Separate
analytic cases exercise exact equality and small changes around a boundary.

[binomial]: https://stat.ethz.ch/R-manual/R-devel/library/stats/html/Binomial.html
[hypergeometric]: https://stat.ethz.ch/R-manual/R-devel/library/stats/html/Hypergeometric.html
