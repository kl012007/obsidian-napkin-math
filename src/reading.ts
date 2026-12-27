import { CachedMetadata, MarkdownPostProcessorContext, MarkdownRenderChild, MarkdownView, TFile, resolveSubpath } from "obsidian";
import { createAnswer } from "./answer";
import type { LineResult } from "./engine/sheet";
import type NapkinMathPlugin from "./main";
import { TAG } from "./engine/lexer";
import { Block, letters, matchBlocks, sourceText } from "./match";
import { readProperties } from "./sheets";

const TAGS = new RegExp(`(^|\\s)(${TAG})`, "gu");

/** Obsidian indexes the tags in a note but not in a code block, so only a note's tags are links. */
function addText(source: HTMLElement, text: string, links: boolean): void {
	let from = 0;
	for (const m of links ? text.matchAll(TAGS) : []) {
		const at = m.index! + m[1]!.length;
		source.appendText(text.slice(from, at));
		source.createEl("a", { cls: "tag", href: m[2]!, text: m[2]! });
		from = at + m[2]!.length;
	}
	source.appendText(text.slice(from));
}

/** Lays out source lines with their answers in a right-hand column. */
function renderRows(parent: HTMLElement, lines: string[], results: LineResult[], onTap?: (line: number) => void): void { // a calc block passes onTap, a note does not
	const table = parent.createDiv({ cls: "napkin-sheet" });
	lines.forEach((line, i) => {
		const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
		const row = table.createDiv({ cls: "napkin-row" });
		if (heading) row.addClass("is-heading");
		else if (/^\s*\/\//.test(line)) row.addClass("is-comment");
		const source = row.createSpan({ cls: "napkin-source" });
		const comment = heading ? null : /^(.*?\S)(\s+\/\/.*)$/.exec(line);
		addText(source, heading ? heading[1]! : comment ? comment[1]! : line || "\u00a0", !onTap);
		if (comment) source.createSpan({ cls: "napkin-comment", text: comment[2] });
		const result = results[i];
		if (result?.text) row.appendChild(createAnswer(parent.ownerDocument, result));
		if (onTap) source.addEventListener("click", () => onTap(i));
	});
}

/** Lists keep their checkboxes and links; answers are added alongside. `starts` has the line of each item. */
function addToList(items: HTMLElement[], starts: number[], lines: string[], results: LineResult[]): void {
	items.forEach((li, i) => {
		// Where each line of the item ends. Lines are split by a <br>, or are paragraphs when the list has blank lines in it.
		const ends: [Element, Element | null][] = [];
		let nested: Element | null = null;
		for (const child of Array.from(li.children)) {
			if (child.tagName === "BR") ends.push([li, child]);
			else if (child.tagName === "P") ends.push(...Array.from(child.querySelectorAll(":scope > br"), (br): [Element, Element] => [child, br]), [child, null]);
			else if (/^[UO]L$/.test(child.tagName)) { nested = child; break; }
		}
		if (!li.querySelector(":scope > p")) ends.push([li, nested]);
		let nth = 0;
		for (let n = starts[i]!; n < (starts[i + 1] ?? results.length); n++) {
			if (!lines[n]?.trim()) continue;
			const [parent, before] = ends[Math.min(nth++, ends.length - 1)]!, result = results[n];
			if (!result?.text) continue;
			li.addClass("napkin-item");
			parent.insertBefore(createAnswer(li.ownerDocument, result), before);
		}
	});
}

const clearList = (el: HTMLElement): void => el.querySelectorAll(".napkin-item .napkin-answer").forEach((a) => a.remove());

/** A ```calc block, in reading view or in live preview when the cursor is elsewhere. */
export class CalcBlock extends MarkdownRenderChild {
	constructor(el: HTMLElement, private source: string, private ctx: MarkdownPostProcessorContext, private plugin: NapkinMathPlugin) { super(el); }

	override onload(): void {
		this.registerEvent(this.plugin.events.on("refresh", () => this.draw()));
		this.draw();
	}

	private draw(): void {
		const lines = this.source.split("\n");
		while (lines.length > 1 && !lines[lines.length - 1]!.trim()) lines.pop();
		this.containerEl.empty();
		this.containerEl.addClass("napkin-block");
		renderRows(this.containerEl, lines, this.plugin.evaluate(lines, false), (line) => this.edit(line));
	}

	/** Tapping a line in live preview puts the cursor at its end, ready to edit. */
	private edit(line: number): void {
		const view = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view || view.getMode() !== "source" || !view.containerEl.contains(this.containerEl)) return;
		const info = this.ctx.getSectionInfo(this.containerEl);
		if (!info) return;
		const at = info.lineStart + 1 + line;
		view.editor.setCursor({ line: at, ch: view.editor.getLine(at).length });
		view.editor.focus();
	}
}

/** One section of a note whose `calc` property is on, in reading view. */
export class SheetSection extends MarkdownRenderChild {
	private original: Node[] | undefined;

	constructor(el: HTMLElement, private ctx: MarkdownPostProcessorContext, private plugin: NapkinMathPlugin) { super(el); }

	override onload(): void {
		this.registerEvent(this.plugin.events.on("refresh", () => this.draw()));
		// Lines above may have changed even though this section didn't.
		this.registerEvent(this.plugin.app.metadataCache.on("changed", (file) => { if (file.path === this.ctx.sourcePath) this.draw(); }));
		this.draw();
	}

