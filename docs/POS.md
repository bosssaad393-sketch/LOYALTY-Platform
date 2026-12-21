# Connecting a till (POS)

One generic adapter works with any till that can send an HTTPS request after a sale or refund. Named systems (Foodics, Square, Lightspeed, Oracle Simphony) are **planned, not verified**: nothing is promised for them until their real API has been checked.

## Set up (developer login, `/dev`)

1. Sign in at `/dev` with a developer account of the client's business.
2. Press **Make a key**. The key (`loy_pos_...`) is shown once. Only its SHA-256 hash is stored. Making a new key stops the old one at once.
3. Give the till the address `https://<client-site>/api/pos/events` and the header `Authorization: Bearer <key>`.
4. Send a `ping`. It appears under **Last events**.

## Messages (POST, JSON)

```json
{"type":"ping"}
{"type":"sale","receiptId":"R-1001","cardCode":"1234","billBhd":12.5}
{"type":"refund","receiptId":"R-1001"}
```

- `receiptId`: up to 64 characters (letters, digits, `. - _ : / #`). Sending the same sale or refund twice is safe: the second answer says `"duplicate": true` and changes nothing.
- `cardCode`: the guest's 4-digit code. `billBhd`: more than 0, up to 5000.
- Points = floor(bill x the business's points per BHD). A refund takes back exactly the points that sale gave.

### What was ordered (optional, needs migration 0024)

```json
{"type":"sale","receiptId":"R-1001","cardCode":"1234","billBhd":11.4,"branch":"sanad",
 "items":[{"name":"Chicken Machboos","qty":2,"priceBhd":3.9},{"name":"Karak tea","qty":2,"priceBhd":0.8}]}
```

- `items`: up to 100 lines; `name` up to 120 characters, `qty` 1 to 99 (1 when left out), `priceBhd` the price of one (may be left out). The bill and its lines are kept against the guest: the owner sees them in **Guests > Orders**, with what the guest orders most.
- `branch`: the branch's short name as in the owner's Branches list (lower case, for example `sanad`). Needed only when the business has more than one branch.
- **A visit-card business (no points, for example Al Roshinah):** the sale keeps the bill and **counts the visit**, with the same rules as a staff scan (one visit per sitting, gifts unlock), so the cashier does not scan the card a second time. The answer is `{"ok":true,"duplicate":false,"visitCounted":true,"visits":4,"giftsUnlocked":0,"itemsSaved":2}`. A bill at a partner counter, or with no branch named at a business with several branches, is kept without counting a visit. A refund marks the bill refunded; the visit stays.
- A points business: unchanged, and the bill is kept too.

## Answers

| Status | Meaning |
|---|---|
| 200 | Done (or duplicate) |
| 400 | Bad message (the answer shows the expected shape) |
| 401 | Missing, wrong or switched-off key |
| 422 | Rejected in plain words: unknown card code, bill cannot earn points, guest already used the points, no sale with that receipt |
| 429 | More than 120 requests a minute |
| 500 | Try again |

## Safety

- The business is found from the key, never from the message body, so a key can only touch its own business.
- Needs migration `0006_pos_connector.sql` (apply to the client's own database after a backup, after `0005`).
- Not yet run against a real Postgres or a real till.

## Try it with the sample till (no real POS needed)
`web/scripts/sample-pos.mjs` is a small fake till that runs on your PC and sends real messages to the platform.
```powershell
cd C:\Users\3amka\Documents\CALABOS\workspace\loyalty-whitelabel\web
$env:POS_URL = "https://loyalty-platform-steel.vercel.app"
$env:POS_KEY = "loy_pos_..."        # the key from /dev > Till (shown once)
node scripts/sample-pos.mjs
```
Open http://localhost:8790. Pick items, type a guest's 4-digit card code, press **Pay**: the platform adds the points. **Refund last sale** takes them back. The key stays in this program, never in the page.

## The venue's own till (Al Roshinah, replacing INVO, migration 0048)

The till screen (`/staff/till`) is itself the POS. Its money pack lives in `web/src/lib/till/` and can be switched off module by module per venue (owner > Rules > "Till: VAT, receipts and tools", stored in `venues.till_features`, keys in `lib/till/features.ts`):

- **vat**: bills carry VAT (`vat_rate_bp`, 1000 = 10%; prices include VAT or have it added). With a VAT number, closed bills print as simplified tax invoices.
- **receipts**: "Print bill" (pre-bill) and "Print receipt" after closing, 80 mm, English and Arabic, running receipt numbers per venue. "Settled bills" on the shift page reprints.
- **discounts / voids**: a percent or amount, or a dish taken off, always with a reason and a manager's or owner's PIN; logged; undo while the bill is open.
- **split**: take part of a bill by cash, card or BenefitPay; even splits; cash given and change.
- **floor** (0049): zones (Lounge, Outdoor, Room, VIP), a floor plan a manager arranges on the till itself (tap a table, tap a spot; zone, seats, shape), and bills named with the guest's name and number of guests, with how long the table has been sitting.
- **shifts** (`/staff/shift`): open with the float, cash in and out, X report, close with the counted cash (Z report, over/short; needs a manager).

Adding a module: a key in `features.ts` (and its label in `app/owner/TillSettings.tsx`, a test checks they match), check it in its route and button. Removing one: delete the key and its files.
Without 0048 on the database everything above is hidden or answers 409, and the till works as before.

### Reservations on the till (migration 0050)

The old POS had "Reserve" on a table and a reservations calendar. The till's **Reservations** button opens one day at a
time (arrows, a date picker, Today). Staff take a phone booking (name, mobile, guests, day, time, optional table and
note): it is confirmed at once. Guest requests from the guest page (0028) are in the same diary, with Confirm and
Decline, and the button shows how many are waiting. A booking can hold a table; two bookings on one table less than two
hours apart are refused. From three hours before until 45 minutes after its time, the held table shows **Reserved**,
the time and the name; the table's panel has **Guests arrived: seat**, which marks it seated and names the open bill on
that table. **No-show** and **Guest cancelled** close it. Everything is in the owner's activity log. Owners switch the
module off in Rules > Till settings (`reservations`). Without 0050 the diary still lists bookings, but holding tables and
seating answer "needs the update".

### Dish options and combos at the till (0043, no new migration)

Take order now asks the same options the guest page asks: a dish with options opens a small picker (each "choose one"
question must be answered, extras are any number), with how many and the price including options. A combo is a dish
whose options are its picks (Choice 1: the drink, Choice 2: the eggs), set by the owner in the menu editor; options can
cost extra. Each dish + options is its own line on the ticket ("Karak, less sugar" and "Karak, no sugar"). The server
prices options again from its own menu and writes them into the kitchen note, so the board, kitchen screen and bill show
them. The sample menu adds example options to four dishes for the demo only.

### Stock and recipes (migration 0051)

**Stock** on the till opens `/staff/stock` (it reads "Stock: 2 low" in red when items are at or under their warning
level). Managers add what the kitchen keeps (name, unit: pieces, grams, kg, ml, litres, packs; warning level; "when it
runs out, mark its dishes sold out") and give each dish its recipe (one portion of Shakshooka = 3 eggs + 150 g
tomatoes). When a round is **served**, its dishes' recipes come off stock, once per round. Any staff can record a
delivery received or waste; a shelf count needs a manager or their PIN. Every change is listed with who and when
(`stock_moves`). Owners switch the module off in Till settings (`stock`); serving never fails because of stock.

### Offline till (migration 0052)

When the internet drops, the till says so and keeps working on the tablet: staff take orders and tap Served as usual;
those steps are kept on the tablet ("Waiting to send: 2", with the table and time) and sent in order when the internet is
back. Every round carries the tablet's own reference (`orders.client_ref`), so a round sent twice is placed once. Closing
or paying a bill needs the internet (the money must be on the server). The staff service worker keeps the till page and
its files, and the tab keeps its last board, so even a reload with no internet opens the till. A round refused after the
internet comes back (a dish sold out meanwhile) is listed in red for staff to tell the guests. Lock clears the kept board.

### Kitchen and receipt printers (no migration)

Kitchen tickets are an 80 mm page, `/staff/ticket/<round>` (table number large, round, time, dishes with options and
notes, English and Arabic; `?sections=` keeps only a station's dishes). The kitchen screen has **Print new rounds** (kept
per tablet: every new round for that station prints by itself) and **Print** on each ticket; the till has **Print kitchen
ticket** on each round. Bills and receipts print from `/staff/receipt/<bill>` as before.

Set-up on each printing tablet or PC (one time, no app to install): add the receipt or kitchen printer (network/Wi-Fi
or USB) as the device's printer with 80 mm paper, then start Chrome or Edge for the till with `--kiosk-printing` so pages
print straight to the default printer without the print box. Without it, the print box opens once per ticket.
Auto-print is ON by default on every kitchen screen (2026-12-21); a screen someone switched off stays off on that device.
Sound comes on by itself where the browser allows it: add `--autoplay-policy=no-user-gesture-required` to the same
start line (Mac: `open -na "Google Chrome" --args --kiosk-printing --autoplay-policy=no-user-gesture-required
https://<venue>/staff?go=kitchen`); otherwise the first touch on the screen switches it on.
Printers that speak only raw ESC/POS over the network need a print server or the maker's driver; that is checked on
site with the venue's own printer model.

### Your number is your card, "It's on me", know the guest (migration 0053, 2026-12-15)

- **Join at the table.** A guest whose phone has no card sees "Your number is your card" on the table page: first name,
  mobile, terms. `POST /api/table/[code]/join` makes the card, remembers it on that phone (`orbyn_card` cookie) and puts it on
  the open bill. No Wallet card is needed; the Wallet card stays available from the card link. A number that already has a
  card here is never opened from the guest page (`already_member`): staff add it instead. Venues that also ask for email
  or year of birth keep the full sign-up page (`full_form`).
- **Staff add a member by mobile.** Till > bill > "Add a member by mobile" (`POST /api/staff/board/guest`, tables unlock).
- **It's on me.** Every further guest card on an open bill goes into `tab_guests`. When the bill is paid, each card gets a
  visit (visit venues) or an equal share of the bill's points (points venues; the first card keeps receipt `tab:<id>`, the
  others `tab:<id>:<card>`, so nothing can earn twice). At most 11 further guests per bill.
- **Know the guest.** The board's `tabs[].guests` lists each card's first name, visit count, usual dish (from earlier paid
  bills) and labels. Never a phone, email or birthday.
- Without 0053 the till works as before: one card per bill.

### Money you can trust (migration 0054, 2026-12-15)

From the 14 Dec audit. A till owners pay for must never get the money wrong:
- **One till at a time on a bill.** Paid and part payments take a short lock on the bill (`tabs.money_lock_at`). A double
  tap or a second tablet gets "Another till is taking payment on this bill" (409) instead of recording the cash twice or
  taking more than the bill. A lock older than 30 seconds (a till that lost its connection) is taken over.
- **Close first, then record.** The bill is switched to paid before the till payment is written, so a guest's card payment
  that closes the same bill at the same moment is never paid again at the till. If writing the payment fails, the bill
  reopens.
- **Receipts keep their VAT.** The VAT rate and "prices include VAT" are saved on the bill when it closes; a reprint uses
  them, not today's settings.
- **Every payment lands in a Z.** Money taken while no shift was open (for example a guest paying on their phone after
  closing) goes into the next shift that is opened.

### Money hardening (migration 0055, 2026-12-18)

The rest of the 14 Dec audit:
- **A void names its dish line.** The till still shows merged lines ("Karak x6"), but the server splits a void over the
  exact order lines it comes off (`tab_adjustments.order_item_id`), oldest round first. Two rounds of the same dish at the
  same price can no longer be mixed up, and if a round is cancelled after a void, that void stops counting (the guest is
  not undercharged). Voids made before 0055 are still matched by name and price.
- **Money is never deleted with its bill.** A bill, shift or stock item that has till payments, voids/discounts, cash moves
  or stock moves can no longer be deleted (it used to take them along silently). Joining two bills now brings the moving
  bill's voids, discounts and guest cards along, and is refused while the moving bill already has till money on it.
- **Stock in one step.** `stock_move()` changes on hand and writes the log in one transaction with the item locked, so two
  tills can never leave the shelf count and the log apart. A served round still comes off once. Without 0055 the old
  path runs.
- **RLS written down.** Every table with row level security and no policy gets a restrictive "no client access" policy for
  anon/authenticated. Nothing changes for the app (service role); the Supabase linter warning goes away.

### Waiter mode and the venue hub (2026-12-18)
- **Waiter mode** `/staff/waiter`: for small handhelds, laid out like INVO's: areas, big table buttons, "Needs me"
  (guest calls and food ready, most urgent first), section buttons, dish grid, Send at the bottom. Rounds go to the
  kitchen like any till order; ready food and calls are answered from the table screen; the bill can be viewed,
  paying stays at the till. No internet: rounds are kept on the device and sent when it is back.
- **Venue hub** (`hub/`, migration 0056): a Node program on the venue PC that the tills go through. It prints each
  round on its kitchen's network printer (food / drinks by menu section, ESC/POS) and, with no internet, takes rounds,
  Served and full payments itself (receipt printed) and syncs them later. Setup: `hub/README.md`.

## Added 18 Dec 2026 (all on PR 27's branch, not live)

- **BenefitPay QR (0057).** Owner > Rules > Till settings: upload the venue's own BenefitPay merchant QR (shrunk in the
  browser, JPEG). The till's bill panel gets "Show BenefitPay QR" (big, with the amount); the open bill prints it. The
  cashier checks the merchant app, then taps "Paid by BenefitPay" (closes as `benefit`, counted in X/Z). No API.
