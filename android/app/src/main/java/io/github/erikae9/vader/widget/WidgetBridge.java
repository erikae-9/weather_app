package io.github.erikae9.vader.widget;

import android.Manifest;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

/**
 * Appens webbsida pratar med Android-delen här: plats, källa och favoriter
 * till widgetar och notiser, inställningarna och behörigheterna.
 */
@CapacitorPlugin(name = "WidgetBridge", permissions = {
    @Permission(alias = "location", strings = {Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION}),
    @Permission(alias = "backgroundLocation", strings = {Manifest.permission.ACCESS_BACKGROUND_LOCATION}),
    @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS}),
})
public class WidgetBridge extends Plugin {

    @Override
    public void load() {
        Notifier.ensureChannels(getContext());
        WidgetWorker.schedule(getContext());
        PrecipWorker.sync(getContext());
        Morning.schedule(getContext());
    }

    /**
     * {name, lat, lon, position} byter widgetarnas plats (utelämnas: bara källa
     * och favoriter), {mode} källan, {places: [{name, lat, lon}]} favoriterna.
     */
    @PluginMethod
    public void configure(PluginCall call) {
        String name = call.getString("name");
        Double lat = call.getDouble("lat"), lon = call.getDouble("lon");
        String mode = call.getString("mode", WidgetData.mode(getContext()));
        boolean refetch = false;
        if (name != null && lat != null && lon != null) {
            refetch = Math.abs(WidgetData.lat(getContext()) - lat) > 1e-4 || Math.abs(WidgetData.lon(getContext()) - lon) > 1e-4;
            WidgetData.setPlace(getContext(), name, lat, lon, mode, Boolean.TRUE.equals(call.getBoolean("position", false)));
        } else {
            WidgetData.setMode(getContext(), mode);
        }
        JSArray places = call.getArray("places");
        if (places != null) WidgetData.setPlaces(getContext(), places);
        if (WidgetWorker.needed(getContext())) WidgetWorker.runNow(getContext(), refetch);
        call.resolve();
    }

    @PluginMethod
    public void getSettings(PluginCall call) {
        call.resolve(state());
    }

    /** Ändrar de inställningar som skickas med, och startar/stoppar det som berörs. */
    @PluginMethod
    public void setSettings(PluginCall call) {
        WidgetData.applySettings(getContext(), call.getData());
        if (!WidgetData.flag(getContext(), "statusTemp")) Notifier.cancelTemp(getContext());
        WidgetWorker.schedule(getContext());
        PrecipWorker.sync(getContext());
        Morning.schedule(getContext());
        if (WidgetWorker.needed(getContext())) WidgetWorker.runNow(getContext(), false);
        call.resolve(state());
    }

    /** {kind: 'location' | 'backgroundLocation' | 'notifications'} → {state: granted|denied|prompt} */
    @PluginMethod
    public void requestPermission(PluginCall call) {
        String kind = call.getString("kind", "");
        String now = permission(kind);
        if ("granted".equals(now)) {
            call.resolve(new JSObject().put("state", now));
            return;
        }
        if (kind.equals("notifications") && Build.VERSION.SDK_INT < 33) {   // inget att fråga om: avstängt i systemets inställningar
            call.resolve(new JSObject().put("state", "denied"));
            return;
        }
        if (kind.equals("backgroundLocation") && Build.VERSION.SDK_INT < 29) kind = "location";
        if (kind.equals("backgroundLocation") && !"granted".equals(permission("location"))) {
            call.reject("Platsen måste tillåtas först");
            return;
        }
        if (!kind.equals("location") && !kind.equals("backgroundLocation") && !kind.equals("notifications")) {
            call.reject("Okänd behörighet: " + kind);
            return;
        }
        requestPermissionForAlias(kind, call, "permissionDone");
    }

    @PermissionCallback
    private void permissionDone(PluginCall call) {
        String state = permission(call.getString("kind", ""));
        if (WidgetWorker.needed(getContext())) WidgetWorker.runNow(getContext(), false);
        call.resolve(new JSObject().put("state", state));
    }

    /** Appens sida i Androids inställningar (när en behörighet har nekats för gott) */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    private String permission(String kind) {
        switch (kind) {
            case "notifications":
                if (Build.VERSION.SDK_INT < 33) return Notifier.allowed(getContext()) ? "granted" : "denied";
                break;
            case "backgroundLocation":
                if (Build.VERSION.SDK_INT < 29) kind = "location";
                break;
            case "location":
                break;
            default:
                return "denied";
        }
        if (kind.equals("location")) {
            // Ungefärlig plats räcker
            return locationGranted() ? "granted" : state(getPermissionState("location"));
        }
        return state(getPermissionState(kind));
    }

    private boolean locationGranted() {
        return getContext().checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    private static String state(PermissionState s) {
        if (s == PermissionState.GRANTED) return "granted";
        if (s == PermissionState.DENIED) return "denied";
        return "prompt";
    }

    private JSObject state() {
        JSObject r = new JSObject();
        try {
            JSONObject s = WidgetData.settings(getContext());
            for (java.util.Iterator<String> it = s.keys(); it.hasNext(); ) {
                String k = it.next();
                r.put(k, s.get(k));
            }
            r.put("permissions", new JSObject()
                .put("location", permission("location"))
                .put("backgroundLocation", permission("backgroundLocation"))
                .put("notifications", permission("notifications")));
            r.put("widgets", WidgetRenderer.anyPlaced(getContext()));
            r.put("engine", androidx.javascriptengine.JavaScriptSandbox.isSupported());
            r.put("sdk", Build.VERSION.SDK_INT);
        } catch (Exception ignored) {}
        return r;
    }
}
