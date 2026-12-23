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
import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;

/**
 * Plats, källa och inställningar för widgetar och notiser, och den senast
 * hämtade prognosen. Appen sätter allt via WidgetBridge; utan det gäller förvalen.
 */
public final class WidgetData {
    private static final String PREFS = "widgets";
    // Samma förval som webbplatsen (WX.PRESETS[0])
    static final String DEFAULT_NAME = "Skråmträsk";
    static final double DEFAULT_LAT = 64.662, DEFAULT_LON = 20.624;
    // met.no vill att anrop säger vilken app de kommer från
    static final String USER_AGENT = "EriksVader/1.0 (+https://github.com/erikae-9/weather_app)";
    // Så många tidssteg sparas: räcker för tio dygn (timvis i början, sedan 6 timmar)
    private static final int KEEP_STEPS = 160;

    private WidgetData() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static void setPlace(Context c, String name, double lat, double lon, String mode, boolean position) {
        SharedPreferences p = prefs(c);
        boolean moved = Math.abs(p.getFloat("lat", (float) DEFAULT_LAT) - lat) > 1e-4
            || Math.abs(p.getFloat("lon", (float) DEFAULT_LON) - lon) > 1e-4;
        SharedPreferences.Editor e = p.edit()
            .putString("name", name).putFloat("lat", (float) lat).putFloat("lon", (float) lon)
            .putString("mode", mode).putBoolean("isPosition", position);
        // Ny plats: gammal prognos gäller inte längre
        if (moved) e.remove("met").remove("smhi").remove("fetchedAt");
        e.apply();
    }

    static void setMode(Context c, String mode) {
        prefs(c).edit().putString("mode", mode).apply();
    }

    // ── Inställningar (skärmen Inställningar i appen) ──
    private static final String[] FLAGS = {"follow", "followBackground", "notifyPrecip", "notifyMorning", "notifyWarnings", "statusTemp"};

    static boolean flag(Context c, String key) { return prefs(c).getBoolean(key, false); }
    static int interval(Context c) { return prefs(c).getInt("interval", 30); }
    static String morningTime(Context c) { return prefs(c).getString("morningTime", "07:00"); }
    static boolean isPosition(Context c) { return prefs(c).getBoolean("isPosition", false); }

    static JSONObject settings(Context c) {
        JSONObject o = new JSONObject();
        try {
            for (String k : FLAGS) o.put(k, flag(c, k));
            o.put("widgetThemes", themes(c)).put("interval", interval(c)).put("morningTime", morningTime(c));
        } catch (Exception ignored) {}
        return o;
    }

    /** Sparar de kända nycklarna i s (andra ignoreras). */
    static void applySettings(Context c, JSONObject s) {
        SharedPreferences.Editor e = prefs(c).edit();
        for (String k : FLAGS) if (s.has(k)) e.putBoolean(k, s.optBoolean(k));
        JSONObject changed = s.optJSONObject("widgetThemes");   // {large: {color, transparency}, …}, bara de som ändras
        if (changed != null) for (String kind : WeatherWidget.KINDS.keySet()) {
            JSONObject t = changed.optJSONObject(kind);
            if (t == null) continue;
            String col = t.optString("color");
            if (col.equals("dark") || col.equals("grey") || col.equals("light")) e.putString("color." + kind, col);
            if (t.has("transparency")) e.putInt("transparency." + kind, Math.max(0, Math.min(100, t.optInt("transparency", 50))));
        }
        if (s.has("interval")) {
            int m = s.optInt("interval", 30);
            e.putInt("interval", m <= 30 ? 30 : m <= 60 ? 60 : 120);
        }
        if (s.has("morningTime") && s.optString("morningTime").matches("([01]\\d|2[0-3]):[0-5]\\d")) e.putString("morningTime", s.optString("morningTime"));
        e.apply();
    }

