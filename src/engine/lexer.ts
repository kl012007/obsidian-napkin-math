import { CustomUnits, PHRASE_UNITS, SYMBOLS, Term, currency, lookupUnit } from "./units";
import { CalcError, DateValue, Options, Value } from "./value";

export type Token = {
	start: number;
	end: number;
	text: string;
	/** A word before this one was skipped. */
	gap?: boolean;
} & (
	| { type: "number"; n: number; bare: boolean }
	| { type: "unit"; terms: Term[] }
	| { type: "money"; terms: Term[] }
	| { type: "op" }
	| { type: "word" }
	| { type: "unknown" }
	| { type: "tag"; tag: string }
	| { type: "value"; value: Value }
	| { type: "date"; value: DateValue }
	| { type: "clock"; h: number; m: number; s: number }
);

/** Words with a fixed meaning in the grammar. */
const WORDS = new Set((
	"in to as into of on off per plus minus times divided multiplied by mod and is what whats the a an at for over after from between until till since " +
	"through each every with without now today tomorrow yesterday time next last half dozen percent squared cubed square root cube " +
	"total sum subtotal average avg mean count grand prev previous above ans pi tau e hex hexadecimal binary octal scientific fraction " +
	"dp decimals decimal places digits nearest rounded round thousand million billion trillion " +
	"monthly yearly annual repayment payment compounding compounded " +
	"hundred sqrt cbrt abs floor ceil ln log log2 log10 exp sin cos tan asin acos atan arcsin arccos arctan " +
	"sind cosd tand asind acosd atand sinh cosh tanh asinh acosh atanh min max fact"
).split(" "));

/** Words that only mean something inside a phrase, such as "rounded up". A line may still be labelled "Up". */
const PHRASE_WORDS = new Set("up down base ago before true false not or timestamp date unix iso iso8601 fromunix".split(" "));

/** Words that are filler when they turn up in prose: "Dinner at Luigi's $40". */
export const SOFT = new Set("at for on over a an and from is after the by with to through each every time next last above square places nearest what whats round count total up down base before true false not or date unix iso".split(" "));

/** Words a unit can't be called, because a line would read them as something else. */
export const isGrammar = (name: string): boolean => {
	const lc = name.toLowerCase();
	return WORDS.has(lc) || PHRASE_WORDS.has(lc) || lc === "x" || MONTHS.test(lc) || WEEKDAY.test(lc);
};

