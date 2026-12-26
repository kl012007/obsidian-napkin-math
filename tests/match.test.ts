import assert from "node:assert/strict";
import { test } from "node:test";
import { Block, letters, matchBlocks, sourceText } from "../src/match";

const p = (text: string): Block => ({ kind: "paragraph", text });
const h = (text: string): Block => ({ kind: "heading", text });

test("source text matches what is drawn", () => {
	const same = (md: string, drawn: string) => assert.equal(sourceText(md), letters(drawn));
	same("Hotel: $120 × 4\nFlights: $210 × 2", "Hotel: $120 × 4 Flights: $210 × 2");
	same("## Groceries", "Groceries");
	same("- [x] Milk $3\n1. **Bread** $2 %% note %%", "Milk $3 Bread $2");
	same("[Shop](https://x.y) and [[note|Fee]] ^id", "Shop and Fee");
	same("> 2 + 2", "2 + 2");
	same("Price $5*2$ and more", "Price  and more"); // drawn math has no text
	same("$5 and $6", "$5 and $6");
});

test("drawn blocks find their source", () => {
	const note = [h("A"), p("total"), h("B"), p("x"), p("total")];
	assert.deepEqual(matchBlocks(note, note), [0, 1, 2, 3, 4]);
	assert.deepEqual(matchBlocks(note.slice(1), note), [1, 2, 3, 4]); // title left out
	assert.deepEqual(matchBlocks([p("by me"), ...note], note), [-1, 0, 1, 2, 3, 4]); // author added
	assert.deepEqual(matchBlocks([h("B"), p("changed"), p("total")], note), [2, 3, 4]); // between two known neighbours
	assert.deepEqual(matchBlocks([p("total")], note), [-1]); // could be either one
	assert.deepEqual(matchBlocks([p("something else")], note), [-1]);
});
