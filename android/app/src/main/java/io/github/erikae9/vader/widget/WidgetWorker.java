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
 * Bakgrundsjobbet: hämtar ny prognos när den är äldre än 25 minuter och ritar
 * om widgetarna. Körs var 30:e minut (Android får skjuta på det när telefonen
 * vilar) och direkt när en widget läggs till, ändrar storlek eller appen byter plats.
 */
public class WidgetWorker extends Worker {
    private static final String PERIODIC = "widget-refresh";
    private static final String NOW = "widget-now";
    private static final long STALE_MS = 25 * 60_000L;

    public WidgetWorker(@NonNull Context c, @NonNull WorkerParameters p) {
        super(c, p);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        if (!WidgetRenderer.anyPlaced(c)) return Result.success();
        boolean force = getInputData().getBoolean("fetch", false);
        if (force || System.currentTimeMillis() - WidgetData.fetchedAt(c) > STALE_MS) WidgetData.fetch(c);
        WidgetRenderer.renderAll(c);
        return Result.success();
    }

    /** Startar det återkommande jobbet (gör inget om det redan finns). */
    public static void schedule(Context c) {
        Constraints net = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(WidgetWorker.class, 30, TimeUnit.MINUTES)
            .setConstraints(net).build();
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, req);
    }

    /** Ritar om nu; fetch = hämta ny prognos även om den är färsk. */
    public static void runNow(Context c, boolean fetch) {
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(WidgetWorker.class)
            .setInputData(new Data.Builder().putBoolean("fetch", fetch).build()).build();
        WorkManager.getInstance(c).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, req);
    }

    public static void cancel(Context c) {
        WorkManager.getInstance(c).cancelUniqueWork(PERIODIC);
    }
}
