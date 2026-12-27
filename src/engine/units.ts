/** Unit and currency definitions. Every unit is a factor to a base unit of its dimension. */

export type Dims = Record<string, number>;

export interface Unit {
	id: string;
	dims: Dims;
	/** Multiplier to the base unit. Unused for currencies, whose factor comes from live rates. */
	factor: number;
	/** Added after multiplying, for temperatures only. */
	offset?: number;
	one: string;
	many: string;
	currency?: boolean;
	crypto?: boolean;
	/** For units people define: what one of them is. */
	of?: { n: number; terms: Term[] };
}

export interface Term {
	unit: Unit;
	pow: number;
}

const L = { L: 1 }, A = { L: 2 }, V = { L: 3 }, M = { M: 1 }, T = { T: 1 };
const ENERGY = { M: 1, L: 2, T: -2 }, POWER = { M: 1, L: 2, T: -3 };
const PRESSURE = { M: 1, L: -1, T: -2 }, FORCE = { M: 1, L: 1, T: -2 };

const DAY = 86400;

const units = new Map<string, Unit>();
/** Case-sensitive names first ("MB", "Mb"), then a lowercase fallback. */
const exact = new Map<string, Term[]>();
const lower = new Map<string, Term[]>();

function alias(names: string, terms: Term[]): void {
	for (const raw of names.split(",")) {
		const name = raw.trim();
		if (!name) continue;
		exact.set(name, terms);
		if (!lower.has(name.toLowerCase())) lower.set(name.toLowerCase(), terms);
	}
}

function def(id: string, dims: Dims, factor: number, names: string, many?: string, offset?: number): Unit {
	const unit: Unit = { id, dims, factor, one: id, many: many ?? id, offset };
	units.set(id, unit);
	alias(`${id},${many ?? ""},${names}`, [{ unit, pow: 1 }]);
	return unit;
}

