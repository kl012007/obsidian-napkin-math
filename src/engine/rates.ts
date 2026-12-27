import { CRYPTO } from "./units";

/** Checks a response before trusting it. */
export function parseRates(body: unknown): Record<string, number> {
	const data = body as { result?: string; rates?: Record<string, unknown> } | null;
	if (data?.result !== "success" || !data.rates) throw new Error("Unexpected response from the exchange rate service");
	const rates: Record<string, number> = {};
	for (const code of Object.keys(data.rates)) {
		const rate = data.rates[code];
		if (/^[A-Z]{3}$/.test(code) && typeof rate === "number" && rate > 0) rates[code] = rate;
	}
	if (!rates.EUR) throw new Error("The exchange rate service sent no rates");
	return rates;
}

/** The same for Coinbase, which sends numbers as text. Only its cryptocurrencies are used. */
export function parseCryptoRates(body: unknown): Record<string, number> {
	const data = (body as { data?: { currency?: string; rates?: Record<string, unknown> } } | null)?.data;
	if (data?.currency !== "USD" || !data.rates) throw new Error("Unexpected response from the cryptocurrency price service");
	const rates: Record<string, number> = {};
	for (const code of CRYPTO) {
		const rate = Number(data.rates[code]);
		if (rate > 0 && Number.isFinite(rate)) rates[code] = rate;
	}
	if (!rates.BTC) throw new Error("The cryptocurrency price service sent no prices");
	return rates;
}
