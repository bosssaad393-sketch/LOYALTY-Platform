package co.orbyn.device;

import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.util.Base64;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.util.UUID;

/** The Staff Device screens (the venue's own site, /device) as an app. Nothing but the venue's site opens in it. */
public class MainActivity extends Activity {
  private WebView web;
  private final Handler later = new Handler();
  private boolean failed;
  /** The main page is the venue's own, over https. Read by the bridge, which runs on another thread. */
  private volatile boolean onVenue;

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
    web.addJavascriptInterface(new Bridge(), "OrbynApp");
    final TextView wait = new TextView(this);
    wait.setText("No connection. Trying again");
    wait.setTextSize(20);
    wait.setTextColor(0xff222222);
    wait.setBackgroundColor(0xffffffff);
    wait.setGravity(Gravity.CENTER);
    wait.setClickable(true); // touches must not reach the page under it
    wait.setVisibility(View.GONE);
    web.setWebViewClient(new WebViewClient() {
      @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) { onVenue = venue(url, host); }
      // The old form of this call: Android 5 to 11 all use it, and only for the main page.
      @Override public void onReceivedError(WebView v, int code, String why, String url) {
        failed = true;
        wait.setVisibility(View.VISIBLE);
        later.removeCallbacksAndMessages(null);
        later.postDelayed(new Runnable() { @Override public void run() { open(host); } }, 5000);
      }
      // Android 8 and later: the page's own process died (old device, little memory). Start again instead of closing.
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
        ((ViewGroup) v.getParent()).removeView(v);
        v.destroy();
        web = null;
        recreate();
        return true;
      }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return handle(r.getUrl(), host); }
      @Override public void onPageFinished(WebView v, String url) { CookieManager.getInstance().flush(); if (!failed) wait.setVisibility(View.GONE); }
    });
    FrameLayout both = new FrameLayout(this);
    both.addView(web);
    both.addView(wait);
    setContentView(both);
    PrintService.start(this);
    // The printing key also lets this device in through the staff door (GET /api/hub/door), so no secret link is typed.
    final String site = Net.site(this), key = Net.prefs(this).getString("key", "").trim();
    // Signed in before: open at once, the door is only renewed behind the page for the next start.
    String cookies = CookieManager.getInstance().getCookie(site);
    final boolean signedIn = cookies != null && cookies.contains("loyalty_staff=");
    if (signedIn) open(host);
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
      if (!signedIn) runOnUiThread(new Runnable() { @Override public void run() { open(host); } });
    } }).start();
  }

  private void open(String host) {
    if (web == null) return;
    String url = Net.site(this) + "/device";
    failed = false;
    onVenue = venue(url, host); // before the page runs: it asks for its kept orders straight away
    web.loadUrl(url);
  }

  private static boolean venue(String url, String host) {
    Uri u = Uri.parse(url);
    return "https".equals(u.getScheme()) && host != null && host.equals(u.getHost());
  }

  /**
   * window.OrbynApp: how the page hands over a ticket at the tap. It takes no address, no port and no raw bytes, and
   * never gives the hub key back. These methods run on a binder thread and the page waits for them: no network here.
   */
  final class Bridge {
    private final Jobs jobs = Net.jobs(MainActivity.this);

    @JavascriptInterface public boolean print(String json, boolean offline) {
      try {
        if (jobs.reached && Net.mobileData(MainActivity.this)) { jobs.reached = false; jobs.wake(); }
        return onVenue && jobs.print(json, offline, Net.printers(MainActivity.this), Net.barWords(MainActivity.this), Net.width(MainActivity.this), System.currentTimeMillis());
      } catch (Throwable e) { return false; }
    }
    @JavascriptInterface public void closed(String ref) { if (onVenue && ref != null) jobs.closed(ref); }
    @JavascriptInterface public String kept() { return onVenue ? jobs.kept() : "[]"; }
    @JavascriptInterface public int waiting() { return onVenue ? jobs.waiting(System.currentTimeMillis()) : 0; }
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
    return !venue(url, host);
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

  @Override protected void onDestroy() {
    later.removeCallbacksAndMessages(null);
    if (web != null) { ((ViewGroup) web.getParent()).removeView(web); web.destroy(); web = null; }
    super.onDestroy();
  }

  @Override public boolean onKeyDown(int code, KeyEvent e) {
    if (code == KeyEvent.KEYCODE_BACK && web != null && web.canGoBack()) { web.goBack(); return true; }
    return super.onKeyDown(code, e);
  }
}
