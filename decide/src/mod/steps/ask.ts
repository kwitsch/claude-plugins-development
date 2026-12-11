import { clipAnswer } from "../judge/excerpt.js";
import { notice, NOTICE } from "../notices.js";
import { answersPrompt } from "../prompts.js";
import { deterministicQuestion } from "../questions/deterministic.js";
import { askInput, mdPaths, readAnswers } from "../questions/dialog.js";
import { extractionPrompt, parseExtraction } from "../questions/extraction.js";
import { cut, messageOf } from "../text/chars.js";
import type { Io } from "./io.js";

/** The small model that turns an open paragraph into questions when no options can be read from it. */
export const EXTRACT_MODEL = "haiku";

/**
 * The questions of an open paragraph: read without a model when it lists options, else extracted by `EXTRACT_MODEL`
 * (two tries).
 *
 * @param io - The engine access.
 * @param answer - The assistant's final message.
 * @param excerpt - The located paragraph.
 * @returns The questions, or undefined (logged) when none were found.
 */
export async function questionsFor(io: Io, answer: string, excerpt: string) {
  const own = deterministicQuestion(answer, excerpt);

  if (own !== undefined) {
    return [own];
  }

  const prompt = extractionPrompt(excerpt, clipAnswer(answer));

  for (let i = 0; i < 2; i++) {
    const parsed = parseExtraction((await io.complete(EXTRACT_MODEL, prompt)) ?? "");

    if (parsed !== undefined) {
      return parsed;
    }
  }

  io.log("no options found for the open question");

  return undefined;
}

/**
 * Headless off: puts the open questions to the user in one AskUserQuestion dialog, with a named markdown file in the
 * side pane while it is open, and submits the answers as the next prompt. No questions, a refusal or no answer:
 * the open-question notification instead.
 *
 * @param io - The engine access.
 * @param answer - The assistant's final message.
 * @param identity - The repeat guard's identity of the open point.
 * @param excerpt - The located paragraph.
 */
export async function askUser(io: Io, answer: string, identity: string, excerpt: string) {
  const questions = await questionsFor(io, answer, excerpt);

  if (questions === undefined) {
    await io.notify(notice(NOTICE.openQuestion, identity));

    return;
  }

  for (const path of new Set([...mdPaths(excerpt), ...mdPaths(answer)])) {
    if (await io.openPane(path)) {
      break;
    }
  }

  let rows: ReturnType<typeof readAnswers>;

  try {
    const r = await io.ask(askInput(questions));

    if (r.deny === undefined) {
      rows = readAnswers(questions, r.result);
    } else {
      io.log(`the question was not asked: ${cut(r.deny, 200)}`);
    }
  } catch (error) {
    io.log(`the question was not answered: ${messageOf(error)}`);
  } finally {
    await io.closePane();
  }

  if (rows === undefined) {
    await io.notify(notice(NOTICE.openQuestion, identity));
  } else if (!io.aborted()) {
    io.submit(answersPrompt(rows), identity);
  }
}
