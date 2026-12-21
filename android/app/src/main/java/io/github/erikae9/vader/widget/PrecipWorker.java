package io.github.erikae9.vader.widget;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

/**
 * "Nederbörd på väg": var 15:e minut, met.no:s nowcast (radar, 5-minuterssteg
 * de närmaste två timmarna). Uppehåll nu och nederbörd inom en timme → en notis.
 * Nästa notis först när det har varit uppehåll igen.
 */
public class PrecipWorker extends Worker {
    private static final String NAME = "precip-check";
    private static final double WET = 0.1, START = 0.3;   // mm/h

    public PrecipWorker(@NonNull Context c, @NonNull WorkerParameters p) {
        super(c, p);
    }

    static void sync(Context c) {
        WorkManager wm = WorkManager.getInstance(c);
        if (!WidgetData.flag(c, "notifyPrecip")) {
            wm.cancelUniqueWork(NAME);
            return;
        }
        Constraints net = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        wm.enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP,
            new PeriodicWorkRequest.Builder(PrecipWorker.class, 15, TimeUnit.MINUTES).setConstraints(net).build());
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        if (!WidgetData.flag(c, "notifyPrecip")) return Result.success();
        try {
            check(c);
        } catch (Exception ignored) {
            // Utanför radarns täckning eller inget nät: försök igen nästa gång
        }
        return Result.success();
    }

    private static void check(Context c) throws Exception {
        JSONObject props = new JSONObject(WidgetData.get(String.format(Locale.US,
            "https://api.met.no/weatherapi/nowcast/2.0/complete?lat=%.4f&lon=%.4f", WidgetData.lat(c), WidgetData.lon(c))))
            .getJSONObject("properties");
        JSONObject meta = props.optJSONObject("meta");
        if (meta != null && meta.has("radar_coverage") && !"ok".equals(meta.optString("radar_coverage"))) return;
        JSONArray ts = props.getJSONArray("timeseries");
        long now = System.currentTimeMillis();
        double cur = -1;
        long startAt = -1, endAt = -1;
        double maxRate = 0, startTemp = Double.NaN, temp = Double.NaN;
        boolean wetSoon = false;
        for (int k = 0; k < ts.length(); k++) {
            JSONObject e = ts.getJSONObject(k);
            long t = Instant.parse(e.getString("time")).toEpochMilli();
            JSONObject d = e.getJSONObject("data").getJSONObject("instant").getJSONObject("details");
            temp = d.optDouble("air_temperature", temp);   // finns bara i första steget
            if (t < now - 5 * 60_000L) continue;
            double rate = d.optDouble("precipitation_rate", 0);
            if (cur < 0) cur = rate;
            if (t > now + 90 * 60_000L) break;
            if (rate >= WET) wetSoon = true;
            if (startAt < 0 && rate >= START && t <= now + 60 * 60_000L) {
                startAt = t;
                startTemp = temp;
            }
            if (startAt >= 0) {
                if (rate < WET && endAt < 0) endAt = t;
                if (endAt < 0) maxRate = Math.max(maxRate, rate);
            }
        }
        android.content.SharedPreferences p = WidgetData.prefs(c);
        if (cur >= WET) {   // det regnar/snöar redan: ingen notis, men vänta tills det har slutat
            p.edit().putBoolean("precipActive", true).apply();
            return;
        }
        if (!wetSoon) {     // uppehåll den närmaste stunden: nästa nederbörd får en ny notis
            p.edit().putBoolean("precipActive", false).apply();
            return;
        }
        if (startAt < 0 || p.getBoolean("precipActive", false)) return;

        String kind = Double.isNaN(startTemp) || startTemp > 2 ? "regn" : startTemp > 0.5 ? "snöblandat regn" : "snö";
        String what = maxRate < 0.5 ? "Lätt " + (kind.equals("snö") ? "snöfall" : kind)
            : maxRate >= 4 ? "Kraftigt " + (kind.equals("snö") ? "snöfall" : kind)
            : cap(kind);
        long min = Math.max(0, Math.round((startAt - now) / 60_000.0 / 5) * 5);
        String title = min <= 5 ? what + " börjar nu" : what + " om ca " + min + " min";
        String text = WidgetData.name(c) + " · upp till " + String.format(new Locale("sv", "SE"), "%.1f", maxRate) + " mm/h"
            + (endAt > 0 ? " i ca " + Math.max(5, Math.round((endAt - startAt) / 60_000.0 / 5) * 5) + " min" : "");
        Notifier.precip(c, title, text);
        p.edit().putBoolean("precipActive", true).apply();
    }

    private static String cap(String s) {
        return s.substring(0, 1).toUpperCase(new Locale("sv", "SE")) + s.substring(1);
    }
}
