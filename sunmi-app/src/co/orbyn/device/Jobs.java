package co.orbyn.device;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The tickets still to print, what was already taken, and the orders the page has not sent yet. All of it is on the
 * disk BEFORE a byte goes to a printer, so nothing is lost or printed twice when the app is killed. Kept free of
 * Android classes so it runs in a plain Java test (test/JobsTest.java).
 */
final class Jobs {
  interface Store { String load(); boolean save(String state); }
  /** Null = sent, else why not. `writing` runs once the printer has answered, just before the first byte. */
  interface Sender { String send(Tickets.Printer p, byte[] bytes, Runnable writing); }

  static final long KEEP_MS = 3 * 60 * 60_000L; // like the hub (hub/lib/paper.mjs): that food is long gone
  private static final long SLOW_MS = 10_000;
  static final long COPY_MS = 5_000; // with internet the server has answered by then
  private static final int REMEMBER = 1200; // a round takes two: its id and its reference

  private static final class Slip {
    final boolean bar; final String text; boolean done, trying;
    int broke; long next; // how often the printer hung up on it since the app started, and when to try again
    Slip(boolean bar, String text) { this.bar = bar; this.text = text; }
  }
  private static final class Job {
    final String key; final long at; final List<Slip> slips = new ArrayList<>();
    Job(String key, long at) { this.key = key; this.at = at; }
  }

  private final Store store;
  private final Object line = new Object(); // one pass at a time
  private final List<Job> jobs = new ArrayList<>();
  private final Set<String> taken = new LinkedHashSet<>();
  private final Map<String, String> kept = new LinkedHashMap<>();
  /** When an order was taken here, and which orders the till PC has a copy of. Asked again after a restart: it counts each once. */
  private final Map<String, Long> since = new HashMap<>();
  private final Set<String> copied = new HashSet<>();
  private int dropped, count;
  private boolean woken;

  /** The last contact with every printer worked. */
  volatile boolean reached;
  volatile String problem;

  /** `oldPrinted` and `oldCount`: what version 1.3 kept, read once, so an update prints nothing again. */
  Jobs(Store store, String oldPrinted, int oldCount) {
    this.store = store;
    String s = store.load();
    try {
      JSONObject j = s != null ? new JSONObject(s) : new JSONObject().put("taken", new JSONArray(oldPrinted)).put("count", oldCount);
      JSONArray t = j.getJSONArray("taken"), js = j.optJSONArray("jobs"), k = j.optJSONArray("kept");
      for (int i = 0; i < t.length(); i++) taken.add(t.getString(i));
      count = j.optInt("count");
      dropped = j.optInt("dropped");
      for (int i = 0; k != null && i < k.length(); i++) kept.put(k.getJSONObject(i).getString("ref"), k.getJSONObject(i).toString());
      for (int i = 0; js != null && i < js.length(); i++) {
        JSONObject o = js.getJSONObject(i);
        Job job = new Job(o.getString("key"), o.getLong("at"));
        JSONArray ss = o.getJSONArray("slips");
        for (int n = 0; n < ss.length(); n++) {
          JSONObject x = ss.getJSONObject(n);
          Slip slip = new Slip(x.getBoolean("bar"), x.getString("text"));
          slip.done = x.optBoolean("done");
          slip.trying = x.optBoolean("trying");
          job.slips.add(slip);
        }
        jobs.add(job);
      }
    } catch (JSONException e) { problem = "Could not read the kept tickets: " + e.getMessage(); }
  }

  private boolean save() {
    try {
      JSONArray js = new JSONArray(), k = new JSONArray();
      for (Job job : jobs) {
        JSONArray ss = new JSONArray();
        for (Slip s : job.slips) ss.put(new JSONObject().put("bar", s.bar).put("text", s.text).put("done", s.done).put("trying", s.trying));
        js.put(new JSONObject().put("key", job.key).put("at", job.at).put("slips", ss));
      }
      for (String q : kept.values()) k.put(new JSONObject(q));
      return store.save(new JSONObject().put("jobs", js).put("taken", new JSONArray(taken)).put("kept", k).put("dropped", dropped).put("count", count).toString());
    } catch (JSONException e) { return false; }
  }

