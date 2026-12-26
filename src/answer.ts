import { Notice } from "obsidian";
import type { LineResult } from "./engine/sheet";

/** Builds the tappable answer shown beside a line. */
export function createAnswer(doc: Document, result: LineResult): HTMLElement {
	const el = doc.createElement("span");
	el.className = "napkin-answer" + (result.error ? " is-error" : "") + (result.isTotal ? " is-total" : "");
	el.textContent = result.text ?? "";
	if (result.error) return el;
	el.setAttribute("aria-label", "Copy answer");
	el.setAttribute("role", "button");
	// Stops the tap from moving the cursor or opening the phone's keyboard.
	el.addEventListener("pointerdown", (e) => e.preventDefault());
	el.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
	el.addEventListener("click", (e) => {
		e.preventDefault();
		e.stopPropagation();
		void copyText(result.text ?? "", `Copied ${result.text ?? ""}`);
	});
	return el;
}

export async function copyText(text: string, message: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(text);
		new Notice(message, 1500);
	} catch {
		new Notice("Couldn't copy to the clipboard.");
	}
}


