/** A heading, paragraph, list or quote, either in a note's source or as drawn. */
export interface Block { kind: string; text: string }

/** Letters and digits of Markdown source as a reader sees them, so source and drawn text can be compared. */
export function sourceText(md: string): string {
	return letters(md
		// Drawn math has no text of its own.
		.replace(/\$\$[\s\S]+?\$\$/g, "").replace(/\$[^\s$](?:[^$\n]*[^\s$])?\$(?!\d)/g, "")
		.replace(/%%[\s\S]*?%%/g, "").replace(/<[^>\n]*>/g, "")
		.replace(/^[ \t>]*(?:#{1,6}[ \t]|(?:[-*+]|\d+[.)])[ \t]+(?:\[.\][ \t])?)/gm, "")
		.replace(/[ \t]\^[\w-]+[ \t]*$/gm, "")
		.replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/!?\[([^\]]*)\]\([^)\s]*\)/g, "$1"));
}

export const letters = (text: string): string => text.replace(/[^\p{L}\p{N}]/gu, "");

/**
 * Pairs drawn blocks with the source blocks they came from. The drawn note can be missing some blocks or have extra ones.
 * Gives one source index per drawn block, or -1 where there is none or more than one would fit: no answer is better than a wrong one.
 */
export function matchBlocks(drawn: Block[], source: Block[]): number[] {
	const n = drawn.length, m = source.length, wide = m + 1;
	const same = (i: number, j: number) => drawn[i]!.kind === source[j]!.kind && drawn[i]!.text === source[j]!.text;
	const out = new Array<number>(n).fill(-1);
	if (n === m && drawn.every((_, i) => same(i, i))) return out.map((_, i) => i);
	if (n * m > 4e6) return out;
	// The most blocks that can be paired before (i, j) and from (i, j) on.
	const before = new Uint32Array((n + 1) * wide), after = new Uint32Array((n + 1) * wide);
	for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
		before[i * wide + j] = same(i - 1, j - 1) ? before[(i - 1) * wide + j - 1]! + 1 : Math.max(before[(i - 1) * wide + j]!, before[i * wide + j - 1]!);
	}
	for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
		after[i * wide + j] = same(i, j) ? after[(i + 1) * wide + j + 1]! + 1 : Math.max(after[(i + 1) * wide + j]!, after[i * wide + j + 1]!);
	}
	const best = after[0]!;
	for (let i = 0; i < n; i++) {
		let found = -1, count = 0;
		for (let j = 0; j < m; j++) if (same(i, j) && before[i * wide + j]! + 1 + after[(i + 1) * wide + j + 1]! === best) { found = j; count++; }
		if (count === 1) out[i] = found;
	}
	// Math and other plugins change the drawn text. Such a block still belongs to the source between its neighbours.
	for (let i = 0; i < n; i++) {
		if (out[i]! >= 0) continue;
		const left = i ? out[i - 1]! : -1, right = i < n - 1 ? out[i + 1]! : m;
		const j = left + 1;
		if ((i === 0 || left >= 0) && right === j + 1 && drawn[i]!.kind === source[j]!.kind) out[i] = j;
	}
	return out;
}
