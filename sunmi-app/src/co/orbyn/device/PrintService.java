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
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The venue hub's printing job, on the handheld itself: every few seconds it asks the cloud for the rounds being made
 * (GET /api/hub/board with the hub key) and prints each new one, food to the food printer and drinks to the drinks
 * printer. It runs with the screen off and whoever is or is not signed in. Rounds from a guest's QR code and the till
 * print too. Run it on ONE device per venue, and not next to the hub on a PC: each would print every round.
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
    if (running) return START_STICKY;
    running = true;
    startForeground(1, note("Kitchen printing is on"));
    wake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "orbyn:print");
    wake.acquire();
    wifi = ((WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE)).createWifiLock(WifiManager.WIFI_MODE_FULL, "orbyn:print");
    wifi.acquire();
    new Thread(new Runnable() { @Override public void run() { loop(); } }, "orbyn-print").start();
    return START_STICKY;
  }

  @Override public void onDestroy() {
    running = false;
    if (wake != null && wake.isHeld()) wake.release();
    if (wifi != null && wifi.isHeld()) wifi.release();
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
      try { once(); } catch (Exception e) { status("Problem: " + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage())); }
      try { Thread.sleep(3000); } catch (InterruptedException e) { return; }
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
    // round whose printer failed is still tried again.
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

    Map<String, String> names = new HashMap<>();
    JSONArray secs = kitchen.optJSONArray("sections");
    for (int i = 0; secs != null && i < secs.length(); i++) names.put(secs.getJSONObject(i).optString("id"), secs.getJSONObject(i).optString("name"));

    // What this device already printed, kept across restarts (the newest 600).
    Set<String> printed = new LinkedHashSet<>();
    JSONArray old = new JSONArray(p.getString("printed", "[]"));
    for (int i = 0; i < old.length(); i++) printed.add(old.getString(i));
    int before = printed.size();
    String problem = null;
    int width = Net.width(this);
    String barWords = p.getString("barWords", "Drinks");

    JSONArray orders = kitchen.optJSONArray("orders");
    for (int i = 0; orders != null && i < orders.length(); i++) {
      JSONObject o = orders.getJSONObject(i);
      String id = o.optString("id"), ref = o.isNull("ref") ? "" : o.optString("ref", "");
      // A held round waits for the till to fire it; it prints then.
      if (!"new".equals(o.optString("status")) || o.optBoolean("held") || printed.contains(id) || (!ref.isEmpty() && printed.contains(ref))) continue;
      boolean ok = true;
      for (Map.Entry<Tickets.Printer, List<JSONObject>> e : Tickets.route(o.optJSONArray("lines") == null ? new JSONArray() : o.getJSONArray("lines"), names, printers, barWords).entrySet()) {
        String err = Net.send(e.getKey(), Tickets.kitchen(e.getKey().name, venue, o, e.getValue(), width));
        if (err != null) { ok = false; problem = e.getKey().name + " printer: " + err; }
      }
      // A round whose printer did not answer is tried again on the next look, so paper is never silently lost.
      if (ok) printed.add(id);
    }

    JSONArray notices = kitchen.optJSONArray("notices");
    long now = System.currentTimeMillis();
    for (int i = 0; notices != null && i < notices.length(); i++) {
      JSONObject n = notices.getJSONObject(i);
      String k = "n:" + n.optString("id");
      if (printed.contains(k) || now - parse(n.optString("at")) > 5 * 60_000L) continue;
      printed.add(k);
      for (Tickets.Printer pr : printers) { String err = Net.send(pr, Tickets.notice(pr.name, venue, n, width)); if (err != null) problem = pr.name + " printer: " + err; }
    }

    if (printed.size() != before) {
      JSONArray keep = new JSONArray();
      int skip = Math.max(0, printed.size() - 600), at = 0;
      for (String s : printed) if (at++ >= skip) keep.put(s);
      p.edit().putString("printed", keep.toString()).putInt("count", p.getInt("count", 0) + printed.size() - before).apply();
    }
    status(problem != null ? problem : "Connected. Printed so far: " + p.getInt("count", 0));
  }

  private static long parse(String iso) {
    try {
      java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", java.util.Locale.US);
      f.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
      return f.parse(iso.substring(0, 19)).getTime();
    } catch (Exception e) { return 0; }
  }
}
