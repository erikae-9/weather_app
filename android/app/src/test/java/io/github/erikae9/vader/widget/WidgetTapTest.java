package io.github.erikae9.vader.widget;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Application;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.RemoteViews;

import io.github.erikae9.vader.R;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import java.util.List;

/** Tryckytorna i de stora widgetarna, och läget som sparas per widget. */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = {26, 35}, application = Application.class)
public class WidgetTapTest {
    private final Context c = RuntimeEnvironment.getApplication();
    private static final String SVG = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"100\" height=\"50\" viewBox=\"0 0 100 50\"><rect x=\"0\" y=\"0\" width=\"100\" height=\"50\" fill=\"#ff0000\"/></svg>";

    /** Widgeten som hemskärmen bygger den, 200×100 px (100×50 dp i täthet 2). */
    private View widget(JSONArray zones) {
        RemoteViews v = WidgetRenderer.views(c, "large", 7, SVG, 200, 100, null, zones, 2f);
        FrameLayout home = new FrameLayout(c);
        View w = v.apply(c, home);
        home.addView(w);
        home.measure(View.MeasureSpec.makeMeasureSpec(200, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(100, View.MeasureSpec.EXACTLY));
        home.layout(0, 0, 200, 100);
        return w;
    }

    private static JSONObject zone(int x, int y, int w, int h, String set) throws Exception {
        return new JSONObject().put("x", x).put("y", y).put("w", w).put("h", h).put("set", new JSONObject(set)).put("label", "Test");
    }

    @Test
    public void zonesCoverTheRightPartOfTheWidget() throws Exception {
        View w = widget(new JSONArray().put(zone(10, 5, 20, 10, "{\"view\":\"board\"}")).put(zone(60, 20, 40, 30, "{\"sel\":5}")));
        ViewGroup zones = w.findViewById(R.id.widget_zones);
        assertEquals(2, zones.getChildCount());
        int[][] expect = {{20, 10, 60, 30}, {120, 40, 200, 100}};
        for (int i = 0; i < 2; i++) {
            View t = zones.getChildAt(i).findViewById(R.id.zone_tap);
            assertEquals(expect[i][0], t.getLeft());
            assertEquals(expect[i][1], t.getTop());
            assertEquals(expect[i][2], t.getRight());
            assertEquals(expect[i][3], t.getBottom());
            assertTrue(t.isClickable());
            assertFalse("ramen får inte ta trycket från ytorna under", zones.getChildAt(i).isClickable());
        }
        assertTrue("resten öppnar appen", w.isClickable());
    }

    @Test
    public void aTapSendsItsOwnChange() throws Exception {
        View w = widget(new JSONArray().put(zone(0, 0, 20, 10, "{\"view\":\"board\"}")).put(zone(50, 0, 20, 10, "{\"range\":72}")));
        ViewGroup zones = w.findViewById(R.id.widget_zones);
        for (int i = 0; i < 2; i++) zones.getChildAt(i).findViewById(R.id.zone_tap).performClick();
        shadowOf(android.os.Looper.getMainLooper()).idle();
        List<Intent> sent = shadowOf((Application) c).getBroadcastIntents();
        assertEquals(2, sent.size());
        assertEquals("{\"view\":\"board\"}", sent.get(0).getStringExtra("set"));
        assertEquals("{\"range\":72}", sent.get(1).getStringExtra("set"));
        assertEquals(WeatherWidget.Large.class.getName(), sent.get(1).getComponent().getClassName());
        assertEquals(7, sent.get(1).getIntExtra("id", 0));
    }

    @Test
    public void stateIsKeptPerWidget() throws Exception {
        WidgetData.changeState(c, "large:7", new JSONObject("{\"view\":\"board\",\"sel\":5}"), 100);
        WidgetData.changeState(c, "large:7", new JSONObject("{\"sel\":null,\"range\":72}"), 200);
        JSONObject s = WidgetData.state(c, "large:7");
        assertEquals("board", s.getString("view"));
        assertEquals(72, s.getInt("range"));
        assertFalse(s.has("sel"));
        assertEquals(200, s.getLong("at"));
        assertEquals(0, WidgetData.state(c, "large:8").length());
        WidgetData.forgetState(c, "large:7");
        assertEquals(0, WidgetData.state(c, "large:7").length());
    }

    @Test
    public void forecastsForChosenPlacesFollowTheWidgets() throws Exception {
        WidgetData.changeState(c, "days:3", new JSONObject("{\"place\":{\"key\":\"57.7089,11.9746\",\"name\":\"Göteborg\",\"lat\":57.7089,\"lon\":11.9746}}"), 1);
        assertTrue(WidgetData.otherStale(c, "days:3", 60_000));
        assertFalse(WidgetData.otherStale(c, "large:7", 60_000));
        long now = System.currentTimeMillis();
        WidgetData.prefs(c).edit().putString("other.57.7089,11.9746.met", "{\"a\":1}").putLong("other.57.7089,11.9746.fetchedAt", now)
            .putString("other.1.0000,2.0000.met", "{}").putLong("other.1.0000,2.0000.fetchedAt", now).commit();
        assertFalse(WidgetData.otherStale(c, "days:3", 60_000));
        JSONObject o = WidgetData.others(c, new JSONObject().put("days:3", WidgetData.state(c, "days:3")));
        assertNotNull(o.getJSONObject("57.7089,11.9746").getJSONObject("raw").getJSONObject("met"));
        WidgetData.fetchOthers(c, 60_000);   // färsk: hämtas inte, men den som ingen visar glöms
        assertTrue(WidgetData.prefs(c).contains("other.57.7089,11.9746.met"));
        assertFalse(WidgetData.prefs(c).contains("other.1.0000,2.0000.met"));
    }
}
