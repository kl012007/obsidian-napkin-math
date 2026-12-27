import assert from "node:assert/strict";
import { test } from "node:test";
import { SheetOptions, evaluateSheet, readDefinitions } from "../src/engine/sheet";

process.env.TZ = "Europe/Istanbul";

const base: SheetOptions = {
	decimals: 2, commaDecimal: false, dollar: "USD", dayFirst: false, locale: "en-US", markdown: false,
	rates: { USD: 1, EUR: 0.8, GBP: 0.75, TRY: 40, JPY: 150 },
	now: () => new Date(2026, 2, 4, 10, 30), // Wednesday 4 March 2026
};
const run = (text: string, o: Partial<SheetOptions> = {}) =>
	evaluateSheet(text.split("\n"), { ...base, ...o }).map((r) => (r.text ?? "").replace(/\u202f/g, " "));

const cases: Record<string, [string, string][]> = {
	arithmetic: [
		["1 + 2 * 3", "7"], ["(1 + 2) * 3", "9"], ["2^3^2", "512"], ["-2^2", "-4"], ["10 / 4", "2.5"], ["0.1 + 0.2", "0.3"], ["1,200 + 34.5", "1,234.5"],
		["8 times 3", "24"], ["9 divided by 3", "3"], ["10 minus 4 plus 1", "7"], ["3 x 4", "12"], ["3x4", "12"], ["6 × 7 ÷ 2", "21"], ["2(3 + 4)", "14"], ["17 mod 5", "2"],
		["5k + 1.5M", "1,505,000"], ["2 million / 4", "500,000"], ["1e3 + 1", "1,001"], ["5!", "120"], ["0xFF + 1", "256"], ["1/3", "0.33"], ["0.0004 * 1", "0.0004"],
		["3 to the power of 2", "9"], ["3 raised to the power of 2 + 1", "10"], ["3 hundred", "300"], ["foo(3)", ""], ["is 59 prime", ""],
		["5 + 5 =", "10"], ["2 dozen", "24"], ["half of 50", "25"], ["1/2 of 50", "25"], ["10 - -3", "13"], ["7 squared", "49"], ["1.005 + 0", "1.01"], ["2 pi", "6.28"],
	],
	functions: [
		["sqrt(16)", "4"], ["sqrt 16 + 1", "5"], ["square root of 81", "9"], ["max(3; 9; 4)", "9"], ["min(3, 9, 4)", "3"], ["average(2, 4, 9)", "5"], ["round(3.14159; 3)", "3.142"],
		["sin(30°)", "0.5"], ["sin(90 degrees)", "1"], ["log 1000", "3"], ["ln e", "1"], ["abs(-5 km)", "5 km"], ["sqrt(16 m²)", "4 m"], ["cbrt 27", "3"],
		["log 2 (10)", "3.32"], ["log 20 base 4", "2.16"], ["log(8) base 2", "3"], ["log base 2 of 8", "3"], ["log 0 base 2", "log isn't defined for that number"], ["sinh 3", "10.02"], ["tanh(1)", "0.76"],
		["asin(0.5)", "0.52 rad"], ["asin(0.5) in degrees", "30°"], ["arcsin 0.5 in degrees", "30°"], ["asind(0.5)", "30°"], ["sind(90)", "1"], ["sin(asin(0.5))", "0.5"],
		["π × 2", "6.28"], ["2π", "6.28"], ["root 5 of 100", "2.51"], ["root 3 (8)", "2"], ["root 5 of -32", "-2"], ["root 4 of -16", "Can't take the 4th root of a negative number"], ["sqrt(-4)", "Can't take the square root of a negative number"],
	],
	percentages: [
		["20% of 50", "10"], ["100 + 8%", "108"], ["$50 - 10%", "$45.00"], ["5% on $30", "$31.50"], ["6% off 40", "37.6"], ["20 as a % of 50", "40%"], ["20 is what % of 50", "40%"],
		["20 is what percent of 50", "40%"], ["50 to 75 as %", "50%"], ["50 to 75 is what %", "50%"], ["6% of what is 30", "500"], ["6% on what is 53", "50"], ["6% off what is 47", "50"],
		["10% + 5%", "15%"], ["0.25 as %", "25%"], ["70 as % on 60", "16.67%"], ["180 is what % off 200", "10%"], ["180 is what % on 150", "20%"], ["3/20 is what %", "15%"],
		["20 is 10% of what", "200"], ["$180 is 10% off what?", "$200.00"], ["220 is 10% on what", "200"], ["50 is 1/5 of what", "250"], ["5 is 100% off what", "Can't divide by zero"], ["45 as % off 60", "25%"], ["what is 15% of 80?", "12"], ["10% of $40 + $5", "$9.00"], ["12.5%", "12.5%"],
	],
	units: [
		["5 km + 300 m", "5.3 km"], ["5 km in miles", "3.11 mi"], ["6 ft 2 in in cm", "187.96 cm"], ["5 in in cm", "12.7 cm"], ["5 in to cm", "12.7 cm"], ["72 kg to lb", "158.73 lb"],
		["20 C in F", "68 °F"], ["98.6°F to °C", "37 °C"], ["0 °C in K", "273.15 K"], ["2 cups in ml", "473.18 mL"], ["5 m * 3 m", "15 m²"], ["12 sq ft in m²", "1.11 m²"], ["1 acre in m2", "4,046.86 m²"],
		["100 km / 2 hours", "50 km/h"], ["60 mph * 2 hours", "120 mi"], ["60 mph in km/h", "96.56 km/h"], ["100 km / 50 km/h", "2 hours"], ["5 GB / 100 Mbps in minutes", "6.67 min"],
		["2 hours 15 min", "2.25 hours"], ["1h30m", "1.5 hours"], ["1h30m in min", "90 min"], ["2.5 hours in hours and minutes", "2 h 30 min"], ["187 cm in feet and inches", "6 ft 1.62 in"],
		["10 kWh / 2 kW", "5 hours"], ["1 day", "1 day"], ["3 days", "3 days"], ["1 year in months", "12 months"], ["2 GB in MB", "2,000 MB"], ["1 GiB in MB", "1,073.74 MB"],
		["5 km to kg", "Can't convert km to kg"], ["5 km + 3 kg", "Can't add kg to km"], ["9.8 m/s^2 * 10 kg in N", "98 N"], ["30 miles per gallon * 2 gallons", "60 mi"], ["180 degrees in rad", "3.14 rad"],
		["500 m + 1 km in km", "1.5 km"], ["300 km / 5 L", "60 km/L"], ["1 fl oz in ml", "29.57 mL"],
		["1 troy ounce in g", "31.1 g"], ["1 long ton in kg", "1,016.05 kg"], ["1 ns in µs", "0.001 µs"], ["5 μs", "5 µs"], ["1.2 em in px", "19.2 px"], ["1 in in px", "96 px"],
	],
	money: [
		["$20 + $5.5", "$25.50"], ["$20 in EUR", "€16.00"], ["€16 to dollars", "$20.00"], ["100 USD in TRY", "₺4,000.00"], ["100 usd to try", "₺4,000.00"], ["₺400 in $", "$10.00"], ["50€", "€50.00"],
		["$45/hour * 3 hours", "$135.00"], ["$45/hour * 90 min", "$67.50"], ["$90 / $45/hour", "2 hours"], ["$99 per month * 1 year", "$1,188.00"], ["$99/month in $/year", "$1,188.00/year"],
		["$20 a day * 1 week", "$140.00"], ["$3M / 4", "$750,000.00"], ["$5m", "$5,000,000.00"], ["$1.50 * 3", "$4.50"], ["-$5 + $2", "-$3.00"], ["$10 + €8", "$20.00"], ["¥1500 / 7", "¥214"],
		["5 CHF in USD", "No exchange rate for CHF"], ["5 CHF + 5 CHF", "10.00 CHF"], ["$0.30/kWh * 2 kW * 5 hours", "$3.00"], ["USD 20 * 2", "$40.00"], ["$60 / 3", "$20.00"], ["3 hours * $20", "$60.00"], ["420 km / 15 km/L * $1.60", "$44.80"], ["5 hours * 2 kW * $0.30/kWh", "$3.00"], ["$20 CAD * 2", "CA$40.00"],
		["30 hours at $30/hour", "$900.00"], ["90 min at $30/hour", "$45.00"], ["$500 at $20/hour", "25 hours"], ["120 km at 60 km/h", "2 hours"], ["3 GB at 10 MB/s in minutes", "5 min"], ["3 coffees at $4 each", "$12.00"], ["30 kg at $30/hour", ""],
		["$1,000 after 5 years at 7%", "$1,402.55"], ["$1,000 at 7% for 5 years compounding monthly", "$1,417.63"], ["monthly repayment on $10,000 over 6 years at 6%", "$165.73"],
	],
	formats: [
		["10/3 to 4 dp", "3.3333"], ["2.5 to 3 decimals", "2.500"], ["$33.333 to 0 dp", "$33"], ["255 in hex", "0xFF"], ["10 in binary", "0b1010"], ["0.75 as fraction", "3/4"], ["1.5 as a fraction", "1 1/2"],
		["37 to nearest 5", "35"], ["3.7 rounded", "4"], ["5.5 rounded down", "5"], ["5.2 rounded up", "6"], ["21 rounded up to nearest 5", "25"], ["17 rounded down to nearest 3", "15"], ["2.341 rounded up to 2 dp", "2.35"],
		["2,100 to nearest thousand", "2,000"], ["$490 rounded to nearest hundred", "$500.00"], ["0.534 to nearest 16th", "9/16"], ["0.3 rounded down to nearest 0.1", "0.3"], ["12345 in scientific", "1.2345e4"], ["3.14159 rounded to 2 dp", "3.14"],
	],
	dates: [
		["today", "Wed, Mar 4, 2026"], ["today + 3 weeks", "Wed, Mar 25, 2026"], ["tomorrow", "Thu, Mar 5, 2026"], ["Jan 31 2026 + 1 month", "Sat, Feb 28, 2026"], ["2026-03-05 - 2 days", "Tue, Mar 3, 2026"],
		["days until Dec 25", "296 days"], ["days until Jan 1", "303 days"], ["days since Dec 25", "69 days"], ["March 5 to April 10", "36 days"], ["Dec 20 to Jan 5", "16 days"], ["days between 1 March and 1 April", "31 days"],
		["weeks until 25 March 2026", "3 weeks"], ["workdays from March 2 to March 9", "5 workdays"], ["today + 10 workdays", "Wed, Mar 18, 2026"], ["March 5 2026 - March 1 2026", "4 days"],
		["9am to 5:30pm", "8 h 30 min"], ["10pm to 6am", "8 h"], ["9:30am + 2 hours 15 min", "11:45 AM"], ["17:45 - 9:15", "8 h 30 min"], ["(9am to 5pm) * $20/hour", "$160.00"],
		["now", "Wed, Mar 4, 2026, 10:30 AM"], ["now + 90 min", "Wed, Mar 4, 2026, 12:00 PM"], ["next friday", "Fri, Mar 6, 2026"], ["last monday", "Mon, Mar 2, 2026"], ["2024-02-29 + 1 year", "Fri, Feb 28, 2025"], ["April 1, 2019 - 3 months 5 days", "Thu, Dec 27, 2018"],
		["3 days ago", "Sun, Mar 1, 2026"], ["2 hours ago", "Wed, Mar 4, 2026, 8:30 AM"], ["4 days from now", "Sun, Mar 8, 2026"], ["3 weeks from today", "Wed, Mar 25, 2026"], ["2 months 3 days ago", "Thu, Jan 1, 2026"],
		["3 weeks after March 14, 2019", "Thu, Apr 4, 2019"], ["28 days before March 12", "Thu, Feb 12, 2026"], ["2 months 3 days after June 5", "Sat, Aug 8, 2026"], ["2 workdays before March 9", "Thu, Mar 5, 2026"], ["2 hours before 9am", "7:00 AM"],
		["$50 before tax", "$50.00"], ["1 week from Monday", "Mon, Mar 16, 2026"],
		["Tokyo time", "4:30 PM"], ["New York time", "2:30 AM"], ["7:30am LAX to Japan", "12:30 AM"], ["7:30am XYZ to Japan", 'Don\'t know the place "XYZ"'], ["9am flight to Rome", "9:00 AM"], ["2:30 pm HKT in Berlin", "7:30 AM"],
		["3pm GMT+8 to Paris", "8:00 AM"], ["2pm UTC+5:30 in London", "8:30 AM"], ["3pm GMT + 2 hours", "8:00 PM"], ["3pm GMT+2 hours", "8:00 PM"],
		["3pm London", "6:00 PM"], ["3pm in Tokyo", "9:00 PM"], ["3pm New York in Tokyo", "Thu 5:00 AM"], ["time in San Francisco", "Tue 11:30 PM"], ["now in Tokyo", "Wed, Mar 4, 2026, 4:30 PM"],
		["12/25/2026", "Fri, Dec 25, 2026"], ["25.12.2026", "Fri, Dec 25, 2026"], ["Feb 30 2026", "That date doesn't exist"], ["March 5 at 3pm", "Thu, Mar 5, 2026, 3:00 PM"], ["1 May 2026 + 1", "Sat, May 2, 2026"],
	],
	prose: [
		["$20 for lunch + $5 for coffee", "$25.00"], ["Dinner at Luigi's $40", "$40.00"], ["3 cats", "3"], ["rent * 2", ""], ["5 + rnt", ""], ["rnt + 5", ""], ["Just a normal sentence.", ""], ["", ""],
		["Meet Sam in 2026 with 3 people", ""], ["# 5 + 5", ""], ["// 5 + 5", ""], ["5 + 5 // ten", "10"], ["(5 + 5", "10"], ["5 +", ""], ["🍕 Pizza $12", "$12.00"], ['$12 "for 2 people" * 2', "$24.00"],
		["5 / 0", "Can't divide by zero"], ["http://example.com/5", ""], ["**Total**", ""], ["What about 5 to 10?", ""], ["in", ""], ["days", ""], ["%", ""], ["1.2.3", ""],
		["min(2 hours, 90 min)", "1.5 hours"], ["5 min", "5 min"], ["total cost $50", "$50.00"], ["Flight to Rome $200", "$200.00"], ["20% tip on $80", "$96.00"], ["5 km run + 3 km walk", "8 km"],
		["$999 (for iPhone 16)", "$999.00"], ["($20 lunch + $5 coffee) * 2", "$50.00"], ["2 coffees ($4 each)", "$8.00"], ["Cooking time", ""], ["Cooking time 5 min", "5 min"], ["$20 lunch in Rome", "$20.00"], ["3 cats in hats", ""],
		["1 hour drive 30 min walk", ""], ["time to upload 3 things at 10 MB/s", ""], ["Pick up $5", "$5.00"], ["Drive to the nearest shop $5", "$5.00"],
		["$5 / day", "$5.00/day"], ["1,000,000 / 3", "333,333.33"], ["a: 5", "5"], ["Lunch - $12", ""], ["mon", ""], ["I sat down", ""], ["friday", "Fri, Mar 6, 2026"], ["Coffee x 3", ""], ["$4 coffee x 3", "$12.00"], ["2 nights * $120", "$240.00"], ["10 people / 4", "2.5"],
		["$1200 per month in $ per day", "$39.45/day"], ["8 h 30 min * $20/hour", "$170.00"], ["2026-03-04", "Wed, Mar 4, 2026"], ["10-5", "5"], ["100m", "100 m"], ["5m + 3cm", "5.03 m"], ["8 GB", "8 GB"], ["3 feet", "3 ft"], ["4.5★", "4.5"],
	],
};
for (const [group, list] of Object.entries(cases)) {
	test(group, async (t) => {
		for (const [input, expected] of list) await t.test(`${input || "(blank)"} → ${expected || "(nothing)"}`, () => assert.equal(run(input)[0], expected));
	});
}

