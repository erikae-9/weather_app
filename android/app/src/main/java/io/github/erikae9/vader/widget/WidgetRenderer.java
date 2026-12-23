package io.github.erikae9.vader.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BlurMaskFilter;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;

import androidx.javascriptengine.JavaScriptSandbox;

import com.caverock.androidsvg.RenderOptions;
import com.caverock.androidsvg.SVG;

import io.github.erikae9.vader.MainActivity;
import io.github.erikae9.vader.R;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

/**
 * Ritar alla widgetar på hemskärmen och tar fram notisernas texter: kör
 * webbplatsens JavaScript (js/native-widgets.js, js/native-notices.js m.fl.,
 * inpackade i appen) i Androids JavaScript-motor, som ger en SVG-bild per
 * widget, och gör bilderna till widgetar.
 */
final class WidgetRenderer {
    private static final String TAG = "VaderWidget";

    private WidgetRenderer() {}

    /** Alla widgetar på hemskärmen: [providerklass, widget-id]. */
    private static Map<String, int[]> placed(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        Map<String, int[]> out = new HashMap<>();
        for (Map.Entry<String, Class<?>> e : WeatherWidget.KINDS.entrySet()) {
            int[] ids = m.getAppWidgetIds(new ComponentName(c, e.getValue()));
            if (ids != null && ids.length > 0) out.put(e.getKey(), ids);
        }
        return out;
    }

    static boolean anyPlaced(Context c) {
        return !placed(c).isEmpty();
    }

    /**
     * Ritar om widgetarna och uppdaterar notiserna (temperatur, varningar;
     * morgonprognosen bara när morning är sant).
     */
    static void refresh(Context c, boolean morning) {
        Map<String, int[]> placed = placed(c);
        try {
            JSONObject notices = draw(c, placed, true).optJSONObject("notices");
            if (notices != null) Notifier.handle(c, notices, morning);
        } catch (Throwable t) {
            Log.w(TAG, "Kunde inte rita widgetarna", t);
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            String msg = JavaScriptSandbox.isSupported() ? "Widgeten kunde inte ritas just nu"
                : "Widgeten behöver en nyare Android System WebView (uppdatera den i Play Butik)";
            for (Map.Entry<String, int[]> e : placed.entrySet())
                for (int id : e.getValue()) m.updateAppWidget(id, views(c, e.getKey(), id, null, 0, 0, msg, null, 0));
        }
    }