// Length (metre)
def("m", L, 1, "meter,meters,metre,metres");
def("km", L, 1000, "kilometer,kilometers,kilometre,kilometres,kms");
def("cm", L, 0.01, "centimeter,centimeters,centimetre,centimetres");
def("mm", L, 0.001, "millimeter,millimeters,millimetre,millimetres");
def("µm", L, 1e-6, "um,micron,microns,micrometer,micrometers");
def("nm", L, 1e-9, "nanometer,nanometers");
def("in", L, 0.0254, "inch,inches");
def("ft", L, 0.3048, "foot,feet");
def("yd", L, 0.9144, "yard,yards,yds");
def("mi", L, 1609.344, "mile,miles");
def("nmi", L, 1852, "nautical mile,nautical miles");
def("light year", L, 9.4607304725808e15, "ly,lightyear,lightyears", "light years");
def("AU", L, 149597870700, "astronomical units");
// Screen sizes, at the 96 pixels per inch and 16 pixel em that CSS uses
def("px", L, 0.0254 / 96, "pixel,pixels");
def("em", L, (0.0254 / 96) * 16, "");
// Area (m²)
def("ha", A, 10000, "hectare,hectares");
def("acre", A, 4046.8564224, "", "acres");
// Volume (m³)
def("L", V, 0.001, "l,liter,liters,litre,litres");
def("mL", V, 1e-6, "ml,milliliter,milliliters,millilitre,millilitres,cc");
def("cL", V, 1e-5, "cl,centiliter,centiliters");
def("dL", V, 1e-4, "dl,deciliter,deciliters");
def("gal", V, 0.003785411784, "gallon,gallons");
def("qt", V, 0.000946352946, "quart,quarts");
def("pt", V, 0.000473176473, "pint,pints");
def("cup", V, 0.0002365882365, "", "cups");
def("fl oz", V, 2.95735295625e-5, "floz,fluid ounce,fluid ounces");
def("tbsp", V, 1.478676478125e-5, "tablespoon,tablespoons,tbsps");
def("tsp", V, 4.92892159375e-6, "teaspoon,teaspoons,tsps");
// Mass (kg)
def("kg", M, 1, "kilogram,kilograms,kilo,kilos,kgs");
def("g", M, 0.001, "gram,grams,gr");
def("mg", M, 1e-6, "milligram,milligrams");
def("µg", M, 1e-9, "ug,mcg,microgram,micrograms");
def("t", M, 1000, "tonne,tonnes,metric ton,metric tons");
def("lb", M, 0.45359237, "lbs,pound,pounds");
def("oz", M, 0.028349523125, "ounce,ounces");
def("troy oz", M, 0.0311034768, "troy ounce,troy ounces,ozt,oz t");
def("stone", M, 6.35029318, "");
def("ton", M, 907.18474, "short ton,short tons", "tons");
def("long ton", M, 1016.0469088, "", "long tons");
// Time (second). A year is 365 days, so $99/month × 1 year is exactly 12 months.
def("ns", T, 1e-9, "nanosecond,nanoseconds");
def("µs", T, 1e-6, "microsecond,microseconds");
def("ms", T, 0.001, "millisecond,milliseconds");
def("sec", T, 1, "s,secs,second,seconds");
def("min", T, 60, "mins,minute,minutes");
def("hour", T, 3600, "h,hr,hrs", "hours");
def("day", T, DAY, "d", "days");
def("week", T, 7 * DAY, "wk,wks", "weeks");
def("fortnight", T, 14 * DAY, "", "fortnights");
def("month", T, (365 / 12) * DAY, "mo,mos", "months");
def("year", T, 365 * DAY, "yr,yrs,y", "years");
def("decade", T, 3650 * DAY, "", "decades");
def("century", T, 36500 * DAY, "", "centuries");
def("workday", { W: 1 }, 1, "business day,business days,working day,working days,weekday,weekdays", "workdays");
// Temperature (kelvin)
def("K", { K: 1 }, 1, "kelvin");
def("°C", { K: 1 }, 1, "C,celsius,degC,degrees celsius,degrees C", undefined, 273.15);
def("°F", { K: 1 }, 5 / 9, "F,fahrenheit,degF,degrees fahrenheit,degrees F", undefined, 459.67 * (5 / 9));
// Data (bit)
def("B", { D: 1 }, 8, "byte,bytes");
def("bit", { D: 1 }, 1, "b", "bits");
[["K", "kilo", 1], ["M", "mega", 2], ["G", "giga", 3], ["T", "tera", 4], ["P", "peta", 5]].forEach(([p, word, n]) => {
	const pow = n as number;
	const small = p === "K" ? "k" : p;
	def(`${p}B`, { D: 1 }, 8 * 1000 ** pow, `${small}B,${word}byte,${word}bytes`);
	def(`${p}iB`, { D: 1 }, 8 * 1024 ** pow, "");
	def(`${small}b`, { D: 1 }, 1000 ** pow, `${word}bit,${word}bits`);
});
// Angle (radian)
def("rad", { A: 1 }, 1, "radian,radians");
def("°", { A: 1 }, Math.PI / 180, "deg,degree,degrees");
def("turn", { A: 1 }, 2 * Math.PI, "", "turns");
// Energy, power, force, pressure, frequency
def("J", ENERGY, 1, "joule,joules");
def("kJ", ENERGY, 1000, "kilojoule,kilojoules");
def("cal", ENERGY, 4.184, "calorie,calories");
def("kcal", ENERGY, 4184, "kilocalorie,kilocalories");
def("Wh", ENERGY, 3600, "watt hour,watt hours");
def("kWh", ENERGY, 3.6e6, "kilowatt hour,kilowatt hours");
def("MWh", ENERGY, 3.6e9, "");
def("BTU", ENERGY, 1055.05585262, "btus");
def("W", POWER, 1, "watt,watts");
def("kW", POWER, 1000, "kilowatt,kilowatts");
def("MW", POWER, 1e6, "megawatt,megawatts");
def("hp", POWER, 745.6998715822702, "horsepower");
def("N", FORCE, 1, "newton,newtons");
def("Pa", PRESSURE, 1, "pascal,pascals");
def("kPa", PRESSURE, 1000, "");
def("bar", PRESSURE, 1e5, "", "bars");
def("psi", PRESSURE, 6894.757293168, "");
def("atm", PRESSURE, 101325, "");
def("Hz", { T: -1 }, 1, "hertz");
def("kHz", { T: -1 }, 1e3, "");
def("MHz", { T: -1 }, 1e6, "");
def("GHz", { T: -1 }, 1e9, "");

