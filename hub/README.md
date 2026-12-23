# Venue hub: the till keeps working with no internet

A small program for the venue's own PC (the one by the counter). The tills and the waiter handhelds on the venue
Wi-Fi talk to it, and it talks to the cloud.

- **Internet up:** everything passes through to the cloud as normal. Every new round, from a guest's table QR, the
  till or a handheld, is printed on its own kitchen printer: food on the food kitchen's printer, drinks at the bar.
- **Internet down:** the hub answers the tills itself, from its last copy of the tables and the menu. It handles
  new rounds (printed at once), Served, and bills **paid in full** (the receipt is printed, and it gets its number
  when the bill syncs). Everything is written to `data/journal.jsonl` first, so a restart or a power cut loses
  nothing.
- **Internet back:** the hub sends what it did to the cloud in order. Each step is applied once, however many times
  it is sent (`POST /api/hub/sync`, migration 0056). Anything the cloud refused, such as a dish deleted from the
  menu, is listed at `http://<hub>:8787/hub/status` and in the hub's window.

- **Handhelds:** no SIM card, or mobile data switched off. On mobile data a handheld cannot reach the till, and the cloud
  would get its orders before what the till did offline. The cloud sorts that out, but the till cannot show them.
- **While steps wait to be sent** the tills stay on the hub's own board, even if the internet is back. Steps the cloud
  refused stay listed on the status page and for the owner under Till settings, Venue hub.

These need the internet, and the till says so: discounts, voids, part payments, guest cards and points, opening or
closing a shift, and signing in a device for the first time.

## What you need
- The venue PC (Windows 10/11 or a Mac) with **Node.js 22 or newer**. Nothing else is installed.
- Network kitchen and receipt printers ("LAN" or "Ethernet" on the label, port 9100). Nearly every Epson, Xprinter,
  Rongta and Sunmi printer speaks ESC/POS. A USB-only printer needs a small network print server, or it can stay on
  browser printing.
- The PC and the printers on fixed addresses (set them in the Wi-Fi router, "DHCP reservation").

## Set it up (about 15 minutes)
1. Owner screen > Rules > Till settings > **Venue hub** > Add hub. Copy the key. It is shown once.
   (Until that screen exists: `POST /api/owner/hub {"action":"add","name":"Office PC"}` signed in as the owner.)
2. Copy this `hub` folder to the PC. Copy `config.example.json` to `config.json` and fill in:
   - `cloud`: the venue's address, for example `https://roshinah.orbyn.co`
   - `key`: the key from step 1
   - `printers`: one line per printer, with its address. `sections` are the menu sections it prints, exactly as
     they are named on the menu. One kitchen printer has `"rest"` and gets everything no other printer claims.
     The printer with `"role": "receipt"` prints bills paid while the internet is down.
3. Start it: `node hub.mjs` in that folder. It says "Venue hub on port 8787".
4. On each till and handheld, open `http://<the PC's address>:8787/staff/till` (or `/staff/waiter`), sign in
   once and add it to the home screen. From now on they always go through the hub.
5. Test: pull the router's internet cable, take an order and pay a bill, plug it back in, and check the bill on the
   owner screen.

To keep it running after a restart:
- **Windows**: use the installer, not the steps above. In `windows/`, with Node's own `node.exe` (24.19.0, win-x64; `install.ps1`
  holds its published fingerprint, change both together) beside `install.ps1`,
  double-click `install.cmd`. It never touches the other till program, and it never changes the printer selected in Windows.
  - It asks for the hub key once, starts with Windows as LOCAL SERVICE, and **prints no kitchen tickets** until
    `install.cmd -Print on`. Run it again to update; the settings and the waiting orders stay.
  - "Orbyn Till" on the desktop prints bills straight on the printer selected in Windows, with no print box. If that printer
    has a kitchen printer's address it says so and the box stays. The first bill after opening takes about 5 seconds, the next
    ones under one.
  - At the end it shows the **till address and till code** to type on each handheld (see "Handhelds and the till").
  - `uninstall.cmd` removes the program, the start-up task, the firewall rule and the shortcuts, and keeps the orders.
