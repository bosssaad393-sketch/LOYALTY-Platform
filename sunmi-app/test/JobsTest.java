package co.orbyn.device;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Run by build.sh before the app is packed: no ticket lost, none printed twice. Fails the build with a non-zero exit. */
public class JobsTest {
  static void check(boolean ok, String what) { if (!ok) { System.err.println("FAILED: " + what); System.exit(1); } }

  static final Tickets.Printer FOOD = new Tickets.Printer("Food kitchen", "192.168.100.64", 9100, false), BAR = new Tickets.Printer("Drinks", "192.168.100.150", 9100, true);
  static final List<Tickets.Printer> TWO = Arrays.asList(FOOD, BAR);
  static final long NOW = 1_800_000_000_000L;

  /** The disk: what a killed app finds again. */
  static class Disk implements Jobs.Store {
    String state; boolean full;
    @Override public String load() { return state; }
    @Override public boolean save(String s) { if (full) return false; state = s; return true; }
    Jobs open() { return new Jobs(this, "[]", 0); }
  }

  /** Two printers: `dead` does not answer, `breaks` answers and then drops the line in the middle of a ticket. */
  static class Paper implements Jobs.Sender {
    final List<String> out = new ArrayList<>();
    final Set<Tickets.Printer> dead = new HashSet<>(), breaks = new HashSet<>();
    @Override public String send(Tickets.Printer p, byte[] bytes, Runnable writing) {
      if (dead.contains(p)) return "timeout";
      if (writing != null) writing.run();
      if (breaks.contains(p)) return "connection reset";
      if (bytes.length > 0) out.add(p.name + "|" + new String(bytes, StandardCharsets.ISO_8859_1));
      return null;
    }
    int count(String printer, String text) { int n = 0; for (String s : out) if (s.startsWith(printer + "|") && s.contains(text)) n++; return n; }
  }

  static String round(String key, String... names) {
    JSONArray lines = new JSONArray();
    for (String n : names) lines.put(new JSONObject().put("qty", 1).put("name", n).put("cat", n.equals("Karak") ? "c2" : "c1"));
    return new JSONObject().put("key", key).put("venue", "V").put("q", new JSONObject().put("ref", key).put("path", "add"))
      .put("order", new JSONObject().put("table", "5").put("at", "2026-12-23T09:00:00Z").put("lines", lines))
      .put("sections", new JSONArray("[{\"id\":\"c1\",\"name\":\"Fish\"},{\"id\":\"c2\",\"name\":\"Drinks\"}]")).toString();
  }
  static boolean tap(Jobs j, String json) { return j.print(json, true, TWO, "Drinks", 48, NOW); }

  /** A real printer socket on this PC: "resets" and "closes" hang up on the ticket, "reads" takes it and closes, "quiet" takes it and stays. */
  static boolean taken(final String how) throws Exception {
    final byte[] ticket = new byte[400];
    final int[] got = { 0 };
    try (final ServerSocket printer = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")); Socket s = new Socket()) {
      Thread t = new Thread(new Runnable() { @Override public void run() {
        try (Socket c = printer.accept()) {
          if (how.equals("resets")) c.setSoLinger(true, 0);
          if (how.equals("resets") || how.equals("closes")) return;
          byte[] b = new byte[400];
          while (got[0] < ticket.length) got[0] += Math.max(0, c.getInputStream().read(b));
          if (how.equals("quiet")) Thread.sleep(1500);
        } catch (Exception e) { /* the other end is gone */ }
      } });
      t.start();
      s.connect(printer.getLocalSocketAddress(), 2000);
      try { Jobs.hand(s, ticket); } catch (IOException e) { return false; }
      t.join(3000);
      return true;
    }
  }

  /** One request to a pretend till on this PC. */
  static String till(final String answer, String code, String body, final StringBuilder got) throws Exception {
    try (final ServerSocket till = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
      Thread t = new Thread(new Runnable() { @Override public void run() {
        try (Socket c = till.accept()) {
          byte[] b = new byte[4096];
          while (got.indexOf("}") < 0) got.append(new String(b, 0, Math.max(0, c.getInputStream().read(b)), StandardCharsets.UTF_8));
          c.getOutputStream().write(answer.getBytes(StandardCharsets.US_ASCII));
        } catch (Exception e) { /* checked by what was got */ }
      } });
      t.start();
      String err = Lan.post("127.0.0.1:" + till.getLocalPort(), code, body);
      t.join(3000);
      return err;
    }
  }