    /** Varje sorts widget med sin färg och genomskinlighet: {large: {color, transparency}, …} */
    static JSONObject themes(Context c) {
        // Kort sagt och Härnäst är gjorda för att vara helt genomskinliga
        SharedPreferences p = prefs(c);
        JSONObject common = commonTheme(c), out = new JSONObject();
        try {
            for (String kind : WeatherWidget.KINDS.keySet()) {
                out.put(kind, new JSONObject()
                    .put("color", p.getString("color." + kind, common.optString("color", "dark")))
                    .put("transparency", p.getInt("transparency." + kind, soft(kind) ? 100 : common.optInt("transparency", 50))));
            }
        } catch (Exception ignored) {}
        return out;
    }

    static boolean soft(String kind) { return kind.equals("sentence") || kind.equals("next"); }

    /** Färgen på den mjuka skuggan bakom texten i en nästan genomskinlig widget, 0 = ingen skugga */
    static int shadow(Context c, String kind) {
        JSONObject t = soft(kind) ? themes(c).optJSONObject(kind) : null;
        if (t == null || t.optInt("transparency") < 60) return 0;
        return t.optString("color").equals("light") ? 0xFFFFFFFF : 0xFF000000;
    }

    /** Det gemensamma valet från före version 1.0.13; gäller tills widgeten får ett eget */
    private static JSONObject commonTheme(Context c) {
        SharedPreferences p = prefs(c);
        String color = p.getString("color", null);
        int tr = p.getInt("transparency", 50);
        if (color == null) {   // sparat före genomskinlighetsreglaget
            String old = p.getString("theme", "clear");
            color = old.equals("neutral") ? "grey" : old.equals("light") ? "light" : "dark";
            if (!old.equals("clear")) tr = 0;
        }
        try {
            return new JSONObject().put("color", color).put("transparency", tr);
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /** Favoriterna i appen (för varningsnotiser) */
    static void setPlaces(Context c, JSONArray places) {
        prefs(c).edit().putString("places", places.toString()).apply();
    }

    static JSONArray places(Context c) {
        try {
            return new JSONArray(prefs(c).getString("places", "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    static String name(Context c) { return prefs(c).getString("name", DEFAULT_NAME); }
    static double lat(Context c) { return prefs(c).getFloat("lat", (float) DEFAULT_LAT); }
    static double lon(Context c) { return prefs(c).getFloat("lon", (float) DEFAULT_LON); }
    static String mode(Context c) { return prefs(c).getString("mode", "met"); }
    static long fetchedAt(Context c) { return prefs(c).getLong("fetchedAt", 0); }

    // ── Det man har tryckt fram i en widget ──

    /** Läget för widgeten "sort:id": {view, range, sel, day, mode, place, at} (tolkas av js/native-widgets-large.js) */
    static JSONObject state(Context c, String key) {
        try {
            return new JSONObject(prefs(c).getString("state." + key, "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /** Ändrar de nycklar som finns i set (null tar bort) och noterar tiden. */
    static void changeState(Context c, String key, JSONObject set, long now) {
        JSONObject s = state(c, key);
        try {
            for (Iterator<String> it = set.keys(); it.hasNext(); ) {
                String k = it.next();
                if (set.isNull(k)) s.remove(k); else s.put(k, set.get(k));
            }
            s.put("at", now);
        } catch (Exception ignored) {}
        prefs(c).edit().putString("state." + key, s.toString()).commit();
    }

    static void forgetState(Context c, String key) {
        prefs(c).edit().remove("state." + key).apply();
    }

    // ── Prognoser: appens plats (prefix "") och platser valda i en widget (prefix "other.<platsnyckel>.") ──

    private static String prefix(String placeKey) { return "other." + placeKey + "."; }

    static JSONObject raw(Context c, String prefix) throws Exception {
        String met = cached(c, prefix + "met"), smhi = cached(c, prefix + "smhi");
        return new JSONObject().put("met", met != null ? new JSONObject(met) : JSONObject.NULL)
            .put("smhi", smhi != null ? new JSONObject(smhi) : JSONObject.NULL);
    }

    /** Prognoserna för de platser som är valda i widgetarna: {platsnyckel: {raw, fetchedAtMs}} */
    static JSONObject others(Context c, JSONObject states) throws Exception {
        JSONObject out = new JSONObject();
        for (Iterator<String> it = states.keys(); it.hasNext(); ) {
            JSONObject place = states.getJSONObject(it.next()).optJSONObject("place");
            String key = place != null ? place.optString("key") : "";
            if (key.isEmpty() || out.has(key) || !prefs(c).contains(prefix(key) + "fetchedAt")) continue;
            out.put(key, new JSONObject().put("raw", raw(c, prefix(key))).put("fetchedAtMs", prefs(c).getLong(prefix(key) + "fetchedAt", 0)));
        }
        return out;
    }

    /** Är prognosen för platsen som är vald i widgeten äldre än maxAge (eller saknas)? Nej om den visar appens plats. */
    static boolean otherStale(Context c, String stateKey, long maxAge) {
        JSONObject place = state(c, stateKey).optJSONObject("place");
        return place != null && System.currentTimeMillis() - prefs(c).getLong(prefix(place.optString("key")) + "fetchedAt", 0) > maxAge;
    }

    /** Hämtar prognos för platser valda i widgetar när den är äldre än maxAge, och glömmer dem som ingen visar längre. */
    static void fetchOthers(Context c, long maxAge) {
        Map<String, JSONObject> used = new HashMap<>();
        Map<String, ?> all = prefs(c).getAll();
        for (String k : all.keySet()) if (k.startsWith("state.")) {
            JSONObject place = state(c, k.substring(6)).optJSONObject("place");
            if (place != null && !place.optString("key").isEmpty()) used.put(place.optString("key"), place);
        }
        SharedPreferences.Editor e = prefs(c).edit();
        for (String k : all.keySet()) if (k.startsWith("other.")) {
            boolean keep = false;
            for (String u : used.keySet()) if (k.startsWith(prefix(u))) keep = true;
            if (!keep) e.remove(k);
        }
        e.apply();
        for (Map.Entry<String, JSONObject> u : used.entrySet()) {
            String p = prefix(u.getKey());
            if (System.currentTimeMillis() - prefs(c).getLong(p + "fetchedAt", 0) > maxAge)
                fetchForecast(c, p, u.getValue().optDouble("lat"), u.getValue().optDouble("lon"));
        }
    }

    /** Hämtar prognos (met.no och SMHI) och SMHI:s varningar. Sant om minst en prognos kom. */
    static boolean fetch(Context c) {
        try {
            prefs(c).edit().putString("warnings", get("https://opendata-download-warnings.smhi.se/ibww/api/version/1/warning.json")).apply();
        } catch (Exception ignored) {}
        return fetchForecast(c, "", lat(c), lon(c));
    }

    private static boolean fetchForecast(Context c, String prefix, double lat, double lon) {
        String met = null, smhi = null;
        try {
            met = trimMet(get(String.format(Locale.US,
                "https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=%.4f&lon=%.4f", lat, lon)));
        } catch (Exception ignored) {}
        try {
            smhi = trimSmhi(get(String.format(Locale.US,
                "https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/%.6f/lat/%.6f/data.json", lon, lat)));
        } catch (Exception ignored) {}
        if (met == null && smhi == null) return false;
        SharedPreferences.Editor e = prefs(c).edit().putLong(prefix + "fetchedAt", System.currentTimeMillis());
        if (met != null) e.putString(prefix + "met", met); else e.remove(prefix + "met");
        if (smhi != null) e.putString(prefix + "smhi", smhi); else e.remove(prefix + "smhi");
        e.apply();
        return true;
    }

    static String cached(Context c, String key) { return prefs(c).getString(key, null); }

    static String get(String url) throws IOException {
        HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
        con.setConnectTimeout(12000);
        con.setReadTimeout(15000);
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
        props.put("timeseries", head(props.getJSONArray("timeseries"), KEEP_STEPS));
        return o.toString();
    }

    private static String trimSmhi(String json) throws Exception {
        JSONObject o = new JSONObject(json);
        o.put("timeSeries", head(o.getJSONArray("timeSeries"), KEEP_STEPS));
        return o.toString();
    }

    private static JSONArray head(JSONArray a, int n) throws Exception {
        if (a.length() <= n) return a;
        JSONArray out = new JSONArray();
        for (int i = 0; i < n; i++) out.put(a.get(i));
        return out;
    }
}
