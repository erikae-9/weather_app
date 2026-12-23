package io.github.erikae9.vader.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Widgetarna. Alla ritas av samma bakgrundsjobb; klasserna finns för
 * att hemskärmen ska kunna erbjuda dem som separata widgetar.
 */
public abstract class WeatherWidget extends AppWidgetProvider {
    /** Widgettyp (nyckeln i js/native-widgets.js) → klass. */
    static final Map<String, Class<?>> KINDS = new LinkedHashMap<>();
    static {
        KINDS.put("large", Large.class);
        KINDS.put("days", Days.class);
        KINDS.put("precip", Precip.class);
        KINDS.put("tomorrow", Tomorrow.class);
        KINDS.put("hours", Hours.class);
        KINDS.put("sentence", Sentence.class);
        KINDS.put("next", Next.class);
    }

    private static final String TAP = "io.github.erikae9.vader.WIDGET_TAP";
    private static final ExecutorService DRAW = Executors.newSingleThreadExecutor();
    private static final Map<String, Long> LATEST = new ConcurrentHashMap<>();   // senaste trycket per widget

    /** Trycket på yta nummer index i widgeten; set är ändringen av widgetens läge. */
    static Intent tapIntent(Context c, String kind, int id, int index, JSONObject set) {
        return new Intent(c, KINDS.get(kind)).setAction(TAP)
            .setData(Uri.parse("vader://tap/" + kind + "/" + id + "/" + index))   // skiljer ytornas PendingIntent åt
            .addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
            .putExtra("kind", kind).putExtra("id", id).putExtra("set", set != null ? set.toString() : "{}");
    }

    @Override
    public void onReceive(Context c, Intent i) {
        if (!TAP.equals(i.getAction())) {
            super.onReceive(c, i);
            return;
        }
        String kind = i.getStringExtra("kind"), json = i.getStringExtra("set");
        int id = i.getIntExtra("id", 0);
        if (!KINDS.containsKey(kind) || json == null) return;
        Context app = c.getApplicationContext();
        String key = kind + ":" + id;
        long now = System.currentTimeMillis();
        LATEST.put(key, now);
        WidgetRenderer.busy(app, id, true);
        // Mottagaren får bara leva i några sekunder; tar det längre tid gör bakgrundsjobbet klart
        PendingResult pending = goAsync();
        AtomicBoolean done = new AtomicBoolean();
        Runnable finish = () -> { if (done.compareAndSet(false, true) && pending != null) pending.finish(); };
        new Handler(Looper.getMainLooper()).postDelayed(finish, 8000);
        DRAW.execute(() -> {
            boolean drawn = true;
            try {
                WidgetData.changeState(app, key, new JSONObject(json), now);
                // Har man hunnit trycka igen ritas bara det senaste
                if (LATEST.get(key) == now) {
                    drawn = WidgetRenderer.refreshOne(app, kind, id);
                    if (!drawn || WidgetData.otherStale(app, key, WidgetData.interval(app) * 60_000L)) WidgetWorker.runNow(app, false);
                }
            } catch (Throwable t) {
                WidgetRenderer.busy(app, id, false);
            } finally {
                finish.run();
            }
        });
    }

    @Override
    public void onDeleted(Context c, int[] ids) {
        for (int id : ids) for (String kind : KINDS.keySet()) WidgetData.forgetState(c, kind + ":" + id);
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        WidgetWorker.schedule(c);
        WidgetWorker.runNow(c, false);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle opts) {
        WidgetWorker.runNow(c, false);   // ny storlek: rita om
    }

    @Override
    public void onEnabled(Context c) {
        WidgetWorker.schedule(c);
    }

    @Override
    public void onDisabled(Context c) {
        WidgetWorker.schedule(c);   // stoppar jobbet om inget annat behöver det
    }

    /** 4x2: graf eller siffror för 24 h, 3 dygn eller 10 dygn. */
    public static class Large extends WeatherWidget {}
    /** 4x2: veckan, och en vald dag hel eller delad i morgon/dag/kväll/natt. */
    public static class Days extends WeatherWidget {}
    /** 2x2: när nederbörden börjar eller slutar, och hur mycket. */
    public static class Precip extends WeatherWidget {}
    /** 2x2: morgondagen. */
    public static class Tomorrow extends WeatherWidget {}
    /** 4x1: kommande timmar. */
    public static class Hours extends WeatherWidget {}
    /** 4x1, genomskinlig: "Kort sagt", nuet och resten av dagen i ord. */
    public static class Sentence extends WeatherWidget {}
    /** 4x1, genomskinlig: "Härnäst", nu och de kommande delarna av dygnet. */
    public static class Next extends WeatherWidget {}
}
