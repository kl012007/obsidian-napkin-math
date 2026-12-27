import { Name, SOFT, Token, tokenize } from "./lexer";
import { Term, Unit, unitById } from "./units";
import {
	CalcError, DateValue, Format, Options, Quantity, Value, add, convert, difference, dimsOf, divide, isTime, multiply, power, qty, roundTo, sameDims, workdaysBetween,
} from "./value";
import { asLocal, matchZone, wallClockIn } from "./zones";

export type Aggregate = "sum" | "grand" | "average" | "count";
export interface Context {
	options: Options;
	names: Name[];
	previous?: Value;
	aggregate: (kind: Aggregate) => Value;
}
export interface Result {
	value: Value;
	/** Set when the whole expression is just "total", "average" and so on. */
	aggregate?: Aggregate;
}

const FUNCTIONS: Record<string, (n: number) => number> = {
	sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: (n) => roundTo(n, 0), ln: Math.log, log: Math.log10,
	log10: Math.log10, log2: Math.log2, exp: Math.exp, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, fact: factorial,
};
const KEEPS_UNIT = new Set(["abs", "floor", "ceil", "round"]);
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const AGGREGATES: Record<string, Aggregate> = { total: "sum", sum: "sum", subtotal: "sum", average: "average", avg: "average", mean: "average", count: "count" };
const SCALES: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12, dozen: 12 };

function factorial(n: number): number {
	if (n < 0 || !Number.isInteger(n)) throw new CalcError("Factorials need a whole number", true);
	let f = 1;
	for (let i = 2; i <= Math.min(n, 171); i++) f *= i;
	return f;
}

const fail = (): never => { throw new CalcError("Not math"); };

/**
 * Works out one line. A first pass must understand every word. If that fails, words that mean
 * nothing are skipped, so "$20 for lunch + $5 for coffee" still adds up.
 */
export function evaluate(src: string, ctx: Context): Result {
	const tokens = tokenize(src, ctx.names, ctx.options);
	if (!tokens.length) fail();
	const filters: ((t: Token) => boolean)[] = [
		() => true,
		(t) => t.type !== "unknown",
		(t) => t.type !== "unknown" && !(t.type === "word" && SOFT.has(t.text)),
	];
	for (const keep of filters) {
		const kept = tokens.filter(keep);
		if (!kept.length || (kept.length < tokens.length && missingOperand(tokens, keep))) continue;
		try {
			const result = new Parser(src, kept, ctx).run();
			const unit = kept.length < tokens.length ? unknownUnit(tokens) : undefined;
			if (unit) throw new CalcError(`Don't know the unit "${unit}"`, true);
			return result;
		} catch (e) {
			if (!(e instanceof CalcError) || e.shown) throw e;
		}
	}
	return fail();
}

/** The "btc" in "1 btc in usd". Skipping it would turn 1 bitcoin into $1. */
function unknownUnit(tokens: Token[]): string | undefined {
	for (let i = 0; i < tokens.length; i++) {
		if (tokens[i]!.type !== "number" || tokens[i + 1]?.type !== "unknown" || tokens[i - 1]?.type === "money") continue;
		let j = i + 1;
		while (tokens[j]?.type === "unknown") j++;
		const into = tokens[j], target = tokens[j + 1];
		const converts = !!into && (into.type === "word" || into.type === "unit") && ["in", "to", "as", "into"].includes(into.text.toLowerCase());
		if (converts && (target?.type === "unit" || target?.type === "money")) return tokens[i + 1]!.text;
	}
	return undefined;
}

/** True when a skipped word was standing where a value belongs, as in "rent * 2" with no rent. */
function missingOperand(tokens: Token[], keep: (t: Token) => boolean): boolean {
	const edge = (t: Token | undefined) => !t || (t.type === "op" && t.text !== "%" && t.text !== "!");
	const real = (t: Token | undefined) => !!t && t.type === "op";
	for (let i = 0; i < tokens.length; i++) {
		if (keep(tokens[i]!)) continue;
		let j = i;
		while (j < tokens.length && !keep(tokens[j]!)) j++;
		const before = tokens[i - 1], after = tokens[j];
		if (edge(before) && edge(after) && (real(before) || real(after))) return true;
		i = j;
	}
	return false;
}

