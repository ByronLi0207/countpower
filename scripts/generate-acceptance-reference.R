# From the repository root: Rscript scripts/generate-acceptance-reference.R
options(digits = 17)

cases <- data.frame(
  case = c("incoming-lot", "fractional-lot-targets", "exact-lot-counts",
           "adjacent-counts-census", "binomial", "risk-equality",
           "maximum-sample-size", "capped-search", "low-defect-rate",
           "moderate-defect-rate", "lot-of-5000", "wide-support-lot"),
  populationSize = c(1200, 120, 100, 7, NA, NA, NA, NA, NA, NA, 5000, 1000000),
  aql = c("0.01", "0.015", "0.29", "0.43", "0.01", "0.25", "0", "0.01",
          "0.001", "0.0065", "0.01", "0.20"),
  ltpd = c("0.05", "0.062", "0.55", "0.44", "0.05", "0.75", "0.0005", "0.011",
           "0.01", "0.025", "0.05", "0.22"),
  alpha = c("0.05", "0.05", "0.05", "0.01", "0.05", "0.25", rep("0.05", 6)),
  beta = c("0.10", "0.10", "0.10", "0.01", "0.10", "0.25", "0.08205", rep("0.10", 5)),
  maxSampleSize = c(NA, NA, NA, 10, NA, 1, NA, 50, NA, NA, NA, NA)
)

reference_plan <- function(design) {
  population <- design$populationSize
  finite_lot <- !is.na(population)
  search_limit <- min(5000, population, design$maxSampleSize, na.rm = TRUE)
  targets <- as.numeric(c(design$aql, design$ltpd))
  counts <- c(NA, NA)
  if (finite_lot) {
    # Convert fixture rates to integer millionths before computing counts.
    # This avoids crossing an integer boundary due to binary rounding.
    scaled_counts <- population * round(targets * 1e6)
    counts <- c(floor(scaled_counts[1] / 1e6), ceiling(scaled_counts[2] / 1e6))
  }

  probability <- function(cutoff, n, rate, count, lower.tail = TRUE) {
    if (finite_lot) {
      phyper(cutoff, count, population - count, n, lower.tail = lower.tail)
    } else {
      pbinom(cutoff, n, rate, lower.tail = lower.tail)
    }
  }

  # Invert the producer's CDF at every sample size. Increasing the cutoff cannot
  # reduce consumer risk, so check the smallest producer-feasible cutoff.
  sizes <- seq_len(search_limit)
  alpha <- as.numeric(design$alpha)
  cutoffs <- if (finite_lot) {
    qhyper(1 - alpha, counts[1], population - counts[1], sizes)
  } else {
    qbinom(1 - alpha, sizes, targets[1])
  }
  producer <- probability(cutoffs, sizes, targets[1], counts[1], lower.tail = FALSE)
  prior_producer <- probability(cutoffs - 1, sizes, targets[1], counts[1], lower.tail = FALSE)
  # Allow roundoff in R's CDFs. Exact equality is also tested independently.
  tolerance <- 16 * .Machine$double.eps
  stopifnot(all(producer <= alpha + tolerance), all(prior_producer > alpha + tolerance))
  consumer <- probability(cutoffs, sizes, targets[2], counts[2])
  feasible <- which(consumer <= as.numeric(design$beta) + tolerance)
  if (length(feasible)) {
    best <- feasible[1]
    n <- sizes[best]
    points <- c("AQL", "Midpoint", "LTPD")
    oc_counts <- c(counts[1], floor(mean(counts)), counts[2])
    rates <- c(targets[1], mean(targets), targets[2])
    if (finite_lot) {
      rates <- oc_counts / population
      keep <- !duplicated(oc_counts)
      oc_counts <- oc_counts[keep]
      rates <- rates[keep]
      points <- points[keep]
    }
    output_cases <- design[rep(1, length(points)), , drop = FALSE]
    return(cbind(output_cases, searchLimit = search_limit, sampleSize = n,
                 acceptanceNumber = cutoffs[best], producerRisk = producer[best],
                 consumerRisk = consumer[best], point = points,
                 defectiveFraction = rates, defectiveCount = oc_counts,
                 acceptanceProbability = probability(cutoffs[best], n, rates, oc_counts)))
  }

  cbind(design, searchLimit = search_limit, sampleSize = NA, acceptanceNumber = NA,
        producerRisk = NA, consumerRisk = NA, point = NA, defectiveFraction = NA,
        defectiveCount = NA, acceptanceProbability = NA)
}

rows <- do.call(rbind, lapply(seq_len(nrow(cases)), function(index) {
  reference_plan(cases[index, , drop = FALSE])
}))
write.table(rows, "test/fixtures/acceptance-r-reference.csv",
            sep = ",", quote = FALSE, row.names = FALSE, na = "")