test("variables, labels and references", () => {
	assert.deepEqual(run("monthly rent = $1,200\nmonthly rent * 12\nMonthly Rent / 2"), ["$1,200.00", "$14,400.00", "$600.00"]);
	assert.deepEqual(run("Rent: $1200\nRent * 2"), ["$1,200.00", "$2,400.00"]);
	assert.deepEqual(run("a = 5\na += 3\na * 2"), ["5", "8", "16"]);
	assert.deepEqual(run("Days: 3\n5 days\nm = 4\nm * 2\n5 m"), ["3", "5 days", "4", "8", "5 m"]);
	assert.deepEqual(run("room 2 = 50\nroom 2 * 2"), ["50", "100"]);
	assert.deepEqual(run("10\n+ 5\n* 2\nprev / 3"), ["10", "15", "30", "10"]);
	assert.deepEqual(run("rate = 8%\n$50 + rate"), ["8%", "$54.00"]);
	assert.deepEqual(run("çay = ₺15\nçay * 4"), ["₺15.00", "₺60.00"]);
	assert.deepEqual(run("Groceries:\nCall at 9: 5"), ["", "5"]);
});

test("totals", () => {
	assert.deepEqual(run("$10\n$20\nSubtotal: subtotal\nTax: 8% of subtotal\nTotal: total"), ["$10.00", "$20.00", "$30.00", "$2.40", "$32.40"]);
	assert.deepEqual(run("5\n\n1\n2\n\ntotal\ngrand total\naverage"), ["5", "", "1", "2", "", "3", "8", "1.5"]);
	assert.deepEqual(run("2\n4\ntotal\naverage\ncount\n\n9\ntotal"), ["2", "4", "6", "3", "2", "", "9", "9"]);
	assert.deepEqual(run("# A\n10\n# B\n4\n6\naverage\ncount\nsum"), ["", "10", "", "4", "6", "5", "2", "10"]);
	assert.deepEqual(run("nights = 3\n$120\n5 km\ntotal"), ["3", "$120.00", "5 km", "$120.00"]);
	assert.deepEqual(run("total"), [""]);
	assert.deepEqual(run("4\n6\ntotal * 10%"), ["4", "6", "1"]);
});

