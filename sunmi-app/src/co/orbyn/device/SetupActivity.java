package co.orbyn.device;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.Handler;
import android.text.InputType;
import android.view.View;
import android.webkit.WebSettings;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.text.DateFormat;
import java.util.Date;

/** "Orbyn printers": the venue's address, the printing key and the two kitchen printers, typed once. */
public class SetupActivity extends Activity {
  private LinearLayout box;
  private TextView status;
  private final Handler tick = new Handler();

  private EditText field(String label, String key, String hint, int type) {
    TextView t = new TextView(this);
    t.setText(label);
    t.setPadding(0, 28, 0, 4);
    box.addView(t);
    EditText e = new EditText(this);
    e.setHint(hint);
    e.setSingleLine(true);
    e.setInputType(type);
    e.setText(Net.prefs(this).getString(key, ""));
    e.setTag(key);
    box.addView(e);
    return e;
  }

  private Button button(String label, View.OnClickListener on) {
    Button b = new Button(this);
    b.setText(label);
    b.setOnClickListener(on);
    box.addView(b);
    return b;
  }

  /** App, Android and WebView versions. The WebView's comes from its own user agent: no other way works on Android 7 too. */
  private String versions() {
    String app = "?", web = "not found";
    try { app = getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { /* our own package is always there */ }
    try {
      java.util.regex.Matcher m = java.util.regex.Pattern.compile("Chrome/([0-9.]+)").matcher(WebSettings.getDefaultUserAgent(this));
      if (m.find()) web = m.group(1);
    } catch (RuntimeException e) { /* no WebView on this device, or it is being updated */ }
    return "Orbyn " + app + "  |  Android " + android.os.Build.VERSION.RELEASE + "  |  WebView " + web;
  }

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    box.setPadding(36, 24, 36, 48);
    ScrollView scroll = new ScrollView(this);
    scroll.addView(box);
    setContentView(scroll);

    status = new TextView(this);
    status.setTextSize(16);
    box.addView(status);

    int url = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI, plain = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS;
    final EditText[] all = {
      field("Venue address", "site", "https://roshinah.orbyn.co", url),
      field("Printing key", "key", "hub_…", plain),
      field("Food printer address", "food", "192.168.100.64", plain),
      field("Drinks printer address", "bar", "192.168.100.150", plain),
      field("Menu sections that go to the drinks printer (words, with commas)", "barWords", "Drinks", plain),
      field("Letters per line (80 mm paper: 48, 58 mm paper: 32)", "width", "48", InputType.TYPE_CLASS_NUMBER),
      field("Till address (shown on the till PC when Orbyn is installed there)", "till", "192.168.100.20:8787", plain),
      field("Till code (shown there too)", "tillCode", "", plain),
    };
    if (all[0].getText().length() == 0) all[0].setText(Defaults.SITE);
    if (all[2].getText().length() == 0) all[2].setText(Defaults.FOOD);
    if (all[3].getText().length() == 0) all[3].setText(Defaults.BAR);
    if (all[4].getText().length() == 0) all[4].setText("Drinks");
    if (all[5].getText().length() == 0) all[5].setText("48");

    final CheckBox everything = new CheckBox(this);
    everything.setText("Also print guest and till orders (tick on ONE device only)");
    everything.setChecked(Net.all(this));
    everything.setPadding(0, 28, 0, 28);
    box.addView(everything);

    final Runnable save = new Runnable() { @Override public void run() {
      SharedPreferences.Editor e = Net.prefs(SetupActivity.this).edit();
      for (EditText f : all) e.putString((String) f.getTag(), f.getText().toString().trim());
      e.putBoolean("all", everything.isChecked());
      e.apply();
      PrintService.start(SetupActivity.this);
    } };
    button("Save", new View.OnClickListener() { @Override public void onClick(View v) { save.run(); status.setText("Saved."); } });
    button("Test the printers and the till", new View.OnClickListener() { @Override public void onClick(View v) {
      save.run();
      status.setText("Sending a test slip…");
      new Thread(new Runnable() { @Override public void run() {
        final StringBuilder out = new StringBuilder();
        for (Tickets.Printer p : Net.printers(SetupActivity.this)) {
          String err = Net.send(p, Tickets.test(p.name, Net.width(SetupActivity.this)), null);
          out.append(p.name).append(": ").append(err == null ? "sent" : "FAILED (" + err + ")").append("\n");
        }
        if (!Net.till(SetupActivity.this).isEmpty()) {
          String err = Lan.post(Net.till(SetupActivity.this), Net.tillCode(SetupActivity.this), "{\"ping\":true}");
          out.append("Till: ").append(err == null ? "connected" : "FAILED (" + err + ")").append("\n");
        }
        runOnUiThread(new Runnable() { @Override public void run() { status.setText(out.length() == 0 ? "No printer address typed yet." : out.toString().trim()); } });
      } }).start();
    } });
    button("Open the staff screens", new View.OnClickListener() { @Override public void onClick(View v) { save.run(); startActivity(new Intent(SetupActivity.this, MainActivity.class)); } });
    // A ticket given up on after 3 hours keeps the red line on the staff screens until someone says the kitchen knows.
    button("Clear the \"tickets have not printed\" line", new View.OnClickListener() { @Override public void onClick(View v) { Net.jobs(SetupActivity.this).dismiss(); status.setText("Cleared. Tickets still waiting for a printer stay."); } });

    TextView about = new TextView(this);
    about.setText(versions());
    about.setPadding(0, 28, 0, 0);
    box.addView(about);
  }

  @Override protected void onResume() {
    super.onResume();
    tick.post(new Runnable() { @Override public void run() {
      SharedPreferences p = Net.prefs(SetupActivity.this);
      long at = p.getLong("statusAt", 0);
      if (status.getText().length() == 0 || status.getText().toString().startsWith("Printing:")) status.setText("Printing: " + p.getString("status", "not started") + (at > 0 ? "  (" + DateFormat.getTimeInstance().format(new Date(at)) + ")" : ""));
      tick.postDelayed(this, 3000);
    } });
  }

  @Override protected void onPause() { tick.removeCallbacksAndMessages(null); super.onPause(); }
}
