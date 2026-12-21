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
  it is sent (`POST /api/hub/sync`, migration 0056). Anything the cloud refused, such as a dish taken off the
  menu, is listed at `http://<hub>:8787/hub/status` and in the hub's window.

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

To keep it running after a restart: Windows Task Scheduler "At log on" > `node C:\hub\hub.mjs`; Mac: a login item.

## Good to know
- The key is the hub's password: keep it only in `config.json` on this PC. If the PC is lost, switch the hub off on
  the owner screen and add a new one.
- The hub serves the tills over the venue's own network (http). Keep the till Wi-Fi apart from the guest Wi-Fi.
- With no internet, only devices that were signed in while it was up can use the hub.
- Tickets print the English dish names. Arabic on paper depends on the printer model (some need the text sent as a
  picture); tell us the model and we will add it.
- Kitchen screens and kitchen printers can be used together; the printer is just the paper copy.

## Quick set-up for Al Roshinah (Mac or PC)

1. In the `hub` folder run `node setup.mjs` (Node 22+). Type the owner email and password once; it makes the hub key and writes `config.json` (food printer 192.168.100.64, drinks printer 192.168.100.150, both port 9100). The password is never stored.
2. Run `node hub.mjs`. Leave it running (Mac: also turn off sleep, Settings > Battery > Options).
3. Open the till and kitchen from this Mac: `http://<this Mac's IP>:8787/staff/till`. Every new round, from the QR code, the till or a handheld, prints by itself, with no browser print window and no Chrome kiosk flag.