test("tags", () => {
	const lines = "$20 lunch #food\n#home $300 rent\n$30 dinner #Food/out #home\n";
	assert.deepEqual(run(`${lines}total of #food\naverage #home\ncount of #food\ntotal of #food and #home\ntotal`),
		["$20.00", "$300.00", "$30.00", "$50.00", "$165.00", "2", "$350.00", "$350.00"]);
	assert.deepEqual(run(`${lines}Food: total of #food\nfood * 2\ntotal of #food / 2`).slice(3), ["$50.00", "$100.00", "$25.00"]);
	assert.deepEqual(run("$5 #a\ntotal of #b"), ["$5.00", "No amounts above are tagged #b"]);
	assert.deepEqual(run("#food\nRent #home: $5\nrent * 2\n5 #1\n# 5 + 5\nx = 4 #n\nx"), ["", "$5.00", "$10.00", "", "", "4", "4"]);
	assert.deepEqual(run("- Milk $3 #food\n- [ ] Tea $2 #food\n**Food:** total of #food", { markdown: true }), ["$3.00", "$2.00", "$5.00"]);
});

test("units people define", () => {
	assert.deepEqual(run("1 watermelon = 20 lb\n40 lb in watermelons\n3 watermelons in kg\n1 watermelon + 5 lb"), ["20 lb", "2 watermelons", "27.22 kg", "1.25 watermelons"]);
	assert.deepEqual(run("operation = new unit\n3 operations/second * 5 minutes\n$20/operation * 4 operations\n5 operations in km"), ["1 operation", "900 operations", "$80.00", "Can't convert operations to km"]);
	assert.deepEqual(run("1 cup = 250 ml\n2 cups in ml\n1 coffee cup = 0.5 cups\n3 coffee cups in ml"), ["250 mL", "500 mL", "0.5 cups", "375 mL"]);
	assert.deepEqual(run("1 lunch = ₺200\n3 lunches in ₺\n$10 in lunches\n$10 + 1 lunch"), ["₺200.00", "₺600.00", "2 lunches", "$15.00"]);
	assert.deepEqual(run("1 meal = 15 CHF\n2 meals in CHF\n2 meals in $"), ["15.00 CHF", "30.00 CHF", "No exchange rate for CHF"]);
	assert.deepEqual(run("1 sprint = 2 weeks\ntoday + 2 sprints\ndays until Dec 25"), ["2 weeks", "Wed, Apr 1, 2026", "296 days"]);
	assert.deepEqual(run("1 inch = 2.54 cm\n2 inches\n1 usd = 40 tl\n1 total = 5 km\n1 thing = 5\n1 warm = 20 C\nkm = new unit"),
		["2.54 cm", "2 in", '"usd" is a currency, so its value comes from exchange rates', 'A unit can\'t be called "total"', 'A unit needs a size, such as "20 lb"', "A temperature can't be the size of a unit", '"km" already means something']);
	assert.deepEqual(run("$5\n1 crate = 24 kg\n+ $1\ntotal"), ["$5.00", "24 kg", "$6.00", "$11.00"]);
	assert.deepEqual(run("1 lunch = $8\n$20 lunch\nLunch $20\n$20 for lunch + $5 for coffee\n2 lunches with Sam\n$40 in lunches\nlunch * 2"),
		["$8.00", "$20.00", "$20.00", "$25.00", "2 lunches", "5 lunches", ""], "a word that is also a unit can still be just a word");
	assert.deepEqual(run("40 lb in watermelons"), [""], "a unit stays in its own sheet");
});

