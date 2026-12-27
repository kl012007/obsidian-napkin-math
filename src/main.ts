import type { EditorView } from "@codemirror/view";
import { Editor, Events, MarkdownView, Notice, Platform, Plugin, TAbstractFile, TFile, moment, normalizePath } from "obsidian";
import { copyText } from "./answer";
import { EditorParts, createEditorExtension, refresh } from "./editor";
import { LineResult, Shared, SheetOptions, evaluateSheet, readDefinitions } from "./engine/sheet";
import { CRYPTOCURRENCIES, CURRENCIES, RateService } from "./rates";
import { CalcBlock, DrawnSheet, SheetSection } from "./reading";
import { DEFAULTS, NapkinSettingTab, Settings, currencyKey } from "./settings";
import { LANGUAGES, Sheet, definitionLines, findSheets } from "./sheets";
import { NameSuggest } from "./suggest";

const NEW_DEFINITIONS = `---
calc: true
---
// Names and units here work in all your sheets. For example:
// vat = 20%
// 1 crate = 24 kg
// task = new unit

`;

const cmOf = (editor: Editor): EditorView | undefined => (editor as unknown as { cm?: EditorView }).cm;

export default class NapkinMathPlugin extends Plugin {
	override settings: Settings = DEFAULTS;
	readonly events = new Events();
	private editorParts!: EditorParts;
	private rates!: RateService;
	private crypto!: RateService;
	/** Text of the definitions note, and what it defines once a sheet has needed it. */
	private definitions: { text: string; shared?: Shared } = { text: "" };
	private lastFound: { key: string; sheets: Sheet[] } | undefined;

	override async onload(): Promise<void> {
		this.settings = Object.assign({}, DEFAULTS, await this.loadData());
		this.rates = new RateService(CURRENCIES, () => this.settings.rateCache, () => this.settings.liveRates, async (cache) => {
			this.settings.rateCache = cache;
			await this.saveSettings();
		});
		this.crypto = new RateService(CRYPTOCURRENCIES, () => this.settings.cryptoCache, () => this.settings.liveRates, async (cache) => {
			this.settings.cryptoCache = cache;
			await this.saveSettings();
		});

		this.editorParts = createEditorExtension({
			findSheets: (lines) => this.findSheets(lines),
			showKeys: () => this.settings.keyRow === "always" || (this.settings.keyRow === "mobile" && Platform.isMobile),
			currencyKey: () => currencyKey(this.settings.homeCurrency),
		});
		this.registerEditorExtension(this.editorParts.extension);
		this.registerEditorSuggest(new NameSuggest(this));

		for (const language of LANGUAGES) {
			try {
				this.registerMarkdownCodeBlockProcessor(language, (source, el, ctx) => ctx.addChild(new CalcBlock(el, source, ctx, this)));
			} catch {
				console.warn(`Napkin Math: another plugin already handles "${language}" blocks`);
			}
		}
		this.registerMarkdownPostProcessor((el, ctx) => {
			// Exporters and embedded sections can leave the properties out of the text they draw.
			const properties = (ctx.frontmatter ?? this.app.metadataCache.getCache(ctx.sourcePath)?.frontmatter) as { calc?: unknown } | undefined;
			if (!properties?.calc) return;
			if (ctx.getSectionInfo(el)) { ctx.addChild(new SheetSection(el, ctx, this)); return; }
			const sheet = new DrawnSheet(el, ctx, this);
			ctx.addChild(sheet);
			return sheet.match();
		});

		this.addSettingTab(new NapkinSettingTab(this.app, this));
		this.addRibbonIcon("calculator", "New calculation sheet", () => void this.newSheet());
		this.addCommands();

		// "today" and "days until" move on at midnight, or when a phone wakes up on a new day.
		let day = new Date().toDateString();
		this.registerInterval(window.setInterval(() => {
			const today = new Date().toDateString();
			if (today !== day) { day = today; this.refreshAll(); }
		}, 60000));
		const reload = (file: TAbstractFile) => { if (file.path === this.definitionsPath()) void this.loadDefinitions(); };
		this.registerEvent(this.app.vault.on("modify", reload));
		this.registerEvent(this.app.vault.on("delete", reload));
		this.registerEvent(this.app.vault.on("rename", (file, before) => {
			if (before !== this.definitionsPath()) { reload(file); return; }
			this.settings.definitions = file.path;
			void this.saveSettings();
		}));
		this.app.workspace.onLayoutReady(() => {
			// Obsidian reports every note as new while it starts, so listen from here on.
			this.registerEvent(this.app.vault.on("create", reload));
			this.refreshAll();
			void this.loadDefinitions();
		});
	}

