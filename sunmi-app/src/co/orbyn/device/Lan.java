package co.orbyn.device;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * A copy of an order the internet has not taken yet, over the venue's Wi-Fi to the till PC (hub/hub.mjs, POST
 * /lan/round), so the till can bill it during an outage. The code itself never travels: it only signs the order. Free of
 * Android classes, and a plain socket because the app allows no http pages.
 */
final class Lan {
  /** Null = the till has it, else why not. `till` is "192.168.100.20" or "192.168.100.20:8787". */
  static String post(String till, String code, String body) {
    String[] at = till.trim().split(":");
    try (Socket s = new Socket()) {
      InetAddress a = InetAddress.getByName(at[0]);
      if (!a.isSiteLocalAddress() && !a.isLoopbackAddress()) return "not an address on the venue network";
      byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
      s.connect(new InetSocketAddress(a, at.length > 1 ? Integer.parseInt(at[1]) : 8787), 4000);
      s.setSoTimeout(4000);
      OutputStream o = s.getOutputStream();
      o.write(("POST /lan/round HTTP/1.1\r\nHost: till\r\nConnection: close\r\nContent-Type: application/json\r\nX-Orbyn-Sign: " + sign(code, bytes) + "\r\nContent-Length: " + bytes.length + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
      o.write(bytes);
      o.flush();
      String line = firstLine(s.getInputStream());
      return line.contains(" 200 ") ? null : line.contains(" 401 ") ? "the till code is wrong" : line.isEmpty() ? "no answer" : line;
    } catch (Exception e) {
      return e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
    }
  }

  private static String firstLine(InputStream in) throws IOException {
    StringBuilder b = new StringBuilder();
    for (int c; b.length() < 200 && (c = in.read()) > 0 && c != '\r' && c != '\n'; ) b.append((char) c);
    return b.toString();
  }

  static String sign(String code, byte[] body) throws java.security.GeneralSecurityException {
    Mac m = Mac.getInstance("HmacSHA256");
    m.init(new SecretKeySpec(code.trim().getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
    StringBuilder b = new StringBuilder();
    for (byte x : m.doFinal(body)) b.append(String.format("%02x", x));
    return b.toString();
  }
}