class Parser {
	private i = 0;
	private o: Options;

	constructor(private src: string, private tokens: Token[], private ctx: Context) {
		this.o = ctx.options;
	}

	private get t(): Token | undefined { return this.tokens[this.i]; }
	private peek(n = 1): Token | undefined { return this.tokens[this.i + n]; }
	private is(...texts: string[]): boolean {
		const t = this.t;
		return !!t && (t.type === "op" || t.type === "word") && texts.includes(t.text);
	}
	private take(...texts: string[]): boolean {
		if (!this.is(...texts)) return false;
		this.i++;
		return true;
	}
	private need(...texts: string[]): void {
		if (!this.take(...texts)) fail();
	}
	/** Matches a run of words, or leaves the position alone. */
	private phrase(...words: string[]): boolean {
		const start = this.i;
		for (const w of words) if (!this.take(...w.split("|"))) { this.i = start; return false; }
		return true;
	}
	private attempt<R>(fn: () => R): R | undefined {
		const start = this.i;
		try {
			return fn();
		} catch (e) {
			if (!(e instanceof CalcError) || e.shown) throw e;
			this.i = start;
			return undefined;
		}
	}

	run(): Result {
		const only = this.tokens.length === 1 || (this.tokens.length === 2 && this.is("grand"));
		if (only) {
			const kind = this.aggregateWord();
			if (kind && this.i === this.tokens.length) return { value: this.ctx.aggregate(kind), aggregate: kind };
			this.i = 0;
		}
		if (this.phrase("what", "is") || this.take("whats")) this.take("the");
		// "mon" alone is more likely half a word than a day.
		if (this.tokens.length === 1 && this.t?.type === "word" && WEEKDAYS.includes(this.t.text)) fail();
		const value = this.expression();
		if (this.t) fail();
		return { value };
	}

	private aggregateWord(): Aggregate | undefined {
		if (this.phrase("grand", "total")) return "grand";
		const t = this.t;
		if (t?.type !== "word" || !AGGREGATES[t.text]) return undefined;
		this.i++;
		return AGGREGATES[t.text];
	}

	// ------------------------------------------------ phrases and conversions

	private expression(): Value {
		let first: Value | undefined;
		if (this.is("monthly", "yearly", "annual")) first = this.attempt(() => this.repayment());
		else if (this.t?.type === "unit") first = this.attempt(() => this.span());
		let left: Value = first ?? this.sum();
		while (this.t && !this.is(")", ",")) {
			const base = left;
			const next: Value | undefined = this.attempt(() => this.suffix(base));
			if (!next) break;
			left = next;
		}
		return left;
	}

	/** "monthly repayment on $10,000 over 6 years at 6%" */
	private repayment(): Value {
		const yearly = this.take("yearly", "annual");
		if (!yearly) this.need("monthly");
		this.need("repayment", "payment");
		this.need("on", "for", "of");
		const loan = this.quantity(this.product());
		this.need("over", "for");
		const years = this.years(this.product());
		this.need("at");
		const rate = this.product();
		if (rate.type !== "percent") return fail();
		const perYear = yearly ? 1 : 12, r = rate.n / 100 / perYear, n = years * perYear;
		return qty(r ? (loan.n * r) / (1 - (1 + r) ** -n) : loan.n / n, loan.terms);
	}

	/** "days until Dec 25", "weeks since 3 March", "workdays from Monday to Friday" */
	private span(): Value {
		const t = this.t;
		if (t?.type !== "unit" || t.terms.length !== 1) return fail();
		const unit = t.terms[0]!.unit;
		if (!unit.dims.T && !unit.dims.W) return fail();
		this.i++;
		let from = this.today(), to: DateValue;
		if (this.take("until", "till", "to")) {
			to = this.date(this.sum());
			if (!to.hasYear && to.hasDate && to.ms < from.ms) to = this.shiftYears(to, 1);
		} else if (this.take("since")) {
			to = from;
			from = this.date(this.sum());
			if (!from.hasYear && from.hasDate && from.ms > to.ms) from = this.shiftYears(from, -1);
		} else {
			const between = this.take("between");
			if (!between) this.need("from");
			from = this.date(this.sum());
			this.need(...(between ? ["and"] : ["to", "until", "till", "through"]));
			to = this.endingAfter(from, this.date(this.sum()));
		}
		if (unit.dims.W) return qty(workdaysBetween(new Date(from.ms), new Date(to.ms)), [{ unit, pow: 1 }]);
		if (to.hasTime && !from.hasTime) from = this.now();
		return convert(difference(from, to), [{ unit, pow: 1 }], this.o);
	}

