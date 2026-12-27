import { Editor, EditorPosition, EditorSuggest, EditorSuggestContext, EditorSuggestTriggerInfo } from "obsidian";
import type NapkinMathPlugin from "./main";

interface Item { name: string; answer: string }

/** Offers names already used in the sheet, so a phone user can tap "monthly rent" instead of typing it. */
export class NameSuggest extends EditorSuggest<Item> {
	private items: Item[] = [];

	constructor(private plugin: NapkinMathPlugin) { super(plugin.app); }

	override onTrigger(cursor: EditorPosition, editor: Editor): EditorSuggestTriggerInfo | null {
		const sheet = this.plugin.sheetsIn(editor).find((s) => cursor.line >= s.from && cursor.line < s.to);
		if (!sheet) return null;
		const before = editor.getLine(cursor.line).slice(0, cursor.ch);
		if (/\/\//.test(before)) return null;
		const names = new Map<string, Item>(this.plugin.shared().list.map((item) => [item.name.toLowerCase(), item]));
		for (const r of sheet.results.slice(0, cursor.line - sheet.from)) {
			if (r.name && r.text) names.set(r.name.toLowerCase(), { name: r.name, answer: r.text });
		}
		// Try the longest run of words first: "monthly re" before "re".
		const starts = [...before.matchAll(/[\p{L}_][\p{L}\p{Nd}_'’]*/gu)].map((m) => m.index ?? 0);
		for (const start of starts) {
			const typed = before.slice(start).toLowerCase();
			if (typed.length < 2) continue;
			this.items = [...names.keys()].filter((n) => n.startsWith(typed) && n !== typed).map((n) => names.get(n)!);
			if (this.items.length) return { start: { line: cursor.line, ch: start }, end: cursor, query: typed };
		}
		return null;
	}

	override getSuggestions(_: EditorSuggestContext): Item[] { return this.items.slice(0, 8); }

	override renderSuggestion(item: Item, el: HTMLElement): void {
		el.addClass("napkin-suggestion");
		el.createSpan({ text: item.name });
		el.createSpan({ cls: "napkin-suggestion-answer", text: item.answer });
	}

	override selectSuggestion(item: Item): void {
		const { context } = this;
		if (!context) return;
		context.editor.replaceRange(item.name, context.start, context.end);
		context.editor.setCursor({ line: context.start.line, ch: context.start.ch + item.name.length });
		this.close();
	}
}