	private draw(): void {
		const el = this.containerEl;
		const info = this.ctx.getSectionInfo(el);
		if (!info) return;
		this.restore();
		if (!el.querySelector(":scope > p, :scope > ul, :scope > ol, :scope > blockquote") || el.querySelector(":scope > pre")) return;
		const lines = info.text.split("\n");
		const { end, calc } = readProperties(lines);
		if (!calc || info.lineStart < end) return;
		const sheets = this.plugin.findSheets(lines), sheet = sheets[sheets.length - 1]; // the note itself comes last
		const results = lines.slice(info.lineStart, info.lineEnd + 1).map((_, i) => sheet?.results[info.lineStart + i - end] ?? {});
		if (!results.some((r) => r.text)) return;

		const items = Array.from(el.querySelectorAll<HTMLElement>("li[data-line]"));
		if (items.length) {
			addToList(items, items.map((li) => Number(li.dataset.line)), lines.slice(info.lineStart), results);
			return;
		}
		// Markdown would run these lines together and read "*" and "$" as formatting, so show them as typed.
		this.original = Array.from(el.childNodes);
		el.empty();
		renderRows(el, lines.slice(info.lineStart, info.lineEnd + 1), results);
	}

	private restore(): void {
		clearList(this.containerEl);
		if (this.original) this.containerEl.replaceChildren(...this.original);
		this.original = undefined;
	}
}

const KINDS: Record<string, string> = { P: "paragraph", UL: "list", OL: "list", BLOCKQUOTE: "blockquote" };
const kindOf = (el: Element): string => (/^H[1-6]$/.test(el.tagName) ? "heading" : KINDS[el.tagName] ?? "");

/**
 * A note whose `calc` property is on, drawn in one go: exports, print and other plugins.
 * Obsidian doesn't say which lines these blocks came from, so they are matched with the note by their text.
 */
export class DrawnSheet extends MarkdownRenderChild {
	private parts: { el: HTMLElement; from: number; to: number; items?: number[] }[] = [];
	private drawn: { rows: HTMLElement; el: HTMLElement }[] = [];
	private lines: string[] = [];

	constructor(el: HTMLElement, private ctx: MarkdownPostProcessorContext, private plugin: NapkinMathPlugin) { super(el); }

	override onload(): void {
		this.registerEvent(this.plugin.events.on("refresh", () => this.draw()));
	}

	/** Obsidian waits for this before it prints. */
	async match(): Promise<void> {
		const { app } = this.plugin;
		const file = app.vault.getAbstractFileByPath(this.ctx.sourcePath);
		const cache = file instanceof TFile ? app.metadataCache.getFileCache(file) : null;
		if (!(file instanceof TFile) || !cache?.sections) return;
		// Obsidian's own PDF export puts each block in a plain <div>.
		const blocks = Array.from(this.containerEl.children).flatMap((el) => (el.tagName === "DIV" && /^(el-\w+)?$/.test(el.className) ? Array.from(el.children) : [el]))
			.filter((el): el is HTMLElement => !!kindOf(el));
		// Read these before anything else, such as math, changes what is on the page.
		const drawn = blocks.map((el): Block => ({ kind: kindOf(el), text: drawnText(el) }));
		this.lines = (await app.vault.cachedRead(file)).split("\n");
		const [first, last] = this.embeddedLines(cache);
		const sections = cache.sections.filter((s) => s.position.start.line >= first && s.position.end.line <= last && ["heading", "paragraph", "list", "blockquote"].includes(s.type));
		const source = sections.map((s): Block => ({ kind: s.type, text: sourceText(this.lines.slice(s.position.start.line, s.position.end.line + 1).join("\n")) }));
		matchBlocks(drawn, source).forEach((j, i) => {
			const section = sections[j], el = blocks[i]!;
			if (!section || section.type === "heading") return;
			const from = section.position.start.line, to = section.position.end.line + 1;
			if (section.type !== "list") { this.parts.push({ el, from, to }); return; }
			const items = (cache.listItems ?? []).map((item) => item.position.start.line).filter((line) => line >= from && line < to);
			if (items.length === el.querySelectorAll("li").length) this.parts.push({ el, from, to, items: items.map((line) => line - from) });
		});
		this.draw();
	}

	/** First and last line of the part shown by an embed such as ![[note#Heading]]. */
	private embeddedLines(cache: CachedMetadata): [number, number] {
		const link = this.containerEl.closest(".internal-embed")?.getAttribute("src") ?? "";
		const part = link.includes("#") ? resolveSubpath(cache, link.slice(link.indexOf("#"))) : null;
		return part ? [part.start.line, part.end?.line ?? Infinity] : [0, Infinity];
	}

	private draw(): void {
		this.drawn.forEach(({ rows, el }) => rows.replaceWith(el));
		this.drawn = [];
		const { end, calc } = readProperties(this.lines);
		const sheets = calc ? this.plugin.findSheets(this.lines) : [], sheet = sheets[sheets.length - 1];
		for (const { el, from, to, items } of this.parts) {
			clearList(el);
			const results = this.lines.slice(from, to).map((_, i) => sheet?.results[from + i - end] ?? {});
			if (!results.some((r) => r.text)) continue;
			if (items) { addToList(Array.from(el.querySelectorAll<HTMLElement>("li")), items, this.lines.slice(from, to), results); continue; }
			const rows = el.ownerDocument.createElement("div");
			rows.className = "napkin-drawn";
			renderRows(rows, this.lines.slice(from, to), results);
			el.replaceWith(rows);
			this.drawn.push({ rows, el });
		}
	}
}

function drawnText(el: HTMLElement): string {
	const copy = el.cloneNode(true) as HTMLElement;
	copy.querySelectorAll(".napkin-answer, .math").forEach((a) => a.remove());
	return letters(copy.textContent ?? "");
}