	private suffix(left: Value): Value {
		const start = this.i;
		if (this.take("after", "for", "over")) return this.growth(left, true);
		if (this.is("at") && this.peek()?.type === "number") return this.growth(left, false);
		if (this.take("rounded")) {
			if (this.t?.type !== "word" || !this.is("to")) return this.rounded(left, 0);
		}
		if (this.phrase("is", "what", "percent|%")) { this.need("of", "on", "off"); return this.percentOf(left); }
		if (!this.take("in", "to", "as", "into")) {
			// "in" lexes as inches, so "5 ft in cm" arrives here as a unit.
			if (this.t?.type !== "unit" || this.t.text.toLowerCase() !== "in") return fail();
			this.i++;
		}
		const asWord = this.tokens[this.i - 1]!.text;
		return this.target(left, asWord, start);
	}

	private target(left: Value, word: string, start: number): Value {
		if (this.phrase("a|an", "percent|%") || (this.is("percent", "%") && ++this.i)) {
			if (this.take("of")) return this.percentOf(left);
			if (this.take("on")) return { type: "percent", n: this.ratio(left) - 100 };
			if (this.take("off")) return { type: "percent", n: 100 - this.ratio(left) };
			const q = this.quantity(left);
			if (q.terms.length) return fail();
			return { type: "percent", n: left.type === "percent" ? left.n : q.n * 100 };
		}
		const formats: [string[], Format["kind"]][] = [[["hex", "hexadecimal"], "hex"], [["binary"], "bin"], [["octal"], "oct"], [["scientific"], "sci"], [["fraction"], "fraction"]];
		const at = this.i;
		this.take("a", "an");
		for (const [words, kind] of formats) {
			if (this.take(...words)) return { ...this.quantity(left), format: { kind } as Format };
		}
		this.i = at;
		if (this.phrase("nearest") || this.phrase("the", "nearest")) {
			const step = this.quantity(this.product()), q = this.quantity(left);
			const size = step.terms.length ? convert(step, q.terms, this.o).n : step.n;
			if (!size) return fail();
			return qty(roundTo(q.n / size, 0) * size, q.terms);
		}
		if (this.t?.type === "number" && ["dp", "decimal", "decimals", "digits", "places"].includes(this.peek()?.text ?? "")) {
			const places = this.t.n;
			this.i += 2;
			this.take("places");
			if (!Number.isInteger(places) || places > 12) return fail();
			return this.rounded(left, places);
		}
		if (left.type === "date") {
			const zone = this.zone();
			if (zone) return { ...left, zone, hasTime: true };
		} else {
			const units = this.attempt(() => this.unitTarget());
			if (units) {
				if (left.type === "percent") return fail();
				const q = this.quantity(left);
				const { terms, split } = units;
				if (split) return { ...convert(q, terms, this.o), format: { kind: "split", units: split } };
				return convert(q, terms, this.o);
			}
		}
		if (word !== "to") return fail();
		// "9am to 5pm", "March 5 to April 10", "50 to 75 as %"
		const right = this.sum();
		if (left.type === "date" && right.type === "date") {
			return difference(left, this.endingAfter(left, right));
		}
		if (left.type === "date" || right.type === "date" || start === 0) return fail();
		if (!(this.phrase("as|in", "a|an", "percent|%") || this.phrase("as|in|is", "percent|%") || this.phrase("is", "what", "percent|%"))) return fail();
		const r = divide(right, left, this.o);
		if (r.terms.length) return fail();
		return { type: "percent", n: (r.n - 1) * 100 };
	}

	private rounded(v: Value, places: number): Value {
		if (v.type === "percent") return { type: "percent", n: roundTo(v.n, places) };
		const q = this.quantity(v);
		return { ...q, n: roundTo(q.n, places), format: { kind: "places", places } };
	}

