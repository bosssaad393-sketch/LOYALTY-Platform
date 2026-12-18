# API contract (draft v0, 12 Oct 2026)

Draft by Saad and Claude Code so screens and endpoints can be built in parallel. The staff screens in design/staff-app/ already follow it (fake data, clickable). **Monaim: change anything that does not fit.** Edit this file first, then the code.

All calls are JSON over HTTPS. Errors: `{ "error": "short message for a person" }` with the right status code. Staff and owner calls need a signed-in session (real logins, no shared PINs).

## Already built
| Call | In | Out |
|---|---|---|
| `POST /api/join` | `{ venue, name, contact, terms: true, news }` | `{ cardId }` |
| *proposed change* | The guest form now has **separate fields**: `{ venue, name, phone?, email?, terms: true, news }`. At least one of `phone` or `email` is required (the form says so). Monaim: the current route takes one `contact` field and guesses phone vs email from an `@`. | same |
| `GET /api/wallet/google/{cardId}` | none | redirect to Google "Save to Wallet" |
| `GET /card/{cardId}` (page) | none | the guest's card |

## Needed for the staff and owner app (proposal)
| Call | Who | In | Out |
|---|---|---|---|
| `POST /api/staff/login` | staff | `{ email, password }` | session + `{ name, role, venue }` |
| `GET /api/staff/card?code=4827` | staff | the card code from the QR or typed (step 1) | `{ cardId }` or 404 (nothing about the guest is returned yet) |
| `POST /api/staff/verify` | staff | `{ cardId, letter, code }`: first letter of the name + the changing code on the guest's phone (step 2) | `{ firstName, points, visits, goal, rewardReady }`, or 400 with tries left, or `{ locked: true }` after 5 wrong tries |
| `POST /api/staff/earn` | staff | `{ cardId, billBhd }` | `{ points, added }` |
| `POST /api/staff/redeem` | staff, manager | `{ cardId }` | `{ points, rewardsGiven }` |
| `POST /api/staff/undo` | staff | `{ ledgerId }` (within 10 minutes) | `{ points }` |
| `GET /api/staff/recent` | staff | none | last actions with staff name and time |
| `GET /api/staff/board` (and the table actions under `/api/staff/board/*`) | staff + tables unlock | none | the tables; 401 when not signed in, **423 `{ locked: true }`** when this browser has not typed the tables PIN in the last 15 minutes (every answer renews it; `web/src/lib/boardLock.ts`) |
| `POST /api/staff/board/unlock` | staff | `{ pin }`: any PIN of the same venue's team | `{ ok: true }` + the `loyalty_board` cookie; 403 wrong PIN, 429 too many tries |
| `POST /api/staff/board/move` | staff + tables unlock | `{ tabId, toTableId, join? }` | the board; moves an open bill with its rounds and calls. 409 when the table has a bill and `join` is not `true`; with `join: true` the two bills become one on that table (409 while a card payment is initiated, captured or under review on either, or when each has a different guest card) |
| `POST /api/staff/board/add` + `clientRef` | staff + tables unlock | `{ tableId, items, clientRef? }` (`clientRef`: 8 to 64 letters, digits or dashes, the tablet's own id for the round) | the board. A round sent again with the same `clientRef` (offline till, 0052) is placed once; without 0052 it is placed as before |
| `POST /api/staff/board/away` | staff + tables unlock | `{ details: { channel: "pickup" \| "talabat" \| "keeta", ref?, name?, phone?, note? }, items }` (`ref` = the app's order number, required for Talabat and Keeta) | the board plus `madeId`; opens a pick-up or delivery-app order on its own hidden table (0046) with its first round. The board then carries `away: [{ id, label, channel, no, ref, name, phone, note }]` for every such order with an open bill; more dishes go through `POST /api/staff/board/add` with `tableId` = that id. `POST /api/staff/board/close` takes `method: "talabat" \| "keeta"` for those orders only (409 otherwise). 400 missing order number, 409 sold out |
| `POST /api/staff/board/guest` | staff + tables unlock | `{ tabId, mobile, dial? }` (`dial` defaults to `+973`) | the board; adds the member with that mobile to the open bill: the bill's first card when it has none, otherwise a further guest (`tab_guests`, 0053). 404 no member with that number at this venue or bill not open, 409 bill full (11 further guests) or 0053 missing. Board `tabs[].guests`: `[{ name, visits, favourite, tags }]`, never contact details |
| `POST /api/table/[code]/join` | public (table QR), rate-limited like `/api/join` | `{ name, mobile, dial?, terms: true, news? }` | `{ tab, cardId }` + sets the `orbyn_card` cookie; the new card goes on the open bill. 409 `already_member` (never opens an existing card), `has_card`, `full_form` (venue asks for email or year of birth), 400 `bad_mobile` / `incomplete`. Table view `points` gains `guests` (cards on the bill) and the estimate is this card's share |
| `POST /api/staff/board/adjust` | staff + tables unlock; manager/owner, or `pin` of one at the same venue | `{ kind: "discount", tabId, amountFils? \| percentBp?, reason, pin? }` or `{ kind: "void", tabId, itemName, priceFils, qty, reason, pin? }` | the board. Discount or voided dish on an open bill (0048), logged with who allowed it. 403 no manager / switched off, 404 bill closed or another venue's, 409 dish not on the bill that many times or 0048 missing |
| `POST /api/staff/board/adjust/remove` | same as adjust | `{ id, pin? }` | the board; takes a discount or void back off an OPEN bill (kept, `removed_at`) |
| `POST /api/staff/board/pay` | staff + tables unlock | `{ tabId, method: cash\|card\|benefit\|talabat\|keeta, amountFils, tenderedFils? }` | the board plus `changeFils` (and `closed` when this payment covered the rest: the bill closes like `/close` and gets a receipt number). Split and part payments (0048). 400 too little cash, 409 more than is left |
| `POST /api/staff/board/floor` | staff + tables unlock; manager/owner or `pin` | `{ tableId, zone?, seats?, shape?: square\|round\|long, x?, y?, pin? }` (null clears) | the board; `tables[]` then carry `zone, seats, shape, x, y` (0049). 404 another venue's table, 409 0049 missing |
| `POST /api/staff/board/tab` | staff + tables unlock | `{ tabId, name?, covers? }` | the board; `tabs[]` carry `name, covers` (0049) |
| `GET /api/staff/board/reservations?day=YYYY-MM-DD` | staff + tables unlock; feature `reservations` | none (today in Bahrain by default) | `{ day, reservations[] }`: `id, name, phone, party, at, note, status (pending\|confirmed\|declined\|cancelled\|seated\|no_show), tableId, seatedAt, source (guest\|staff), member` (0050 over 0028) |
| `POST /api/staff/board/reservations` | staff + tables unlock; feature `reservations` | `{ action: "create", name, phone, party, date, time, note?, tableId? }`, `{ action: "table", id, tableId\|null }`, `{ action: "seat", id, tableId? }`, `{ action: "confirm"\|"decline"\|"no_show"\|"cancel", id }` | the day's diary. Staff bookings are confirmed at once. 409 table already booked within 2 h, or 0050 missing; 404 another venue's booking or table. Seating names an unnamed open bill on that table. The board JSON gains `reservations[]` (tables held now + waiting requests) |
| `GET /api/staff/stock` | staff + tables unlock; feature `stock` | none | `{ ready, items[] (id, name, unit, onHand, lowAt, autoSoldOut, active), recipes[] (itemId, stockId, qty), dishes[], moves[] }` (0051; `ready: false` without it) |
| `POST /api/staff/stock` | staff + tables unlock; feature `stock`; `item`, `recipe`, `count` need a manager/owner or `pin` | `{ action: "receive"\|"waste", stockId, qty, note? }`, `{ action: "count", stockId, counted, note?, pin? }`, `{ action: "item", id?, name, unit, lowAt?, autoSoldOut?, active?, pin? }`, `{ action: "recipe", itemId, lines: [{ stockId, qty }], pin? }` | the stock view. A served round (`board/order` serve) takes its recipes off stock once; an item that runs out marks its dishes sold out when `autoSoldOut`. The board's `till.lowStock` counts low items |
| `GET /api/staff/shift` (`?id=` a past shift) | staff + tables unlock | | `{ ready, open, report: { shift, totals, moves }, past, settled }`: X report of the open shift or Z report of a past one, last 14 shifts, bills closed in 24 h for reprinting |
| `POST /api/staff/shift` | staff + tables unlock; close needs a manager (or `pin`) | `{ action: "open", floatFils }` / `{ action: "cash", kind: in\|out, amountFils, reason }` / `{ action: "close", countedCashFils, note?, pin? }` | `{ ok, report }`. One open shift per venue (409). |
| `GET/POST /api/owner/till` | owner (POST owner only) | `{ vatRateBp \| null, pricesIncludeVat, vatNumber, header, footer, features: { vat, receipts, discounts, voids, split, shifts } }` | the settings plus `ready` (false = 0048 not applied) |
| `/staff/receipt/<tabId>` (page, `?print=1` opens the print box) | staff + tables unlock | | 80 mm bill (open tab, "not a receipt") or receipt; with a VAT rate and number a closed bill is a simplified tax invoice |
| `POST /api/staff/board/lock` | anyone | none | clears the `loyalty_board` cookie (the Lock button) |
| `GET /staff/open/<key>` | anyone with the venue's secret link | none | 303 to `/staff` + the `loyalty_door` cookie (400 days); any other key 404. Without the door (or a staff/owner sign-in), `/staff`, `/staff/board`, `/staff/till` are "not found" and `POST /api/staff/pin-login` for the till answers 404 (`web/src/lib/staffDoor.ts`) |
| `GET /api/owner/team/staff-link` | owner | none | `{ path }` of the secret staff link, shown under Team |
| `GET /api/owner/summary` | owner, manager | none | `{ members, visits7d, pointsHeld, rewardsGiven30d, perDay14: [..] }` |
| `GET /api/owner/guests` | owner | optional `?q=` | guest list (names and visit counts) |
| `GET /api/owner/export.csv` | owner | none | CSV of guests and points |
| `POST /api/owner/rules` | owner | `{ pointsPerBhd, rewardGoal, rewardText }` | the saved rules |
| `POST /api/owner/offer` | owner | `{ message, audience }` | `{ sent }` (pushed to Wallet cards of guests who agreed) |
| `POST /api/guest/delete` | guest | `{ cardId }` | `{ deleted: true }` (real erase of name, phone, email) |

## The till code
Server side only. The code is made per card, valid about 2 minutes, usable once. Open question for Monaim: how the guest sees it on Apple Wallet (see `docs/TEAM-WORKFLOW.md`).

## Rules for the screens
Never show another guest's phone or email to staff. Money is in BHD with 3 decimals. Points are whole numbers.



## Venue hub (0056, 2026-12-18)
- `GET /api/hub/board` (hub key as `Authorization: Bearer hub_…`): the board, the rounds being made (with each round's
  `ref`) and the receipt settings, for the hub's offline copy and its kitchen printing.
- `POST /api/hub/sync` (hub key) `{ entries: [{ kind: "round" | "serve" | "close", ref, at, ... }] }`: what the hub did
  while the internet was down, applied once per `ref`, in order. Answers `{ results: [{ ref, result, done }] }`.
- `GET /api/owner/hub` (owner): the hubs and the last steps they sent. `POST /api/owner/hub` `{ action: "add", name }`
  answers the key once; `{ action: "off", id }` switches a hub off.
