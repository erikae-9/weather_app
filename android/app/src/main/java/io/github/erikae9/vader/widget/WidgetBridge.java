package io.github.erikae9.vader.widget;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Appens webbsida berättar för widgetarna vilken plats, källa och vilket tema som gäller. */
@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridge extends Plugin {

    @PluginMethod
    public void configure(PluginCall call) {
        String name = call.getString("name");
        Double lat = call.getDouble("lat"), lon = call.getDouble("lon");
        if (name == null || lat == null || lon == null) {
            call.reject("name, lat och lon behövs");
            return;
        }
        String mode = call.getString("mode", "met");
        boolean moved = Math.abs(WidgetData.lat(getContext()) - lat) > 1e-4 || Math.abs(WidgetData.lon(getContext()) - lon) > 1e-4;
        WidgetData.setPlace(getContext(), name, lat, lon, mode);
        if (WidgetRenderer.anyPlaced(getContext())) WidgetWorker.runNow(getContext(), moved);
        call.resolve();
    }

    @PluginMethod
    public void setTheme(PluginCall call) {
        String theme = call.getString("theme", "clear");
        WidgetData.setTheme(getContext(), theme);
        if (WidgetRenderer.anyPlaced(getContext())) WidgetWorker.runNow(getContext(), false);
        call.resolve();
    }

    @PluginMethod
    public void getTheme(PluginCall call) {
        JSObject r = new JSObject();
        r.put("theme", WidgetData.theme(getContext()));
        call.resolve(r);
    }
}