test("definitions note", () => {
	const shared = readDefinitions(["vat = 20%", "Hourly Rate = $50", "Rent: $900", "1 crate = 24 kg", "big crate = 2 crates"], { ...base, markdown: true });
	assert.deepEqual(shared.list, [{ name: "vat", answer: "20%" }, { name: "Hourly Rate", answer: "$50.00" }, { name: "big crate", answer: "2 crates" }]);
	assert.deepEqual(run("$100 + vat\nhourly rate * 3\n48 kg in crates\nbig crate in kg\nrent * 2\nvat = 10%\n$100 + vat\nhourly rate += $5\ntotal", { shared }),
		["$120.00", "$150.00", "2 crates", "48 kg", "", "10%", "$110.00", "$55.00", "$435.00"]);
	assert.deepEqual(run("$100 + vat", { shared }), ["$120.00"], "one sheet can't change another");
});

test("conditions", () => {
	assert.deepEqual(run("earnings = $45k\nif earnings > $30k then tax = 20% else tax = 5%\nMy tax: earnings * tax"), ["$45,000.00", "20%", "$9,000.00"]);
	assert.deepEqual(run("income = $35k\nexpenses = $21.5k\nprofitable = true if income > expenses\ninsolvent = false unless expenses > income\nrich = true if income > $1M").slice(2), ["true", "false", "false"]);
	assert.deepEqual(run("BMI = 24\nBMI < 18.5\nhealthy = BMI >= 18.5 and BMI < 25\nnot healthy\nBMI < 18 or healthy\nhealthy && BMI != 24\nif healthy then 1 else 2"), ["24", "false", "true", "false", "true", "false", "1"]);
	assert.deepEqual(run("cost = $500\ndiscount = true\nif discount then cost = cost - 10%\ncost\nif not discount then cost = $1\ncost"), ["$500.00", "true", "$450.00", "$450.00", "", "$450.00"]);
	assert.deepEqual(run("n = 4\nfee = $5 if n > 3 else $8\nfee = if n = 5 then $1 else if n = 4 then $2 else $3\nfee += $1 if n > 9\nfee"), ["4", "$5.00", "$2.00", "", "$2.00"]);
	const single: [string, string][] = [
		["20 km == 20,000 m", "true"], ["11:30 am < 9:30 am", "false"], ["0.1 + 0.2 == 0.3", "true"], ["$20 > €10", "true"], ["today < Dec 25", "true"], ["50% ≥ 0.5", "true"], ["(5 > 3) == true", "true"],
		["5 km > 3 kg", "Can't convert kg to km"], ["true > false", "true and false can only equal each other"], ["(5 > 3) + 1", "That doesn't work with true or false"], ["today > 5", "A date can only be compared with a date"],
		["if rent > 5 then 10", ""], ["5 > lunch", ""], ["1 < 2 < 3", ""], ["5 and 3", ""], ["True", ""], ["$50 if it rains", "$50.00"], ["$5 or $6", ""], ["true cost $50", "$50.00"], ["5! == 120", "true"],
	];
	for (const [line, want] of single) assert.deepEqual(run(line), [want], line);
});

