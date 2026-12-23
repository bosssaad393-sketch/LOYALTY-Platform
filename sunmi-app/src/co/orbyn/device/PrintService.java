package co.orbyn.device;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Two threads. "orbyn-paper" sends the tickets that wait in Jobs, food to the food printer and drinks to the drinks
 * printer: this device's own rounds arrive there straight from the page, at the tap. It also copies orders the internet
 * has not taken to the till PC (Lan). "orbyn-print" is the venue hub's
 * printing job: every few seconds it asks the cloud for the rounds being made (GET /api/hub/board with the hub key)
 * and adds the guests' and the till's. Only with "Also print guest and till orders" ticked, on ONE device per venue and
 * not next to the hub on a PC: each would print those rounds. Both run with the screen off.
 */
public class PrintService extends Service {
  private volatile boolean running;
  private PowerManager.WakeLock wake;
  private WifiManager.WifiLock wifi;

  static void start(Context c) {
    Intent i = new Intent(c, PrintService.class);
    if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
  }

  @Override public IBinder onBind(Intent i) { return null; }

  @Override public int onStartCommand(Intent intent, int flags, int id) {
    Jobs jobs = Net.jobs(this);
    jobs.reached = false; // the app was opened or the printers were changed: look again
    jobs.wake();
    synchronized (this) { notifyAll(); }
    if (running) return START_STICKY;
    running = true;
    startForeground(1, note("Kitchen printing is on"));
    wake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "orbyn:print");
    wake.setReferenceCounted(false);
    wifi = ((WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE)).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "orbyn:print");
    wifi.setReferenceCounted(false);
    new Thread(new Runnable() { @Override public void run() { loop(); } }, "orbyn-print").start();
    new Thread(new Runnable() { @Override public void run() { paper(); } }, "orbyn-paper").start();
    return START_STICKY;
  }

  @Override public void onDestroy() {
    running = false;
    synchronized (this) { notifyAll(); }
    Net.jobs(this).wake();
    if (wake != null) hold(false);
    super.onDestroy();
  }

  private Notification note(String text) {
    Notification.Builder b;
    if (Build.VERSION.SDK_INT >= 26) {
      ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(new NotificationChannel("print", "Kitchen printing", NotificationManager.IMPORTANCE_LOW));
      b = new Notification.Builder(this, "print");
    } else b = new Notification.Builder(this);
    return b.setContentTitle("Orbyn").setContentText(text).setSmallIcon(android.R.drawable.stat_notify_sync_noanim).setOngoing(true).build();
  }

  private void status(String s) { Net.prefs(this).edit().putString("status", s).putLong("statusAt", System.currentTimeMillis()).apply(); }

  private void loop() {
    while (running) {
      try { if (Net.all(this)) once(); } catch (Throwable e) { status(problem(e)); }
      try { synchronized (this) { if (running) wait(Net.all(this) ? 3000 : 0); } } catch (InterruptedException e) { return; }
    }
  }

  private static String problem(Throwable e) { return "Problem: " + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()); }

  /** Awake only while there is something to do: rounds to ask for, or a ticket that has not printed. */
  private void hold(boolean on) {
    if (on) { wake.acquire(); wifi.acquire(); }
    else { if (wake.isHeld()) wake.release(); if (wifi.isHeld()) wifi.release(); }
  }

  private boolean tillMissed;
  private void tell(final String text) {
    new android.os.Handler(getMainLooper()).post(new Runnable() { @Override public void run() { android.widget.Toast.makeText(PrintService.this, text, android.widget.Toast.LENGTH_LONG).show(); } });
  }

  private void paper() {
    Jobs jobs = Net.jobs(this);
    Jobs.Sender net = new Jobs.Sender() { @Override public String send(Tickets.Printer p, byte[] bytes, Runnable writing) { return Net.send(p, bytes, writing); } };
    boolean copies = false;
    while (running) {
      try {
        List<Tickets.Printer> printers = Net.printers(this);
        hold(Net.all(this) || jobs.pending() || (copies && jobs.uncopied()));
        jobs.pass(printers, net, System.currentTimeMillis());
        if (!jobs.pending()) jobs.check(printers, net);
        String till = Net.till(this), code = Net.tillCode(this);
        copies = !till.isEmpty() && !code.isEmpty();
        String missed = null;
        if (copies) for (java.util.Map.Entry<String, String> e : jobs.toCopy(System.currentTimeMillis()).entrySet()) {
          String err = Lan.post(till, code, e.getValue());
          if (err == null) { jobs.copied(e.getKey()); continue; }
          missed = err;
          if (!err.startsWith("HTTP/")) break; // no till there: no use trying the rest. One order it refuses holds up no other.
        }
        if (missed != null && !tillMissed) tell("The till does not have this order. Tell the cashier.");
        tillMissed = missed != null;
        if (missed != null) status("The till does not have the last orders: " + missed);
        else if (!Net.all(this)) status(printers.isEmpty() ? "Not set up yet: no printer address." : jobs.problem != null ? jobs.problem : "Printers connected. Printed so far: " + jobs.count() + ". Guest and till orders do not print here.");
        if (running) hold(Net.all(this) || jobs.pending() || (copies && jobs.uncopied()));
      } catch (Throwable e) { status(problem(e)); }
      try { jobs.await(jobs.pending() || (copies && jobs.uncopied()) ? 5000 : jobs.reached ? 0 : 15000); } catch (InterruptedException e) { return; }
    }
  }

  private JSONObject lastJson;
  private String lastTag = "";

  private void once() throws Exception {
    SharedPreferences p = Net.prefs(this);
    String site = Net.site(this), key = p.getString("key", "").trim();
    List<Tickets.Printer> printers = Net.printers(this);
    if (site.isEmpty() || key.isEmpty() || printers.isEmpty()) { status("Not set up yet: open “Orbyn printers”."); return; }

    HttpURLConnection c = (HttpURLConnection) new URL(site + "/api/hub/board?only=kitchen").openConnection();
    c.setConnectTimeout(8000);
    c.setReadTimeout(15000);
    c.setRequestProperty("authorization", "Bearer " + key);
    // Nothing changed since the last ask = an empty 304: no download on an old device. The last answer is kept so a
    // round this device could not save is still tried again.
    if (lastJson != null && !lastTag.isEmpty()) c.setRequestProperty("if-none-match", lastTag);
    int code = c.getResponseCode();
    if (code == 401) { status("The key was refused. Make a new one on the owner screen (Till settings, Venue hub)."); return; }
    if (code != 200 && !(code == 304 && lastJson != null)) { status("The server answered " + code + "."); return; }
    if (code == 200) {
      ByteArrayOutputStream buf = new ByteArrayOutputStream();
      try (InputStream in = c.getInputStream()) { byte[] b = new byte[16384]; for (int n; (n = in.read(b)) > 0; ) buf.write(b, 0, n); }
      lastJson = new JSONObject(buf.toString("UTF-8"));
      String tag = c.getHeaderField("ETag");
      lastTag = tag == null ? "" : tag;
    }
    JSONObject j = lastJson;
    JSONObject kitchen = j.optJSONObject("kitchen");
    if (kitchen == null) { status("Connected, nothing to print."); return; }
    String venue = j.optString("venue", "");

    Jobs jobs = Net.jobs(this);
    JSONArray secs = kitchen.optJSONArray("sections"), orders = kitchen.optJSONArray("orders"), notices = kitchen.optJSONArray("notices");
    int width = Net.width(this);
    long now = System.currentTimeMillis();
    boolean saved = true;
    for (int i = 0; orders != null && i < orders.length(); i++) {
      JSONObject o = orders.getJSONObject(i);
      String id = o.optString("id"), ref = o.isNull("ref") ? "" : o.optString("ref", "");
      // A held round waits for the till to fire it; it prints then. A "dp-" round is the paper of the handheld that took it.
      if (!"new".equals(o.optString("status")) || o.optBoolean("held") || noLines(o) || ref.startsWith("dp-") || jobs.has(id, ref)) continue;
      saved &= jobs.add(id, ref, Jobs.tickets(o, secs, venue, printers, Net.barWords(this), width), null, now);
    }
    for (int i = 0; notices != null && i < notices.length(); i++) {
      JSONObject n = notices.getJSONObject(i);
      String k = "n:" + n.optString("id");
      if (jobs.has(k, "") || now - parse(n.optString("at")) > 5 * 60_000L) continue;
      saved &= jobs.add(k, "", Jobs.notices(n, venue, printers, width), null, now);
    }
    status(!saved ? "This device could not save a ticket. Free some storage." : jobs.problem != null ? jobs.problem : "Connected. Printed so far: " + jobs.count());
  }

  /** Read between the round and its dishes being written: it is complete the next time. */
  private static boolean noLines(JSONObject o) { JSONArray l = o.optJSONArray("lines"); return l == null || l.length() == 0; }

  private static long parse(String iso) {
    try {
      java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", java.util.Locale.US);
      f.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
      return f.parse(iso.substring(0, 19)).getTime();
    } catch (Exception e) { return 0; }
  }
}