export const isReserved = (name: string, dollar: string, custom?: CustomUnits): boolean => {
	const lc = name.toLowerCase();
	return WORDS.has(lc) || lc === "grand total" || MONTHS.test(lc) || WEEKDAY.test(lc) || !!lookupUnit(name, dollar, custom);
};

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const MONTHS = new RegExp(`^${MONTH}$`, "i");
const WEEKDAY = /^(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?)$/i;
const DAY_MONTH = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH}\\b\\.?(?:,? (\\d{4})\\b)?`, "i");
const MONTH_DAY = new RegExp(`^${MONTH}\\.? (\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)(?:,? (\\d{4})\\b)?`, "i");
const MONTH_YEAR = new RegExp(`^${MONTH}\\.? (\\d{4})\\b`, "i");

/** Cheap test that rules out nearly every word before the full patterns run. */
const DATE_START = /^(?:\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;

function makeDate(y: number, m: number, d: number, hasYear: boolean): DateValue | undefined {
	const date = new Date(y, m, d);
	if (date.getMonth() !== m || date.getDate() !== d) return undefined;
	return { type: "date", ms: date.getTime(), hasTime: false, hasDate: true, hasYear };
}

function readDate(rest: string, o: Options): { value: DateValue; length: number } | undefined {
	if (!DATE_START.test(rest)) return undefined;
	const year = o.now().getFullYear();
	const month = (s: string) => MONTH_NAMES.indexOf(s.slice(0, 3).toLowerCase());
	const done = (m: RegExpExecArray, value: DateValue | undefined) => {
		if (!value) throw new CalcError("That date doesn't exist", true);
		return { value, length: m[0].length };
	};
	let m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?(?![\p{L}\d:])/iu.exec(rest);
	if (m) {
		const day = done(m, makeDate(+m[1]!, +m[2]! - 1, +m[3]!, true)), [h, min, s] = [+m[4]!, +m[5]!, +(m[6] ?? 0)];
		if (h > 23 || min > 59 || s > 59) throw new CalcError("That time doesn't exist", true);
		const offset = /^([+-])(\d\d):?(\d\d)$/.exec(m[7] ?? "");
		const ahead = offset ? (offset[1] === "-" ? -1 : 1) * (+offset[2]! * 60 + +offset[3]!) : 0;
		const ms = m[7] ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, h, min, s) - ahead * 60000 : new Date(+m[1]!, +m[2]! - 1, +m[3]!, h, min, s).getTime();
		return { ...day, value: { ...day.value, ms, hasTime: true } };
	}
	m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/.exec(rest);
	if (m) return done(m, makeDate(+m[1]!, +m[2]! - 1, +m[3]!, true));
	m = /^(\d{1,2})([/.])(\d{1,2})\2(\d{4})(?!\d)/.exec(rest);
	if (m) {
		const a = +m[1]!, b = +m[3]!;
		const dayFirst = m[2] === "." || a > 12 || (o.dayFirst && b <= 12);
		return done(m, dayFirst ? makeDate(+m[4]!, b - 1, a, true) : makeDate(+m[4]!, a - 1, b, true));
	}
	m = DAY_MONTH.exec(rest);
	if (m) return done(m, makeDate(m[3] ? +m[3] : year, month(m[2]!), +m[1]!, !!m[3]));
	m = MONTH_DAY.exec(rest);
	if (m) return done(m, makeDate(m[3] ? +m[3] : year, month(m[1]!), +m[2]!, !!m[3]));
	m = MONTH_YEAR.exec(rest);
	if (m) return done(m, makeDate(+m[2]!, month(m[1]!), 1, true));
	return undefined;
}

function readNumber(rest: string, o: Options): { n: number; length: number } | undefined {
	let m = /^0(?:x([0-9a-f]+)|b([01]+)|o([0-7]+))(?![\p{L}\p{Nd}])/iu.exec(rest);
	if (m) return { n: parseInt(m[1] ?? m[2] ?? m[3]!, m[1] ? 16 : m[2] ? 2 : 8), length: m[0].length };
	const pattern = o.commaDecimal
		? /^(?:\d{1,3}(?:\.\d{3})+(?![\d.])|\d+)?(?:,\d+|(?:\.\d+))?(?:e[+-]?\d+(?![\p{L}\d]))?/iu
		: /^(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)?(?:\.\d+)?(?:e[+-]?\d+(?![\p{L}\d]))?/iu;
	m = pattern.exec(rest);
	if (!m || !/^[.,]?\d/.test(m[0])) return undefined;
	let text = m[0];
	if (o.commaDecimal) {
		// 1.234 and 1.234,5 use dots as separators; 1.5 is forgiven as a decimal.
		if (/^\d{1,3}(\.\d{3})+(,|e|$)/i.test(text)) text = text.replace(/\./g, "");
		text = text.replace(",", ".");
	} else text = text.replace(/,/g, "");
	return { n: Number(text), length: m[0].length };
}

const SYMBOL = new RegExp(`^(?:${SYMBOLS.map(([symbol]) => symbol.replace("$", "\\$")).join("|")})`);
const SYMBOL_CODES = new Map(SYMBOLS);
const PHRASE = new RegExp(`^(?:${PHRASE_UNITS.join("|")})(?![\\p{L}\\p{Nd}])`, "iu");

/** A tag as Obsidian reads it: "#food" or "#trip/hotel", but not "#1". */
export const TAG = "#([\\p{L}\\p{M}\\p{N}_/-]*[\\p{L}_/-][\\p{L}\\p{M}\\p{N}_/-]*)";
const TAG_HERE = new RegExp(`^${TAG}`, "u");

export interface Name { name: string; value: Value }

/** `names` are the sheet's variables and labels, longest first. */
export function tokenize(src: string, names: Name[], o: Options): Token[] {
	const tokens: Token[] = [];
	const lowered = src.toLowerCase();
	const phrases = [...(o.units?.keys() ?? [])].filter((name) => name.includes(" ")).sort((a, b) => b.length - a.length);
	let i = 0;
	const push = (length: number, rest: object): void => {
		tokens.push({ start: i, end: i + length, text: src.slice(i, i + length), ...rest } as Token);
		i += length;
	};
	scan: while (i < src.length) {
		const ch = src[i]!, rest = src.slice(i), prev = tokens[tokens.length - 1];
		if (/\s/.test(ch)) { i++; continue; }
		const boundary = i === 0 || !/[\p{L}\p{Nd}_]/u.test(src[i - 1]!);
		const attached = prev?.type === "number" && prev.end === i;

		if (/[\p{L}_]/u.test(ch) && (boundary || attached)) {
			// "5 days" means days even when a line is labelled "Days".
			const word = /^[\p{L}_]+/u.exec(rest)![0];
			const unitFirst = prev?.type === "number" && !!lookupUnit(word, o.dollar, o.units);
			if (!unitFirst) {
				for (const { name, value } of names) {
					if (lowered.startsWith(name, i) && !/[\p{L}\p{Nd}_]/u.test(src[i + name.length] ?? "")) {
						push(name.length, { type: "value", value });
						continue scan;
					}
				}
			}
		}
		const stamp = boundary && /^(?:current|new) timestamp(?![\p{L}\p{Nd}])/iu.exec(rest)?.[0];
		if (stamp) {
			tokens.push({ type: "word", start: i, end: i + stamp.length, text: "timestamp" });
			i += stamp.length;
			continue;
		}
		const power = boundary && /^(?:raised )?to the power(?: of)?(?![\p{L}\p{Nd}])/iu.exec(rest)?.[0];
		if (power) {
			tokens.push({ type: "op", start: i, end: i + power.length, text: "^" });
			i += power.length;
			continue;
		}
		const date = boundary && /[\p{L}\d]/u.test(ch) && prev?.text !== "/" ? readDate(rest, o) : undefined;
		if (date) { push(date.length, { type: "date", value: date.value }); continue; }

		if (/\d/.test(ch) && boundary) {
			const clock = /^(\d{1,2})(?::([0-5]\d)(?::([0-5]\d))?)?(?:\s?([ap])\.?m\b\.?)?/i.exec(rest);
			if (clock && (clock[2] || clock[4])) {
				let h = +clock[1]!;
				const valid = clock[4] ? h >= 1 && h <= 12 : h < 24;
				if (valid && !/[\d:]/.test(rest[clock[0].length] ?? "")) {
					if (clock[4]) h = (h % 12) + (clock[4].toLowerCase() === "p" ? 12 : 0);
					push(clock[0].length, { type: "clock", h, m: +(clock[2] ?? 0), s: +(clock[3] ?? 0) });
					continue;
				}
			}
		}
		if (/[\d.,]/.test(ch)) {
			const num = readNumber(rest, o);
			if (num) {
				const symbolBefore = prev?.type === "money" && prev.end === i;
				const tail = rest.slice(num.length);
				// 5k and $3M scale the number; "5 m" and "5m" stay metres, but "$5m" is money.
				const scale = /^(k|M|bn|mn|tn)(?![\p{L}\p{Nd}])/u.exec(tail) ?? (symbolBefore ? /^([mbtK])(?![\p{L}\p{Nd}])/u.exec(tail) : null);
				const by = scale ? { k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[scale[1]![0]!.toLowerCase()]! : 1;
				push(num.length + (scale?.[0].length ?? 0), { type: "number", n: num.n * by, bare: true });
				continue;
			}
		}
		const tag = ch === "#" ? TAG_HERE.exec(rest) : null;
		if (tag) { push(tag[0].length, { type: "tag", tag: tag[1]!.toLowerCase() }); continue; }
		const symbol = SYMBOL.exec(rest)?.[0];
		if (symbol && (boundary || !/[A-Z]/.test(symbol))) {
			push(symbol.length, { type: "money", terms: [{ unit: currency(SYMBOL_CODES.get(symbol)!, o.dollar)!, pow: 1 }] });
			continue;
		}
		if (/[\p{L}_°µ]/u.test(ch)) {
			const own = phrases.find((name) => lowered.startsWith(name, i) && !/[\p{L}\p{Nd}_]/u.test(src[i + name.length] ?? ""));
			const phrase = own ?? PHRASE.exec(rest)?.[0];
			if (phrase) { push(phrase.length, { type: "unit", terms: lookupUnit(phrase, o.dollar, o.units)! }); continue; }
			// Letters only after a number, so "1h30m" splits; otherwise names may hold digits.
			let word = (attached ? /^[°µ]?[\p{L}_]*/u : /^[°µ]?[\p{L}_][\p{L}\p{Nd}_'’]*|^°/u).exec(rest)![0];
			const squared = /^(\p{L}+)[23]$/u.exec(word); // m2, cm3: leave the digit for the parser
			if (squared && lookupUnit(squared[1]!, o.dollar)?.[0]!.unit.dims.L) word = squared[1]!;
			const clean = word.replace(/['’]s?$/, "");
			const terms = lookupUnit(clean, o.dollar, o.units);
			const lc = word === "π" ? "pi" : word.toLowerCase().replace(/['’]/g, "");
			const isWord = WORDS.has(lc) || PHRASE_WORDS.has(lc) || WEEKDAY.test(lc);
			const called = /^\s*\(/.test(src.slice(i + word.length)) && prev?.type !== "number"; // min(3, 4)
			if (attached && /^(?:st|nd|rd|th)s?$/.test(lc) && tokens[tokens.length - 2]?.text === "nearest") {
				tokens.push({ type: "word", start: i, end: i + word.length, text: "th" }); // nearest 16th
				i += word.length;
			} else if (/^x$/i.test(word) && prev) push(1, { type: "op", text: "*" });
			else if (isWord && !(terms && (lc === "in" || (lc === "min" && !called)))) {
				tokens.push({ type: "word", start: i, end: i + word.length, text: lc });
				i += word.length;
			} else if (terms) push(word.length, { type: "unit", terms });
			else push(word.length, { type: "unknown" });
			continue;
		}
		const logic = /^(?:==|!=|<>|<=|>=|&&|\|\||[<>≤≥≠])/.exec(rest)?.[0];
		if (logic) {
			const text = { "<>": "!=", "≠": "!=", "≤": "<=", "≥": ">=", "&&": "and", "||": "or" }[logic] ?? logic;
			tokens.push({ type: text === "and" || text === "or" ? "word" : "op", start: i, end: i + logic.length, text });
			i += logic.length;
			continue;
		}
		const op = /^(\*\*|->|→|[-+*/^%()!;,×÷−–·²³√])/.exec(rest)?.[0];
		if (op) {
			const text = { "**": "^", "×": "*", "·": "*", "÷": "/", "−": "-", "–": "-", ";": ",", "->": "to", "→": "to" }[op] ?? op;
			tokens.push({ type: text === "to" ? "word" : "op", start: i, end: i + op.length, text });
			i += op.length;
			continue;
		}
		if (/[.?!,'’"“”:…]/.test(ch) || /[^\p{L}\p{Nd}=<>|&~@#[\]{}\\]/u.test(ch)) { i++; continue; } // punctuation and emoji
		throw new CalcError(`Unexpected "${ch}"`);
	}
	return tokens;
}