export function unitById(id: string): Unit {
	const u = units.get(id);
	if (!u) throw new Error(`No unit ${id}`);
	return u;
}

function ratio(top: string, bottom: string): Term[] {
	return [{ unit: unitById(top), pow: 1 }, { unit: unitById(bottom), pow: -1 }];
}
// Speeds and data rates are stored as ratios, so "60 mph × 2 hours" cancels to miles.
alias("mph,miles per hour", ratio("mi", "hour"));
alias("kph,kmh,kmph", ratio("km", "hour"));
alias("knot,knots,kn,kt,kts", ratio("nmi", "hour"));
alias("fps", ratio("ft", "sec"));
alias("bps", ratio("bit", "sec"));
alias("kbps", ratio("kb", "sec"));
alias("Mbps", ratio("Mb", "sec"));
alias("Gbps", ratio("Gb", "sec"));

/** How common ratios are shown. */
export const RATIO_NAMES: Record<string, string> = {
	"mi/hour": "mph", "nmi/hour": "knots", "km/hour": "km/h", "m/sec": "m/s", "ft/sec": "ft/s",
	"bit/sec": "bps", "kb/sec": "kbps", "Mb/sec": "Mbps", "Gb/sec": "Gbps", "KB/sec": "KB/s", "MB/sec": "MB/s", "GB/sec": "GB/s",
};

const CODES = ("AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF " +
	"CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS " +
	"INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR " +
	"MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE " +
	"SOS SRD SSP STN SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XOF XPF YER ZAR ZMW ZWL").split(" ");
/** Codes that are safe to accept in lowercase. The rest ("all", "top", "pen") look like English words. */
const LOWER_OK = new Set("usd eur gbp jpy chf cad aud nzd cny inr try krw sek nok dkk pln brl mxn zar rub aed sar ils hkd sgd btc eth xrp doge ltc bch usdt usdc".split(" "));

const currencies = new Map<string, Unit>();
for (const code of CODES) {
	currencies.set(code, { id: code, dims: { C: 1 }, factor: 1, one: code, many: code, currency: true });
}

/** Traded on Coinbase, where their prices come from. */
export const CRYPTO = "BTC ETH SOL XRP ADA DOGE LTC BCH DOT LINK AVAX XLM UNI ATOM SHIB USDT USDC".split(" ");
for (const code of CRYPTO) currencies.set(code, { id: code, dims: { C: 1 }, factor: 1, one: code, many: code, currency: true, crypto: true });
const bitcoin: Term[] = [{ unit: currencies.get("BTC")!, pow: 1 }];
alias("satoshi,satoshis,sats", [{ unit: { id: "satoshi", dims: { C: 1 }, factor: 1, one: "satoshi", many: "satoshis", of: { n: 1e-8, terms: bitcoin } }, pow: 1 }]);

