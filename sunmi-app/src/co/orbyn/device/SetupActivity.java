package co.orbyn.device;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.Handler;
import android.text.InputType;
import android.view.View;
import android.widget.Button;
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
    };
    if (all[0].getText().length() == 0) all[0].setText(Defaults.SITE);
    if (all[2].getText().length() == 0) all[2].setText(Defaults.FOOD);
    if (all[3].getText().length() == 0) all[3].setText(Defaults.BAR);
    if (all[4].getText().length() == 0) all[4].setText("Drinks");
    if (all[5].getText().length() == 0) all[5].setText("48");

    final Runnable save = new Runnable() { @Override public void run() {
      SharedPreferences.Editor e = Net.prefs(SetupActivity.this).edit();
      for (EditText f : all) e.putString((String) f.getTag(), f.getText().toString().trim());
      e.apply();
      PrintService.start(SetupActivity.this);
    } };
    button("Save", new View.OnClickListener() { @Override public void onClick(View v) { save.run(); status.setText("Saved."); } });
    button("Test both printers", new View.OnClickListener() { @Override public void onClick(View v) {
      save.run();
      status.setText("Sending a test slip…");
      new Thread(new Runnable() { @Override public void run() {
        final StringBuilder out = new StringBuilder();
        for (Tickets.Printer p : Net.printers(SetupActivity.this)) {
          String err = Net.send(p, Tickets.test(p.name, Net.width(SetupActivity.this)));
          out.append(p.name).append(": ").append(err == null ? "sent" : "FAILED (" + err + ")").append("\n");
        }
        runOnUiThread(new Runnable() { @Override public void run() { status.setText(out.length() == 0 ? "No printer address typed yet." : out.toString().trim()); } });
      } }).start();
    } });
    button("Open the staff screens", new View.OnClickListener() { @Override public void onClick(View v) { save.run(); startActivity(new Intent(SetupActivity.this, MainActivity.class)); } });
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
