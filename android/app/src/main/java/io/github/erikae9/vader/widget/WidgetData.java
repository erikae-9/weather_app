package io.github.erikae9.vader.widget;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * Plats, källa och tema för widgetarna, och den senast hämtade prognosen.
 * Appen sätter plats och källa via WidgetBridge; utan det visas förvalet.
 */
public final class WidgetData {
    private static final String PREFS = "widgets";
    // Samma förval som webbplatsen (WX.PRESETS[0])
    static final String DEFAULT_NAME = "Skråmträsk";
    static final double DEFAULT_LAT = 64.662, DEFAULT_LON = 20.624;
    // met.no vill att anrop säger vilken app de kommer från
    static final String USER_AGENT = "EriksVader/1.0 (+https://github.com/erikae-9/weather_app)";
    // Widgetarna behöver bara de närmaste dygnen; resten skärs bort innan JavaScript-motorn får datan
    private static final int KEEP_HOURS = 72;

    private WidgetData() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static void setPlace(Context c, String name, double lat, double lon, String mode) {
        SharedPreferences p = prefs(c);
        boolean moved = Math.abs(p.getFloat("lat", (float) DEFAULT_LAT) - lat) > 1e-4
            || Math.abs(p.getFloat("lon", (float) DEFAULT_LON) - lon) > 1e-4;
        SharedPreferences.Editor e = p.edit()
            .putString("name", name).putFloat("lat", (float) lat).putFloat("lon", (float) lon)
            .putString("mode", mode);
        // Ny plats: gammal prognos gäller inte längre
        if (moved) e.remove("met").remove("smhi").remove("fetchedAt");
        e.apply();
    }

    public static void setTheme(Context c, String theme) {
        prefs(c).edit().putString("theme", theme).apply();
    }

    static String name(Context c) { return prefs(c).getString("name", DEFAULT_NAME); }
    static double lat(Context c) { return prefs(c).getFloat("lat", (float) DEFAULT_LAT); }
    static double lon(Context c) { return prefs(c).getFloat("lon", (float) DEFAULT_LON); }
    static String mode(Context c) { return prefs(c).getString("mode", "met"); }
    static String theme(Context c) { return prefs(c).getString("theme", "clear"); }
    static long fetchedAt(Context c) { return prefs(c).getLong("fetchedAt", 0); }

    /** Hämtar prognos (met.no och SMHI) och SMHI:s varningar. Sant om minst en prognos kom. */
    static boolean fetch(Context c) {
        double lat = lat(c), lon = lon(c);
        String met = null, smhi = null, warn = null;
        try {
            met = trimMet(get(String.format(Locale.US,
                "https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=%.4f&lon=%.4f", lat, lon)));
        } catch (Exception ignored) {}
        try {
            smhi = trimSmhi(get(String.format(Locale.US,
                "https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/%.6f/lat/%.6f/data.json", lon, lat)));
        } catch (Exception ignored) {}
        try {
            warn = get("https://opendata-download-warnings.smhi.se/ibww/api/version/1/warning.json");
        } catch (Exception ignored) {}
        if (met == null && smhi == null) return false;
        SharedPreferences.Editor e = prefs(c).edit().putLong("fetchedAt", System.currentTimeMillis());
        if (met != null) e.putString("met", met); else e.remove("met");
        if (smhi != null) e.putString("smhi", smhi); else e.remove("smhi");
        if (warn != null) e.putString("warnings", warn);
        e.apply();
        return true;
    }

    static String cached(Context c, String key) { return prefs(c).getString(key, null); }

    private static String get(String url) throws IOException {
        HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
        con.setConnectTimeout(15000);
        con.setReadTimeout(20000);
        con.setRequestProperty("User-Agent", USER_AGENT);
        con.setRequestProperty("Accept", "application/json");
        try {
            if (con.getResponseCode() != 200) throw new IOException("HTTP " + con.getResponseCode());
            try (InputStream in = con.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                return out.toString(StandardCharsets.UTF_8.name());
            }
        } finally {
            con.disconnect();
        }
    }

    // met.no: timeseries med ett steg per timme de första dygnen
    private static String trimMet(String json) throws Exception {
        JSONObject o = new JSONObject(json);
        JSONObject props = o.getJSONObject("properties");
        props.put("timeseries", head(props.getJSONArray("timeseries"), KEEP_HOURS));
        return o.toString();
    }

    private static String trimSmhi(String json) throws Exception {
        JSONObject o = new JSONObject(json);
        o.put("timeSeries", head(o.getJSONArray("timeSeries"), KEEP_HOURS));
        return o.toString();
    }

    private static JSONArray head(JSONArray a, int n) throws Exception {
        if (a.length() <= n) return a;
        JSONArray out = new JSONArray();
        for (int i = 0; i < n; i++) out.put(a.get(i));
        return out;
    }
}