  /** The page's own call (window.OrbynApp.print). True only when the ticket, or the order `q`, is on the disk. */
  boolean print(String json, boolean offline, List<Tickets.Printer> printers, String barWords, int width, long now) {
    if (json == null || json.length() > 32 * 1024) return false;
    try {
      JSONObject j = new JSONObject(json), order = j.optJSONObject("order"), notice = j.optJSONObject("notice"), q = j.optJSONObject("q");
      String key = j.optString("key"), venue = j.optString("venue");
      if (!key.matches("[A-Za-z0-9-]{8,64}") || (q != null && !key.equals(q.optString("ref")))) return false;
      Map<Tickets.Printer, byte[]> slips = new LinkedHashMap<>();
      if (notice != null) {
        // Taken even when a printer is out of reach: no other device knows about this slip.
        slips = notices(notice, venue, printers, width);
        key = "n:" + key;
      } else if (order != null) {
        // Only a "dp-" round is this device's own paper; any other round is printed from the server's list.
        if (!key.startsWith("dp-") || !(reached || offline)) return false;
        slips = tickets(order, j.optJSONArray("sections"), venue, printers, barWords, width);
      }
      if (slips.isEmpty() && (q == null || order != null || notice != null)) return false;
      return add(key, "", slips, q, now);
    } catch (JSONException e) { return false; }
  }

  static Map<Tickets.Printer, byte[]> tickets(JSONObject order, JSONArray sections, String venue, List<Tickets.Printer> printers, String barWords, int width) {
    Map<String, String> names = new HashMap<>();
    for (int i = 0; sections != null && i < sections.length(); i++) {
      JSONObject s = sections.optJSONObject(i);
      if (s != null) names.put(s.optString("id"), s.optString("name"));
    }
    Map<Tickets.Printer, byte[]> out = new LinkedHashMap<>();
    JSONArray lines = order.optJSONArray("lines");
    for (Map.Entry<Tickets.Printer, List<JSONObject>> e : Tickets.route(lines == null ? new JSONArray() : lines, names, printers, barWords).entrySet())
      out.put(e.getKey(), Tickets.kitchen(e.getKey().name, venue, order, e.getValue(), width));
    return out;
  }

  static Map<Tickets.Printer, byte[]> notices(JSONObject n, String venue, List<Tickets.Printer> printers, int width) {
    Map<Tickets.Printer, byte[]> out = new LinkedHashMap<>();
    for (Tickets.Printer p : printers) out.put(p, Tickets.notice(p.name, venue, n, width));
    return out;
  }

  /** Takes a ticket once per key and per reference, and keeps the order `q` until closed(). False = the disk refused. */
  synchronized boolean add(String key, String ref, Map<Tickets.Printer, byte[]> slips, JSONObject q, long now) {
    boolean fresh = !slips.isEmpty() && !has(key, ref);
    if (!fresh && q == null) return true;
    Job job = new Job(key, now);
    if (fresh) {
      for (Map.Entry<Tickets.Printer, byte[]> e : slips.entrySet()) job.slips.add(new Slip(e.getKey().bar, new String(e.getValue(), StandardCharsets.ISO_8859_1)));
      jobs.add(job);
      taken.add(key);
      if (!ref.isEmpty()) taken.add(ref);
      for (Iterator<String> i = taken.iterator(); taken.size() > REMEMBER; i.remove()) i.next();
    }
    if (q != null) { kept.put(q.optString("ref"), q.toString()); since.put(q.optString("ref"), now); }
    if (save()) { wake(); return true; }
    if (fresh) { jobs.remove(job); taken.remove(key); taken.remove(ref); }
    if (q != null) kept.remove(q.optString("ref"));
    return false;
  }

  synchronized boolean has(String key, String ref) { return taken.contains(key) || (!ref.isEmpty() && taken.contains(ref)); }

  synchronized void closed(String ref) { copied.remove(ref); since.remove(ref); if (kept.remove(ref) != null) save(); }

  /** New rounds the server has not answered and the till PC does not have, oldest first. */
  synchronized Map<String, String> toCopy(long now) {
    Map<String, String> out = new LinkedHashMap<>();
    for (Map.Entry<String, String> e : kept.entrySet()) {
      Long at = since.get(e.getKey());
      if (copied.contains(e.getKey()) || (at != null && now - at < COPY_MS && now >= at)) continue;
      try { if ("add".equals(new JSONObject(e.getValue()).optString("path"))) out.put(e.getKey(), e.getValue()); } catch (JSONException x) { /* never written by us */ }
    }
    return out;
  }
  synchronized void copied(String ref) { if (kept.containsKey(ref)) copied.add(ref); }
  synchronized boolean uncopied() { return !copied.containsAll(kept.keySet()); }

