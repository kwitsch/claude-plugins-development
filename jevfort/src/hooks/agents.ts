/** Agent types that mean "no specific type": Jev may switch these. */
export const GENERAL = new Set(["", "general-purpose", "claude"]);
/** The probability from which Jev switches the type. */
export const SWITCH_AT = 0.85;