	private ratio(left: Value): number {
		const r = divide(left, this.product(), this.o);
		if (r.terms.length) throw new CalcError("Those can't be compared as a percentage", true);
		return r.n * 100;
	}
	private percentOf(left: Value): Value {
		return { type: "percent", n: this.ratio(left) };
	}

	/** "$1,000 after 5 years at 7%", "$1,000 at 7% for 5 years compounding monthly" */
	private growth(left: Value, timeFirst: boolean): Value {
		const base = this.quantity(left);
		let years: number, rate: Value;
		if (timeFirst) {
			years = this.years(this.product());
			this.need("at");
			rate = this.product();
		} else {
			this.need("at");
			rate = this.product();
			this.need("for", "over", "after");
			years = this.years(this.product());
		}
		if (rate.type !== "percent") return fail();
		let perYear = 1;
		if (this.take("compounding", "compounded")) {
			if (this.take("monthly")) perYear = 12;
			else this.need("yearly", "annual");
		}
		return qty(base.n * (1 + rate.n / 100 / perYear) ** (years * perYear), base.terms);
	}

	private years(v: Value): number {
		if (!isTime(v)) return fail();
		return convert(v, [{ unit: unitById("year"), pow: 1 }], this.o).n;
	}

	private quantity(v: Value): Quantity {
		if (v.type === "percent") return qty(v.n / 100);
		if (v.type === "date") throw new CalcError("That doesn't work with a date", true);
		return v;
	}

	/** One unit, optionally squared or cubed: "m", "m²", "sq ft". */
	private unitPower(): Term[] {
		let lead = 0;
		if (this.t?.type === "unknown" && /^(sq|cubic|cu)$/i.test(this.t.text)) { lead = /^sq$/i.test(this.t.text) ? 2 : 3; this.i++; }
		else if (this.is("square") && this.peek()?.type === "unit") { lead = 2; this.i++; }
		const t = this.t;
		if (!t || (t.type !== "unit" && t.type !== "money")) return fail();
		if (lead && !t.terms[0]!.unit.dims.L) return fail();
		this.i++;
		let pow = lead || 1;
		if (!lead && this.take("²", "squared")) pow = 2;
		else if (!lead && this.take("³", "cubed")) pow = 3;
		else if (!lead && this.is("^") && this.peek()?.type === "number") {
			pow = (this.peek() as { n: number }).n;
			this.i += 2;
		} else if (!lead && t.type === "unit" && t.end === this.t?.start && this.t.type === "number" && /^[23]$/.test(this.t.text) && t.terms[0]!.unit.dims.L) {
			pow = this.t.n; // m2, cm3
			this.i++;
		}
		return t.terms.map((x) => ({ unit: x.unit, pow: x.pow * pow }));
	}

	/** "km", "km/h", "$ per month" */
	private unitExpression(): Term[] {
		const terms = this.unitPower();
		while (this.is("/", "per")) {
			const more = this.attempt(() => { this.i++; return this.unitPower(); });
			if (!more) break;
			terms.push(...more.map((x) => ({ unit: x.unit, pow: -x.pow })));
		}
		return terms;
	}

	private unitTarget(): { terms: Term[]; split?: Unit[] } {
		const terms = this.unitExpression();
		const single = (x: Term[]) => x.length === 1 && x[0]!.pow === 1 && !x[0]!.unit.currency;
		if (!single(terms)) return { terms };
		const split = [terms[0]!.unit];
		// "in hours and minutes", "to feet and inches"
		while (this.is("and", ",") && this.peek()?.type === "unit") {
			this.i++;
			const next = this.unitPower();
			if (!single(next) || !sameDims(dimsOf(next), dimsOf(terms))) return fail();
			split.push(next[0]!.unit);
		}
		return split.length > 1 ? { terms: [{ unit: split[split.length - 1]!, pow: 1 }], split } : { terms };
	}

	// ------------------------------------------------ arithmetic

	private sum(): Value {
		let left = this.product();
		for (;;) {
			if (this.take("+", "plus", "with")) left = add(left, this.product(), 1, this.o);
			else if (this.take("-", "minus", "without")) left = add(left, this.product(), -1, this.o);
			else return left;
		}
	}

