package co.orbyn.device;

import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.util.UUID;

/** The Staff Device screens (the venue's own site, /device) as an app. Nothing but the venue's site opens in it. */
public class MainActivity extends Activity {
  private WebView web;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    if (Net.site(this).isEmpty() || Net.prefs(this).getString("key", "").trim().isEmpty()) { startActivity(new Intent(this, SetupActivity.class)); finish(); return; }
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    web = new WebView(this);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    CookieManager.getInstance().setAcceptCookie(true);
    final String host = Uri.parse(Net.site(this)).getHost();
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return handle(r.getUrl(), host); }
      @Override public void onPageFinished(WebView v, String url) { CookieManager.getInstance().flush(); }
    });
    setContentView(web);
    PrintService.start(this);
    // The printing key also lets this device in through the staff door (GET /api/hub/door), so no secret link is typed.
    final String site = Net.site(this), key = Net.prefs(this).getString("key", "").trim();
    new Thread(new Runnable() { @Override public void run() {
      try {
        java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(site + "/api/hub/door").openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(8000);
        c.setRequestProperty("authorization", "Bearer " + key);
        c.getResponseCode();
        java.util.List<String> set = c.getHeaderFields().get("Set-Cookie");
        if (set == null) set = c.getHeaderFields().get("set-cookie");
        if (set != null) for (String s : set) CookieManager.getInstance().setCookie(site, s);
        CookieManager.getInstance().flush();
      } catch (Exception e) { /* no internet right now: a device let in before still opens */ }
      runOnUiThread(new Runnable() { @Override public void run() { web.loadUrl(site + "/device"); } });
    } }).start();
  }

  /** True = handled here. A bill for the handheld's own printer arrives as rawbt:base64,...; other sites never open. */
  private boolean handle(Uri u, String host) {
    String url = u.toString();
    if (url.startsWith("rawbt:base64,")) {
      final byte[] bytes = Base64.decode(url.substring("rawbt:base64,".length()), Base64.DEFAULT);
      // Saad, 23 Dec 2026: a bill prints at once, like the old POS. Never hand it to another app (RawBT opened on top).
      new Thread(new Runnable() { @Override public void run() {
        final boolean ok = inner(bytes);
        runOnUiThread(new Runnable() { @Override public void run() { android.widget.Toast.makeText(MainActivity.this, ok ? "Printing the bill" : "Bill not printed: turn Bluetooth on in Settings, then try again", ok ? android.widget.Toast.LENGTH_SHORT : android.widget.Toast.LENGTH_LONG).show(); } });
      } }).start();
      return true;
    }
    return !"https".equals(u.getScheme()) || host == null || !host.equals(u.getHost());
  }

  /** The Sunmi's built-in printer is a Bluetooth printer called InnerPrinter, always at the address below (Sunmi's own documents). */
  private boolean inner(byte[] bytes) {
    try {
      BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
      if (a == null || !a.isEnabled()) return false;
      BluetoothDevice printer = null;
      for (BluetoothDevice d : a.getBondedDevices()) if ("InnerPrinter".equals(d.getName())) printer = d;
      // Not in the paired list on some units: the fixed address still reaches it.
      if (printer == null) printer = a.getRemoteDevice("00:11:22:33:44:55");
      BluetoothSocket s = printer.createRfcommSocketToServiceRecord(UUID.fromString("00001101-0000-1000-8000-00805F9B34FB"));
      try {
        s.connect();
        s.getOutputStream().write(bytes);
        s.getOutputStream().flush();
        Thread.sleep(400);
        return true;
      } finally { s.close(); }
    } catch (Exception e) { return false; }
  }

  @Override public boolean onKeyDown(int code, KeyEvent e) {
    if (code == KeyEvent.KEYCODE_BACK && web != null && web.canGoBack()) { web.goBack(); return true; }
    return super.onKeyDown(code, e);
  }
}