  public static void main(String[] a) throws Exception {
    // The copy for the till PC.
    Jobs c = new Disk().open();
    c.print(new JSONObject().put("key", "till-aaaa1").put("q", new JSONObject().put("ref", "till-aaaa1").put("path", "add")).toString(), false, TWO, "Drinks", 48, NOW);
    check(c.toCopy(NOW + 4000).isEmpty() && c.uncopied(), "with internet the server answers first: no copy yet");
    check(c.toCopy(NOW + 5000).containsKey("till-aaaa1"), "not answered in 5 seconds: a copy for the till");
    c.copied("till-aaaa1"); check(c.toCopy(NOW + 9000).isEmpty() && !c.uncopied(), "copied once");
    c.closed("till-aaaa1"); check(!c.uncopied() && c.kept().equals("[]"), "answered: forgotten");
    StringBuilder got = new StringBuilder();
    check(till("HTTP/1.1 200 OK\r\n\r\n", "abcd2345ef", "{\"ping\":true}", got) == null, "the till took it");
    // The same code and body signed by Node: createHmac("sha256", "abcd2345ef").update('{"ping":true}').digest("hex")
    check(got.toString().startsWith("POST /lan/round HTTP/1.1") && got.indexOf("efa7521412d2e431c8b41b4c85a6769389c57e17be1714aebb43e313c56b13e1") > 0, "signed the way the hub checks it");
    check(!got.toString().contains("abcd2345ef"), "the code never travels");
    check("the till code is wrong".equals(till("HTTP/1.1 401 Unauthorized\r\n\r\n", "x", "{}", new StringBuilder())), "says when the code is wrong");
    check(Lan.post("8.8.8.8", "x", "{}").contains("venue network"), "never an address on the internet");

    for (int i = 0; i < 10; i++) {
      check(!taken("resets"), "a printer that resets the line did not take the ticket");
      check(!taken("closes"), "a printer that closes the line without reading did not take the ticket");
      check(taken("reads"), "a printer that reads the ticket and closes took it");
    }
    check(taken("quiet"), "a printer that reads the ticket and stays quiet took it");

    // The same round is taken once, and each printer gets its own dishes.
    Disk disk = new Disk(); Jobs j = disk.open(); Paper paper = new Paper();
    check(tap(j, round("dp-aaaaaaaa", "Hamour", "Karak")) && tap(j, round("dp-aaaaaaaa", "Hamour", "Karak")), "a round is taken, the second time too");
    j.pass(TWO, paper, NOW); j.pass(TWO, paper, NOW);
    check(paper.out.size() == 2 && paper.count("Food kitchen", "Hamour") == 1 && paper.count("Drinks", "Karak") == 1, "one ticket per printer, once");
    check(!paper.out.get(0).contains("Round") && !j.pending() && j.count() == 1, "no made-up round number, nothing left");
    tap(j, round("dp-aaaaaaaa", "Hamour")); disk.open().pass(TWO, paper, NOW); j.pass(TWO, paper, NOW);
    check(paper.out.size() == 2, "a printed round does not print again, also after a restart");

    // Killed right after the tap: ticket and order are both on the disk, and it prints once, unmarked.
    disk = new Disk(); paper = new Paper();
    check(tap(disk.open(), round("dp-bbbbbbbb", "Hamour")), "taken before the kill");
    j = disk.open();
    check(new JSONArray(j.kept()).getJSONObject(0).getString("ref").equals("dp-bbbbbbbb"), "the order is kept");
    j.pass(TWO, paper, NOW); disk.open().pass(TWO, paper, NOW);
    check(paper.count("Food kitchen", "Hamour") == 1 && paper.count("Food kitchen", "COPY?") == 0, "a waiting ticket prints once after a restart");
    j.closed("other"); check(new JSONArray(disk.open().kept()).length() == 1, "another order's answer changes nothing");
    j.closed("dp-bbbbbbbb"); check(disk.open().kept().equals("[]"), "kept until the server answered");

    // Killed in the middle of a ticket: nobody knows how much came out, so the next one is marked.
    disk = new Disk(); j = disk.open(); tap(j, round("dp-cccccccc", "Hamour"));
    try { j.pass(TWO, new Jobs.Sender() { @Override public String send(Tickets.Printer p, byte[] b, Runnable writing) { writing.run(); throw new IllegalStateException("killed"); } }, NOW); } catch (IllegalStateException e) { /* the kill */ }
    disk.open().pass(TWO, paper, NOW);
    check(paper.count("Food kitchen", "COPY? CHECK BEFORE COOKING") == 1, "marked as a copy after a kill in the middle");

    // One printer dead: the other prints once, the dead one's ticket waits and comes out unmarked.
    disk = new Disk(); j = disk.open(); paper = new Paper(); paper.dead.add(BAR);
    tap(j, round("dp-dddddddd", "Hamour", "Karak"));
    for (int i = 0; i < 3; i++) j.pass(TWO, paper, NOW);
    check(paper.count("Food kitchen", "Hamour") == 1 && paper.count("Drinks", "") == 0 && !j.reached && j.problem.startsWith("Drinks printer"), "a dead drinks printer never repeats the food ticket");
    check(j.waiting(NOW) == 0 && j.waiting(NOW + 11_000) == 1, "the red line is not shown in the first seconds");
    paper.dead.clear(); disk.open().pass(TWO, paper, NOW);
    check(paper.count("Food kitchen", "Hamour") == 1 && paper.count("Drinks", "Karak") == 1 && paper.count("Drinks", "COPY?") == 0, "it prints when the printer is back");

    // The connection broke in the middle: again, marked.
    disk = new Disk(); j = disk.open(); paper = new Paper(); paper.breaks.add(FOOD);
    tap(j, round("dp-eeeeeeee", "Hamour")); j.pass(TWO, paper, NOW);
    paper.breaks.clear(); paper.dead.add(FOOD); j.pass(TWO, paper, NOW);
    paper.dead.clear(); j.pass(TWO, paper, NOW);
    check(paper.count("Food kitchen", "COPY? CHECK BEFORE COOKING") == 1 && paper.count("Food kitchen", "Hamour") == 1, "a broken write is marked, and stays marked");

    // A printer that always hangs up: the ticket comes again less and less often, never lost, and the next one is not held up.
    disk = new Disk(); j = disk.open();
    final int[] tries = { 0, 0 };
    Jobs.Sender hangs = new Jobs.Sender() { @Override public String send(Tickets.Printer p, byte[] b, Runnable writing) { writing.run(); String s = new String(b, StandardCharsets.ISO_8859_1); if (s.contains("Hamour")) { tries[0]++; return "connection reset"; } tries[1]++; return null; } };
    Jobs.Sender always = new Jobs.Sender() { @Override public String send(Tickets.Printer p, byte[] b, Runnable writing) { writing.run(); tries[0]++; return "connection reset"; } };
    tap(j, round("dp-pppppppp", "Hamour")); tap(j, round("dp-qqqqqqqq", "Kunafa")); j.pass(TWO, hangs, NOW);
    check(tries[0] == 1 && tries[1] == 1 && j.pending(), "the ticket behind it prints in the same pass");
    for (long at = NOW + 5000; at <= NOW + Jobs.KEEP_MS; at += 5000) j.pass(TWO, always, at);
    check(tries[0] > 8 && tries[0] < 15 && j.pending(), "a dozen copies in 3 hours, not two thousand");
    tap(j, round("dp-rrrrrrrr", "Kunafa")); paper = new Paper(); j.pass(TWO, paper, NOW + 60_000); j.pass(TWO, paper, NOW + 65_000);
    check(paper.count("Food kitchen", "Kunafa") == 1 && paper.count("Food kitchen", "COPY?") == 1 && !j.pending(), "it is tried at once when the printer prints again");

    // Given up on after 3 hours; the red line stays until someone clears it.
    disk = new Disk(); j = disk.open(); paper = new Paper(); paper.dead.add(FOOD);
    tap(j, round("dp-ffffffff", "Hamour")); j.pass(TWO, paper, NOW + Jobs.KEEP_MS); check(j.pending(), "still tried at 3 hours");
    paper.dead.clear(); j.pass(TWO, paper, NOW + Jobs.KEEP_MS + 1);
    check(paper.out.isEmpty() && !j.pending() && disk.open().waiting(NOW) == 1, "dropped after 3 hours, and still reported after a restart");
    j.dismiss(); check(disk.open().waiting(NOW) == 0, "cleared by hand");

    // The first start after 1.3 prints nothing again; the server's rounds are known by id and by reference.
    disk = new Disk(); j = new Jobs(disk, "[\"id-1\",\"n:7\"]", 12); paper = new Paper();
    Map<Tickets.Printer, byte[]> slip = Collections.singletonMap(FOOD, Tickets.test("x", 48));
    check(j.add("id-1", "", slip, null, NOW) && j.add("n:7", "", slip, null, NOW) && !j.pending() && j.count() == 12, "1.3's list is read");
    j.add("id-2", "ref-2", slip, null, NOW); j.add("id-9", "ref-2", slip, null, NOW); j.pass(TWO, paper, NOW);
    j = new Jobs(disk, "[]", 0); j.add("id-1", "", slip, null, NOW); j.add("id-2", "", slip, null, NOW); j.pass(TWO, paper, NOW);
    check(paper.out.size() == 1 && j.count() == 13, "once per id and per reference, and the old list is only needed once");

    // When the app must say no, so the page leaves the round to the printing program.
    disk = new Disk(); j = disk.open();
    check(!j.print(round("dp-gggggggg", "Hamour"), false, TWO, "Drinks", 48, NOW), "online and the printers never answered: no");
    paper = new Paper(); paper.dead.add(BAR); j.check(TWO, paper); check(!j.reached, "one printer missing is not reached");
    paper.dead.clear(); j.check(TWO, paper); check(j.reached && j.problem == null && paper.out.isEmpty(), "the check prints nothing");
    check(j.print(round("dp-gggggggg", "Hamour"), false, TWO, "Drinks", 48, NOW), "printers answer: yes");
    check(!j.print(round("dp-hhhhhhhh", "Hamour"), true, new ArrayList<Tickets.Printer>(), "Drinks", 48, NOW), "no printers set: no");
    check(!tap(j, round("dp-iiiiiiii")) && !tap(j, round("plain-ref-1", "Hamour")), "no lines, or a round somebody else prints: no");
    check(!tap(j, round("dp-1", "Hamour")) && !tap(j, round("dp-aaaa/../aaaa", "Hamour")) && !tap(j, null) && !tap(j, "[]") && !tap(j, "{}"), "bad keys and bad JSON: no");
    check(!tap(j, round("dp-jjjjjjjj", new String(new char[33_000]).replace('\0', 'x'))), "over 32 KB: no");
    check(!tap(j, "{\"key\":\"dp-kkkkkkkk\",\"q\":{\"ref\":\"other-ref\"}}"), "an order under another key: no");
    check(new JSONArray(j.kept()).length() == 1, "a refused call keeps nothing");
    disk.full = true;
    check(!tap(j, round("dp-llllllll", "Hamour")) && new JSONArray(j.kept()).length() == 1, "the disk is full: no, and nothing is half taken");
    disk.full = false; check(tap(j, round("dp-llllllll", "Hamour")), "and it is taken once there is room");

    // An order without a ticket is only kept; its round must still print when the server lists it.
    disk = new Disk(); j = disk.open(); paper = new Paper();
    check(j.print("{\"key\":\"plain-ref-2\",\"q\":{\"ref\":\"plain-ref-2\"}}", false, TWO, "Drinks", 48, NOW) && !j.pending() && !j.has("id-3", "plain-ref-2"), "kept only");

    // The stop slip of a refused round goes out under the same key as the round.
    tap(j, round("dp-mmmmmmmm", "Hamour"));
    check(j.print("{\"key\":\"dp-mmmmmmmm\",\"venue\":\"V\",\"notice\":{\"kind\":\"changed\",\"table\":\"5\",\"removed\":[{\"qty\":1,\"name\":\"Hamour\"}]}}", false, TWO, "Drinks", 48, NOW), "a stop slip is taken");
    j.pass(TWO, paper, NOW);
    check(paper.count("Food kitchen", "CANCEL 1 x Hamour") == 1 && paper.count("Food kitchen", "1 x Hamour") == 2, "the stop slip prints after the round");

    // A slow printer must not freeze the page: its calls answer while a ticket is on the way.
    final Jobs busy = disk.open(); tap(busy, round("dp-nnnnnnnn", "Hamour")); final boolean[] free = { false };
    busy.pass(TWO, new Jobs.Sender() { @Override public String send(Tickets.Printer p, byte[] b, Runnable writing) {
      Thread page = new Thread(new Runnable() { @Override public void run() { busy.waiting(NOW); tap(busy, round("dp-oooooooo", "Hamour")); free[0] = true; } });
      page.start();
      try { page.join(3000); } catch (InterruptedException e) { /* reported below */ }
      return null;
    } }, NOW);
    check(free[0] && busy.pending(), "the page is answered while a printer is slow, and its round waits for the next pass");
    System.out.println("JobsTest: all passed");
  }
}