test("timestamps and ISO dates", () => {
	const single: [string, string][] = [
		["April 1, 2019 to timestamp", "1554066000"], ["April 1, 2019 3:30pm as iso8601", "2019-04-01T15:30:00+03:00"], ["today as iso", "2026-03-04"], ["now in London as iso", "2026-03-04T07:30:00Z"],
		["1559740303 to date", "Wed, Jun 5, 2019, 4:11 PM"], ["1733823083000 to date", "Tue, Dec 10, 2024, 12:31 PM"], ["fromunix(1446587186)", "Wed, Nov 4, 2015, 12:46 AM"], ["current timestamp", "1772609400"], ["now as unix time", "1772609400"],
		["2019-04-01T15:30:00", "Mon, Apr 1, 2019, 3:30 PM"], ["2019-04-01T15:30:00Z", "Mon, Apr 1, 2019, 6:30 PM"], ["2019-04-01T15:30:00-05:00 to timestamp", "1554150600"], ["2019-04-01T25:30", "That time doesn't exist"], ["1,200 to date", "1,200"], ["$1,200 to date", "$1,200.00"],
	];
	for (const [line, want] of single) assert.deepEqual(run(line), [want], line);
});

test("cryptocurrencies", () => {
	const rates = { ...base.rates, BTC: 0.00001, ETH: 0.0004 };
	assert.deepEqual(run("0.5 BTC in USD\n$250 in btc\n1 bitcoin in ETH\n€80 in ether\n50,000 sats in $\n$1 in satoshis\n1 BTC / 3\n1 ETH in sats", { rates }),
		["$50,000.00", "0.0025 BTC", "40 ETH", "0.04 ETH", "$50.00", "1,000 satoshis", "0.33333333 BTC", "2,500,000 satoshis"]);
	const used: string[] = [];
	run("$5 + $5\n$5 in EUR", { rates, onRateUsed: (u) => used.push(u.id) });
	assert.deepEqual([...new Set(used)], ["EUR"], "prices are only asked for when used");
	run("1 btc in usd", { rates, onRateUsed: (u) => used.push(u.id) });
	assert.equal(used.pop(), "BTC");
	assert.deepEqual(run("Ada $5\nlink $3\n5 dot"), ["$5.00", "$3.00", "5"]);
});