	private product(): Value {
		let left = this.unary();
		for (;;) {
			const at = this.i;
			if (this.take("*", "times") || this.phrase("multiplied", "by")) left = multiply(left, this.unary(), this.o);
			else if (this.take("/") || this.phrase("divided", "by") || this.take("per")) {
				const unit = this.t?.type === "unit" || this.is("square") ? this.attempt(() => this.unitExpression()) : undefined;
				left = divide(left, unit ? qty(1, unit) : this.unary(), this.o);
			} else if (this.take("mod")) {
				const a = this.quantity(left), b = this.quantity(this.unary());
				const size = b.terms.length ? convert(b, a.terms, this.o).n : b.n;
				if (!size) throw new CalcError("Can't divide by zero", true);
				left = qty(((a.n % size) + size) % size, a.terms);
			} else if (this.is("of", "on", "off")) {
				const word = this.t!.text;
				this.i++;
				if (left.type !== "percent") {
					if (word !== "of" || left.type !== "quantity" || left.terms.length) { this.i = at; return left; }
					left = multiply(left, this.unary(), this.o); // half of 50, 1/2 of 50
					continue;
				}
				const back = this.phrase("what", "is"); // 6% off what is 40
				const factor = word === "of" ? left.n / 100 : word === "on" ? 1 + left.n / 100 : 1 - left.n / 100;
				const base = this.unary();
				if (base.type === "percent") left = { type: "percent", n: base.n * factor };
				else left = back ? divide(base, qty(factor), this.o) : { ...multiply(base, qty(factor), this.o), format: undefined };
			} else if (this.is("(") || (this.is("pi", "tau", "e") && this.tokens[this.i - 1]?.type === "number")) {
				left = multiply(left, this.unary(), this.o); // 2(3 + 4), 2 pi
			} else return left;
		}
	}

	private unary(): Value {
		if (this.take("-")) {
			const v = this.unary();
			if (v.type === "date") return fail();
			return { ...v, n: -v.n };
		}
		if (this.take("+")) return this.unary();
		if (this.take("√")) return this.root(this.unary(), 2);
		const base = this.postfix();
		if (this.take("^")) return power(base, this.unary());
		return base;
	}

	private root(v: Value, n: number): Value {
		const q = this.quantity(v);
		if (q.n < 0 && n === 2) throw new CalcError("Can't take the square root of a negative number", true);
		return qty(n === 2 ? Math.sqrt(q.n) : Math.cbrt(q.n), q.terms.map((t) => ({ unit: t.unit, pow: t.pow / n })));
	}

	private postfix(): Value {
		let v = this.primary();
		for (;;) {
			if (v.type === "quantity" && !v.terms.length && this.take("%", "percent")) v = { type: "percent", n: v.n };
			else if (this.take("!")) v = qty(factorial(this.quantity(v).n));
			else if (this.take("squared", "²")) v = power(v, qty(2));
			else if (this.take("cubed", "³")) v = power(v, qty(3));
			else return v;
		}
	}

	private primary(): Value {
		const t = this.t;
		if (!t) return fail();
		switch (t.type) {
			case "number": return this.numberWithUnit();
			case "value": this.i++; return t.value;
			case "money": case "unit": {
				// "$20", "USD 20"
				if (t.terms.length !== 1 || !t.terms[0]!.unit.currency) return fail();
				this.i++;
				const sign = this.is("-") && this.peek()?.type === "number" ? (this.i++, -1) : 1;
				if (this.t?.type !== "number") return fail();
				let n = this.scaled() * sign;
				const again = this.t as Token | undefined;
				let terms = t.terms;
				if (again?.type === "unit" && again.terms[0]!.unit.currency && t.type === "money") { terms = again.terms; this.i++; } // $20 CAD
				return this.rate(qty(n, terms));
			}
			case "date": case "clock": return this.dateAndTime();
			case "op":
				if (this.take("(")) {
					const v = this.expression();
					if (this.t) this.need(")");
					return v;
				}
				return fail();
			case "word": return this.word(t.text);
			default: return fail();
		}
	}

	/** A number token and any "million" or "dozen" after it. */
	private scaled(): number {
		let n = (this.t as { n: number }).n;
		this.i++;
		while (this.t?.type === "word" && SCALES[this.t.text]) n *= SCALES[(this.tokens[this.i++]!).text]!;
		return n;
	}

