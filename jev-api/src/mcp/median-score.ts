import { isRecord, json } from "../shared/basics.js";
import type { Json } from "../shared/basics.js";

function meanOfMedian(answer: Record<string, Json>) {
  const { score, probabilities } = answer;

  if (answer["type"] !== "score" || !isRecord(probabilities)) {
    return undefined;
  }

  let total = 0;
  let mean = 0;
  let median: number | undefined;

  for (const [key, p] of Object.entries(probabilities)) {
    const level = Number(key);

    if (typeof p !== "number" || !Number.isInteger(level)) {
      return undefined;
    }

    total += p;

    mean += level * p;

    if (median === undefined && total >= 0.5) {
      median = level;
    }
  }

  return Math.abs(total - 1) <= 0.01 && score === median ? mean : undefined;
}

/**
 * Turns a score served as the median level (model d1-2b does that) into the probability-weighted level the tool
 * promises: the AI SDK rejects the whole response when a score is not the mean of its probabilities. Any other score stays
 * as it is, so the SDK still rejects an inconsistent answer.
 *
 * @param text - The raw response body.
 * @returns The body with the mean scores, or the same text when no score is a median.
 */
export function withMeanScores(text: string) {
  const body = json(text);
  const answers = isRecord(body) ? body["answers"] : undefined;

  if (!isRecord(answers)) {
    return text;
  }

  let changed = false;

  for (const answer of Object.values(answers)) {
    if (!isRecord(answer)) {
      continue;
    }

    const mean = meanOfMedian(answer);

    if (mean !== undefined && mean !== answer["score"]) {
      answer["score"] = mean;

      changed = true;
    }
  }

  return changed ? JSON.stringify(body) : text;
}
