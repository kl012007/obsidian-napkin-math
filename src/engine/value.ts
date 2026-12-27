import { asLocal } from "./zones";
import { CustomUnits, RATIO_NAMES, Term, Unit, ZERO_DECIMAL, currencySymbol, unitById, Dims } from "./units";

/**
 * `shown` errors are worth telling the user about. The rest mean "this line isn't math".
 * Not a subclass of Error on purpose: the parser backtracks with these, and recording a stack
 * trace each time more than doubled the time a long sheet takes.
 */
export class CalcError {
	constructor(readonly message: string, readonly shown = false) {}
}

export interface Options {
	/** Maximum decimal places in answers. */
	decimals: number;
	/** Use 1.234,56 instead of 1,234.56. */
	commaDecimal: boolean;
	/** ISO code that a bare "$" means. */
	dollar: string;
	/** Read 3/4/2026 as 3 April. */
	dayFirst: boolean;
	/** BCP 47 locale for showing dates. Undefined uses the device's. */
	locale?: string;
	/** Units of each currency per one US dollar. */
	rates: Record<string, number>;
	/** Called when a line needs an exchange rate, so rates are only fetched if used. */
	onRateUsed?: (unit: Unit) => void;
	now: () => Date;
	units?: CustomUnits;
}

export type Format = { kind: "hex" | "bin" | "oct" | "sci" | "fraction" | "plain" } | { kind: "places"; places: number } | { kind: "split"; units: Unit[] };

export interface Quantity {
	type: "quantity";
	n: number;
	terms: Term[];
	format?: Format;
	/** What "3 months 5 days" was made of, so a date can move by whole months and then by days. */
	parts?: Quantity[];
}
export interface Percent { type: "percent"; n: number }
export interface DateValue {
	type: "date";
	ms: number;
	hasTime: boolean;
	/** False for a bare time such as "3pm". */
	hasDate: boolean;
	hasYear: boolean;
	zone?: string;
	/** Show it as 2026-03-04T10:30:00+03:00. */
	iso?: boolean;
}
export interface Bool { type: "bool"; b: boolean }
export type Value = Quantity | Percent | DateValue | Bool;

export const qty = (n: number, terms: Term[] = [], format?: Format): Quantity => ({ type: "quantity", n, terms, format });

export function dimsOf(terms: Term[]): Dims {
	const out: Dims = {};
	for (const { unit, pow } of terms) {
		for (const key of Object.keys(unit.dims)) {
			out[key] = (out[key] ?? 0) + unit.dims[key]! * pow;
			if (Math.abs(out[key]!) < 1e-9) delete out[key];
		}
	}
	return out;
}

