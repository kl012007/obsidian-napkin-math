import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCryptoRates, parseRates } from "../src/engine/rates";
import { SheetOptions } from "../src/engine/sheet";
import { definitionLines, findSheets, readProperties } from "../src/sheets";

const options = (markdown: boolean): SheetOptions => ({ markdown, decimals: 2, commaDecimal: false, dollar: "USD", dayFirst: false, rates: {}, now: () => new Date(2026, 2, 4) });
const find = (text: string) => findSheets(text.split("\n"), options).map((s) => [s.from, s.to, s.results.map((r) => r.text ?? "")]);

test("properties", () => {
	assert.deepEqual(readProperties(["---", "calc: true", "---", "5"]), { end: 3, calc: true });
	assert.deepEqual(readProperties(["---", "calc: false", "---"]), { end: 3, calc: false });
	assert.deepEqual(readProperties(["---", "calc: true"]), { end: 0, calc: false });
	assert.deepEqual(readProperties(["calc: true"]), { end: 0, calc: false });
});

test("calc blocks", () => {
	assert.deepEqual(find("text 5\n```calc\n1 + 1\n```\n```js\n2 + 2\n```\n~~~napkin\n3 + 3"), [[2, 3, ["2"]], [8, 9, ["6"]]]);
	assert.deepEqual(find("no math here 5"), []);
	assert.deepEqual(find("````md\n```calc\n1\n```\n````"), []);
});

test("whole notes leave code blocks out of the sheet", () => {
	assert.deepEqual(find("---\ncalc: yes\n---\n5\n```js\n7\n```\n```calc\n9\n```\ntotal"), [[8, 9, ["9"]], [3, 11, ["5", "", "", "", "", "", "", "5"]]]);
});

test("definitions come from a note's text and calc blocks", () => {
	assert.deepEqual(definitionLines("---\ncalc: true\n---\na = 1\n```calc\nb = 2\n```\n~~~js\nc = 3\n```\n~~~\nd = 4".split("\n")), ["a = 1", "b = 2", "d = 4"]);
});

test("exchange rate responses are checked", () => {
	assert.deepEqual(parseRates({ result: "success", rates: { USD: 1, EUR: 0.9, bad: 3, XXX: "1", NEG: -1 } }), { USD: 1, EUR: 0.9 });
	assert.throws(() => parseRates({ result: "error" }));
	assert.throws(() => parseRates(null));
	assert.throws(() => parseRates({ result: "success", rates: {} }));
	assert.deepEqual(parseCryptoRates({ data: { currency: "USD", rates: { BTC: "0.00001", ETH: "x", SOL: "0", EUR: "0.9" } } }), { BTC: 0.00001 });
	assert.throws(() => parseCryptoRates({ data: { currency: "EUR", rates: { BTC: "1" } } }));
	assert.throws(() => parseCryptoRates({ data: { currency: "USD", rates: {} } }));
	assert.throws(() => parseCryptoRates("<html>"));
});