    /** Ritar om en enda widget efter ett tryck i den. Falskt om det inte gick (den gamla bilden ligger kvar). */
    static boolean refreshOne(Context c, String kind, int id) {
        try {
            draw(c, Collections.singletonMap(kind, new int[]{id}), false);
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "Kunde inte rita om efter tryck", t);
            busy(c, id, false);
            return false;
        }
    }

    /** Visar direkt att trycket har gått fram, medan den nya bilden ritas. */
    static void busy(Context c, int id, boolean on) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_image);
        v.setViewVisibility(R.id.widget_busy, on ? View.VISIBLE : View.GONE);
        AppWidgetManager.getInstance(c).partiallyUpdateAppWidget(id, v);
    }

    // Synkroniserad: annars kan bakgrundsjobbet skriva över ett nyare tryck med en äldre bild
    private static synchronized JSONObject draw(Context c, Map<String, int[]> which, boolean notices) throws Exception {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        float density = c.getResources().getDisplayMetrics().density;
        JSONObject sizes = new JSONObject();
        for (Map.Entry<String, int[]> e : which.entrySet()) for (int id : e.getValue()) {
            int[] dp = sizeDp(m, id, e.getKey());
            sizes.put(e.getKey() + ":" + id, new JSONArray().put(dp[0]).put(dp[1]));
        }
        JSONObject result = runJs(c, sizes, notices), widgets = result.getJSONObject("widgets"), zones = result.getJSONObject("zones");
        for (Map.Entry<String, int[]> e : which.entrySet()) for (int id : e.getValue()) {
            String key = e.getKey() + ":" + id;
            JSONArray dp = sizes.getJSONArray(key);
            m.updateAppWidget(id, views(c, e.getKey(), id, widgets.optString(key, null),
                Math.round(dp.getInt(0) * density), Math.round(dp.getInt(1) * density), null, zones.optJSONArray(key), density));
        }
        return result;
    }

    /** Widgetens storlek i dp, i stående läge: minsta bredd och största höjd. */
    private static int[] sizeDp(AppWidgetManager m, int id, String kind) {
        Bundle o = m.getAppWidgetOptions(id);
        int w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        if (w <= 0 || h <= 0) {   // innan hemskärmen har berättat: rimliga förval
            switch (kind) {
                case "large": case "days": w = 350; h = 180; break;
                case "hours": case "sentence": case "next": w = 350; h = 80; break;
                default: w = 170; h = 170;
            }
        }
        return new int[]{w, h};
    }

    /** Ger {widgets: {nyckel: svg}, zones: {nyckel: tryckytor}, notices}. */
    private static JSONObject runJs(Context c, JSONObject sizes, boolean notices) throws Exception {
        JSONObject states = new JSONObject();
        for (Iterator<String> it = sizes.keys(); it.hasNext(); ) {
            String key = it.next();
            states.put(key, WidgetData.state(c, key));
        }
        String warn = WidgetData.cached(c, "warnings");
        JSONObject input = new JSONObject()
            .put("raw", WidgetData.raw(c, ""))
            // SMHI:s varningar är en lista, inte ett objekt
            .put("warnings", warn != null ? new JSONTokener(warn).nextValue() : JSONObject.NULL)
            .put("loc", new JSONObject().put("name", WidgetData.name(c)).put("lat", WidgetData.lat(c)).put("lon", WidgetData.lon(c)))
            .put("mode", WidgetData.mode(c))
            .put("themes", WidgetData.themes(c))
            .put("places", WidgetData.places(c))
            .put("others", WidgetData.others(c, states))
            .put("states", states)
            .put("nowMs", System.currentTimeMillis())
            .put("fetchedAtMs", WidgetData.fetchedAt(c) > 0 ? WidgetData.fetchedAt(c) : JSONObject.NULL)
            .put("sizes", sizes);
        return new JSONObject(JsEngine.eval(c, "(function(input){ var zones = {}, widgets = WX.renderNativeWidgets(input, zones);"
            + " return JSON.stringify({ widgets: widgets, zones: zones" + (notices ? ", notices: WX.nativeNotices(input)" : "") + " }); })(" + input + ");"));
    }

    static RemoteViews views(Context c, String kind, int id, String svg, int wPx, int hPx, String message, JSONArray zones, float density) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_image);
        Bitmap bmp = null;
        if (svg != null && wPx > 0 && hPx > 0) {
            try {
                bmp = toBitmap(svg, wPx, hPx);
                int shadow = WidgetData.shadow(c, kind);
                if (shadow != 0) bmp = withShadow(bmp, shadow, density);
            } catch (Throwable t) {
                Log.w(TAG, "SVG kunde inte ritas", t);
            }
        }
        if (bmp != null) {
            v.setImageViewBitmap(R.id.widget_image, bmp);
            v.setViewVisibility(R.id.widget_image, View.VISIBLE);
            v.setViewVisibility(R.id.widget_message, View.GONE);
        } else {
            v.setTextViewText(R.id.widget_message, message != null ? message : "Hämtar prognos …");
            v.setViewVisibility(R.id.widget_image, View.GONE);
            v.setViewVisibility(R.id.widget_message, View.VISIBLE);
        }
        Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        v.setOnClickPendingIntent(R.id.widget_root,
            PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        v.removeAllViews(R.id.widget_zones);
        if (bmp != null && zones != null) for (int i = 0; i < zones.length(); i++) {
            JSONObject z = zones.optJSONObject(i);
            if (z != null) v.addView(R.id.widget_zones, zone(c, kind, id, i, z, wPx, hPx, density));
        }
        v.setViewVisibility(R.id.widget_busy, View.GONE);
        return v;
    }

    /** En osynlig tryckyta ovanpå bilden. Läget sätts med marginaler (padding), som fungerar i alla Androidversioner. */
    private static RemoteViews zone(Context c, String kind, int id, int index, JSONObject z, int wPx, int hPx, float density) {
        int l = Math.round((float) z.optDouble("x") * density), t = Math.round((float) z.optDouble("y") * density);
        int r = wPx - Math.round((float) (z.optDouble("x") + z.optDouble("w")) * density);
        int b = hPx - Math.round((float) (z.optDouble("y") + z.optDouble("h")) * density);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_zone);
        v.setViewPadding(R.id.zone_root, Math.max(0, l), Math.max(0, t), Math.max(0, r), Math.max(0, b));
        v.setContentDescription(R.id.zone_tap, z.optString("label"));
        v.setOnClickPendingIntent(R.id.zone_tap, PendingIntent.getBroadcast(c, 0,
            WeatherWidget.tapIntent(c, kind, id, index, z.optJSONObject("set")), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        return v;
    }

    /** Bilden med en smal och en bred suddig skugga under, så att texten syns mot alla bakgrundsbilder. */
    static Bitmap withShadow(Bitmap src, int color, float density) {
        Bitmap out = Bitmap.createBitmap(src.getWidth(), src.getHeight(), Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        float[][] layers = {{5f, 1f, 0.6f}, {1.2f, 0.6f, 0.75f}};   // suddighet dp, förskjutning dp, styrka
        for (float[] l : layers) {
            Paint blur = new Paint();
            blur.setMaskFilter(new BlurMaskFilter(l[0] * density, BlurMaskFilter.Blur.NORMAL));
            int[] offset = new int[2];
            Bitmap alpha = src.extractAlpha(blur, offset);
            Paint p = new Paint(Paint.FILTER_BITMAP_FLAG);
            p.setColor(color);
            p.setAlpha(Math.round(255 * l[2]));
            canvas.drawBitmap(alpha, offset[0], offset[1] + l[1] * density, p);
            alpha.recycle();
        }
        canvas.drawBitmap(src, 0, 0, null);
        return out;
    }

    static Bitmap toBitmap(String svgText, int wPx, int hPx) throws Exception {
        // Hemskärmen tål bara så stora bilder: skala ned mycket stora widgetar
        float scale = Math.min(1f, (float) Math.sqrt(1_500_000.0 / (wPx * (double) hPx)));
        int bw = Math.max(1, Math.round(wPx * scale)), bh = Math.max(1, Math.round(hPx * scale));
        SVG svg = SVG.getFromString(svgText);
        // Storleken i filen är i dp; utan detta ritas den med lika många pixlar, i ett hörn av widgeten
        svg.setDocumentWidth("100%");
        svg.setDocumentHeight("100%");
        Bitmap bmp = Bitmap.createBitmap(bw, bh, Bitmap.Config.ARGB_8888);
        svg.renderToCanvas(new Canvas(bmp), RenderOptions.create().viewPort(0, 0, bw, bh));
        return bmp;
    }
}
