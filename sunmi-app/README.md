# Orbyn on the Sunmi: the staff screens as an app that prints kitchen tickets itself

A small Android app for the venue's handheld. It does two jobs:

1. **The staff screens.** It opens the venue's own site at `/device` full screen, like the installed web app.
2. **Kitchen printing, with no PC**, straight to the kitchen printers on the venue Wi-Fi: drinks sections to the drinks
   printer, everything else to the food printer.
   - **This device's own rounds** print at the tap, also with no internet (from version 1.4). The page hands the ticket
     to the app (`window.OrbynApp`), the app saves it and prints it. Such a round has a reference that starts with
     `dp-`: no other program prints it. Every handheld does this for its own rounds.
   - **Guest (QR) and till rounds**, only with "Also print guest and till orders" ticked: a background service asks the
     cloud every 3 seconds (`GET /api/hub/board`, the venue hub's own endpoint and key) and prints each new one. It
     keeps running with the screen off and starts again after a restart.

**Tick that box on ONE device per venue, and not while the hub (`../hub`) has printers set**, or those rounds print
twice. The box is ON after an update from 1.3 and on a new install: untick it on the other devices.

## Set up on the device (once)
1. Install `orbyn-device.apk` (allow "install unknown apps" for the app you open it with).
2. Open **Orbyn printers** and fill in:
   - Venue address, for example `https://roshinah.orbyn.co`
   - Printing key: owner screen > Rules > Till settings > Venue hub > Add hub. Name it "Sunmi". The key shows once.
     The same key lets the device in through the staff door (`GET /api/hub/door`), so no staff link is needed.
   - Food printer address and drinks printer address (Al Roshinah: `192.168.100.64` and `192.168.100.150`)
   - Words for the sections that go to the drinks printer: `Drinks` covers every section with Drinks in its name
3. Tap **Test both printers**: each prints a short slip. Then **Open the staff screens**.
4. Android settings > Battery: set Orbyn to "not optimised" / "no restrictions", and keep the device on charge.

The line at the top of **Orbyn printers** says what printing is doing ("Connected. Printed so far: 12", or which
printer did not answer). The last line gives the app, Android and WebView versions.

A ticket whose printer did not answer is tried again every 5 seconds for 3 hours, also after a restart. If the printer
hung up on a ticket (jammed, restarting, busy), it comes again with "COPY? CHECK BEFORE COOKING" on top, each time after a
longer wait, and the tickets behind it go on. **Try this on the venue's own printers before a service:** send one round to
each; a model that always hangs up after printing would give a second ticket marked COPY every time. A ticket given up on
keeps the red line on the staff screens until **Clear the "tickets have not printed" line** is tapped here.

## Good to know
- Printers must be network printers on the same Wi-Fi as the device (port 9100). The app only sends to addresses on
  the venue's own network.
- Tickets print English dish names, with each dish's extras and note under it.
- "Print bill" uses the Sunmi's built-in printer directly; if that is not found it falls back to the RawBT app.
- If the device is off or off the Wi-Fi, nothing prints until it is back; rounds still waiting as "new" print then.
- A printer that is out of paper still accepts the ticket: the app cannot see it, and nobody is warned.

## Build
No Gradle or Android Studio: `build.sh` uses the Android command-line tools. It needs `JAVA_HOME` (JDK 17),
`ANDROID_SDK` (with `platforms;android-34` and `build-tools;34.0.0`), `KEYSTORE`, `KEYSTORE_PASS_FILE` and
`JSON_JAR` (org.json, for the test only). Optional `DEFAULT_SITE`, `DEFAULT_FOOD`, `DEFAULT_BAR` pre-fill the setup
screen for one venue. The tests (`test/TicketsTest.java`, `test/JobsTest.java`) run
first and stop the build if one fails.
**Every later version must be signed with the same keystore**, or the device refuses the update; keep it backed up.
