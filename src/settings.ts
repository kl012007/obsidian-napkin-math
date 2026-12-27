import { App, PluginSettingTab, Setting, moment } from "obsidian";
import type NapkinMathPlugin from "./main";
import type { RateCache } from "./rates";

export interface Settings {
	decimals: number;
	commaDecimal: boolean;
	dateOrder: "auto" | "dmy" | "mdy";
	dollar: string;
	homeCurrency: string;
	liveRates: boolean;
	keyRow: "mobile" | "always" | "never";
	folder: string;
	/** Path of the note whose names and units work in every sheet. */
	definitions: string;
	rateCache: RateCache;
	cryptoCache: RateCache;
}

export const DEFAULTS: Settings = {
	decimals: 2, commaDecimal: false, dateOrder: "auto", dollar: "USD", homeCurrency: "USD", liveRates: true, keyRow: "mobile", folder: "", definitions: "",
	rateCache: { rates: {}, fetchedAt: 0 }, cryptoCache: { rates: {}, fetchedAt: 0 },
};

const DOLLARS: Record<string, string> = {
	USD: "US dollar", CAD: "Canadian dollar", AUD: "Australian dollar", NZD: "New Zealand dollar", SGD: "Singapore dollar", HKD: "Hong Kong dollar", MXN: "Mexican peso",
};
const HOME: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", TRY: "₺", JPY: "¥", INR: "₹", KRW: "₩", RUB: "₽", UAH: "₴", ILS: "₪", NGN: "₦", PHP: "₱", VND: "₫", THB: "฿" };
export const currencyKey = (code: string): string => HOME[code] ?? "$";

export class NapkinSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: NapkinMathPlugin) { super(app, plugin); }

	override display(): void {
		const { containerEl, plugin } = this;
		const s = plugin.settings;
		const save = async () => { await plugin.saveSettings(); };
		containerEl.empty();

		new Setting(containerEl).setName("Decimal places").setDesc("The most decimals to show. Money always shows cents.")
			.addSlider((c) => c.setLimits(0, 10, 1).setValue(s.decimals).setDynamicTooltip().onChange(async (v) => { s.decimals = v; await save(); }));
		new Setting(containerEl).setName("Number style").setDesc("How you type numbers and how answers look.")
			.addDropdown((c) => c.addOption("dot", "1,234.56").addOption("comma", "1.234,56").setValue(s.commaDecimal ? "comma" : "dot")
				.onChange(async (v) => { s.commaDecimal = v === "comma"; await save(); }));
		new Setting(containerEl).setName("Date style").setDesc("How to read dates like 3/4/2026.")
			.addDropdown((c) => c.addOption("auto", "Same as this device").addOption("dmy", "Day first (3 April)").addOption("mdy", "Month first (March 4)").setValue(s.dateOrder)
				.onChange(async (v) => { s.dateOrder = v as Settings["dateOrder"]; await save(); }));
		new Setting(containerEl).setName("New sheet folder").setDesc("Where new calculation sheets are saved. Leave empty for the top of your vault.")
			.addText((c) => c.setPlaceholder("Calculations").setValue(s.folder).onChange(async (v) => { s.folder = v.trim(); await save(); }));

		new Setting(containerEl).setName("Definitions note").setDesc("Names and units set in this note work in every sheet, such as vat = 20% or 1 crate = 24 kg.")
			.addText((c) => c.setPlaceholder("Definitions.md").setValue(s.definitions).onChange(async (v) => { s.definitions = v.trim(); await save(); await plugin.loadDefinitions(); }))
			.addButton((c) => c.setButtonText(s.definitions ? "Open" : "Create").onClick(() => void plugin.openDefinitions()));

		new Setting(containerEl).setName("Calculator keys").setHeading();
		new Setting(containerEl).setName("Show the key row").setDesc("A row of symbols such as + × % under the editor while you're in a sheet.")
			.addDropdown((c) => c.addOption("mobile", "On phones and tablets").addOption("always", "Always").addOption("never", "Never").setValue(s.keyRow)
				.onChange(async (v) => { s.keyRow = v as Settings["keyRow"]; await save(); }));
		new Setting(containerEl).setName("Currency key").setDesc("The currency symbol on the key row.")
			.addDropdown((c) => { Object.keys(HOME).forEach((code) => c.addOption(code, `${HOME[code]} ${code}`)); c.setValue(s.homeCurrency).onChange(async (v) => { s.homeCurrency = v; await save(); }); });

		new Setting(containerEl).setName("Currency").setHeading();
		new Setting(containerEl).setName("$ means").addDropdown((c) => c.addOptions(DOLLARS).setValue(s.dollar).onChange(async (v) => { s.dollar = v; await save(); }));
		new Setting(containerEl).setName("Download exchange rates")
			.setDesc("Fetches rates from open.er-api.com when you convert between currencies, at most twice a day, and cryptocurrency prices from api.coinbase.com when you use one, at most once an hour. Nothing from your notes is sent.")
			.addToggle((c) => c.setValue(s.liveRates).onChange(async (v) => { s.liveRates = v; await save(); }));
		const age = s.rateCache.fetchedAt ? `Last updated ${moment(s.rateCache.fetchedAt).fromNow()}.` : "No rates downloaded yet.";
		const status = new Setting(containerEl).setName("Exchange rates").setDesc(createFragment((f) => {
			f.appendText(`${age} `);
			f.createEl("a", { text: "Rates by Exchange Rate API", href: "https://www.exchangerate-api.com" });
		}));
		status.addButton((c) => c.setButtonText("Update now").onClick(async () => {
			c.setDisabled(true);
			await plugin.updateRates();
			this.display();
		}));
	}
}


