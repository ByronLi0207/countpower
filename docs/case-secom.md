# Plan a semiconductor line test with SECOM

SECOM records production units that passed or failed an in-house test.
A quality engineer can use these records to plan a check for a lower
failure rate on a future run.

The August 2008 record has 51 failures in 555 tests. The September record
has 17 in 590. Use August as the reference rate and September as the
improvement to detect. Downloaded 2026-12-10. [SECOM data and creator
credits](https://archive.ics.uci.edu/dataset/179/secom) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

## Run the prepared design

The [prepared input](../examples/secom-design.json) contains these two rates.
Run this command from the cloned repository root.

```sh
node bin/countpower.js --input examples/secom-design.json
```

```text
Target power met. Sample size: 97.
Reject the null if the sample has 4 or fewer occurrences of the counted event.
Binomial model with null boundary p0 = 0.091892 and planning alternative p1 = 0.028814.
Power: 0.851226 (target 0.80). Attained significance level: 0.0499643 (limit 0.05).
Use --csv for results by sample size.
```

Test 97 units and count failures. A count of 4 or fewer is evidence of a
lower failure rate under the model. At the September rate, power is
0.851226. At the August rate, the chance of a false claim is 0.0499643.

The design assumes independent units and a common rate within the future
run. The two historical rates are planning inputs. The tool cannot tell
why the rates changed or confirm that the line is stable.

## Rebuild the design

In an empty directory, download the labels file. Its first field is
`1` for fail or `-1` for pass, followed by a quoted day-first timestamp.
Round the monthly failure rates to six decimal places for the design.
The CLI prints the same result shown above.

```sh
curl -fsSLo secom-labels.data https://archive.ics.uci.edu/ml/machine-learning-databases/secom/secom_labels.data
python3 - <<'PY' > secom-design.json
import json
rows = [line.split() for line in open("secom-labels.data", encoding="ascii")]
design = dict(model="binomial", direction="less", alpha="0.05",
              targetPower="0.80", maxSampleSize=500)
for field, month in (("nullValue", "08/2008"), ("alternativeValue", "09/2008")):
    labels = [int(row[0]) for row in rows if row[1][4:11] == month]
    design[field] = f"{labels.count(1) / len(labels):.6f}"
print(json.dumps(design, indent=2))
PY
npx github:ByronLi0207/countpower --input secom-design.json
```
