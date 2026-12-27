import { requestUrl } from "obsidian";
import { parseCryptoRates, parseRates } from "./engine/rates";

const HOUR = 3600000;

export interface RateSource {
	url: string;
	parse: (body: unknown) => Record<string, number>;
	/** How old saved rates can get before they are downloaded again. */
	maxAge: number;
}
export const CURRENCIES: RateSource = { url: "https://open.er-api.com/v6/latest/USD", parse: parseRates, maxAge: 12 * HOUR };
export const CRYPTOCURRENCIES: RateSource = { url: "https://api.coinbase.com/v2/exchange-rates?currency=USD", parse: parseCryptoRates, maxAge: HOUR };

export interface RateCache {
	/** Units of each currency per US dollar. */
	rates: Record<string, number>;
	/** When the rates were downloaded, in milliseconds. 0 means never. */
	fetchedAt: number;
}

/** Downloads rates only when a calculation needs them and the saved ones are old. */
export class RateService {
	private pending: Promise<void> | undefined;
	private lastTry = 0;

	constructor(private source: RateSource, private cache: () => RateCache, private enabled: () => boolean, private save: (cache: RateCache) => Promise<void>) {}

	used(): void {
		const now = Date.now();
		if (!this.enabled() || this.pending || now - this.cache().fetchedAt < this.source.maxAge || now - this.lastTry < HOUR / 6) return;
		// Offline is normal on a phone. Saved rates keep working, and this retries later.
		void this.fetch().catch((e) => console.debug("Napkin Math: exchange rates not updated", e));
	}

	fetch(): Promise<void> {
		this.lastTry = Date.now();
		this.pending ??= (async () => {
			const response = await requestUrl({ url: this.source.url });
			await this.save({ rates: this.source.parse(response.json), fetchedAt: Date.now() });
		})().finally(() => { this.pending = undefined; });
		return this.pending;
	}
}