  synchronized String kept() {
    StringBuilder b = new StringBuilder("[");
    for (String q : kept.values()) b.append(b.length() > 1 ? "," : "").append(q);
    return b.append("]").toString();
  }

  /** Tickets the kitchen does not have: given up on, or not printed within a few seconds of the tap. */
  synchronized int waiting(long now) {
    int n = dropped;
    for (Job j : jobs) if (Math.abs(now - j.at) > SLOW_MS) n++;
    return n;
  }

  synchronized boolean pending() { return !jobs.isEmpty(); }
  synchronized int count() { return count; }
  synchronized void dismiss() { dropped = 0; save(); }

  synchronized void wake() { woken = true; notifyAll(); }
  /** Until something is added, or `ms` pass (0 = no limit). */
  synchronized void await(long ms) throws InterruptedException { if (!woken) wait(ms); woken = false; }

  /**
   * Writes a ticket and makes sure the printer took it. Handed over is not printed: the bytes first go into this device's
   * own buffer, and a printer that is jammed, restarting or busy hangs up just after. Half a second of quiet = taken.
   */
  static void hand(Socket s, byte[] bytes) throws IOException {
    OutputStream o = s.getOutputStream();
    o.write(bytes);
    o.flush();
    InputStream in = s.getInputStream();
    s.setSoTimeout(500);
    long end = System.nanoTime() + 3_000_000_000L; // some printers never stop reporting their state
    byte[] state = new byte[64];
    try { while (in.read(state) >= 0) if (System.nanoTime() > end) return; } catch (SocketTimeoutException quiet) { return; }
    // It closed the line. After reading the whole ticket that is fine; before that, the next byte finds the line dead.
    try { Thread.sleep(100); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    o.write(0);
    o.flush();
  }

  /** One try for everything that waits. The lock is never held while a printer is slow: the page would freeze. */
  void pass(List<Tickets.Printer> printers, Sender sender, long now) {
    synchronized (line) {
      List<Job> all;
      synchronized (this) { all = new ArrayList<>(jobs); }
      Set<String> off = new HashSet<>();
      for (Job job : all) {
        if (now - job.at > KEEP_MS) { synchronized (this) { jobs.remove(job); dropped++; save(); } continue; }
        for (final Slip s : job.slips) {
          Tickets.Printer p = printer(printers, s.bar);
          if (s.done || p == null || off.contains(p.host) || s.next > now) continue;
          final boolean[] began = { false };
          byte[] bytes = s.text.getBytes(StandardCharsets.ISO_8859_1);
          // `trying` is saved before the first byte, so a broken write and a killed app both end in a marked copy.
          String err = sender.send(p, s.trying ? Tickets.copy(bytes) : bytes, new Runnable() { @Override public void run() { synchronized (Jobs.this) { began[0] = s.trying = true; save(); } } });
          if (err != null) {
            reached = false;
            problem = p.name + " printer: " + err;
            // It hung up on this ticket, which may be on paper: again as a COPY, each time after a longer wait (a printer
            // that always hangs up must not print it all evening). The tickets behind it go on.
            if (began[0]) { if (++s.broke > 1) s.next = now + (5000L << Math.min(s.broke - 1, 12)); } else off.add(p.host);
            continue;
          }
          synchronized (this) {
            s.done = true;
            for (Job j : jobs) for (Slip x : j.slips) if (x.bar == s.bar) x.next = 0; // it prints again: no more waiting
            boolean finished = true;
            for (Slip x : job.slips) finished &= x.done;
            if (finished) { jobs.remove(job); count++; }
            save();
          }
        }
      }
    }
  }

  /** After a failed contact: do all printers answer now? Connects only, nothing prints. */
  void check(List<Tickets.Printer> printers, Sender sender) {
    if (reached || printers.isEmpty()) return;
    String bad = null;
    for (Tickets.Printer p : printers) { String err = sender.send(p, new byte[0], null); if (err != null) bad = p.name + " printer: " + err; }
    problem = bad;
    reached = bad == null;
  }

  /** The printer as set up NOW, so a corrected address also gets the tickets that wait. */
  private static Tickets.Printer printer(List<Tickets.Printer> printers, boolean bar) {
    for (Tickets.Printer p : printers) if (p.bar == bar) return p;
    return printers.isEmpty() ? null : printers.get(0);
  }
}
