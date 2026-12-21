package io.github.erikae9.vader.widget;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Address;
import android.location.Geocoder;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;

import org.json.JSONObject;

import java.util.List;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * "Följ min position" i bakgrunden: telefonens senast kända position (utan
 * Google-tjänster), och ortnamnet från OpenStreetMap. Kräver att appen får
 * använda platsen "hela tiden".
 */
final class Locator {
    private static final float MOVE_M = 1500;

    private Locator() {}

    static boolean backgroundAllowed(Context c) {
        boolean fg = c.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (Build.VERSION.SDK_INT < 29) return fg;
        return fg && c.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    /** Flyttar widgetarnas plats om telefonen har flyttat sig. */
    @SuppressWarnings("MissingPermission")
    static void update(Context c) {
        if (!WidgetData.flag(c, "follow") || !WidgetData.flag(c, "followBackground") || !backgroundAllowed(c)) return;
        try {
            LocationManager lm = c.getSystemService(LocationManager.class);
            Location best = null;
            for (String p : lm.getProviders(true)) {
                Location l = lm.getLastKnownLocation(p);
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            }
            if ((best == null || System.currentTimeMillis() - best.getTime() > 60 * 60_000L) && Build.VERSION.SDK_INT >= 30) {
                String provider = lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) ? LocationManager.NETWORK_PROVIDER
                    : lm.isProviderEnabled(LocationManager.GPS_PROVIDER) ? LocationManager.GPS_PROVIDER : null;
                if (provider != null) {
                    Location[] got = new Location[1];
                    CountDownLatch latch = new CountDownLatch(1);
                    lm.getCurrentLocation(provider, null, Executors.newSingleThreadExecutor(), l -> { got[0] = l; latch.countDown(); });
                    latch.await(20, TimeUnit.SECONDS);
                    if (got[0] != null) best = got[0];
                }
            }
            if (best == null) return;
            float[] d = new float[1];
            Location.distanceBetween(WidgetData.lat(c), WidgetData.lon(c), best.getLatitude(), best.getLongitude(), d);
            if (d[0] < MOVE_M && WidgetData.isPosition(c)) return;
            String name = placeName(c, best.getLatitude(), best.getLongitude());
            WidgetData.setPlace(c, name, best.getLatitude(), best.getLongitude(), WidgetData.mode(c), true);
        } catch (Exception ignored) {
        }
    }

    /** Ortnamn: OpenStreetMap (samma som appens sökning), annars telefonens Geocoder. */
    @SuppressWarnings("deprecation")
    static String placeName(Context c, double lat, double lon) {
        try {
            JSONObject a = new JSONObject(WidgetData.get(String.format(Locale.US,
                "https://nominatim.openstreetmap.org/reverse?lat=%.5f&lon=%.5f&format=jsonv2&zoom=14&accept-language=sv", lat, lon)))
                .optJSONObject("address");
            if (a != null) {
                for (String k : new String[]{"village", "hamlet", "suburb", "town", "city", "municipality"}) {
                    if (!a.optString(k).isEmpty()) return a.optString(k);
                }
            }
        } catch (Exception ignored) {}
        try {
            if (Geocoder.isPresent()) {
                List<Address> r = new Geocoder(c, new Locale("sv", "SE")).getFromLocation(lat, lon, 1);
                if (r != null && !r.isEmpty()) {
                    Address ad = r.get(0);
                    if (ad.getSubLocality() != null) return ad.getSubLocality();
                    if (ad.getLocality() != null) return ad.getLocality();
                }
            }
        } catch (Exception ignored) {}
        return "Min position";
    }
}
