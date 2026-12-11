# Plan a hot-day review of weather logs

NOAA's Central Park station (USW00094728) recorded 365 daily highs in 2022.
On 25 days the maximum temperature reached at least 90 °F.
The CSV comes from NOAA's GHCN-Daily version 3, accessed December 11, 2026.
These station records are in the U.S. public domain.
[Dataset and citation](https://doi.org/10.7289/V5D21VHZ) and [NOAA copyright notice](https://data.ngdc.noaa.gov/ngdcinfo/privacy.html#copyright).

Suppose a parks analyst wants to sample a complete 365-day archive of
paper logs from another station and flag it for full review if the sample
suggests the archive contains more than 12 hot days. Use Central Park's
25 hot days as a benchmark. If the paper archive also contains 25 hot
days, the plan should flag it at least 80% of the time.

## Build and run the design

From the cloned repository root, use Node.js 22 or newer, curl and Python 3.
The command downloads daily highs in Fahrenheit and counts the hot days.

```sh
curl -fsSLG https://www.ncei.noaa.gov/access/services/data/v1 \
  -d 'dataset=daily-summaries&stations=USW00094728' \
  -d 'startDate=2022-01-01&endDate=2022-12-31' \
  -d 'dataTypes=TMAX&units=standard&format=csv' |
python3 -c '
import csv, json, sys
rows = list(csv.DictReader(sys.stdin))
if len(rows) != 365 or len({row["DATE"] for row in rows}) != 365:
    sys.exit("Expected 365 distinct dates.")
hot_days = sum(float(row["TMAX"]) >= 90 for row in rows)
print(json.dumps(dict(model="hypergeometric", direction="greater",
                      populationSize=len(rows), nullValue=12, alternativeValue=hot_days,
                      alpha="0.05", targetPower="0.80", maxSampleSize=len(rows))))
' | node bin/countpower.js --input -
```

```text
Target power met. Sample size: 139.
Reject the null if the sample has 8 or more marked items.
Hypergeometric model with lot size 365, null boundary k0 = 12, and planning alternative k1 = 25.
Power: 0.804429 (target 0.80). Attained significance level: 0.0401874 (limit 0.05).
Use --csv for results by sample size.
```

Pick 139 dates at random without repeats. Read the daily high for each
date and flag the archive if at least 8 dates reached 90 °F. If the archive
has 25 hot days, the plan flags it about 80.4% of the time. With 12 hot
days in the archive, the chance of a false flag is about 4.0%.

## What this cannot tell you

The plan assumes all 365 dates can be sampled and each selected high can
be read. It cannot fill gaps in the records, forecast a future year, or
show that hot days are becoming more frequent.
