package io.github.erikae9.vader.widget;

import static org.junit.Assert.assertEquals;

import android.content.Context;

import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

/** Färg och genomskinlighet per sorts widget. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class WidgetSettingsTest {
    private final Context c = RuntimeEnvironment.getApplication();

    private String look(String kind) throws Exception {
        JSONObject t = WidgetData.settings(c).getJSONObject("widgetThemes").getJSONObject(kind);
        return t.getString("color") + " " + t.getInt("transparency");
    }

    @Test
    public void keepsTheOldCommonChoiceUntilAWidgetGetsItsOwn() throws Exception {
        assertEquals("dark 50", look("large"));
        WidgetData.prefs(c).edit().putString("color", "grey").putInt("transparency", 30).commit();
        assertEquals("grey 30", look("large"));
        assertEquals("grey 30", look("hours"));

        WidgetData.applySettings(c, new JSONObject("{\"widgetThemes\":{\"hours\":{\"color\":\"light\",\"transparency\":80}}}"));
        assertEquals("light 80", look("hours"));
        assertEquals("grey 30", look("large"));
    }

    @Test
    public void ignoresUnknownValues() throws Exception {
        WidgetData.applySettings(c, new JSONObject("{\"widgetThemes\":{\"large\":{\"color\":\"lila\",\"transparency\":400},\"x\":{\"color\":\"light\"}}}"));
        assertEquals("dark 100", look("large"));
        assertEquals("dark 50", look("precip"));
    }

    @Test
    public void theRowWidgetsStartTransparentWithAShadow() throws Exception {
        assertEquals("dark 100", look("sentence"));
        assertEquals("dark 100", look("next"));
        assertEquals(0xFF000000, WidgetData.shadow(c, "next"));
        assertEquals(0, WidgetData.shadow(c, "hours"));
        WidgetData.applySettings(c, new JSONObject("{\"widgetThemes\":{\"next\":{\"color\":\"light\",\"transparency\":80},\"sentence\":{\"color\":\"dark\",\"transparency\":20}}}"));
        assertEquals(0xFFFFFFFF, WidgetData.shadow(c, "next"));
        assertEquals(0, WidgetData.shadow(c, "sentence"));
    }
}
