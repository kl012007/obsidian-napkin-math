import { requestUrl } from "obsidian";
import { parseRates } from "./engine/rates";

const SOURCE = "https://open.er-api.com/v6/latest/USD";
const HOUR = 3600000;

export interface RateCache {
	/** Units of each currency per US dollar. */
	rates: Record<string, number>;
	/** When the rates were downloaded, in milliseconds. 0 means never. */
	fetchedAt: number;
}

/** Downloads rates only when a calculation needs them, and at most twice a day. */
export class RateService {
	private pending: Promise<void> | undefined;
	private lastTry = 0;

	constructor(private cache: () => RateCache, private enabled: () => boolean, private save: (cache: RateCache) => Promise<void>) {}

	used(): void {
		const now = Date.now();
		if (!this.enabled() || this.pending || now - this.cache().fetchedAt < 12 * HOUR || now - this.lastTry < HOUR / 6) return;
		// Offline is normal on a phone. Saved rates keep working, and this retries later.
		void this.fetch().catch((e) => console.debug("Napkin Math: exchange rates not updated", e));
	}

	fetch(): Promise<void> {
		this.lastTry = Date.now();
		this.pending ??= (async () => {
			const response = await requestUrl({ url: SOURCE });
			await this.save({ rates: parseRates(response.json), fetchedAt: Date.now() });
		})().finally(() => { this.pending = undefined; });
		return this.pending;
	}
}
