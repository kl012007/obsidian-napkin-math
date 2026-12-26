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
