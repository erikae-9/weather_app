package io.github.erikae9.vader.widget;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import java.util.concurrent.TimeUnit;

/**
 * Bakgrundsjobbet: flyttar platsen om "Följ min position" gäller i bakgrunden,
 * hämtar ny prognos när den är äldre än intervallet och ritar om widgetarna
 * och temperatur-/varningsnotiserna. Körs med valt intervall (Android får skjuta
 * på det när telefonen vilar) och direkt när en widget läggs till, ändrar
 * storlek, eller när appen byter plats eller inställningar.
 */
public class WidgetWorker extends Worker {
    private static final String PERIODIC = "widget-refresh";
    private static final String NOW = "widget-now";

    public WidgetWorker(@NonNull Context c, @NonNull WorkerParameters p) {
        super(c, p);
    }

    /** Behövs jobbet alls: widgetar på hemskärmen eller notiser som bygger på det. */
    static boolean needed(Context c) {
        return WidgetRenderer.anyPlaced(c) || WidgetData.flag(c, "statusTemp") || WidgetData.flag(c, "notifyWarnings")
            || (WidgetData.flag(c, "follow") && WidgetData.flag(c, "followBackground"));
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        if (!needed(c)) return Result.success();
        Locator.update(c);
        boolean force = getInputData().getBoolean("fetch", false);
        long stale = (WidgetData.interval(c) - 5) * 60_000L;
        if (force || System.currentTimeMillis() - WidgetData.fetchedAt(c) > stale) WidgetData.fetch(c);
        WidgetData.fetchOthers(c, stale);
        WidgetRenderer.refresh(c, false);
        return Result.success();
    }

    /** Startar eller ändrar det återkommande jobbet (valt intervall). */
    public static void schedule(Context c) {
        Context app = c.getApplicationContext();
        new Thread(() -> scheduleNow(app)).start();   // läser WorkManagers databas: inte på huvudtråden
    }

    private static void scheduleNow(Context c) {
        WorkManager wm = WorkManager.getInstance(c);
        if (!needed(c)) {
            wm.cancelUniqueWork(PERIODIC);
            return;
        }
        int minutes = WidgetData.interval(c);
        Constraints net = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(WidgetWorker.class, minutes, TimeUnit.MINUTES)
            .setConstraints(net).addTag("every-" + minutes).build();
        // Bara byta när intervallet har ändrats, annars börjar perioden om varje gång appen öppnas
        boolean same = false;
        try {
            for (androidx.work.WorkInfo wi : wm.getWorkInfosForUniqueWork(PERIODIC).get()) {
                if (!wi.getState().isFinished() && wi.getTags().contains("every-" + minutes)) same = true;
            }
        } catch (Exception ignored) {}
        wm.enqueueUniquePeriodicWork(PERIODIC, same ? ExistingPeriodicWorkPolicy.KEEP : ExistingPeriodicWorkPolicy.UPDATE, req);
    }

    /** Ritar om nu; fetch = hämta ny prognos även om den är färsk. */
    public static void runNow(Context c, boolean fetch) {
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(WidgetWorker.class)
            .setInputData(new Data.Builder().putBoolean("fetch", fetch).build()).build();
        WorkManager.getInstance(c).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, req);
    }
}