export function sameDims(a: Dims, b: Dims): boolean {
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

export const isTime = (v: Value): v is Quantity => v.type === "quantity" && sameDims(dimsOf(v.terms), { T: 1 });

function unitFactor(unit: Unit, o: Options): number {
	if (!unit.currency) return unit.factor;
	if (unit.id === "USD") return 1;
	o.onRateUsed?.(unit);
	const rate = o.rates[unit.id];
	if (!rate) throw new CalcError(`No exchange rate for ${unit.id}`, true);
	return 1 / rate;
}

/**
 * Drops the noise that adding decimals leaves behind, so $0.30 - $0.10 - $0.20 is exactly zero.
 * `size` is the largest number that went in: digits more than 15 places below it mean nothing.
 */
function tidy(n: number, size: number): number {
	const places = 14 - Math.floor(Math.log10(size));
	return places >= 0 && places <= 100 && !Number.isInteger(n) ? Number(n.toFixed(places)) || 0 : n;
}
const plus = (a: number, b: number): number => tidy(a + b, Math.max(Math.abs(a), Math.abs(b)));

/** Multiplier from `from` to `to`. Identical currencies cancel without needing a rate. */
function factorBetween(from: Term[], to: Term[], o: Options): number {
	const net = new Map<Unit, number>();
	let f = 1;
	const count = (unit: Unit, pow: number): void => {
		if (!unit.of) { net.set(unit, (net.get(unit) ?? 0) + pow); return; }
		f *= unit.of.n ** pow;
		for (const t of unit.of.terms) count(t.unit, t.pow * pow);
	};
	for (const t of from) count(t.unit, t.pow);
	for (const t of to) count(t.unit, -t.pow);
	for (const [unit, pow] of net) if (pow) f *= unitFactor(unit, o) ** pow;
	return f;
}

export function describe(terms: Term[]): string {
	return terms.length ? unitText(terms, 2) : "a plain number";
}

export function convert(q: Quantity, to: Term[], o: Options): Quantity {
	if (!q.terms.length) return qty(q.n, to);
	if (!sameDims(dimsOf(q.terms), dimsOf(to))) {
		throw new CalcError(`Can't convert ${describe(q.terms)} to ${describe(to)}`, true);
	}
	const a = q.terms[0]!, b = to[0]!;
	if (q.terms.length === 1 && to.length === 1 && a.pow === 1 && b.pow === 1 && a.unit !== b.unit && (a.unit.offset || b.unit.offset)) {
		const kelvin = plus(q.n * a.unit.factor, a.unit.offset ?? 0);
		return qty(plus(kelvin, -(b.unit.offset ?? 0)) / b.unit.factor, to);
	}
	return qty(q.n * factorBetween(q.terms, to, o), to);
}

/** Combine units after multiplying, merging those that measure the same thing. */
function simplify(n: number, terms: Term[], o: Options): Quantity {
	const out: Term[] = [];
	for (const term of terms) {
		const match = out.find((t) => t.unit === term.unit || sameDims(t.unit.dims, term.unit.dims));
		if (match) {
			n *= factorBetween([term], [{ unit: match.unit, pow: term.pow }], o);
			match.pow += term.pow;
		} else {
			out.push({ ...term });
		}
	}
	let left = out.filter((t) => t.pow !== 0);
	const money = left.filter((t) => t.unit.currency), rest = left.filter((t) => !t.unit.currency);
	const dims = dimsOf(rest);
	if (rest.length > 1 && Object.keys(dims).length === 0) {
		n *= factorBetween(rest, [], o);
		left = money;
	} else if (rest.length > 1 && !money.length && sameDims(dims, { T: 1 })) {
		return convert(qty(n, rest), [{ unit: unitById("hour"), pow: 1 }], o);
	}
	return qty(n, left);
}

const scalar = (v: Value): Quantity => {
	if (v.type === "percent") return qty(v.n / 100);
	if (v.type === "date") throw new CalcError("Dates can only be added to or subtracted from", true);
	if (v.type === "bool") throw new CalcError("That doesn't work with true or false", true);
	return v;
};

export type Comparison = "==" | "!=" | "<" | ">" | "<=" | ">=";
export function compare(a: Value, b: Value, how: Comparison, o: Options): boolean {
	let x: number, y: number;
	if (a.type === "bool" || b.type === "bool") {
		if (a.type !== b.type || !["==", "!="].includes(how)) throw new CalcError("true and false can only equal each other", true);
		[x, y] = [Number((a as Bool).b), Number((b as Bool).b)];
	} else if (a.type === "date" || b.type === "date") {
		if (a.type !== "date" || b.type !== "date") throw new CalcError("A date can only be compared with a date", true);
		[x, y] = [a.ms, b.ms];
	} else {
		const left = scalar(a), right = scalar(b);
		[x, y] = [left.n, left.terms.length && right.terms.length ? convert(right, left.terms, o).n : right.n];
	}
	const same = x === y || Math.abs(x - y) <= 1e-12 * Math.max(Math.abs(x), Math.abs(y)); // 0.1 + 0.2 == 0.3
	return { "==": same, "!=": !same, "<": x < y && !same, ">": x > y && !same, "<=": x < y || same, ">=": x > y || same }[how];
}

export function multiply(a: Value, b: Value, o: Options): Quantity {
	const x = scalar(a), y = scalar(b);
	const q = simplify(x.n * y.n, [...x.terms, ...y.terms], o);
	// 3 hours × $20 means $60, not 60 dollar-hours.
	const money = q.terms.filter((t) => t.unit.currency);
	return money.length === 1 && money[0]!.pow === 1 && q.terms.every((t) => t.pow > 0) ? qty(q.n, money) : q;
}

export function divide(a: Value, b: Value, o: Options): Quantity {
	const x = scalar(a), y = scalar(b);
	if (y.n === 0) throw new CalcError("Can't divide by zero", true);
	return simplify(x.n / y.n, [...x.terms, ...y.terms.map((t) => ({ unit: t.unit, pow: -t.pow }))], o);
}

export function power(a: Value, b: Value): Quantity {
	const x = scalar(a), y = scalar(b);
	if (y.terms.length) throw new CalcError("An exponent can't have a unit", true);
	return qty(x.n ** y.n, x.terms.map((t) => ({ unit: t.unit, pow: t.pow * y.n })));
}

export function add(a: Value, b: Value, sign: 1 | -1, o: Options): Value {
	if (a.type === "date" || b.type === "date") return addDates(a, b, sign, o);
	if (b.type === "percent") {
		if (a.type === "percent") return { type: "percent", n: plus(a.n, sign * b.n) };
		const x = scalar(a);
		return qty(x.n * (1 + (sign * b.n) / 100), x.terms, x.format);
	}
	const x = scalar(a), y = scalar(b);
	if (!x.terms.length) return qty(plus(x.n, sign * y.n), y.terms, y.format);
	if (!y.terms.length) return qty(plus(x.n, sign * y.n), x.terms, x.format);
	if (!sameDims(dimsOf(x.terms), dimsOf(y.terms))) {
		throw new CalcError(`Can't ${sign > 0 ? "add" : "subtract"} ${describe(y.terms)} ${sign > 0 ? "to" : "from"} ${describe(x.terms)}`, true);
	}
	// 20 °C + 5 °F means a 5 °F step, so convert by factor and ignore offsets.
	return qty(plus(x.n, sign * y.n * factorBetween(y.terms, x.terms, o)), x.terms, x.format ?? y.format);
}

// ---------------------------------------------------------------- dates

const DAY_MS = 86400000;

/** Whole calendar days, immune to daylight saving changes. */
export function dayNumber(d: Date): number {
	return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS;
}

export function workdaysBetween(from: Date, to: Date): number {
	let a = dayNumber(from), b = dayNumber(to);
	const sign = a > b ? -1 : 1;
	if (sign < 0) [a, b] = [b, a];
	const weeks = Math.floor((b - a) / 7);
	let count = weeks * 5;
	for (let d = a + weeks * 7; d < b; d++) {
		const wd = (d + 4) % 7; // day 0 was a Thursday
		if (wd !== 0 && wd !== 6) count++;
	}
	return count * sign;
}

export function difference(from: DateValue, to: DateValue): Quantity {
	const a = new Date(from.ms), b = new Date(to.ms);
	if (from.hasTime || to.hasTime) {
		let ms = to.ms - from.ms;
		if (ms < 0 && !from.hasDate && !to.hasDate) ms += DAY_MS; // 10pm to 6am crosses midnight
		const split: Format = { kind: "split", units: [unitById("day"), unitById("hour"), unitById("min")] };
		return qty(ms / 3600000, [{ unit: unitById("hour"), pow: 1 }], split);
	}
	return qty(dayNumber(b) - dayNumber(a), [{ unit: unitById("day"), pow: 1 }]);
}

function addDates(a: Value, b: Value, sign: 1 | -1, o: Options): Value {
	if (a.type === "date" && b.type === "date") {
		if (sign > 0) throw new CalcError("Can't add two dates", true);
		const forward = a.ms >= b.ms;
		const d = forward ? difference(b, a) : difference(a, b);
		return forward ? d : { ...d, n: -d.n };
	}
	if (b.type === "date") {
		if (sign < 0) throw new CalcError("Can't subtract a date from that", true);
		return addDates(b, a, sign, o);
	}
	const date = a as DateValue;
	if (b.type === "percent") throw new CalcError("Can't add a percentage to a date", true);
	if (b.type === "bool") throw new CalcError("That doesn't work with true or false", true);
	if (b.parts) return b.parts.reduce<Value>((d, part) => addDates(d, part, sign, o), date);
	const unit = b.terms.length === 1 && b.terms[0]!.pow === 1 ? b.terms[0]!.unit : undefined;
	if (b.terms.length && !sameDims(dimsOf(b.terms), { T: 1 }) && unit?.id !== "workday") throw new CalcError(`Can't add ${describe(b.terms)} to a date`, true);

	const n = sign * b.n;
	const d = new Date(date.ms);
	const seconds = unit ? n * unit.factor : n * 86400;
	const months = unit && ["month", "year", "decade", "century"].includes(unit.id) ? seconds / unitById("month").factor : NaN;
	if (unit?.id === "workday") {
		let left = Math.round(Math.abs(n));
		if (left > 100000) throw new CalcError("That's too many workdays", true);
		while (left > 0) {
			d.setDate(d.getDate() + Math.sign(n));
			if (d.getDay() !== 0 && d.getDay() !== 6) left--;
		}
	} else if (Math.abs(months - Math.round(months)) < 1e-6) {
		// Keep the end of the month sensible: 31 January + 1 month is the end of February.
		const day = d.getDate();
		d.setDate(1);
		d.setMonth(d.getMonth() + Math.round(months));
		d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
	} else if (Number.isInteger(+(seconds / 86400).toFixed(9))) {
		d.setDate(d.getDate() + Math.round(seconds / 86400));
	} else {
		d.setTime(d.getTime() + seconds * 1000);
		const hasTime = date.hasTime || Math.abs(seconds % 86400) > 1e-6;
		return finite({ ...date, ms: d.getTime(), hasTime, hasYear: true });
	}
	return finite({ ...date, ms: d.getTime(), hasYear: true });
}

function finite(d: DateValue): DateValue {
	if (!Number.isFinite(d.ms)) throw new CalcError("That date is out of range", true);
	return d;
}

// ---------------------------------------------------------------- formatting

function group(int: string, sep: string): string {
	return int.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

export function formatNumber(n: number, o: Options, places?: number): string {
	if (!Number.isFinite(n)) return Number.isNaN(n) ? "undefined" : n > 0 ? "∞" : "-∞";
	n = Number(n.toPrecision(14)); // hides 0.1 + 0.2 noise
	const abs = Math.abs(n);
	const point = o.commaDecimal ? "," : ".";
	let text: string;
	if (abs >= 1e15 || (abs > 0 && abs < 1e-9)) {
		text = n.toExponential(4).replace(/\.?0+e/, "e").replace("e+", "e");
		return text.replace(".", point);
	}
	if (places !== undefined) text = roundTo(n, places).toFixed(places);
	else {
		text = String(Number(roundTo(n, o.decimals).toFixed(o.decimals)));
		// Never round something small to zero: 0.0004 stays 0.0004.
		if (abs > 0 && abs < 10 ** -o.decimals * 5) text = trimZeros(Number(n.toPrecision(3)).toFixed(12));
	}
	const negative = text.startsWith("-") && Number(text) !== 0;
	const [int, frac] = text.replace("-", "").split(".") as [string, string?];
	return (negative ? "-" : "") + group(int, o.commaDecimal ? "." : ",") + (frac ? point + frac : "");
}

const trimZeros = (s: string): string => (s.includes(".") ? s.replace(/\.?0+$/, "") : s);

/** Rounds half away from zero, as people expect: 1.005 → 1.01. */
export function roundTo(n: number, places: number): number {
	const abs = Math.abs(n);
	if (abs >= 1e15) return n;
	const shifted = Math.round(Number(`${Number(abs.toPrecision(15))}e${places}`) || Number((abs * 10 ** places).toPrecision(15)));
	return Math.sign(n) * (shifted / 10 ** places);
}

/** The multiple of `step` nearest to `n`, or the next one up (1) or down (-1). */
export function roundToStep(n: number, step: number, direction: number): number {
	const count = Number((n / step).toPrecision(14)); // 0.3 / 0.1 is 2.9999999999999996
	return Number(((direction > 0 ? Math.ceil(count) : direction < 0 ? Math.floor(count) : roundTo(count, 0)) * step).toPrecision(15));
}

const SUPER: Record<string, string> = { "-": "⁻", ".": "·", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };

function unitText(terms: Term[], n: number): string {
	const up = terms.filter((t) => t.pow > 0), down = terms.filter((t) => t.pow < 0);
	if (up.length === 1 && down.length === 1 && up[0]!.pow === 1 && down[0]!.pow === -1) {
		const named = RATIO_NAMES[`${up[0]!.unit.id}/${down[0]!.unit.id}`];
		if (named) return named;
	}
	const show = (t: Term, single: boolean): string => {
		const pow = Math.abs(t.pow);
		const sup = pow === 1 ? "" : String(Number(pow.toFixed(3))).split("").map((c) => SUPER[c] ?? c).join("");
		return (single ? t.unit.one : t.unit.many) + sup;
	};
	const top = up.map((t) => show(t, Math.abs(n) === 1)).join("·");
	const bottom = down.map((t) => show(t, true)).join("·");
	return bottom ? `${top}/${bottom}` : top;
}

function formatQuantity(q: Quantity, o: Options): string {
	const f = q.format;
	if (f?.kind === "split") return formatSplit(q, f.units, o);
	const code = q.terms.find((t) => t.unit.currency && t.pow === 1)?.unit;
	let number: string;
	if (f?.kind === "places") number = formatNumber(q.n, o, f.places);
	else if (f?.kind === "sci") number = Number(q.n.toPrecision(12)).toExponential().replace("e+", "e").replace(".", o.commaDecimal ? "," : ".");
	else if (f?.kind === "fraction") number = toFraction(q.n);
	else if (f?.kind === "plain") number = String(q.n);
	else if (f) {
		const base = { hex: 16, bin: 2, oct: 8 }[f.kind], prefix = { hex: "0x", bin: "0b", oct: "0o" }[f.kind];
		number = (q.n < 0 ? "-" : "") + prefix + Math.abs(Math.round(q.n)).toString(base).toUpperCase();
	} else if (code?.crypto) number = formatNumber(q.n, { ...o, decimals: 8 });
	else if (code && Math.abs(q.n) < 1e15 && (q.n === 0 || Math.abs(q.n) >= 0.005 || ZERO_DECIMAL.has(code.id))) number = formatNumber(q.n, o, ZERO_DECIMAL.has(code.id) ? 0 : 2);
	else number = formatNumber(q.n, o);

	if (code) {
		const others = q.terms.filter((t) => t.unit !== code);
		const symbol = currencySymbol(code.id, o.dollar);
		const money = symbol ? (number.startsWith("-") ? `-${symbol}${number.slice(1)}` : symbol + number) : `${number} ${code.id}`;
		if (!others.length) return money;
		const suffix = unitText(others, 1);
		return suffix.startsWith("/") ? money + suffix : `${money}·${suffix}`;
	}
	if (!q.terms.length) return number;
	const suffix = unitText(q.terms, Number(q.n.toPrecision(12)));
	return suffix.startsWith("/") || suffix.startsWith("°") ? (suffix === "°" || suffix.startsWith("/") ? number + suffix : `${number} ${suffix}`) : `${number} ${suffix}`;
}

function formatSplit(q: Quantity, units: Unit[], o: Options): string {
	const last = units[units.length - 1]!;
	const step = last.id === "sec" || last.id === "min" ? 1 : 0.01;
	const inLast = convert(q, [{ unit: last, pow: 1 }], o).n;
	let left = Math.round(Math.abs(inLast) / step) * step;
	const parts: string[] = [];
	units.forEach((u, i) => {
		const size = u.factor / last.factor;
		const count = i === units.length - 1 ? Number(left.toFixed(2)) : Math.floor(left / size + 1e-9);
		left -= count * size;
		if (count) parts.push(`${formatNumber(count, o)} ${u.id === "hour" ? "h" : count === 1 ? u.one : u.many}`);
	});
	if (!parts.length) return `0 ${last.many}`;
	return (inLast < 0 ? "-" : "") + parts.join(" ");
}

function toFraction(n: number): string {
	const abs = Math.abs(n), whole = Math.floor(abs + 1e-9), rest = Math.max(0, abs - whole);
	let best = { num: 0, den: 1, err: rest };
	for (let den = 1; den <= 1000 && best.err > 1e-9; den++) {
		const num = Math.round(rest * den), err = Math.abs(rest - num / den);
		if (err < best.err - 1e-12) best = { num, den, err };
	}
	const sign = n < 0 ? "-" : "";
	if (!best.num) return sign + whole;
	if (best.num === best.den) return sign + (whole + 1);
	return `${sign}${whole ? `${whole} ` : ""}${best.num}/${best.den}`;
}

function isoText(d: DateValue): string {
	const local = d.zone ? asLocal(d.ms, d.zone) : new Date(d.ms);
	const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
	const day = `${String(local.getFullYear()).padStart(4, "0")}-${two(local.getMonth() + 1)}-${two(local.getDate())}`;
	if (!d.hasTime) return day;
	const clock = Date.UTC(local.getFullYear(), local.getMonth(), local.getDate(), local.getHours(), local.getMinutes(), local.getSeconds());
	const ahead = Math.round((clock - d.ms) / 60000), size = Math.abs(ahead);
	return `${day}T${two(local.getHours())}:${two(local.getMinutes())}:${two(local.getSeconds())}${ahead ? `${ahead > 0 ? "+" : "-"}${two(size / 60)}:${two(size % 60)}` : "Z"}`;
}

function formatDate(d: DateValue, o: Options): string {
	if (d.iso) return isoText(d);
	const date = new Date(d.ms), now = o.now();
	const zone = d.zone ? { timeZone: d.zone } : {};
	const day = (x: Date) => x.toLocaleDateString("en-CA", zone);
	const time = date.toLocaleTimeString(o.locale, { hour: "numeric", minute: "2-digit", ...zone });
	if (!d.hasDate) {
		// Say which day it is when a time zone moves it off today.
		const today = now.toLocaleDateString("en-CA");
		return day(date) === today ? time : `${date.toLocaleDateString(o.locale, { weekday: "short", ...zone })} ${time}`;
	}
	const text = date.toLocaleDateString(o.locale, { weekday: "short", day: "numeric", month: "short", year: "numeric", ...zone });
	return d.hasTime ? `${text}, ${time}` : text;
}

export function format(v: Value, o: Options): string {
	if (v.type === "percent") return `${formatNumber(v.n, o)}%`;
	if (v.type === "date") return formatDate(v, o);
	if (v.type === "bool") return String(v.b);
	return formatQuantity(v, o);
}
