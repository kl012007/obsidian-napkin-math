# Napkin Math

A notepad calculator for Obsidian, in the spirit of Soulver and Numi. Write math the way you'd say it and see the answer beside each line. Works on phones, tablets and computers.

<img src="docs/phone.png" width="320" alt="A trip budget on a phone, with an answer beside each line and a row of calculator keys above the toolbar">

## Install with BRAT

1. In Obsidian, install **BRAT** from Settings → Community plugins, and turn it on.
2. Run the command **BRAT: Plugins: Add a beta plugin for testing**.
3. Enter `kl012007/obsidian-napkin-math` and choose the latest version.
4. Turn on **Napkin Math** in Settings → Community plugins if BRAT hasn't already.

The steps are the same on phones. BRAT also keeps the plugin up to date.

To install by hand, copy `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/kl012007/obsidian-napkin-math/releases/latest) into `<vault>/.obsidian/plugins/napkin-math/`.

## Two ways to use it

**A whole note.** Tap the calculator icon, or run **New calculation sheet**. This makes a note with `calc: true` in its properties, and every line with math gets an answer. **Turn answers on or off for this note** does the same for a note you already have.

**A block inside a note.** Run **Insert calc block**, or type:

````
```calc
Hotel: $120 × 4
Flights: $210 × 2
total
```
````

Tap an answer to copy it. **Copy sheet with answers** copies all lines of a sheet or block with their answers.

## What you can write

| | Examples |
|---|---|
| Arithmetic | `(12 + 8) × 3` · `2^10` · `17 mod 5` · `1.5M / 12` · `sqrt 81` |
| Percentages | `$80 + 20%` · `15% of 240` · `6% off $40` · `20 as a % of 50` · `50 to 75 as %` |
| Variables | `rate = $85/hour`, then `rate × 6 hours` |
| Labels | `Rent: $1,200`, then `rent × 12` |
| Earlier answers | `prev` · `total` · `average` · `count` · `grand total`, or start a line with `+` or `×` |
| Units | `5 ft 11 in in cm` · `300 km / 5 L` · `60 mph × 2 hours` · `20 C in F` · `500 MB / 20 Mbps` |
| Currencies | `$50 in EUR` · `₺400 + $10` |
| Dates | `today + 3 weeks` · `days until Dec 25` · `workdays from March 2 to March 20` |
| Times | `9am to 5:30pm` · `3pm London in Tokyo` · `time in New York` |
| Money over time | `$1,000 after 5 years at 7%` · `monthly repayment on $10,000 over 6 years at 6%` |
| Rounding and formats | `10/3 to 4 dp` · `37 to nearest 5` · `0.75 as fraction` · `255 in hex` |
| Comments | `$40 // birthday dinner` · `$40 "for two"` |

Words it doesn't know are skipped, so `$20 for lunch + $5 for coffee` works. The exception is a unit it doesn't know: `1 btc in usd` says so instead of guessing. Functions with several values take commas or semicolons: `max(3; 9)`.

### Good to know

- Answers are kept when you export or print a note, with Obsidian's **Export to PDF** or with [Note Exporter](https://github.com/kl012007/obsidian-note-exporter).
- `total` adds the lines above it, back to a heading, blank line or earlier total. An earlier total is carried forward, so a subtotal, then tax, then a total comes out right.
- When some lines are money, `total` adds only the money.
- In a whole-note sheet, use `×` or put spaces around `*`. Obsidian reads `2*3*4` as italics.
- In a whole-note sheet, `- ` starts a list item. In a calc block it subtracts from the last answer.
- A year counts as 365 days when converting between units. Adding months or years to a date follows the calendar.
- Workday counts leave out weekends but not public holidays.
- `workdays from A to B` includes the first day but not the last, like `days`.

## On a phone

- A row of keys (`+ − × ÷ = % $ ( ) : of in prev total today`) appears above the toolbar while you're in a sheet. Swipe it for more.
- Names you've already used are suggested as you type.
- If a line is too long, its answer drops underneath.
- You can add the plugin's commands to Obsidian's own toolbar in Settings → Toolbar.

## Settings

- **Decimal places:** the most decimals to show, 2 at first. Money always shows cents.
- **Number style:** 1,234.56 or 1.234,56, for what you type and for answers.
- **Date style:** whether 3/4/2026 is in April or in March. It follows your device at first.
- **New sheet folder:** where **New calculation sheet** saves notes.
- **Show the key row:** on phones and tablets, always or never. **Currency key** chooses the currency symbol on it.
- **$ means:** US, Canadian, Australian or another dollar, or the Mexican peso.
- **Download exchange rates:** see below.

## Privacy and network use

Everything is worked out on your device. The plugin connects to the internet only for exchange rates. When a line converts between currencies, it downloads rates from `open.er-api.com` at most twice a day and keeps them for offline use. Nothing from your notes is sent. **Update exchange rates** gets them right away. You can turn off the downloads in the settings.

[Rates by Exchange Rate API](https://www.exchangerate-api.com)

## Important Notice

Please keep in mind this is a personal endeavour filled with some clanker-slop however any issue reported is always welcome

## Development

```sh
npm install
npm run dev     # rebuild on change
npm test
npm run build
```

To release, run `npm version patch` (or `minor`, `major`), then push to `main`. A GitHub Action tests, builds and publishes the release that BRAT installs.

MIT licensed. Not affiliated with Soulver, Numi or Obsidian.
