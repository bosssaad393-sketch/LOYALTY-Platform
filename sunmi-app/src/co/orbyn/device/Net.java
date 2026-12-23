package co.orbyn.device;

import android.content.Context;
import android.content.SharedPreferences;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.ArrayList;
import java.util.List;

/** The app's settings and the one way bytes reach a printer. */
final class Net {
  static SharedPreferences prefs(Context c) { return c.getSharedPreferences("orbyn", Context.MODE_PRIVATE); }

  static String site(Context c) {
    String s = prefs(c).getString("site", "").trim();
    if (s.isEmpty()) s = Defaults.SITE;
    while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
    return s;
  }

  static List<Tickets.Printer> printers(Context c) {
    SharedPreferences p = prefs(c);
    List<Tickets.Printer> out = new ArrayList<>();
    String food = p.getString("food", Defaults.FOOD).trim(), bar = p.getString("bar", Defaults.BAR).trim();
    if (!food.isEmpty()) out.add(new Tickets.Printer("Food kitchen", food, 9100, false));
    if (!bar.isEmpty()) out.add(new Tickets.Printer("Drinks", bar, 9100, true));
    return out;
  }

  static int width(Context c) { try { return Integer.parseInt(prefs(c).getString("width", "48").trim()); } catch (RuntimeException e) { return 48; } }

  private static Jobs jobs;
  /** One for the whole app: the page, the poll and the paper thread share its lock. */
  static synchronized Jobs jobs(Context c) {
    if (jobs == null) {
      final SharedPreferences p = c.getApplicationContext().getSharedPreferences("slips", Context.MODE_PRIVATE);
      jobs = new Jobs(new Jobs.Store() {
        @Override public String load() { return p.getString("state", null); }
        @Override public boolean save(String state) { return p.edit().putString("state", state).commit(); }
      }, prefs(c).getString("printed", "[]"), prefs(c).getInt("count", 0));
    }
    return jobs;
  }

  /** Print guest and till orders here too. On after an update from 1.3: a double ticket today is better than a lost one. */
  static boolean all(Context c) { return prefs(c).getBoolean("all", true); }

  /** The till PC on the venue Wi-Fi and its code, shown there when the hub is installed. Empty = no copies. */
  static String till(Context c) { return prefs(c).getString("till", "").trim(); }
  static String tillCode(Context c) { return prefs(c).getString("tillCode", "").trim(); }

  /** On mobile data the venue's printers cannot be reached, whatever the last contact was. */
  @SuppressWarnings("deprecation") // the new call does not exist on Android 5
  static boolean mobileData(Context c) {
    android.net.NetworkInfo n = ((android.net.ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE)).getActiveNetworkInfo();
    return n != null && n.getType() == android.net.ConnectivityManager.TYPE_MOBILE;
  }

  static String barWords(Context c) { return prefs(c).getString("barWords", "Drinks"); }

  /**
   * Sends to a printer on the venue's own network only (never an address on the internet). Null = sent, else why not.
   * `writing` (may be null) runs once connected, before the first byte.
   */
  static String send(Tickets.Printer p, byte[] bytes, Runnable writing) {
    try (Socket s = new Socket()) {
      InetAddress a = InetAddress.getByName(p.host);
      if (!a.isSiteLocalAddress()) return "not an address on the venue network";
      s.connect(new InetSocketAddress(a, p.port), 5000);
      if (writing != null) writing.run();
      if (bytes.length > 0) Jobs.hand(s, bytes);
      return null;
    } catch (Exception e) {
      return e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
    }
  }
}
