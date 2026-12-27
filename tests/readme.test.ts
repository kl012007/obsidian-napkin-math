import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { evaluateSheet } from "../src/engine/sheet";

test("every example in the README gives an answer", () => {
	const table = readFileSync("README.md", "utf8").split("\n").filter((l) => l.startsWith("| ") && l.includes("`"));
	assert.ok(table.length > 8);
	for (const row of table) {
		const examples = [...row.matchAll(/`([^`]+)`/g)].map((m) => m[1]!).filter((e) => !/^[+×]$/.test(e));
		const results = evaluateSheet(["$10", ...examples], {
			markdown: false, decimals: 2, commaDecimal: false, dollar: "USD", dayFirst: false, rates: { EUR: 0.8, TRY: 40, BTC: 0.00001 }, now: () => new Date(2026, 2, 4, 10),
		});
		examples.forEach((e, i) => {
			const r = results[i + 1]!;
			assert.ok(r.text && !r.error, `${e} → ${r.text ?? "nothing"}`);
		});
	}
});
