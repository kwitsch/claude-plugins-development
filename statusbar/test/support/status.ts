import { G, X } from "./colors.ts";

export const D7 = "\u{1F5D3}\u{FE0F}";
export const NO7 = ` | ${D7} 0%`;
export const line = (five: number, color: string) => `\u{1F4C2} proj | ⎇ main | ${G}\u{1F5C3}\u{FE0F} 42%${X} | ${color}\u{1F554} ${five}%${X}${NO7}`;
export const lineNoContext = (five: number, color: string) => `\u{1F4C2} proj | ⎇ main | ${color}\u{1F554} ${five}%${X}${NO7}`;
export const line7 = (five: number, fiveColor: string, seven: number, sevenColor: string) => `\u{1F4C2} proj | ⎇ main | ${G}\u{1F5C3}\u{FE0F} 42%${X} | ${fiveColor}\u{1F554} ${five}%${X} | ${sevenColor}${D7} ${seven}%${X}`;