	// ------------------------------------------------ definitions note

	private definitionsPath(): string {
		const path = this.settings.definitions;
		return path && normalizePath(path.endsWith(".md") ? path : `${path}.md`);
	}

	async loadDefinitions(): Promise<void> {
		const path = this.definitionsPath(), file = path ? this.app.vault.getAbstractFileByPath(path) : null;
		const text = file instanceof TFile ? await this.app.vault.cachedRead(file) : "";
		if (text === this.definitions.text) return;
		this.definitions = { text };
		this.refreshAll();
	}

	shared(): Shared {
		return (this.definitions.shared ??= readDefinitions(definitionLines(this.definitions.text.split("\n")), this.baseOptions(true)));
	}

	async openDefinitions(): Promise<void> {
		try {
			if (!this.settings.definitions) {
				const folder = this.settings.folder ? normalizePath(this.settings.folder) : "";
				this.settings.definitions = `${folder ? `${folder}/` : ""}Definitions.md`;
				await this.saveSettings();
			}
			const path = this.definitionsPath(), folder = path.slice(0, Math.max(0, path.lastIndexOf("/")));
			let file = this.app.vault.getAbstractFileByPath(path);
			if (!file) {
				if (folder && !this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
				file = await this.app.vault.create(path, NEW_DEFINITIONS);
			}
			if (file instanceof TFile) await this.app.workspace.getLeaf(false).openFile(file);
			await this.loadDefinitions();
		} catch (e) {
			console.error(e);
			new Notice("Couldn't open the definitions note. Check its path in settings.");
		}
	}

	private addCommands(): void {
		this.addCommand({ id: "new-sheet", name: "New calculation sheet", icon: "calculator", callback: () => void this.newSheet() });
		this.addCommand({
			id: "insert-block", name: "Insert calc block", icon: "square-function",
			editorCallback: (editor) => {
				const selected = editor.getSelection(), { line, ch } = editor.getCursor("from");
				const lead = ch > 0 ? "\n" : "";
				editor.replaceSelection(`${lead}\`\`\`calc\n${selected}\n\`\`\`\n`);
				const at = line + (lead ? 1 : 0) + 1 + (selected ? selected.split("\n").length - 1 : 0);
				editor.setCursor({ line: at, ch: editor.getLine(at).length });
				editor.focus();
			},
		});
		this.addCommand({
			id: "toggle-note", name: "Turn answers on or off for this note", icon: "equal",
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (file?.extension !== "md") return false;
				if (!checking) void this.toggleNote(file);
				return true;
			},
		});
		this.addCommand({
			id: "copy-sheet", name: "Copy sheet with answers", icon: "clipboard-copy",
			editorCallback: (editor) => {
				const line = editor.getCursor().line, sheets = this.sheetsIn(editor);
				const sheet = sheets.find((s) => line >= s.from && line < s.to) ?? sheets[0];
				if (!sheet) { new Notice("This note has no calculations. Insert a calc block first."); return; }
				const rows = sheet.results.map((r, i) => editor.getLine(sheet.from + i) + (r.text && !r.error ? `  → ${r.text}` : ""));
				void copyText(rows.join("\n").trim(), "Copied sheet with answers");
			},
		});
		this.addCommand({ id: "open-definitions", name: "Open definitions note", icon: "book-a", callback: () => void this.openDefinitions() });
		this.addCommand({ id: "update-rates", name: "Update exchange rates", icon: "refresh-cw", callback: () => void this.updateRates() });
	}

