package io.github.erikae9.vader.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;

import androidx.javascriptengine.IsolateStartupParameters;
import androidx.javascriptengine.JavaScriptIsolate;
import androidx.javascriptengine.JavaScriptSandbox;

import com.caverock.androidsvg.RenderOptions;
import com.caverock.androidsvg.SVG;

import io.github.erikae9.vader.MainActivity;
import io.github.erikae9.vader.R;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * Ritar alla widgetar på hemskärmen och tar fram notisernas texter: kör
 * webbplatsens JavaScript (js/native-widgets.js, js/native-notices.js m.fl.,
 * inpackade i appen) i Androids JavaScript-motor, som ger en SVG-bild per
 * widget, och gör bilderna till widgetar.
 */
final class WidgetRenderer {
    private static final String TAG = "VaderWidget";
    private static final String[] SCRIPTS = {
        "public/forecast-sources.js", "public/js/core.js", "public/js/warnings.js",
        "public/js/meteogram.js", "public/js/native-widgets.js", "public/js/native-notices.js",
    };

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
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        float density = c.getResources().getDisplayMetrics().density;
        try {
            JSONObject sizes = new JSONObject();
            Map<String, int[]> dims = new HashMap<>();   // nyckel → [id, bredd px, höjd px]
            for (Map.Entry<String, int[]> e : placed.entrySet()) {
                for (int id : e.getValue()) {
                    int[] dp = sizeDp(m, id, e.getKey());
                    String key = e.getKey() + ":" + id;
                    sizes.put(key, new JSONArray().put(dp[0]).put(dp[1]));
                    dims.put(key, new int[]{id, Math.round(dp[0] * density), Math.round(dp[1] * density)});
                }
            }
            JSONObject result = runJs(c, sizes);
            JSONObject widgets = result.optJSONObject("widgets");
            for (Map.Entry<String, int[]> e : dims.entrySet()) {
                int[] d = e.getValue();
                String svg = widgets != null ? widgets.optString(e.getKey(), null) : null;
                m.updateAppWidget(d[0], views(c, svg, d[1], d[2], null));
            }
            JSONObject notices = result.optJSONObject("notices");
            if (notices != null) Notifier.handle(c, notices, morning);
        } catch (Throwable t) {
            Log.w(TAG, "Kunde inte rita widgetarna", t);
            String msg = JavaScriptSandbox.isSupported() ? "Widgeten kunde inte ritas just nu"
                : "Widgeten behöver en nyare Android System WebView (uppdatera den i Play Butik)";
            for (int[] ids : placed.values()) for (int id : ids) m.updateAppWidget(id, views(c, null, 0, 0, msg));
        }
    }

    /** Widgetens storlek i dp, i stående läge: minsta bredd och största höjd. */
    private static int[] sizeDp(AppWidgetManager m, int id, String kind) {
        Bundle o = m.getAppWidgetOptions(id);
        int w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        if (w <= 0 || h <= 0) {   // innan hemskärmen har berättat: rimliga förval
            switch (kind) {
                case "large": w = 350; h = 180; break;
                case "hours": w = 350; h = 80; break;
                default: w = 170; h = 170;
            }
        }
        return new int[]{w, h};
    }

    private static JSONObject runJs(Context c, JSONObject sizes) throws Exception {
        JSONObject raw = new JSONObject();
        String met = WidgetData.cached(c, "met"), smhi = WidgetData.cached(c, "smhi"), warn = WidgetData.cached(c, "warnings");
        raw.put("met", met != null ? new JSONObject(met) : JSONObject.NULL);
        raw.put("smhi", smhi != null ? new JSONObject(smhi) : JSONObject.NULL);
        JSONObject input = new JSONObject()
            .put("raw", raw)
            // SMHI:s varningar är en lista, inte ett objekt
            .put("warnings", warn != null ? new JSONTokener(warn).nextValue() : JSONObject.NULL)
            .put("loc", new JSONObject().put("name", WidgetData.name(c)).put("lat", WidgetData.lat(c)).put("lon", WidgetData.lon(c)))
            .put("mode", WidgetData.mode(c))
            .put("themes", WidgetData.themes(c))
            .put("places", WidgetData.places(c))
            .put("nowMs", System.currentTimeMillis())
            .put("fetchedAtMs", WidgetData.fetchedAt(c) > 0 ? WidgetData.fetchedAt(c) : JSONObject.NULL)
            .put("sizes", sizes);

        StringBuilder code = new StringBuilder("var window = globalThis;\n");
        for (String s : SCRIPTS) code.append(asset(c, s)).append("\n;\n");
        code.append("(function(input){\n")
            .append("  return JSON.stringify({ widgets: WX.renderNativeWidgets(input), notices: WX.nativeNotices(input) });\n")
            .append("})(").append(input.toString()).append(");");

        JavaScriptSandbox sandbox = JavaScriptSandbox.createConnectedInstanceAsync(c.getApplicationContext()).get(30, TimeUnit.SECONDS);
        try {
            IsolateStartupParameters params = new IsolateStartupParameters();
            if (sandbox.isFeatureSupported(JavaScriptSandbox.JS_FEATURE_ISOLATE_MAX_HEAP_SIZE)) params.setMaxHeapSizeBytes(64L << 20);
            try (JavaScriptIsolate isolate = sandbox.createIsolate(params)) {
                String out = isolate.evaluateJavaScriptAsync(code.toString()).get(30, TimeUnit.SECONDS);
                return new JSONObject(out);
            }
        } finally {
            sandbox.close();
        }
    }

    private static String asset(Context c, String path) throws Exception {
        try (InputStream in = c.getAssets().open(path)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }

    private static RemoteViews views(Context c, String svg, int wPx, int hPx, String message) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_image);
        Bitmap bmp = null;
        if (svg != null && wPx > 0 && hPx > 0) {
            try {
                bmp = toBitmap(svg, wPx, hPx);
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
        return v;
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
