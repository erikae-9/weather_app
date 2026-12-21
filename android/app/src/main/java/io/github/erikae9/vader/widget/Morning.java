package io.github.erikae9.vader.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import java.util.Calendar;

/**
 * Morgonprognosen: ett larm vid vald tid (inte på sekunden, men det väcker
 * telefonen även i viloläge), som hämtar prognos vid behov och visar notisen.
 * Startas om efter omstart av telefonen och efter uppdatering av appen.
 */
public class Morning extends BroadcastReceiver {
    private static final String ACTION = "io.github.erikae9.vader.MORNING";

    static void schedule(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        PendingIntent pi = PendingIntent.getBroadcast(c, 0, new Intent(c, Morning.class).setAction(ACTION),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        am.cancel(pi);
        if (!WidgetData.flag(c, "notifyMorning")) return;
        String[] hm = WidgetData.morningTime(c).split(":");
        Calendar at = Calendar.getInstance();
        at.set(Calendar.HOUR_OF_DAY, Integer.parseInt(hm[0]));
        at.set(Calendar.MINUTE, Integer.parseInt(hm[1]));
        at.set(Calendar.SECOND, 0);
        at.set(Calendar.MILLISECOND, 0);
        if (at.getTimeInMillis() <= System.currentTimeMillis() + 30_000L) at.add(Calendar.DAY_OF_MONTH, 1);
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at.getTimeInMillis(), pi);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        Context c = context.getApplicationContext();
        String a = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) {
            schedule(c);
            WidgetWorker.schedule(c);
            PrecipWorker.sync(c);
            return;
        }
        if (!ACTION.equals(a)) return;
        PendingResult done = goAsync();   // larmet ger knappt en minut att hämta och visa
        new Thread(() -> {
            try {
                Locator.update(c);
                if (System.currentTimeMillis() - WidgetData.fetchedAt(c) > 45 * 60_000L) WidgetData.fetch(c);
                WidgetRenderer.refresh(c, true);
            } catch (Throwable ignored) {
            } finally {
                schedule(c);   // nästa morgon
                done.finish();
            }
        }).start();
    }
}