	private numberWithUnit(): Value {
		const n = this.scaled();
		if (this.inIsConversion()) return qty(n);
		const terms = this.t && this.t.type !== "op" ? this.attempt(() => this.unitPower()) : undefined;
		if (!terms) return this.rate(qty(n));
		let q = qty(n, terms);
		// 5 ft 3 in, 1h30m, 2 hours and 15 minutes
		while (this.is("and") || this.t?.type === "number") {
			const more = this.attempt(() => {
				if (this.is("and")) this.i++;
				if (this.t?.type !== "number") return fail();
				const count = this.scaled();
				if (this.inIsConversion()) return fail();
				let next = this.unitPower();
				if (next[0]!.unit.id === "m" && terms![0]!.unit.id === "hour") next = [{ unit: unitById("min"), pow: 1 }];
				if (next[0]!.unit.currency || !sameDims(dimsOf(next), dimsOf(terms!)) || next[0]!.unit.factor >= q.terms[0]!.unit.factor) return fail();
				return add(q, qty(count, next), 1, this.o) as Quantity;
			});
			if (!more) break;
			q = more;
		}
		return this.rate(q);
	}

	/** Decides whether "in" after a number means "convert to" rather than inches. */
	private inIsConversion(): boolean {
		const t = this.t, next = this.peek();
		if (t?.type !== "unit" || t.text.toLowerCase() !== "in" || !next) return false;
		return next.type === "unit" ? next.text.toLowerCase() !== "in" : next.type === "money" || ["hex", "hexadecimal", "binary", "octal", "scientific", "percent", "%"].includes(next.text);
	}

	/** Binds "/hour" or "per night" to the quantity before it, so $90 ÷ $45/hour is 2 hours. */
	private rate(q: Quantity): Quantity {
		while (this.is("/", "per", "a", "an", "each", "every")) {
			const more = this.attempt(() => {
				const slash = this.is("/", "per");
				if (!slash && !(this.is("a", "an", "each", "every") && this.peek()?.type === "unit")) return fail();
				this.i++;
				if (this.t?.type === "money") return fail();
				return this.unitPower();
			});
			if (!more) break;
			q = divide(q, qty(1, more), this.o);
		}
		return q;
	}

	private word(w: string): Value {
		const kind = this.peek()?.text === "(" ? undefined : this.aggregateWord();
		if (kind) return this.ctx.aggregate(kind);
		if (this.take("prev", "previous", "above", "ans")) return this.ctx.previous ?? fail();
		if (this.take("pi")) return qty(Math.PI);
		if (this.take("tau")) return qty(2 * Math.PI);
		if (this.take("e")) return qty(Math.E);
		if (this.take("half")) { this.take("a", "an"); return qty(0.5); }
		if (this.take("a", "an")) {
			if (this.take("dozen")) return qty(12);
			return qty(1, this.unitPower()); // "an hour"
		}
		if (this.take("dozen")) return qty(12);
		if (this.phrase("square", "root", "of")) return this.root(this.unary(), 2);
		if (this.phrase("cube", "root", "of")) return this.root(this.unary(), 3);
		if (this.is("now", "time", "today", "tomorrow", "yesterday", "next", "last") || WEEKDAYS.includes(w.slice(0, 3))) return this.dateAndTime();
		return this.call(w);
	}

	private call(name: string): Value {
		this.i++;
		if (!this.is("(")) {
			if (!FUNCTIONS[name]) return fail();
			this.take("of");
			return this.apply(name, this.unary()); // sqrt 16
		}
		this.i++;
		const args = [this.expression()];
		while (this.take(",")) args.push(this.expression());
		if (this.t) this.need(")");
		if (FUNCTIONS[name]) {
			if (name === "round" && args.length === 2) return this.rounded(args[0]!, this.quantity(args[1]!).n);
			return args.length === 1 ? this.apply(name, args[0]!) : fail();
		}
		const first = this.quantity(args[0]!);
		const same = args.map((a) => {
			const q = this.quantity(a);
			return q.terms.length && first.terms.length ? convert(q, first.terms, this.o).n : q.n;
		});
		if (name === "min") return qty(Math.min(...same), first.terms);
		if (name === "max") return qty(Math.max(...same), first.terms);
		const sum = args.reduce((a, b) => add(a, b, 1, this.o));
		if (name === "sum" || name === "total") return sum;
		if (["average", "avg", "mean"].includes(name)) return divide(sum, qty(args.length), this.o);
		return fail();
	}

