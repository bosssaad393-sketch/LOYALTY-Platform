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
    if (Net.site(this).isEmpty()) { startActivity(new Intent(this, SetupActivity.class)); finish(); return; }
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
    if (!Net.prefs(this).getString("key", "").isEmpty()) PrintService.start(this);
    // The secret staff link is opened once, so this device is let in through the staff door; after that, the device screen.
    String once = Net.prefs(this).getString("openOnce", "").trim();
    if (!once.isEmpty() && host != null && host.equals(Uri.parse(once).getHost())) {
      Net.prefs(this).edit().remove("openOnce").apply();
      web.loadUrl(once);
    } else web.loadUrl(Net.site(this) + "/device");
  }

  /** True = handled here. A bill for the handheld's own printer arrives as rawbt:base64,...; other sites never open. */
  private boolean handle(Uri u, String host) {
    String url = u.toString();
    if (url.startsWith("rawbt:base64,")) {
      final byte[] bytes = Base64.decode(url.substring("rawbt:base64,".length()), Base64.DEFAULT);
      new Thread(new Runnable() { @Override public void run() { if (!inner(bytes)) try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("rawbt:base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)))); } catch (Exception e) { /* no RawBT either: nothing to print on */ } } }).start();
      return true;
    }
    return !"https".equals(u.getScheme()) || host == null || !host.equals(u.getHost());
  }

  /** The Sunmi's built-in printer shows up as a paired Bluetooth printer called InnerPrinter. */
  private boolean inner(byte[] bytes) {
    try {
      BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
      if (a == null || !a.isEnabled()) return false;
      for (BluetoothDevice d : a.getBondedDevices()) {
        if (!"InnerPrinter".equals(d.getName())) continue;
        BluetoothSocket s = d.createRfcommSocketToServiceRecord(UUID.fromString("00001101-0000-1000-8000-00805F9B34FB"));
        s.connect();
        s.getOutputStream().write(bytes);
        s.getOutputStream().flush();
        Thread.sleep(400);
        s.close();
        return true;
      }
    } catch (Exception e) { /* fall back to RawBT */ }
    return false;
  }

  @Override public boolean onKeyDown(int code, KeyEvent e) {
    if (code == KeyEvent.KEYCODE_BACK && web != null && web.canGoBack()) { web.goBack(); return true; }
    return super.onKeyDown(code, e);
  }
}
