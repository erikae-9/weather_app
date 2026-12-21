package io.github.erikae9.vader.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * De fyra widgetarna. Alla ritas av samma bakgrundsjobb; klasserna finns för
 * att hemskärmen ska kunna erbjuda dem som separata widgetar.
 */
public abstract class WeatherWidget extends AppWidgetProvider {
    /** Widgettyp (nyckeln i js/native-widgets.js) → klass. */
    static final Map<String, Class<?>> KINDS = new LinkedHashMap<>();
    static {
        KINDS.put("large", Large.class);
        KINDS.put("precip", Precip.class);
        KINDS.put("tomorrow", Tomorrow.class);
        KINDS.put("hours", Hours.class);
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

    /** 4x2: nu-läge och meteogram för närmaste dygnet. */
    public static class Large extends WeatherWidget {}
    /** 2x2: när nederbörden börjar eller slutar, och hur mycket. */
    public static class Precip extends WeatherWidget {}
    /** 2x2: morgondagen. */
    public static class Tomorrow extends WeatherWidget {}
    /** 4x1: kommande timmar. */
    public static class Hours extends WeatherWidget {}
}
