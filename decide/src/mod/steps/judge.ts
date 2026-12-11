import { readVerdict, locatedParagraph } from "../judge/verdict.js";
import { checkRequest, verdictRequest } from "../judge/request.js";
import type { Io } from "./io.js";

/**
 * Judges a final answer: the verdict request, the paragraph check when a paragraph was located, the regex fallback
 * when jev gives nothing usable.
 *
 * @param io - The engine access.
 * @param answer - The assistant's final message.
 * @returns The verdict.
 */
export async function judge(io: Io, answer: string) {
  const req = verdictRequest(await io.task(), answer);

  const answers = await io.jev(req.input, ["choice", "choice"]);

  const located = answers === undefined ? undefined : locatedParagraph(answers, req.paragraphs);

  const check = located === undefined ? undefined : await io.jev(checkRequest(located), ["noul"]);

  const first = check?.[0];
  const noul = first?.type === "noul" ? first.noul : undefined;
  const v = readVerdict(answers, req.paragraphs, noul, answer);
  const st = answers?.[0];
  const judged = st?.type === "choice" ? `: state ${st.choice} ${(st.probabilities[st.choice] ?? 0).toFixed(2)}, paragraph ${located === undefined ? "none" : "located"}, check ${noul?.toFixed(2) ?? "-"}` : "";

  io.log(`verdict ${v.state} (${v.source})${judged}`);

  return v;
}