/** Symbols people type, longest first so "US$" is not read as "$". */
export const SYMBOLS: [string, string][] = [
	["US$", "USD"], ["CA$", "CAD"], ["AU$", "AUD"], ["NZ$", "NZD"], ["HK$", "HKD"], ["MX$", "MXN"], ["R$", "BRL"], ["C$", "CAD"], ["A$", "AUD"], ["S$", "SGD"],
	["$", "$"], ["€", "EUR"], ["£", "GBP"], ["¥", "JPY"], ["₺", "TRY"], ["₹", "INR"], ["₩", "KRW"], ["₽", "RUB"], ["₪", "ILS"],
	["₴", "UAH"], ["฿", "THB"], ["₫", "VND"], ["₦", "NGN"], ["₱", "PHP"], ["₸", "KZT"], ["₾", "GEL"], ["₼", "AZN"],
];
const CURRENCY_WORDS: Record<string, string> = {
	dollar: "$", dollars: "$", bucks: "$", euro: "EUR", euros: "EUR", sterling: "GBP", quid: "GBP", yen: "JPY", yuan: "CNY",
	lira: "TRY", tl: "TRY", rupee: "INR", rupees: "INR", won: "KRW", franc: "CHF", francs: "CHF", zloty: "PLN", "zł": "PLN", peso: "MXN", pesos: "MXN",
	bitcoin: "BTC", bitcoins: "BTC", ethereum: "ETH", ether: "ETH", solana: "SOL", dogecoin: "DOGE", dogecoins: "DOGE", litecoin: "LTC", litecoins: "LTC",
};
export const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "CLP", "ISK", "UGX", "XAF", "XOF", "XPF", "PYG", "RWF", "KMF", "DJF", "GNF", "BIF", "VUV"]);

export function currency(code: string, dollar: string): Unit | undefined {
	return currencies.get(code === "$" ? dollar : code);
}

export function currencySymbol(code: string, dollar: string): string | undefined {
	if (code === dollar) return "$";
	const hit = SYMBOLS.find(([s, c]) => c === code && !["C$", "A$"].includes(s));
	return hit?.[0];
}

/** Units people define, by lowercase name. */
export type CustomUnits = Map<string, Term[]>;

/** Adds "watermelon" and "watermelons". Without a size, it measures something of its own. */
export function defineUnit(into: CustomUnits, name: string, size?: { n: number; terms: Term[] }): Unit {
	name = name.replace(/\s+/g, " ");
	const many = /(?:s|x|z|ch|sh)$/i.test(name) ? (/[^s]s$/i.test(name) ? name : `${name}es`) : /[^aeiou]y$/i.test(name) ? `${name.slice(0, -1)}ies` : `${name}s`;
	const id = `custom ${name.toLowerCase()}`;
	const dims: Dims = {};
	for (const { unit, pow } of size?.terms ?? []) for (const key of Object.keys(unit.dims)) dims[key] = (dims[key] ?? 0) + unit.dims[key]! * pow;
	const factor = (size?.terms ?? []).reduce((f, { unit, pow }) => f * unit.factor ** pow, size?.n ?? 1);
	const unit: Unit = { id, dims: size ? dims : { [id]: 1 }, factor, one: name, many, of: size };
	for (const key of [name, many]) into.set(key.toLowerCase(), [{ unit, pow: 1 }]);
	return unit;
}

/** Look a word up as a unit or currency. Units people define come first, so "1 cup = 250 ml" replaces the US cup. */
export function lookupUnit(word: string, dollar: string, custom?: CustomUnits): Term[] | undefined {
	const own = custom?.get(word.toLowerCase());
	if (own) return own;
	word = word.replace("μ", "µ"); // the Greek letter and the micro sign look the same
	const hit = exact.get(word);
	if (hit) return hit;
	const lc = word.toLowerCase();
	const code = currencies.get(word) ?? (LOWER_OK.has(lc) ? currencies.get(word.toUpperCase()) : undefined);
	if (code) return [{ unit: code, pow: 1 }];
	const named = CURRENCY_WORDS[lc];
	if (named) return [{ unit: currency(named, dollar)!, pow: 1 }];
	// "C" and "F" are temperatures only in capitals; a lone "c", "f", "n", "j", "w" or "k" is not a unit.
	if (/^[cfnjwk]$/.test(word)) return undefined;
	return lower.get(lc);
}

/** Unit names containing a space, longest first. */
export const PHRASE_UNITS: string[] = [...exact.keys()].filter((n) => n.includes(" ")).sort((a, b) => b.length - a.length);
