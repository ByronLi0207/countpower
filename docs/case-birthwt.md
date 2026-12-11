# Plan a birth weight study with the MASS data

The `birthwt` data frame in the R package MASS has 189 births recorded at
a US medical center in 1986. Each row says whether the baby weighed under
2.5 kg (`low`) and whether the mother smoked during pregnancy (`smoke`).

A clinic analyst wants to check whether the low birth weight rate among
mothers who smoke exceeds a fixed historical benchmark. How many births
should the analyst review? In the data, 29 of 115 babies of non-smokers
had low birth weight, and 30 of 74 babies of smokers did. Set the benchmark
at 0.252174, the historical non-smoker estimate, and use 0.405405, the
historical smoker estimate, as the rate to detect.

Source: MASS 7.3-65, shipped with R 4.5.2, read 2026-12-11. The package
is GPL-2 or GPL-3, and its help page `?MASS::birthwt` cites the original
study. [MASS on CRAN](https://cran.r-project.org/package=MASS)

## Run the prepared design

The [prepared input](../examples/birthwt-design.json) holds the two rates.
Run this command from the cloned repository root.

```sh
node bin/countpower.js --input examples/birthwt-design.json
```

```text
Target power met. Sample size: 59.
Reject the null if the sample has 21 or more occurrences of the counted event.
Binomial model with null boundary p0 = 0.252174 and planning alternative p1 = 0.405405.
Power: 0.817226 (target 0.80). Attained significance level: 0.0496008 (limit 0.05).
Use --csv for results by sample size.
```

Review 59 births and count those under 2.5 kg. A count of 21 or more
flags a rate above the benchmark. If the true rate is at or below
0.252174, the maximum false-alarm probability is about 4.96%. If the
true rate is 0.405405, the rule flags it 81.7% of the time.

## Rebuild the design

In an empty directory with R installed, compute the two rates and run
the CLI. The first line prints the two rates.

```sh
Rscript -e 'x <- tapply(MASS::birthwt$low, MASS::birthwt$smoke, mean); print(x)'
Rscript -e 'x <- tapply(MASS::birthwt$low, MASS::birthwt$smoke, mean)' \
  -e 'cat(sprintf("{\"model\": \"binomial\", \"direction\": \"greater\", \"alpha\": \"0.05\", \"targetPower\": \"0.80\", \"maxSampleSize\": 500, \"nullValue\": \"%.6f\", \"alternativeValue\": \"%.6f\"}\n", x[["0"]], x[["1"]]))' > birthwt-design.json
npx github:ByronLi0207/countpower --input birthwt-design.json
```

## What this cannot tell you

The plan assumes independent births with one common rate and treats the
benchmark as known. The historical non-smoker estimate has an exact 95%
confidence interval of 17.6% to 34.2%. If both groups had a true rate of
30%, the rule would still flag a rate above the benchmark in about 21.1%
of samples. Each such flag would be a false alarm if interpreted as a
difference between groups. Use a two-sample design to compare the groups
while accounting for uncertainty in both rates.

The tool does not adjust for age, weight or other risk factors, and it
cannot say that smoking causes the difference.
