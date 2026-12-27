import { LineResult, SheetOptions, evaluateSheet } from "./engine/sheet";

export const LANGUAGES = ["calc", "napkin"];

/** A run of note lines that is worked out together. Line numbers start at 0. */
export interface Sheet {
	/** First line of content, after any opening fence. */
	from: number;
	/** Line after the last line of content. */
	to: number;
	results: LineResult[];
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)/;

/** Number of lines used by the note's properties, and whether they turn the whole note into a sheet. */
export function readProperties(lines: string[]): { end: number; calc: boolean } {
	if (lines[0]?.trimEnd() !== "---") return { end: 0, calc: false };
	const close = lines.findIndex((l, i) => i > 0 && l.trimEnd() === "---");
	if (close < 0) return { end: 0, calc: false };
	return { end: close + 1, calc: lines.slice(1, close).some((l) => /^calc:\s*(["']?)(true|yes|on)\1\s*$/i.test(l)) };
}

/** Lines of a definitions note that can define something: its text and calc blocks, but no other code. */
export function definitionLines(lines: string[]): string[] {
	const out: string[] = [];
	let mark = "", keep = true;
	for (const line of lines.slice(readProperties(lines).end)) {
		const fence = FENCE.exec(line);
		if (!mark && fence) { mark = fence[1]!; keep = LANGUAGES.includes(fence[2]!.toLowerCase()); }
		else if (mark && fence?.[1]!.startsWith(mark) && !fence[2]) { mark = ""; keep = true; }
		else if (keep) out.push(line);
	}
	return out;
}

/** Finds every calc block in a note, plus the note itself when its `calc` property is on. */
export function findSheets(lines: string[], options: (markdown: boolean) => SheetOptions): Sheet[] {
	const { end, calc } = readProperties(lines);
	const sheets: Sheet[] = [];
	const outside = calc ? lines.slice(end) : [];
	for (let i = end; i < lines.length; i++) {
		const open = FENCE.exec(lines[i]!);
		if (!open) continue;
		const mark = open[1]!;
		let close = i + 1;
		while (close < lines.length && !new RegExp(`^\\s{0,3}${mark[0]}{${mark.length},}\\s*$`).test(lines[close]!)) close++;
		if (LANGUAGES.includes(open[2]!.toLowerCase())) {
			sheets.push({ from: i + 1, to: close, results: evaluateSheet(lines.slice(i + 1, close), options(false)) });
		}
		if (calc) for (let j = i; j <= close && j < lines.length; j++) outside[j - end] = "//"; // code isn't part of the sheet
		i = close;
	}
	if (calc) sheets.push({ from: end, to: lines.length, results: evaluateSheet(outside, options(true)) });
	return sheets;
}
