/** City and abbreviation lookup for time zones, using the zones built into the device. */

const EXTRA: Record<string, string> = {
	utc: "UTC", gmt: "UTC", est: "America/New_York", edt: "America/New_York", et: "America/New_York", cst: "America/Chicago", cdt: "America/Chicago",
	mst: "America/Denver", mdt: "America/Denver", pst: "America/Los_Angeles", pdt: "America/Los_Angeles", pt: "America/Los_Angeles",
	bst: "Europe/London", cet: "Europe/Paris", cest: "Europe/Paris", eet: "Europe/Athens", trt: "Europe/Istanbul", jst: "Asia/Tokyo", kst: "Asia/Seoul",
	hkt: "Asia/Hong_Kong", sgt: "Asia/Singapore", msk: "Europe/Moscow", akst: "America/Anchorage", akdt: "America/Anchorage", hst: "Pacific/Honolulu",
	eastern: "America/New_York", central: "America/Chicago", mountain: "America/Denver", pacific: "America/Los_Angeles",
	ist: "Asia/Kolkata", aest: "Australia/Sydney", aedt: "Australia/Sydney", nzst: "Pacific/Auckland",
	"san francisco": "America/Los_Angeles", seattle: "America/Los_Angeles", "las vegas": "America/Los_Angeles", "san diego": "America/Los_Angeles",
	california: "America/Los_Angeles", boston: "America/New_York", miami: "America/New_York", washington: "America/New_York", atlanta: "America/New_York",
	philadelphia: "America/New_York", nyc: "America/New_York", austin: "America/Chicago", dallas: "America/Chicago", houston: "America/Chicago",
	montreal: "America/Toronto", ottawa: "America/Toronto", mumbai: "Asia/Kolkata", delhi: "Asia/Kolkata", "new delhi": "Asia/Kolkata", bangalore: "Asia/Kolkata",
	india: "Asia/Kolkata", beijing: "Asia/Shanghai", china: "Asia/Shanghai", japan: "Asia/Tokyo", osaka: "Asia/Tokyo", korea: "Asia/Seoul",
	turkey: "Europe/Istanbul", ankara: "Europe/Istanbul", izmir: "Europe/Istanbul", germany: "Europe/Berlin", munich: "Europe/Berlin", frankfurt: "Europe/Berlin",
	hamburg: "Europe/Berlin", france: "Europe/Paris", spain: "Europe/Madrid", barcelona: "Europe/Madrid", italy: "Europe/Rome", milan: "Europe/Rome",
	uk: "Europe/London", edinburgh: "Europe/London", manchester: "Europe/London", geneva: "Europe/Zurich", "abu dhabi": "Asia/Dubai", "tel aviv": "Asia/Jerusalem",
	hanoi: "Asia/Bangkok", rio: "America/Sao_Paulo", "rio de janeiro": "America/Sao_Paulo", "cape town": "Africa/Johannesburg", wellington: "Pacific/Auckland", hawaii: "Pacific/Honolulu", kyiv: "Europe/Kiev",
};
/** Busy airports, by zone. Only read in capitals: "sin" and "den" are words too. */
const AIRPORTS = new Map(Object.entries({
	"America/New_York": "JFK LGA EWR BOS PHL IAD DCA BWI ATL MIA FLL MCO TPA CLT DTW PIT", "America/Chicago": "ORD MDW DFW DAL IAH HOU AUS SAT MSP MSY STL BNA MCI",
	"America/Denver": "DEN SLC", "America/Phoenix": "PHX", "America/Los_Angeles": "LAX SFO SJC OAK SAN SEA PDX LAS SMF", "America/Anchorage": "ANC", "Pacific/Honolulu": "HNL",
	"America/Toronto": "YYZ YUL YOW", "America/Vancouver": "YVR", "America/Edmonton": "YYC YEG", "America/Mexico_City": "MEX", "America/Cancun": "CUN", "America/Sao_Paulo": "GRU GIG",
	"America/Argentina/Buenos_Aires": "EZE", "America/Santiago": "SCL", "America/Bogota": "BOG", "America/Lima": "LIM",
	"Europe/London": "LHR LGW STN LTN LCY MAN EDI", "Europe/Dublin": "DUB", "Europe/Paris": "CDG ORY NCE LYS", "Europe/Amsterdam": "AMS", "Europe/Brussels": "BRU",
	"Europe/Berlin": "FRA MUC BER DUS HAM", "Europe/Zurich": "ZRH GVA", "Europe/Vienna": "VIE", "Europe/Madrid": "MAD BCN", "Europe/Lisbon": "LIS OPO", "Europe/Rome": "FCO MXP VCE",
	"Europe/Athens": "ATH", "Europe/Copenhagen": "CPH", "Europe/Stockholm": "ARN", "Europe/Oslo": "OSL", "Europe/Helsinki": "HEL", "Europe/Warsaw": "WAW", "Europe/Prague": "PRG", "Europe/Budapest": "BUD",
	"Europe/Istanbul": "SAW ESB AYT ADB", "Asia/Dubai": "DXB AUH", "Asia/Qatar": "DOH", "Asia/Jerusalem": "TLV", "Africa/Cairo": "CAI", "Africa/Johannesburg": "JNB CPT", "Africa/Nairobi": "NBO",
	"Asia/Kolkata": "DEL BOM BLR MAA HYD", "Asia/Bangkok": "BKK HKT", "Asia/Singapore": "SIN", "Asia/Kuala_Lumpur": "KUL", "Asia/Jakarta": "CGK", "Asia/Makassar": "DPS", "Asia/Manila": "MNL",
	"Asia/Hong_Kong": "HKG", "Asia/Shanghai": "PEK PKX PVG SHA CAN", "Asia/Taipei": "TPE", "Asia/Seoul": "ICN GMP", "Asia/Tokyo": "HND NRT KIX", "Australia/Sydney": "SYD", "Australia/Melbourne": "MEL",
	"Australia/Brisbane": "BNE", "Australia/Perth": "PER", "Pacific/Auckland": "AKL",
}).flatMap(([zone, codes]) => codes.split(" ").map((code): [string, string] => [code, zone])));

