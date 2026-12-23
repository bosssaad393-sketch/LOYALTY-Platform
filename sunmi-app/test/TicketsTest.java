package co.orbyn.device;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** Run by build.sh before the app is packed: routing and the ticket text. Fails the build with a non-zero exit. */
public class TicketsTest {
  static void check(boolean ok, String what) { if (!ok) { System.err.println("FAILED: " + what); System.exit(1); } }

  public static void main(String[] a) throws Exception {
    Map<String, String> names = new HashMap<>();
    names.put("c1", "Chef Specials"); names.put("c2", "Drinks: Traditional Hot"); names.put("c3", "Fish");
    JSONArray lines = new JSONArray("[{\"qty\":2,\"name\":\"Felafel Special\",\"cat\":\"c1\",\"note\":null,\"options\":[{\"en\":\"Cheese\",\"qty\":1},{\"en\":\"Onion\",\"qty\":2},{\"en\":\"Egg\",\"qty\":1,\"no\":true}]},{\"qty\":1,\"name\":\"Karak Tea Cup\",\"cat\":\"c2\",\"note\":\"less sugar\"},{\"qty\":1,\"name\":\"Hamour \u0633\u0645\u0643\",\"cat\":\"c3\"},{\"qty\":1,\"name\":\"Off menu\",\"cat\":null}]");
    List<Tickets.Printer> two = new ArrayList<>();
    Tickets.Printer food = new Tickets.Printer("Food kitchen", "192.168.100.64", 9100, false), bar = new Tickets.Printer("Drinks", "192.168.100.150", 9100, true);
    two.add(food); two.add(bar);

    Map<Tickets.Printer, List<JSONObject>> r = Tickets.route(lines, names, two, "Drinks");
    check(r.get(food).size() == 3 && r.get(bar).size() == 1, "food gets 3 lines, drinks 1");
    check(r.get(bar).get(0).optString("name").equals("Karak Tea Cup"), "the drink goes to the drinks printer");

    List<Tickets.Printer> one = new ArrayList<>(); one.add(food);
    check(Tickets.route(lines, names, one, "Drinks").get(food).size() == 4, "one printer gets everything");
    check(Tickets.route(lines, names, new ArrayList<Tickets.Printer>(), "Drinks").isEmpty(), "no printer, nothing routed");
    check(Tickets.route(new JSONArray("[{\"qty\":1,\"name\":\"Tea\",\"cat\":\"c2\"}]"), names, two, "Drinks").get(food) == null, "a drinks-only round prints nothing in the food kitchen");

    JSONObject order = new JSONObject("{\"table\":\"O-14\",\"no\":2,\"at\":\"2026-12-22T21:19:55.6+00:00\"}");
    String t = new String(Tickets.kitchen("Food kitchen", "Al Roshinah", order, r.get(food), 48), "ISO-8859-1");
    check(t.contains("TABLE O-14") && t.contains("Round 2  00:19"), "table, round and Bahrain time");
    check(t.contains("2 x Felafel Special") && t.contains("+ Cheese") && t.contains("+ 2 x Onion") && t.contains("NO Egg"), "extras are on the ticket");
    check(t.contains("Hamour ???") && !t.contains("Karak"), "Arabic letters become ?, the drink is not on the food ticket");
    check(new String(Tickets.kitchen("Drinks", "Al Roshinah", order, r.get(bar), 48), "ISO-8859-1").contains("> less sugar"), "the note prints");

    order.remove("no");
    String tap = new String(Tickets.kitchen("Food kitchen", "Al Roshinah", order, r.get(food), 48), "ISO-8859-1");
    check(!tap.contains("Round") && tap.contains("00:19"), "no round number when it is not known, the time stays");

    String n = new String(Tickets.notice("Drinks", "V", new JSONObject("{\"kind\":\"moved\",\"from\":\"3\",\"to\":\"7\",\"at\":\"2026-12-22T09:00:00Z\"}"), 32), "ISO-8859-1");
    check(n.contains("TABLE MOVED") && n.contains("3 -> 7") && n.contains("12:00"), "table moved slip");
    check(Tickets.isBar("Fresh Juices", "Drinks, juices") && !Tickets.isBar("Rice", "Drinks, juices") && !Tickets.isBar(null, "Drinks"), "bar words");
    System.out.println("TicketsTest: all passed");
  }
}