- **Mac**: a login item.

## Settings that can stay out of config.json
- `lanCode`: see "Handhelds and the till with no internet".
- `host`: who may reach the hub. Left out = everyone on the venue network. `"127.0.0.1"` = only this PC, for a till
  that runs the hub for itself and opens `http://localhost:8787/staff/till`.
- `dataDir`: where the waiting orders and the copy of the board are kept. Left out = `data` in this folder; a full
  path works too (in JSON a Windows `\` is written `\\`).
- `logFile`: also write what the window says to this file. At 5 MB it starts again and keeps the one before.
- `printers`: `[]` = the hub prints nothing (see "Who prints" below).

If another program already uses the port, the hub says so and stops. Set another `port`; do not stop the other program.

## Handhelds and the till with no internet
A Sunmi handheld (app 1.4) keeps an order the internet has not taken, and after 5 seconds also hands a copy to this hub over the
venue Wi-Fi, so the till can bill it. The handheld still sends its own copy later; both carry one reference, so it is one order.
- `lanCode` in `config.json` switches this on. The copy is signed with the code, and the code itself never travels.
- With `lanCode` set, other devices may use **only** `POST /lan/round`. Every screen is for this PC (403 for the rest).
- One handheld does not see another's orders until the internet is back; the till sees them all.
- With no internet the till prints bills and receipts from the hub's own page: no BenefitPay QR on them, and the receipt number
  comes when the internet is back.

## Who prints
A round must have one printer program, or the kitchen cooks it twice.
- A round taken on a handheld that prints for itself carries a mark (`dp-`). The hub never prints it.
- Everything else (guest QR orders, the till, changed orders) is printed by **one** program: this hub, or the one handheld
  set to print them. Never both, and never two hubs with printers.
- To hand over to the hub: start it with `"printers": []` first. It then counts the rounds it sees as printed, so when
  you add the printers and start it again only new rounds come out. Untick "Also print guest and till orders"
  on the handheld in the same minute.
- A held round prints when it is fired. A round the cloud refuses gets a CANCEL slip on the same printers.

## Good to know
- With no internet, a round for a table or a pick-up order the hub has never seen (opened in the last seconds before the line
  went) stays on the till until the internet is back. The till sends in order, so rounds taken after it on that till wait
  too: tell the kitchen by voice.
- A printer that hangs up on a ticket gets it again with "COPY? CHECK BEFORE COOKING" on top, each time after twice the wait,
  for 3 hours. The tickets behind it go on. `unprinted` on `/hub/status` counts what still waits.
- The key is the hub's password: keep it only in `config.json` on this PC. If the PC is lost, switch the hub off on
  the owner screen and add a new one.
- The hub serves the tills over the venue's own network (http). Keep the till Wi-Fi apart from the guest Wi-Fi.
- With no internet, only devices that were signed in while it was up can use the hub. A device the cloud has signed out is
  forgotten the next time it asks with the internet up.
- Update the venue's site before the hub: an older site refuses the pick-up rounds and bills the hub took with no internet.
- Tickets print the English dish names. Arabic on paper depends on the printer model (some need the text sent as a
  picture); tell us the model and we will add it.
- Kitchen screens and kitchen printers can be used together; the printer is just the paper copy.

## Quick set-up for Al Roshinah (Mac or PC)

1. In the `hub` folder run `node setup.mjs` (Node 22+). Type the owner email and password once; it makes the hub key and writes `config.json` (food printer 192.168.100.64, drinks printer 192.168.100.150, both port 9100). The password is never stored.
2. Run `node hub.mjs`. Leave it running (Mac: also turn off sleep, Settings > Battery > Options).
3. Open the till and kitchen from this Mac: `http://<this Mac's IP>:8787/staff/till`. Every new round, from the QR code, the till or a handheld, prints by itself, with no browser print window and no Chrome kiosk flag.
