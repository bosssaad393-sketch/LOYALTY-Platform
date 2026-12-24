package co.orbyn.events;

import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.util.Base64;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.io.IOException;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The stall's selling page as an app, with the Sunmi's own printer. The page is inside the app (assets, made by pages.mjs),
 * so it opens with no internet, always; only what it sends (/api/...) goes to our site. Nothing else opens in it.
 */
public class MainActivity extends Activity {
  private static final String HOST = Uri.parse(Defaults.SITE).getHost();
  private WebView web;
  private final Handler later = new Handler();
  private final ExecutorService paper = Executors.newSingleThreadExecutor(); // one receipt at a time, in order
  private boolean failed;
  /** The page on the screen is ours, over https. Read by the bridge, which runs on another thread. */
  private volatile boolean ours;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    web = new WebView(this);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setTextZoom(100); // a device set to large letters must not push the buttons off the screen
    web.addJavascriptInterface(new Bridge(), "OrbynEvents");
    final TextView wait = new TextView(this);
    wait.setText("The app did not open.\nTrying again.");
    wait.setTextSize(20);
    wait.setTextColor(0xff14261e);
    wait.setBackgroundColor(0xfff3efe6);
    wait.setGravity(Gravity.CENTER);
    wait.setClickable(true); // touches must not reach the page under it
    wait.setVisibility(View.GONE);
    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return "GET".equals(r.getMethod()) && site(r.getUrl().toString()) ? inside(r.getUrl().getPath()) : null; }
      @Override public void onPageStarted(WebView v, String url, Bitmap icon) { ours = site(url); }
      // The old form of this call: every Android uses it, and only for the main page.
      @Override public void onReceivedError(WebView v, int code, String why, String url) {
        failed = true;
        wait.setVisibility(View.VISIBLE);
        later.removeCallbacksAndMessages(null);
        later.postDelayed(new Runnable() { @Override public void run() { open(); } }, 5000);
      }
      // The page's own process died (little memory). Start again instead of closing: the sales are kept on the device.
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
        ((ViewGroup) v.getParent()).removeView(v);
        v.destroy();
        web = null;
        recreate();
        return true;
      }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !site(r.getUrl().toString()); }
      @Override public void onPageFinished(WebView v, String url) { if (!failed) wait.setVisibility(View.GONE); }
    });
    FrameLayout both = new FrameLayout(this);
    both.addView(web);
    both.addView(wait);
    setContentView(both);
    open();
  }

  private void open() {
    if (web == null) return;
    failed = false;
    ours = true; // before the page runs: it is our own address
    web.loadUrl(Defaults.SITE + "/sell");
  }

  /** One of the app's own files, under the address it would have on the site; null = not one of them, ask the site. */
  private WebResourceResponse inside(String path) {
    if (path == null || path.length() < 2) return null;
    String file = "/sell".equals(path) ? "sell.html" : path.substring(1);
    String type = file.endsWith(".html") ? "text/html" : file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".png") ? "image/png" : file.endsWith(".webp") ? "image/webp" : file.endsWith(".woff2") ? "font/woff2" : file.endsWith(".ttf") ? "font/ttf" : null;
    if (type == null) return null;
    Map<String, String> head = new HashMap<String, String>();
    if (type.startsWith("text/")) head.put("Cache-Control", "no-store"); // a newer app must never show an older page; a picture read again at every tap would flicker
    head.put("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    try { return new WebResourceResponse(type, type.startsWith("text/") ? "utf-8" : null, 200, "OK", head, getAssets().open(file)); }
    catch (IOException e) { return null; }
  }

  private static boolean site(String url) {
    Uri u = Uri.parse(url);
    return "https".equals(u.getScheme()) && HOST != null && HOST.equals(u.getHost());
  }

  /** window.OrbynEvents: keep(json) and kept(); print(base64): the page hands over a receipt; window.printed(true or false) is the answer. */
  final class Bridge {
    /** The page's sales, on the disk before the receipt prints: a dead battery must not lose them. */
    @JavascriptInterface public boolean keep(String all) {
      return ours && all != null && getSharedPreferences("sales", MODE_PRIVATE).edit().putString("all", all).commit();
    }
    /** The device's running time and its start number: the page counts time with them, because a flat battery loses the date. */
    @JavascriptInterface public String up() { return String.valueOf(android.os.SystemClock.elapsedRealtime()); }
    @JavascriptInterface public String boot() { return String.valueOf(android.provider.Settings.Global.getInt(getContentResolver(), "boot_count", 0)); }
    @JavascriptInterface public String kept() { return ours ? getSharedPreferences("sales", MODE_PRIVATE).getString("all", "") : ""; }
    @JavascriptInterface public void print(String base64) {
      if (!ours || base64 == null || base64.length() > 200000) { answer(false); return; }
      final byte[] bytes;
      try { bytes = Base64.decode(base64, Base64.DEFAULT); } catch (IllegalArgumentException e) { answer(false); return; }
      paper.execute(new Runnable() { @Override public void run() { answer(inner(bytes) || inner(bytes)); } });
    }
  }

  private void answer(final boolean ok) {
    runOnUiThread(new Runnable() { @Override public void run() { if (web != null) web.evaluateJavascript("window.printed && window.printed(" + ok + ")", null); } });
  }

  /**
   * The Sunmi's built-in printer is a Bluetooth printer called InnerPrinter, always at the address below (Sunmi's own
   * documents). True = it took the whole receipt. False = nothing was sent, so trying again cannot print it twice.
   */
  private boolean inner(byte[] bytes) {
    BluetoothSocket s = null;
    boolean sent = false;
    try {
      BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
      if (a == null || !a.isEnabled()) return false;
      BluetoothDevice printer = null;
      for (BluetoothDevice d : a.getBondedDevices()) if ("InnerPrinter".equals(d.getName())) printer = d;
      if (printer == null) printer = a.getRemoteDevice("00:11:22:33:44:55");
      s = printer.createRfcommSocketToServiceRecord(UUID.fromString("00001101-0000-1000-8000-00805F9B34FB"));
      s.connect();
      OutputStream out = s.getOutputStream();
      for (int i = 0; i < bytes.length; i += 1024) { sent = true; out.write(bytes, i, Math.min(1024, bytes.length - i)); }
      out.flush();
      Thread.sleep(400 + bytes.length / 16); // closing too early cuts the end of the paper off
      return true;
    } catch (Exception e) {
      return sent; // part of it is on the paper: do not print a second one by ourselves
    } finally {
      try { if (s != null) s.close(); } catch (Exception e) { /* already closed */ }
    }
  }

  @Override protected void onDestroy() {
    later.removeCallbacksAndMessages(null);
    paper.shutdown(); // what is waiting still prints
    if (web != null) { ((ViewGroup) web.getParent()).removeView(web); web.destroy(); web = null; }
    super.onDestroy();
  }

  /** Back never closes the till by accident. The home button still leaves the app. */
  @Override public boolean onKeyDown(int code, KeyEvent e) { return code == KeyEvent.KEYCODE_BACK || super.onKeyDown(code, e); }
}