/** Zones whose clocks are never a whole number of hours from GMT, for "GMT+5:30". None of them change their clocks in summer. */
const PART_HOURS: Record<string, string> = {
	"+3:30": "Asia/Tehran", "+4:30": "Asia/Kabul", "+5:30": "Asia/Kolkata", "+5:45": "Asia/Kathmandu", "+6:30": "Asia/Yangon", "+8:45": "Australia/Eucla", "+9:30": "Australia/Darwin", "-9:30": "Pacific/Marquesas",
};

/** "GMT+8" or "UTC-3:30". "GMT+2 hours" adds two hours instead. */
function matchOffset(text: string): { zone: string; length: number } | undefined {
	const m = /^(?:GMT|UTC)([+\-−])(\d{1,2})(?::?([0-5]\d))?(?![\d:.]|\s*(?:h|hrs?|hours?|m|mins?|minutes?|d|days?|weeks?|months?|years?)\b)/i.exec(text);
	if (!m) return undefined;
	const sign = m[1] === "+" ? "+" : "-", hours = Number(m[2]), minutes = m[3] ?? "00";
	if (minutes !== "00") {
		const zone = PART_HOURS[`${sign}${hours}:${minutes}`];
		return zone ? { zone, length: m[0].length } : undefined;
	}
	if (hours > (sign === "+" ? 14 : 12)) return undefined;
	// These names count the other way round: Etc/GMT-8 is eight hours ahead.
	return { zone: hours ? `Etc/GMT${sign === "+" ? "-" : "+"}${hours}` : "UTC", length: m[0].length };
}

/** For devices that can't list their own zones. */
const FALLBACK = ("Europe/London Europe/Paris Europe/Berlin Europe/Madrid Europe/Rome Europe/Amsterdam Europe/Istanbul Europe/Moscow Europe/Athens " +
	"Europe/Stockholm Europe/Vienna Europe/Zurich Europe/Dublin Europe/Lisbon Europe/Warsaw America/New_York America/Chicago America/Denver " +
	"America/Los_Angeles America/Toronto America/Vancouver America/Mexico_City America/Sao_Paulo America/Bogota Asia/Tokyo Asia/Seoul Asia/Shanghai " +
	"Asia/Singapore Asia/Hong_Kong Asia/Dubai Asia/Bangkok Asia/Jakarta Asia/Manila Asia/Karachi Africa/Cairo Africa/Lagos Africa/Nairobi " +
	"Australia/Sydney Australia/Melbourne Australia/Perth Pacific/Auckland Pacific/Honolulu").split(" ");

let names: Map<string, string> | undefined;

function table(): Map<string, string> {
	if (names) return names;
	names = new Map();
	const list = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
	for (const zone of [...FALLBACK, ...list]) {
		names.set(zone.split("/").pop()!.replace(/_/g, " ").toLowerCase(), zone);
		names.set(zone.toLowerCase(), zone);
	}
	for (const key of Object.keys(EXTRA)) names.set(key, EXTRA[key]!);
	return names;
}

/** Longest zone name at the start of `text`. */
export function matchZone(text: string): { zone: string; length: number } | undefined {
	const offset = matchOffset(text);
	if (offset) return offset;
	const words = /^[\p{L}/_]+(?: [\p{L}/_]+){0,3}/u.exec(text)?.[0].split(" ") ?? [];
	for (let n = words.length; n > 0; n--) {
		const name = words.slice(0, n).join(" ");
		const zone = table().get(name.toLowerCase()) ?? AIRPORTS.get(name);
		if (zone) return { zone, length: name.length };
	}
	return undefined;
}

/** Re-reads a local wall-clock time as if it were shown on a clock in `zone`. */
export function wallClockIn(local: Date, zone: string): number {
	const wanted = Date.UTC(local.getFullYear(), local.getMonth(), local.getDate(), local.getHours(), local.getMinutes(), local.getSeconds());
	let guess = wanted - offset(wanted, zone);
	guess = wanted - offset(guess, zone); // settles times near a clock change
	return guess;
}

/** The current date and time in `zone`, as a local Date with the same clock reading. */
export function asLocal(ms: number, zone: string): Date {
	const shifted = new Date(ms + offset(ms, zone));
	return new Date(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), shifted.getUTCHours(), shifted.getUTCMinutes(), shifted.getUTCSeconds());
}

function offset(ms: number, zone: string): number {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
	}).formatToParts(new Date(ms));
	const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
	return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - Math.floor(ms / 1000) * 1000;
}
