import { Name, isReserved } from "./lexer";
import { Aggregate, evaluate } from "./parser";
import { CalcError, Options, Quantity, Value, add, dimsOf, divide, format, qty, sameDims } from "./value";

export interface LineResult {
	/** The answer or error text. Undefined when the line isn't math. */
	text?: string;
	error?: boolean;
	value?: Value;
	/** The variable or label this line defines. */
	name?: string;
	isTotal?: boolean;
}

interface Row { kind: "blank" | "break" | "text" | "item" | "sum"; value?: Value }

export interface SheetOptions extends Options {
	/** True for whole notes, where "- " starts a list item rather than a subtraction. */
	markdown: boolean;
}

const ASSIGN = /^([\p{L}_][\p{L}\p{N}_ '’&.-]*?)\s*([-+*/])?=(?!=)\s*(.+)$/u;
const LABEL = /^([^:=]*\p{L}[^:=]*):(?=\s|[^\s\d/])\s*(.*)$/u;

function clean(line: string, markdown: boolean): string {
	let s = line.replace(/\u00a0/g, " ").trim();
	if (markdown) s = s.replace(/^>\s?/, "").replace(/^(?:- |\* (?=[^\d$(])|\d+[.)] )(?:\[.\] )?/, "");
	s = s.replace(/(^|\s)\/\/.*$/, "").replace(/%%.*?%%/g, "");
	s = s.replace(/"[^"]*"|“[^”]*”/g, " "); // quoted text is a comment
	s = s.replace(/\*\*(?=\S)([^*]*[^*\s])\*\*/g, "$1").replace(/`([^`]*)`/g, "$1").replace(/\\([*$_~])/g, "$1");
	return s.replace(/\s*=\s*$/, "").trim();
}

/** Works out every line of a sheet from top to bottom. */
export function evaluateSheet(lines: string[], o: SheetOptions): LineResult[] {
	const names = new Map<string, Value>();
	let sorted: Name[] = [];
	const rows: Row[] = [];
	let previous: Value | undefined;

	const define = (name: string, value: Value): void => {
		names.set(name.toLowerCase().replace(/\s+/g, " "), value);
		sorted = [...names].map(([n, v]) => ({ name: n, value: v })).sort((a, b) => b.name.length - a.name.length);
	};
	const aggregate = (kind: Aggregate): Value => summarize(rows, kind, o);

	return lines.map((raw): LineResult => {
		const heading = /^\s*#{1,6}\s/.test(raw) || /^\s*(-{3,}|={3,}|\*{3,})\s*$/.test(raw);
		if (heading) { rows.push({ kind: "break" }); return {}; }
		if (!raw.trim()) { rows.push({ kind: "blank" }); return {}; }
		const src = clean(raw, o.markdown);
		if (!src || src.startsWith("#")) { rows.push({ kind: "text" }); return {}; }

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
		if (assigned && op) body = `prev ${op} (${body})`;
		try {
			if (!body) throw new CalcError("Empty");
			const start = op ? names.get(name!.toLowerCase()) : previous;
			const result = evaluate(body, { options: o, names: sorted, previous: start, aggregate });
			const text = format(result.value, o);
			const isTotal = result.aggregate === "sum" || result.aggregate === "grand";
			const usable = !!name && (assigned || !isReserved(name, o.dollar));
			if (usable) define(name!, result.value);
			rows.push(isTotal ? { kind: "sum", value: result.value } : result.aggregate ? { kind: "text" } : { kind: "item", value: result.value });
			previous = result.value;
			return { text, value: result.value, name: usable ? name : undefined, isTotal };
		} catch (e) {
			if (!(e instanceof CalcError)) throw e;
			rows.push({ kind: "text" });
			return e.shown ? { text: e.message, error: true } : {};
		}
	});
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
