package co.orbyn.device;

import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Kitchen tickets in ESC/POS and which printer gets which dishes. The same rules as the venue hub (hub/lib/escpos.mjs,
 * hub/lib/routing.mjs), kept free of Android classes so it runs in a plain Java test (test/TicketsTest.java).
 * English dish names only: Arabic on paper depends on the printer model.
 */
final class Tickets {
  static final class Printer {
    final String name, host; final int port; final boolean bar;
    Printer(String name, String host, int port, boolean bar) { this.name = name; this.host = host; this.port = port; this.bar = bar; }
  }

  private static final int ESC = 0x1b, GS = 0x1d, LF = 0x0a;
  private final ByteArrayOutputStream out = new ByteArrayOutputStream();
  private final int width;

  Tickets(int width) { this.width = width; raw(ESC, 0x40); }

  /** Characters a basic printer cannot show become "?" (Latin-1 kept). */
  static String printable(String s) {
    StringBuilder b = new StringBuilder();
    for (char c : (s == null ? "" : s).toCharArray()) {
      if (c == '\u2018' || c == '\u2019') c = '\'';
      else if (c == '\u201c' || c == '\u201d') c = '"';
      else if (c == '\u2013' || c == '\u2014') c = '-';
      else if (c == '\u00d7') c = 'x';
      b.append((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) ? c : '?');
    }
    return b.toString();
  }

  Tickets raw(int... bytes) { for (int x : bytes) out.write(x); return this; }
  Tickets line(String s) { for (char c : printable(s).toCharArray()) out.write(c); return raw(LF); }
  Tickets bold(boolean on) { return raw(ESC, 0x45, on ? 1 : 0); }
  Tickets big(boolean on) { return raw(GS, 0x21, on ? 0x11 : 0x00); }
  Tickets center(boolean on) { return raw(ESC, 0x61, on ? 1 : 0); }
  Tickets rule() { StringBuilder b = new StringBuilder(); for (int i = 0; i < width; i++) b.append('-'); return line(b.toString()); }
  byte[] cut() { raw(LF, LF, LF, GS, 0x56, 0x42, 0x00); return out.toByteArray(); }

  /** Bahrain time (UTC+3, no summer time) from the server's ISO time. */
  static String hhmm(String iso) {
    try {
      int h = (Integer.parseInt(iso.substring(11, 13)) + 3) % 24;
      return (h < 10 ? "0" : "") + h + iso.substring(13, 16);
    } catch (RuntimeException e) { return ""; }
  }

  /** A bar section: its name holds one of the venue's bar words ("Drinks", "Juices"...). Everything else is food. */
  static boolean isBar(String section, String barWords) {
    String s = section == null ? "" : section.toLowerCase();
    for (String w : barWords.toLowerCase().split(",")) if (!w.trim().isEmpty() && s.contains(w.trim())) return true;
    return false;
  }

  /** Splits one round over the printers. With one printer set up, it gets everything. */
  static Map<Printer, List<JSONObject>> route(JSONArray lines, Map<String, String> sectionName, List<Printer> printers, String barWords) {
    Printer food = null, bar = null;
    for (Printer p : printers) { if (p.bar) bar = p; else food = p; }
    if (food == null) food = bar;
    if (bar == null) bar = food;
    Map<Printer, List<JSONObject>> m = new LinkedHashMap<>();
    if (food == null) return m;
    for (int i = 0; i < lines.length(); i++) {
      JSONObject l = lines.optJSONObject(i);
      if (l == null) continue;
      Printer p = isBar(sectionName.get(l.optString("cat", "")), barWords) ? bar : food;
      if (!m.containsKey(p)) m.put(p, new ArrayList<JSONObject>());
      m.get(p).add(l);
    }
    return m;
  }

  /** One round for one printer: big table name, round number, each dish with its extras and note. */
  static byte[] kitchen(String printer, String venue, JSONObject order, List<JSONObject> lines, int width) {
    Tickets t = new Tickets(width).raw(ESC, 0x42, 2, 2).center(true).bold(true).line(printer.toUpperCase()).big(true).line("TABLE " + order.optString("table", "?")).big(false);
    int no = order.optInt("no", 0); // not known when the ticket prints at the tap
    t.line((no > 0 ? "Round " + no + "  " : "") + hhmm(order.optString("at", ""))).bold(false).center(false).rule();
    for (JSONObject l : lines) {
      t.big(true).line(l.optInt("qty", 1) + " x " + l.optString("name", "?")).big(false);
      JSONArray opts = l.optJSONArray("options");
      for (int i = 0; opts != null && i < opts.length(); i++) {
        JSONObject o = opts.optJSONObject(i);
        if (o == null) continue;
        int q = o.optInt("qty", 1);
        t.line("   " + (o.optBoolean("no") ? "NO " : "+ ") + (q > 1 ? q + " x " : "") + o.optString("en", "?"));
      }
      String note = l.isNull("note") ? "" : l.optString("note", "");
      if (!note.isEmpty()) t.line("   > " + note);
    }
    return t.rule().center(true).line(venue).cut();
  }

  /** The same ticket again after the connection broke in the middle of it: the kitchen may already have the first one. */
  static byte[] copy(byte[] ticket) {
    Tickets t = new Tickets(0).raw(LF, LF).center(true).bold(true).raw(GS, 0x21, 0x01).line("COPY? CHECK BEFORE COOKING").big(false).bold(false).center(false);
    t.out.write(ticket, 0, ticket.length);
    return t.out.toByteArray();
  }

  /** ORDER CHANGED or TABLE MOVED: goes to every printer. */
  static byte[] notice(String printer, String venue, JSONObject n, int width) {
    Tickets t = new Tickets(width).raw(ESC, 0x42, 2, 2).center(true).bold(true).line(printer.toUpperCase());
    if ("moved".equals(n.optString("kind"))) {
      t.big(true).line("TABLE MOVED").line(n.optString("from") + " -> " + n.optString("to")).big(false).bold(false).center(false).rule();
      t.line("Everything for table " + n.optString("from") + " now goes to table " + n.optString("to") + ".").line("Same order. Do not cook it twice.");
    } else {
      t.big(true).line("ORDER CHANGED").line("TABLE " + n.optString("table", "?")).big(false).bold(false).center(false).rule();
      JSONArray rm = n.optJSONArray("removed"), ch = n.optJSONArray("changed");
      for (int i = 0; rm != null && i < rm.length(); i++) { JSONObject l = rm.optJSONObject(i); if (l != null) t.big(true).line("CANCEL " + l.optInt("qty", 1) + " x " + l.optString("name")).big(false); }
      for (int i = 0; ch != null && i < ch.length(); i++) { JSONObject l = ch.optJSONObject(i); if (l != null) t.big(true).line(l.optString("name") + ": " + l.optString("from") + " -> " + l.optString("to")).big(false); }
    }
    return t.rule().center(true).line(hhmm(n.optString("at", "")) + "  " + venue).cut();
  }

  /** A slip to check a printer is reachable. */
  static byte[] test(String printer, int width) {
    return new Tickets(width).center(true).bold(true).big(true).line(printer.toUpperCase()).big(false).line("Orbyn test print").bold(false).line("This printer is connected.").cut();
  }
}