	private apply(name: string, v: Value): Value {
		const fn = FUNCTIONS[name]!;
		if (v.type === "percent" && KEEPS_UNIT.has(name)) return { type: "percent", n: fn(v.n) };
		let q = this.quantity(v);
		if (name === "sqrt") return this.root(q, 2);
		if (name === "cbrt") return this.root(q, 3);
		if (KEEPS_UNIT.has(name)) return qty(fn(q.n), q.terms);
		if (q.terms.length === 1 && q.terms[0]!.unit.dims.A) q = convert(q, [{ unit: unitById("rad"), pow: 1 }], this.o);
		else if (q.terms.length) throw new CalcError(`${name} needs a plain number`, true);
		const out = Number(fn(q.n).toFixed(15));
		if (Number.isNaN(out)) throw new CalcError(`${name} isn't defined for that number`, true);
		return qty(out);
	}

	// ------------------------------------------------ dates

	private now(): DateValue {
		return { type: "date", ms: this.o.now().getTime(), hasTime: true, hasDate: true, hasYear: true };
	}
	private today(offset = 0): DateValue {
		const d = this.o.now();
		return { type: "date", ms: new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset).getTime(), hasTime: false, hasDate: true, hasYear: true };
	}
	private date(v: Value): DateValue {
		return v.type === "date" ? v : fail();
	}
	private shiftYears(d: DateValue, by: number): DateValue {
		const x = new Date(d.ms);
		x.setFullYear(x.getFullYear() + by);
		return { ...d, ms: x.getTime() };
	}
	/** "Dec 20 to Jan 5" with no years runs into the next year. */
	private endingAfter(from: DateValue, to: DateValue): DateValue {
		return !to.hasYear && to.hasDate && from.hasDate && to.ms < from.ms ? this.shiftYears(to, 1) : to;
	}

	private zone(): string | undefined {
		const t = this.t;
		if (!t || !["unknown", "word", "unit"].includes(t.type)) return undefined;
		const hit = matchZone(this.src.slice(t.start));
		if (!hit) return undefined;
		const end = t.start + hit.length;
		while (this.t && this.t.start < end) this.i++;
		return hit.zone;
	}

	private dateAndTime(): Value {
		let d: DateValue | undefined;
		const t = this.t!;
		if (t.type === "date") { d = t.value; this.i++; }
		else if (t.type === "word") {
			if (this.take("now")) d = this.now();
			else if (this.take("time")) d = { ...this.now(), hasDate: false };
			else if (this.take("today")) d = this.today();
			else if (this.take("tomorrow")) d = this.today(1);
			else if (this.take("yesterday")) d = this.today(-1);
			else {
				const last = this.take("last");
				if (!last) this.take("next");
				const day = this.t?.type === "word" ? WEEKDAYS.indexOf(this.t.text.slice(0, 3)) : -1;
				if (day < 0) return fail();
				this.i++;
				const today = this.o.now().getDay();
				const ahead = (day - today + 7) % 7 || 7;
				d = this.today(last ? ahead - 7 || -7 : ahead);
			}
			if (d.hasTime) return d;
		}
		const at = this.i;
		if (d) this.take("at");
		const clock = this.t;
		if (clock?.type !== "clock") { this.i = at; return d ?? fail(); }
		this.i++;
		const now = this.o.now(), dated = !!d;
		const zone = this.zone();
		const base = d ? new Date(d.ms) : zone ? asLocal(now.getTime(), zone) : now;
		const local = new Date(base.getFullYear(), base.getMonth(), base.getDate(), clock.h, clock.m, clock.s);
		// "3pm London" is worked out in London and shown on this device's clock.
		return { type: "date", ms: zone ? wallClockIn(local, zone) : local.getTime(), hasTime: true, hasDate: dated, hasYear: d?.hasYear ?? true };
	}
}