test("markdown notes", () => {
	const md = { markdown: true };
	assert.deepEqual(run("- Rent: $5\n- [x] Milk $3\n1. Eggs $2\n**Total:** total\n> 2 + 2", md), ["$5.00", "$3.00", "$2.00", "$10.00", "4"]);
	assert.deepEqual(run("---\n5\n- 3\n-3", md), ["", "5", "3", "-3"]);
	assert.deepEqual(run("5\n- 3"), ["5", "2"]);
});

test("decimal comma and day-first dates", () => {
	const o = { commaDecimal: true, dayFirst: true };
	assert.deepEqual(run("1.234,5 + 1\n₺1.200 * 2\nmax(1,5; 1,2)\n1.5 + 1\n3/4/2026", o), ["1.235,5", "₺2.400,00", "1,5", "2,5", "Fri, Apr 3, 2026"]);
});

test("never throws and stays fast on arbitrary text", () => {
	const bits = ["5", "$", "%", "in", "to", "km", "(", ")", "of", "what", "is", "rent", "=", ":", "+", "/", "^", "3pm", "today", "Tokyo", "as", "a", "1,2", "!", "½", "and", "total", "per", "-", "²", "\\", "[[x]]", ">", "==", "if", "then", "else", "or", "not", "true", "#food", "nearest", "ago", "before", "root", "log", "at", "π", "timestamp", "btc", "new unit"];
	let seed = 7;
	const next = () => (seed = (seed * 48271) % 2147483647);
	const lines = Array.from({ length: 20000 }, () => Array.from({ length: 1 + (next() % 8) }, () => bits[next() % bits.length]).join(next() % 3 ? " " : ""));
	const start = Date.now();
	for (let i = 0; i < lines.length; i += 50) run(lines.slice(i, i + 50).join("\n"));
	assert.ok(Date.now() - start < 20000);
});

