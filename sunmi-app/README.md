# Orbyn on the Sunmi: the staff screens as an app that prints kitchen tickets itself

A small Android app for the venue's handheld. It does two jobs:

1. **The staff screens.** It opens the venue's own site at `/device` full screen, like the installed web app.
2. **Kitchen printing, with no PC.** A background service asks the cloud every 3 seconds for the rounds being made
   (`GET /api/hub/board`, the venue hub's own endpoint and key) and prints each new one straight to the kitchen
   printers on the venue Wi-Fi: drinks sections to the drinks printer, everything else to the food printer. Rounds
   from a guest's QR code and the till print too. It keeps running with the screen off and starts again after a restart.

It replaces the printing half of the venue hub (`../hub`). It does not do the hub's other half: taking orders with no
internet. **Run it on one device per venue, and stop the hub on the PC**, or every round prints twice.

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
printer did not answer). A round whose printer did not answer is tried again every 3 seconds until it prints.

## Good to know
- Printers must be network printers on the same Wi-Fi as the device (port 9100). The app only sends to addresses on
  the venue's own network.
- Tickets print English dish names, with each dish's extras and note under it.
- "Print bill" uses the Sunmi's built-in printer directly; if that is not found it falls back to the RawBT app.
- If the device is off or off the Wi-Fi, nothing prints until it is back; rounds still waiting as "new" print then.

## Build
No Gradle or Android Studio: `build.sh` uses the Android command-line tools. It needs `JAVA_HOME` (JDK 17),
`ANDROID_SDK` (with `platforms;android-34` and `build-tools;34.0.0`), `KEYSTORE`, `KEYSTORE_PASS_FILE` and
`JSON_JAR` (org.json, for the test only). Optional `DEFAULT_SITE`, `DEFAULT_FOOD`, `DEFAULT_BAR` pre-fill the setup
screen for one venue. The test (`test/TicketsTest.java`) runs first and stops the build if it fails.
**Every later version must be signed with the same keystore**, or the device refuses the update; keep it backed up.
