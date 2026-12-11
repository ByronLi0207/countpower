# Plan a birth weight study with the MASS data

The `birthwt` data frame in the R package MASS has 189 births recorded at
a US medical center in 1986. Each row says whether the baby weighed under
2.5 kg (`low`) and whether the mother smoked during pregnancy (`smoke`).

A clinic analyst may ask how many births to a new group of mothers who
smoke must be reviewed to show a low birth weight rate above the rate
for mothers who do not smoke. In the data, 29 of 115 babies of
non-smokers had low birth weight, and 30 of 74 babies of smokers did.
Use the non-smoker rate as the null boundary and the smoker rate as the
rate to detect.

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

Review 59 births and count those under 2.5 kg. A count of 21 or more is
evidence that the rate is above 0.252174. If the true rate is the smoker
rate, the plan finds this 81.7% of the time. At the non-smoker rate, the
chance of a false claim is 4.96%.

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

The plan treats births as independent with one common rate. The two
rates come from one small sample from one hospital, so they are planning
inputs, not facts about a new group. The tool does not adjust for age,
weight or other risk factors, and it cannot say that smoking causes the
difference.