	// ------------------------------------------------ evaluation

	private options(markdown: boolean): SheetOptions {
		return { ...this.baseOptions(markdown), shared: this.shared() };
	}

	private baseOptions(markdown: boolean): SheetOptions {
		const s = this.settings;
		return {
			markdown, decimals: s.decimals, commaDecimal: s.commaDecimal, dollar: s.dollar, dayFirst: s.dateOrder === "auto" ? deviceIsDayFirst() : s.dateOrder === "dmy",
			rates: { ...s.rateCache.rates, ...s.cryptoCache.rates }, onRateUsed: (unit) => (unit.crypto ? this.crypto : this.rates).used(), now: () => new Date(),
		};
	}

	evaluate(lines: string[], markdown: boolean): LineResult[] {
		return evaluateSheet(lines, this.options(markdown));
	}

	/** Reading view asks once per section, so the last note is remembered. */
	findSheets(lines: string[]): Sheet[] {
		const key = lines.join("\n");
		if (this.lastFound?.key !== key) this.lastFound = { key, sheets: findSheets(lines, (md) => this.options(md)) };
		return this.lastFound.sheets;
	}

	sheetsIn(editor: Editor): Sheet[] {
		return cmOf(editor)?.state.field(this.editorParts.sheets, false) ?? this.findSheets(editor.getValue().split("\n"));
	}

	refreshAll(): void {
		this.lastFound = undefined;
		this.definitions.shared = undefined; // rates, settings or the day may have changed
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf.view instanceof MarkdownView) cmOf(leaf.view.editor)?.dispatch({ effects: refresh.of(null) });
		});
		this.events.trigger("refresh");
	}

	// ------------------------------------------------ actions

	private async newSheet(): Promise<void> {
		try {
			const folder = this.settings.folder ? normalizePath(this.settings.folder) : "";
			if (folder && !this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
			const base = `${folder ? `${folder}/` : ""}Calculation ${moment().format("YYYY-MM-DD HHmm")}`;
			let path = `${base}.md`;
			for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = `${base} ${n}.md`;
			const file = await this.app.vault.create(path, "---\ncalc: true\n---\n");
			const leaf = this.app.workspace.getLeaf(false);
			await leaf.openFile(file, { state: { mode: "source" } });
			if (leaf.view instanceof MarkdownView) {
				const { editor } = leaf.view;
				editor.setCursor({ line: editor.lastLine(), ch: 0 });
				editor.focus();
			}
		} catch (e) {
			console.error(e);
			new Notice("Couldn't create the sheet. Check the new sheet folder in settings.");
		}
	}

	private async toggleNote(file: TFile): Promise<void> {
		// Save open editors first. Changing the file underneath unsaved typing would lose it.
		const open = this.app.workspace.getLeavesOfType("markdown").map((leaf) => leaf.view);
		for (const view of open) if (view instanceof MarkdownView && view.file === file) await view.save();
		await this.app.fileManager.processFrontMatter(file, (properties: Record<string, unknown>) => {
			if (properties.calc) delete properties.calc;
			else properties.calc = true;
		});
	}

	async updateRates(): Promise<void> {
		try {
			await this.rates.fetch();
			if (this.settings.cryptoCache.fetchedAt) await this.crypto.fetch(); // only for people who use them
			new Notice("Exchange rates updated.");
		} catch (e) {
			console.error(e);
			new Notice("Couldn't download exchange rates. Check your connection and try again.");
		}
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.refreshAll();
	}
}

function deviceIsDayFirst(): boolean {
	const parts = new Intl.DateTimeFormat().formatToParts(new Date());
	return parts.findIndex((p) => p.type === "day") < parts.findIndex((p) => p.type === "month");
}
