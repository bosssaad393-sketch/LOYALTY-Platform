package co.orbyn.device;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.OutputStream;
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

  /** Sends to a printer on the venue's own network only (never an address on the internet). Null = sent, else why not. */
  static String send(Tickets.Printer p, byte[] bytes) {
    try (Socket s = new Socket()) {
      InetAddress a = InetAddress.getByName(p.host);
      if (!a.isSiteLocalAddress()) return "not an address on the venue network";
      s.connect(new InetSocketAddress(a, p.port), 5000);
      s.setSoTimeout(5000);
      OutputStream o = s.getOutputStream();
      o.write(bytes);
      o.flush();
      return null;
    } catch (Exception e) {
      return e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
    }
  }
}