- **WhatsApp receipt + rating (no migration).** After closing a bill: "WhatsApp receipt", type the guest's mobile,
  the venue's own WhatsApp opens with a signed link `/r/<bill>.<proof>` (HMAC with the server secret). The guest sees
  the receipt and rates 1 to 5 once; it lands in Feedback with the table and the bill. Nothing is sent automatically.
- **Delivery-bag card (0058).** QR kit `?kind=bag` prints four per A4 sheet. `/bag/<venue>` counts the scan
  (`bag_scan()`, one row a day) and opens `/join/<venue>?src=bag`; the new card gets `came_from = 'bag'`. Owner >
  Rules shows scans (30 days), joined from a bag, came back, and an optional line in the owner's own words.
- **Upsell + kitchen wait (till switch `upsell`).** `/api/staff/board/upsell`: dishes ordered together 3+ times in
  60 days are suggested under the ticket (till and waiter); the till header shows the median order-to-ready time of
  the last 3 hours and rounds waiting. Nothing shown on thin data.
- **Practice mode.** A sample deployment (`ORBYN_DEMO=1`, `SAMPLE_MENU=<venue>`, optional `PRACTICE_MODE=1`) shows a
  yellow "Practice"/"Demo" strip on the till, waiter and kitchen screens with "Start again" (resets the sample). On the
  real deployment set `PRACTICE_URL` and Till settings links the training till. The owner demo is
  https://roshinah-demo.orbyn.co (Vercel project `roshinah-demo`, sample data only).
