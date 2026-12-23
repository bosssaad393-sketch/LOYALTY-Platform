package co.orbyn.device;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Printing starts again by itself after the device restarts. */
public class BootReceiver extends BroadcastReceiver {
  @Override public void onReceive(Context c, Intent i) {
    if (Intent.ACTION_BOOT_COMPLETED.equals(i.getAction()) && !Net.prefs(c).getString("key", "").isEmpty()) PrintService.start(c);
  }
}
