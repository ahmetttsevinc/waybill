# Waybill

An AI booking agent for road freight. Customers send truck requests as messy emails. Waybill reads them, checks them against the dispatch rules and prepares each booking. A dispatcher approves it, and it goes through exactly once.

![Waybill](public/og.jpg)

Live at [waybill.asevinc.com](https://waybill.asevinc.com). Cloudflare Pages builds and deploys every push to `main`.

## Run it

Needs Node 22 or later.

```bash
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm test` | Rules, booking safety, dispatcher actions and all 12 demo emails |
| `npm run check:ui` | Browser walkthrough against `npm run build && npm run preview` (needs Chrome) |
| `npm run record` | Reads the demo emails with the live model and compares (needs `ANTHROPIC_API_KEY`) |

## How it works

- **Reading.** `scripts/extract.ts` turns an email into fields with Claude and a strict schema. Every value keeps the words it came from. The public demo has no server and no key: it replays the readings in `src/demo/readings.ts`, which were prepared during development. A test checks that every quote really appears in its email.
- **Deciding.** `src/engine/rules` is plain TypeScript. The model never decides what gets booked.
- **Booking.** `src/engine/booking.ts` checks the account and duplicates again before sending. After a timeout it looks the booking up before any retry.
- **Demo.** State lives in the visitor's browser and can be reset from **Demo tools**, which can also make the next booking fail.
- **The truck.** `src/landing/truck.ts` is one sheet of hinged panels in Three.js. The email is printed on it, and scrolling folds it.

Larkspur Haulage, Haulbook, the customers and their emails are fictional. The map uses Natural Earth data through `world-atlas`.
