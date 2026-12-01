# From the repository root: Rscript scripts/generate-reference.R
# Small exact-equality cases are derived separately in test/power.test.mjs.
options(digits = 17)
cases <- read.csv("test/fixtures/design-cases.csv", colClasses = "character")

reference_rows <- function(design) {
  upper <- design$direction == "greater"
  null_value <- as.numeric(design$nullValue)
  alternative_value <- as.numeric(design$alternativeValue)
  alpha <- as.numeric(design$alpha)
  target_power <- as.numeric(design$targetPower)
  population_size <- as.numeric(design$populationSize)

  tail_at <- function(cutoff, size, parameter) {
    # The upper cutoff is inclusive. R's upper tail is P(X > q).
    q <- cutoff - as.integer(upper)
    if (design$model == "binomial") {
      pbinom(q, size, parameter, lower.tail = !upper)
    } else {
      phyper(q, parameter, population_size - parameter, size,
             lower.tail = !upper)
    }
  }

  reference_row <- function(size) {
    counts <- if (upper) 0:size else size:0
    null_tails <- tail_at(counts, size, null_value)
    acceptable <- which(null_tails <= alpha)
    cutoff <- NA_integer_
    achieved_alpha <- 0
    power <- 0
    if (length(acceptable) > 0) {
      index <- acceptable[1L]
      cutoff <- counts[index]
      achieved_alpha <- null_tails[index]
      power <- tail_at(cutoff, size, alternative_value)
    }
    data.frame(case = design$case, sampleSize = size, criticalCount = cutoff,
               achievedAlpha = achieved_alpha, power = power,
               meetsTarget = power >= target_power)
  }

  do.call(rbind, lapply(seq_len(as.integer(design$maxSampleSize)), reference_row))
}

reference <- do.call(rbind, lapply(seq_len(nrow(cases)), function(index) {
  reference_rows(cases[index, , drop = FALSE])
}))
write.table(reference, "test/fixtures/r-reference.csv", sep = ",", quote = FALSE,
            row.names = FALSE, na = "")
