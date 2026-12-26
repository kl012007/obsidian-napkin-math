import { MarkdownPostProcessorContext, MarkdownRenderChild, MarkdownView } from "obsidian";
import { createAnswer } from "./answer";
import type { LineResult } from "./engine/sheet";
import type NapkinMathPlugin from "./main";
import { readProperties } from "./sheets";

/** Lays out source lines with their answers in a right-hand column. */
function renderRows(parent: HTMLElement, lines: string[], results: LineResult[], onTap?: (line: number) => void): void {
	const table = parent.createDiv({ cls: "napkin-sheet" });
	lines.forEach((line, i) => {
		const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
		const row = table.createDiv({ cls: "napkin-row" });
		if (heading) row.addClass("is-heading");
		else if (/^\s*\/\//.test(line)) row.addClass("is-comment");
		const source = row.createSpan({ cls: "napkin-source" });
		const comment = heading ? null : /^(.*?\S)(\s+\/\/.*)$/.exec(line);
		source.appendText(heading ? heading[1]! : comment ? comment[1]! : line || "\u00a0");
		if (comment) source.createSpan({ cls: "napkin-comment", text: comment[2] });
		const result = results[i];
		if (result?.text) row.appendChild(createAnswer(parent.ownerDocument, result));
		if (onTap) source.addEventListener("click", () => onTap(i));
	});
}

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

		const items = el.querySelectorAll<HTMLElement>("li[data-line]");
		if (items.length) {
			// Lists keep their checkboxes and links; answers are added alongside.
			const starts = Array.from(items, (li) => Number(li.dataset.line));
			items.forEach((li, i) => {
				// A line straight after a list item belongs to that item in Markdown, split by a <br>.
				const slots: (Element | null)[] = Array.from(li.querySelectorAll(":scope > br, :scope > p > br"));
				slots.push(li.querySelector(":scope > ul, :scope > ol"));
				for (let n = starts[i]!; n < (starts[i + 1] ?? results.length); n++) {
					const result = results[n];
					if (!result?.text) continue;
					const slot = slots[Math.min(n - starts[i]!, slots.length - 1)] ?? null;
					li.addClass("napkin-item");
					(slot?.parentElement ?? li).insertBefore(createAnswer(el.ownerDocument, result), slot);
				}
			});
			return;
		}
		// Markdown would run these lines together and read "*" and "$" as formatting, so show them as typed.
		this.original = Array.from(el.childNodes);
		el.empty();
		renderRows(el, lines.slice(info.lineStart, info.lineEnd + 1), results);
	}

	private restore(): void {
		this.containerEl.querySelectorAll(".napkin-item .napkin-answer").forEach((a) => a.remove());
		if (this.original) this.containerEl.replaceChildren(...this.original);
		this.original = undefined;
	}
}
