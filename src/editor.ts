import { Extension, RangeSetBuilder, StateEffect, StateField, Text } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, Panel, ViewPlugin, ViewUpdate, WidgetType, showPanel } from "@codemirror/view";
import { createAnswer } from "./answer";
import type { LineResult } from "./engine/sheet";
import { Sheet } from "./sheets";

/** Asks open editors to work everything out again, for example after new exchange rates. */
export const refresh = StateEffect.define<null>();

class AnswerWidget extends WidgetType {
	constructor(readonly result: LineResult) { super(); }
	override eq(other: AnswerWidget): boolean {
		return other.result.text === this.result.text && other.result.error === this.result.error && other.result.isTotal === this.result.isTotal;
	}
	override toDOM(view: EditorView): HTMLElement {
		return createAnswer(view.dom.ownerDocument, this.result);
	}
	override ignoreEvent(): boolean { return true; }
}

export interface EditorHost {
	findSheets(lines: string[]): Sheet[];
	showKeys(): boolean;
	currencyKey(): string;
}

export interface EditorParts {
	extension: Extension;
	sheets: StateField<Sheet[]>;
}

export function createEditorExtension(host: EditorHost): EditorParts {
	const read = (doc: Text) => host.findSheets(doc.toJSON());
	const sheets = StateField.define<Sheet[]>({
		create: (state) => read(state.doc),
		update: (value, tr) => (tr.docChanged || tr.effects.some((e) => e.is(refresh)) ? read(tr.state.doc) : value),
	});

	const build = (view: EditorView): DecorationSet => {
		const { doc } = view.state;
		const found: { line: number; result: LineResult }[] = [];
		for (const sheet of view.state.field(sheets)) {
			for (const { from, to } of view.visibleRanges) {
				const first = Math.max(sheet.from, doc.lineAt(from).number - 1), last = Math.min(sheet.to - 1, doc.lineAt(to).number - 1);
				for (let n = first; n <= last; n++) {
					const result = sheet.results[n - sheet.from];
					if (result?.text) found.push({ line: n + 1, result });
				}
			}
		}
		found.sort((a, b) => a.line - b.line);
		const builder = new RangeSetBuilder<Decoration>();
		let previous = 0;
		for (const { line, result } of found) {
			if (line === previous) continue; // two visible ranges can share a line
			previous = line;
			const { from, to } = doc.line(line);
			builder.add(from, from, Decoration.line({ class: "napkin-line" }));
			builder.add(to, to, Decoration.widget({ widget: new AnswerWidget(result), side: 1 }));
		}
		return builder.finish();
	};

	const answers = ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;
			constructor(view: EditorView) { this.decorations = build(view); }
			update(u: ViewUpdate): void {
				if (u.docChanged || u.viewportChanged || u.startState.field(sheets) !== u.state.field(sheets)) this.decorations = build(u.view);
			}
		},
		{ decorations: (v) => v.decorations },
	);

	const keys = StateField.define<boolean>({
		create: () => false,
		update: (_, tr) => {
			if (!host.showKeys()) return false;
			const line = tr.state.doc.lineAt(tr.state.selection.main.head).number - 1;
			return tr.state.field(sheets).some((s) => line >= s.from && line < s.to);
		},
		provide: (f) => showPanel.from(f, (on) => (on ? (view) => keyRow(view, host.currencyKey()) : null)),
	});

	return { sheets, extension: [sheets, answers, keys] };
}

// ---------------------------------------------------------------- key row

/** Symbols that take several taps to reach on a phone keyboard. */
function keyRow(view: EditorView, money: string): Panel {
	const doc = view.dom.ownerDocument;
	const dom = doc.createElement("div");
	dom.className = "napkin-keys";
	dom.setAttribute("role", "toolbar");
	dom.setAttribute("aria-label", "Calculator keys");
	const keys: [string, string, string?][] = [
		["+", " + ", "Plus"], ["−", " - ", "Minus"], ["×", " × ", "Times"], ["÷", " ÷ ", "Divided by"], ["=", " = ", "Equals"], ["%", "%", "Percent"],
		[money, money, "Currency"], ["(", "(", "Open bracket"], [")", ")", "Close bracket"], [":", ": ", "Label"], ["of", " of "], ["in", " in "], ["prev", "prev", "Previous answer"], ["total", "total"], ["today", "today"],
	];
	for (const [label, text, name] of keys) {
		const key = doc.createElement("button");
		key.className = "napkin-key";
		key.type = "button";
		key.tabIndex = -1;
		key.textContent = label;
		key.setAttribute("aria-label", name ?? label);
		// Keeps focus in the note so the phone's keyboard stays open.
		key.addEventListener("mousedown", (e) => e.preventDefault());
		key.addEventListener("click", (e) => {
			e.preventDefault();
			insertKey(view, text);
		});
		dom.appendChild(key);
	}

	// Obsidian's own mobile toolbar can float over the editor. Lift the row above it when it does.
	const lift = () => {
		if (!dom.isConnected) return;
		const bar = doc.querySelector(".mobile-toolbar")?.getBoundingClientRect();
		const box = (dom.parentElement ?? view.dom).getBoundingClientRect(); // its bottom edge doesn't move with the margin
		const overlap = bar && bar.height > 0 && bar.top < box.bottom ? Math.ceil(box.bottom - bar.top) : 0;
		const next = overlap > 0 ? `${overlap}px` : "";
		if (dom.style.marginBottom !== next) dom.style.marginBottom = next;
	};
	const win = doc.defaultView ?? window;
	const observer = new ResizeObserver(lift);
	return {
		dom,
		top: false,
		mount: () => {
			observer.observe(view.dom);
			const bar = doc.querySelector(".mobile-toolbar");
			if (bar) observer.observe(bar);
			win.visualViewport?.addEventListener("resize", lift);
			lift();
		},
		update: lift,
		destroy: () => {
			observer.disconnect();
			win.visualViewport?.removeEventListener("resize", lift);
		},
	};
}

function insertKey(view: EditorView, text: string): void {
	const { from, to } = view.state.selection.main;
	const line = view.state.doc.lineAt(from);
	const before = view.state.sliceDoc(line.from, from), after = view.state.sliceDoc(to, to + 1);
	if (/^\s/.test(text) && (/\s$/.test(before) || !before)) text = text.trimStart();
	if (/[\p{L}]$/u.test(before) && /^\p{L}/u.test(text)) text = ` ${text}`;
	if (after === " ") text = text.trimEnd();
	view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: "input.type", scrollIntoView: true });
}
