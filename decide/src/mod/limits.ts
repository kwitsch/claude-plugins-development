import { JEV_TIMEOUT_S } from "./jev/request.js";

/** How long `ensureTool` waits for the headless tool's registration at a hook. */
export const REGISTER_WAIT_MS = 1000;

/** The longest wait for jev's answer: its own timeout plus two seconds. */
export const JEV_WAIT_MS = (JEV_TIMEOUT_S + 2) * 1000;

/** After a jev timeout, how long jev is not asked (the regex fallback judges meanwhile). */
export const JEV_PAUSE_MS = 60_000;

/** The longest wait for a model completion (extraction, advisor). */
export const MODEL_TIMEOUT_MS = 60_000;

/** The longest wait for the decider agent's decisions. */
export const DECIDER_WAIT_MS = 900_000;