test("adding and subtracting leaves no noise behind", () => {
	const exact: [string, string][] = [
		["$0.30 - $0.10 - $0.20", "$0.00"], ["0.1 + 0.2 - 0.3", "0"], ["100.3 - 100 - 0.3", "0"], ["1/3 + 1/3 + 1/3 - 1", "0"], ["32 F in C", "0 °C"], ["0.3 km - 300 m", "0 km"],
		["10.1% - 10% - 0.1%", "0%"],
		// Small and large answers that are real have to survive.
		["1.0000001 - 1", "0.0000001"], ["0.0004 - 0.0003", "0.0001"], ["9007199254740991 - 9007199254740990", "1"], ["1e-12 - 5e-13", "5e-13"], ["1e20 + 1", "1e20"],
	];
	for (const [line, want] of exact) assert.deepEqual(run(line), [want], line);
	assert.deepEqual(run("Paid: $0.30\nBack: -$0.10\nBack: -$0.20\ntotal").at(-1), "$0.00");
});

test("a unit it doesn't know is not skipped when converting", () => {
	assert.deepEqual(run("1 dinar in usd"), ['Don\'t know the unit "dinar"']);
	assert.deepEqual(run("5 pepecoin to €"), ['Don\'t know the unit "pepecoin"']);
	assert.deepEqual(run("3 foo in km"), ['Don\'t know the unit "foo"']);
	assert.deepEqual(run("$20 lunch in eur"), ["€16.00"]);
	assert.deepEqual(run("20 usd lunch in eur"), ["€16.00"]);
	assert.deepEqual(run("3 cats"), ["3"]);
});
