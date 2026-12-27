import { Name, TAG, isGrammar, isReserved } from "./lexer";
import { Aggregate, evaluate } from "./parser";
import { CustomUnits, defineUnit, lookupUnit } from "./units";
import { CalcError, Options, Quantity, Value, add, convert, dimsOf, divide, format, qty, sameDims } from "./value";

export interface LineResult {
	/** The answer or error text. Undefined when the line isn't math. */
	text?: string;
	error?: boolean;
	value?: Value;
	/** The variable or label this line defines. */
	name?: string;
	isTotal?: boolean;
}

interface Row { kind: "blank" | "break" | "text" | "item" | "sum"; value?: Value; tags?: string[] }

export interface SheetOptions extends Options {
	/** True for whole notes, where "- " starts a list item rather than a subtraction. */
	markdown: boolean;
	/** Names and units from the definitions note. A sheet can give them a new value for itself. */
	shared?: Shared;
}

export interface Shared {
	names: Map<string, Value>;
	units: CustomUnits;
	/** The names as they were typed, with their answers. */
	list: { name: string; answer: string }[];
}

const ASSIGN = /^([\p{L}_][\p{L}\p{N}_ '’&.-]*?)\s*([-+*/])?=(?!=)\s*(.+)$/u;
const UNIT = /^1 +(\p{L}[\p{L}\p{N} ]*?)\s*=(?!=)\s*(.+)$/u;
const IF = /^if\s+(.+?)\s+then\s+(.+?)(?:\s+else\s+(.+))?$/iu;
/** "$5 if nights > 3 else $8", "false unless paid" */
const IF_LAST = /^(.+?)\s+(if|unless)\s+(.+?)(?:\s+else\s+(.+))?$/iu;
const LABEL = /^([^:=]*\p{L}[^:=]*):(?=\s|[^\s\d/])\s*(.*)$/u;

function clean(line: string, markdown: boolean): string {
	let s = line.replace(/\u00a0/g, " ").trim();
	if (markdown) s = s.replace(/^>\s?/, "").replace(/^(?:- |\* (?=[^\d$(])|\d+[.)] )(?:\[.\] )?/, "");
	s = s.replace(/(^|\s)\/\/.*$/, "").replace(/%%.*?%%/g, "");
	s = s.replace(/"[^"]*"|“[^”]*”/g, " "); // quoted text is a comment
	s = s.replace(/\*\*(?=\S)([^*]*[^*\s])\*\*/g, "$1").replace(/`([^`]*)`/g, "$1").replace(/\\([*$_~])/g, "$1");
	return s.replace(/\s*=\s*$/, "").trim();
}

const TAGS = new RegExp(`(^|\\s)${TAG}`, "gu");

/** Takes the tags off a line. The ones it asks about, as in "total of #food", stay where they are. */
function splitTags(line: string): { text: string; tags: string[] } {
	const tags: string[] = [];
	let askedTo = -1;
	const text = line.replace(TAGS, (all: string, space: string, tag: string, at: number) => {
		const before = line.slice(0, at);
		const asked = /(?:^|[^\p{L}])(?:total|sum|subtotal|average|avg|mean|count)(?:\s+(?:of|for))?$/iu.test(before) ||
			(askedTo >= 0 && /^\s*(?:,|and)?$/i.test(line.slice(askedTo, at)));
		if (asked) { askedTo = at + all.length; return all; }
		tags.push(tag.toLowerCase());
		return space;
	});
	return { text: text.trim(), tags };
}

/** Works out every line of a sheet from top to bottom. */
export function evaluateSheet(lines: string[], o: SheetOptions): LineResult[] {
	return workOut(lines, o).results;
}

/** Reads the names set with "=" and the units in a definitions note. */
export function readDefinitions(lines: string[], o: SheetOptions): Shared {
	const { shared, results } = workOut(lines, { ...o, shared: undefined });
	const answers = new Map<string, { name: string; answer: string }>();
	for (const { name, text } of results) if (name && shared.names.has(keyOf(name))) answers.set(keyOf(name), { name, answer: text ?? "" });
	return { ...shared, list: [...answers.values()] };
}

const keyOf = (name: string): string => name.toLowerCase().replace(/\s+/g, " ");

/** "1 watermelon = 20 lb" */
function addUnit(units: CustomUnits, name: string, size: Value, o: Options): void {
	const known = lookupUnit(name, o.dollar);
	if (known?.[0]!.unit.currency) throw new CalcError(`"${name}" is a currency, so its value comes from exchange rates`, true);
	if (isGrammar(name)) throw new CalcError(`A unit can't be called "${name}"`, true);
	if (size.type !== "quantity" || !size.terms.length || !(size.n > 0)) throw new CalcError('A unit needs a size, such as "20 lb"', true);
	if (size.terms.some((t) => t.unit.offset)) throw new CalcError("A temperature can't be the size of a unit", true);
	// "1 inch = 2.54 cm" says nothing new.
	if (known && sameDims(dimsOf(known), dimsOf(size.terms)) && Math.abs(convert(qty(1, known), size.terms, o).n / size.n - 1) < 1e-9) return;
	defineUnit(units, name, { n: size.n, terms: size.terms });
}

function workOut(lines: string[], sheet: SheetOptions): { results: LineResult[]; shared: Omit<Shared, "list"> } {
	const units: CustomUnits = new Map(sheet.shared?.units);
	const o: SheetOptions = { ...sheet, units };
	const names = new Map<string, Value>(sheet.shared?.names), set = new Map<string, Value>();
	let sorted: Name[] = [];
	const rows: Row[] = [];
	let previous: Value | undefined;

	const define = (name: string, value: Value): void => {
		names.set(keyOf(name), value);
		sort();
	};
	const sort = (): void => {
		sorted = [...names].map(([n, v]) => ({ name: n, value: v })).sort((a, b) => b.name.length - a.name.length);
	};
	sort();
	const aggregate = (kind: Aggregate, tags?: string[]): Value => (tags ? summarizeTagged(rows, kind, tags, o) : summarize(rows, kind, o));

	const evaluateHere = (body: string, before = previous) => evaluate(body, { options: o, names: sorted, previous: before, aggregate });

	/** Whether a condition holds, or undefined when it isn't one. */
	const holds = (condition: string): boolean | undefined => {
		try {
			const { value } = evaluateHere(condition.replace(/(^|[^=<>!])=(?!=)/g, "$1=="));
			return value.type === "bool" ? value.b : undefined;
		} catch (e) {
			if (!(e instanceof CalcError) || e.shown) throw e;
			return undefined;
		}
	};
	/** The side of an "if" that applies. Empty when there is none, and the text itself when it isn't an "if". */
	const choose = (text: string): string => {
		const first = IF.exec(text), last = first ? null : IF_LAST.exec(text);
		const condition = first?.[1] ?? last?.[3];
		if (!condition) return text;
		const met = holds(condition);
		if (met === undefined) {
			if (/[=<>≤≥≠]/.test(condition)) throw new CalcError("Not math");
			return text; // "$5 if it rains"
		}
		if (first) return choose((met ? first[2] : first[3]) ?? "");
		if (met === (last![2]!.toLowerCase() === "if")) return last![1]!;
		const flag = /^(true|false)$/i.exec(last![1]!);
		return last![4] !== undefined ? choose(last![4]) : flag ? String(flag[1]!.toLowerCase() === "false") : "";
	};

	const readLine = (line: string, tags: string[]): LineResult => {
		const src = IF.test(line) ? choose(line) : line;
		if (!src) { rows.push({ kind: "text" }); return {}; }
		const unit = UNIT.exec(src) ?? /^(\p{L}[\p{L}\p{N} ]*?)\s*=\s*new unit$/iu.exec(src);
		if (unit) {
			const unitName = unit[1]!;
			let value: Value;
			if (unit[2]) {
				({ value } = evaluateHere(unit[2]));
				addUnit(units, unitName, value, o);
			} else {
				if (isGrammar(unitName) || lookupUnit(unitName, o.dollar)) throw new CalcError(`"${unitName}" already means something`, true);
				value = qty(1, [{ unit: defineUnit(units, unitName), pow: 1 }]);
			}
			rows.push({ kind: "text" });
			return { text: format(value, o), value };
		}

		let name: string | undefined, body = src, assigned = false, op: string | undefined;
		const assign = ASSIGN.exec(src), label = assign ? null : LABEL.exec(src);
		if (assign) {
			[, name, op, body] = assign as unknown as [string, string, string | undefined, string];
			assigned = true;
		} else if (label) {
			name = label[1]!.trim();
			body = label[2]!;
		} else if (previous && /^(?:[+*/×÷^]|[-−]\s)/.test(src) && !/^\*\S*\p{L}/u.test(src)) {
			body = `prev ${src}`; // a line starting with an operator carries on from the last answer
		}
		if (!body) throw new CalcError("Empty");
		body = choose(body);
		if (!body) { rows.push({ kind: "text" }); return {}; }
		if (assigned && op) body = `prev ${op} (${body})`;
		const start = op ? names.get(keyOf(name!)) : previous;
		const result = evaluateHere(body, start);
		if (!name && /^(?:true|false)$/i.test(src)) throw new CalcError("Just a word");
		const text = format(result.value, o);
		const isTotal = result.aggregate === "sum" || result.aggregate === "grand";
		const usable = !!name && (assigned || !isReserved(name, o.dollar, units));
		if (usable) define(name!, result.value);
		if (usable && assigned) set.set(keyOf(name!), result.value);
		rows.push(result.aggregate ? (isTotal && !result.tagged ? { kind: "sum", value: result.value } : { kind: "text" }) : { kind: "item", value: result.value, tags });
		previous = result.value;
		return { text, value: result.value, name: usable ? name : undefined, isTotal };
	};

	const results = lines.map((raw): LineResult => {
		const heading = /^\s*#{1,6}\s/.test(raw) || /^\s*(-{3,}|={3,}|\*{3,})\s*$/.test(raw);
		if (heading) { rows.push({ kind: "break" }); return {}; }
		if (!raw.trim()) { rows.push({ kind: "blank" }); return {}; }
		const { text: src, tags } = splitTags(clean(raw, o.markdown));
		if (!src || src.startsWith("#")) { rows.push({ kind: "text" }); return {}; }
		try {
			return readLine(src, tags);
		} catch (e) {
			if (!(e instanceof CalcError)) throw e;
			rows.push({ kind: "text" });
			return e.shown ? { text: e.message, error: true } : {};
		}
	});
	return { results, shared: { names: set, units } };
}

/** Adds up the lines above, back to the last heading, total or blank line. */
function summarize(rows: Row[], kind: Aggregate, o: Options): Value {
	const values: Quantity[] = [];
	const collect = (row: Row): void => {
		if (row.value?.type === "quantity") values.unshift(row.value);
	};
	if (kind === "grand") {
		for (let i = rows.length - 1; i >= 0; i--) if (rows[i]!.kind === "item") collect(rows[i]!);
	} else {
		let i = rows.length - 1;
		for (; i >= 0; i--) {
			const row = rows[i]!;
			if (row.kind === "break" || (row.kind === "blank" && values.length)) break;
			if (row.kind === "item") collect(row);
			// A subtotal stands in for the lines above it. Averages and counts look past it.
			if (row.kind === "sum" && kind === "sum") { collect(row); break; }
		}
	}
	return combine(values, kind, o);
}

/** Adds up every line above with one of the tags. "#food" includes "#food/lunch", as it does in Obsidian's search. */
function summarizeTagged(rows: Row[], kind: Aggregate, tags: string[], o: Options): Value {
	const has = (row: Row) => row.kind === "item" && row.tags?.some((t) => tags.some((want) => t === want || t.startsWith(`${want}/`)));
	const values = rows.filter(has).map((row) => row.value).filter((v): v is Quantity => v?.type === "quantity");
	if (!values.length) throw new CalcError(`No amounts above are tagged ${tags.map((t) => `#${t}`).join(" or ")}`, true);
	return combine(values, kind, o);
}

function combine(values: Quantity[], kind: Aggregate, o: Options): Value {
	// Money wins, then the first unit used. Lines that measure something else are left out.
	const money = values.find((v) => sameDims(dimsOf(v.terms), { C: 1 }));
	const lead = money ?? values.find((v) => v.terms.length);
	const dims = lead ? dimsOf(lead.terms) : {};
	const same = values.filter((v) => sameDims(dimsOf(v.terms), dims));
	if (kind === "count") return qty(same.length);
	if (!same.length) throw new CalcError("Nothing to add up");
	const sum = same.reduce<Value>((a, b) => add(a, b, 1, o), qty(0, same[0]!.terms, same[0]!.format)) as Quantity;
	return kind === "average" ? divide(sum, qty(same.length), o) : sum;
}
