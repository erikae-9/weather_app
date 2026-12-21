package io.github.erikae9.vader.widget;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.Icon;
import android.os.Build;

import io.github.erikae9.vader.MainActivity;
import io.github.erikae9.vader.R;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

/** Appens notiser: temperatur i statusfältet, morgonprognos, varningar och nederbörd på väg. */
public final class Notifier {
    static final String CH_PRECIP = "precip", CH_MORNING = "morning", CH_WARN = "warnings", CH_TEMP = "temp";
    private static final int ID_TEMP = 1, ID_MORNING = 2, ID_PRECIP = 3, ID_WARN_BASE = 1000;
    private static final String WARN_GROUP = "warnings";

    private Notifier() {}

    static void ensureChannels(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel precip = new NotificationChannel(CH_PRECIP, "Nederbörd på väg", NotificationManager.IMPORTANCE_HIGH);
        precip.setDescription("När regn eller snö väntas börja inom en timme");
        NotificationChannel morning = new NotificationChannel(CH_MORNING, "Morgonprognos", NotificationManager.IMPORTANCE_DEFAULT);
        morning.setDescription("Dagens väder vid vald tid på morgonen");
        NotificationChannel warn = new NotificationChannel(CH_WARN, "Vädervarningar", NotificationManager.IMPORTANCE_HIGH);
        warn.setDescription("Nya varningar från SMHI för din plats och dina favoriter");
        NotificationChannel temp = new NotificationChannel(CH_TEMP, "Temperatur i statusfältet", NotificationManager.IMPORTANCE_LOW);
        temp.setDescription("Aktuell temperatur som symbol i statusfältet");
        temp.setShowBadge(false);
        nm.createNotificationChannel(precip);
        nm.createNotificationChannel(morning);
        nm.createNotificationChannel(warn);
        nm.createNotificationChannel(temp);
    }

    static boolean allowed(Context c) {
        if (Build.VERSION.SDK_INT >= 33
            && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        return c.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    private static PendingIntent openApp(Context c, int req) {
        Intent i = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(c, req, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static Notification.Builder builder(Context c, String channel, int req) {
        return new Notification.Builder(c, channel)
            .setSmallIcon(R.drawable.ic_stat_weather)
            .setColor(0xFF1A5CBD)
            .setContentIntent(openApp(c, req))
            .setAutoCancel(true);
    }

    /** Texter från js/native-notices.js */
    static void handle(Context c, JSONObject notices, boolean morning) {
        ensureChannels(c);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        boolean ok = allowed(c);

        JSONObject temp = notices.optJSONObject("temp");
        if (ok && WidgetData.flag(c, "statusTemp") && temp != null) postTemp(c, nm, temp);
        else nm.cancel(ID_TEMP);

        if (WidgetData.flag(c, "notifyWarnings")) warnings(c, nm, notices.optJSONArray("warnings"), ok);

        JSONObject m = notices.optJSONObject("morning");
        if (morning && ok && WidgetData.flag(c, "notifyMorning") && m != null) {
            nm.notify(ID_MORNING, builder(c, CH_MORNING, ID_MORNING)
                .setContentTitle(m.optString("title"))
                .setContentText(m.optString("text"))
                .setStyle(new Notification.BigTextStyle().bigText(m.optString("text")))
                .build());
        }
    }

    static void cancelTemp(Context c) {
        c.getSystemService(NotificationManager.class).cancel(ID_TEMP);
    }

    private static void postTemp(Context c, NotificationManager nm, JSONObject t) {
        Notification n = new Notification.Builder(c, CH_TEMP)
            .setSmallIcon(tempIcon(c, t.optInt("temp")))
            .setContentTitle(t.optString("title"))
            .setContentText(t.optString("text"))
            .setContentIntent(openApp(c, ID_TEMP))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setCategory(Notification.CATEGORY_STATUS)
            .build();
        nm.notify(ID_TEMP, n);
    }

    /** Temperaturen som bild för statusfältet (vit på genomskinligt; systemet färgar den). */
    private static Icon tempIcon(Context c, int t) {
        int size = Math.round(24 * c.getResources().getDisplayMetrics().density);
        String s = t <= -10 ? "-" + (-t) : t + "°";
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.WHITE);
        p.setTypeface(Typeface.create("sans-serif-condensed", Typeface.BOLD));
        p.setTextAlign(Paint.Align.CENTER);
        p.setTextSize(size);
        float w = p.measureText(s);
        p.setTextSize(Math.min(size * 0.95f, size * 0.98f * size / Math.max(1f, w)));
        Paint.FontMetrics fm = p.getFontMetrics();
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        new Canvas(bmp).drawText(s, size / 2f, size / 2f - (fm.ascent + fm.descent) / 2f, p);
        return Icon.createWithBitmap(bmp);
    }

    /** En notis per ny varning; nivåhöjning räknas som ny. Upphörda glöms, så att de kan komma igen. */
    private static void warnings(Context c, NotificationManager nm, JSONArray list, boolean ok) {
        if (list == null) return;
        Set<String> seen = new HashSet<>(WidgetData.prefs(c).getStringSet("seenWarnings", new HashSet<>()));
        Set<String> now = new HashSet<>();
        int posted = 0;
        for (int k = 0; k < list.length(); k++) {
            JSONObject w = list.optJSONObject(k);
            if (w == null) continue;
            String key = w.optString("key");
            now.add(key);
            if (seen.contains(key) || !ok) continue;
            String text = w.optString("text"), detail = w.optString("detail");
            nm.notify(ID_WARN_BASE + (key.hashCode() & 0xffff), builder(c, CH_WARN, ID_WARN_BASE)
                .setContentTitle(w.optString("title"))
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(detail.isEmpty() ? text : text + "\n\n" + detail))
                .setColor("RED".equals(w.optString("code")) ? 0xFFD2232F : "ORANGE".equals(w.optString("code")) ? 0xFFEC7A00 : 0xFFE9B800)
                .setGroup(WARN_GROUP)
                .build());
            posted++;
        }
        if (posted > 1) {
            nm.notify(ID_WARN_BASE - 1, builder(c, CH_WARN, ID_WARN_BASE)
                .setContentTitle("Vädervarningar från SMHI")
                .setGroup(WARN_GROUP).setGroupSummary(true).build());
        }
        // Utan notisbehörighet: kom inte ihåg något, så att de visas när behörigheten finns
        if (ok) WidgetData.prefs(c).edit().putStringSet("seenWarnings", now).apply();
    }

    /** Nederbörd på väg (från PrecipWorker) */
    static void precip(Context c, String title, String text) {
        if (!allowed(c)) return;
        ensureChannels(c);
        c.getSystemService(NotificationManager.class).notify(ID_PRECIP, builder(c, CH_PRECIP, ID_PRECIP)
            .setContentTitle(title)
            .setContentText(text)
            .setTimeoutAfter(90 * 60_000L)
            .build());
    }
}
