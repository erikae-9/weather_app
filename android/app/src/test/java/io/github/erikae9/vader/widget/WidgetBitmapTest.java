package io.github.erikae9.vader.widget;

import static org.junit.Assert.assertEquals;

import android.graphics.Bitmap;
import android.graphics.Color;

import io.github.erikae9.vader.R;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

/**
 * SVG → bild med Androids riktiga ritkod. SVG:n är i dp, bilden i pixlar:
 * den ska fylla hela bilden på täta skärmar, inte bara hörnet uppe till vänster.
 */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = 35, application = android.app.Application.class)
public class WidgetBitmapTest {
    // Röd bakgrund, och en inre <svg> (som meteogrammet) med en blå ruta längst ned till höger
    private static final String SVG = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"360\" height=\"180\" viewBox=\"0 0 360 180\">"
        + "<rect x=\"0\" y=\"0\" width=\"360\" height=\"180\" fill=\"#ff0000\"/>"
        + "<svg x=\"180\" y=\"90\" width=\"180\" height=\"90\" viewBox=\"0 0 180 90\"><rect x=\"90\" y=\"45\" width=\"90\" height=\"45\" fill=\"#0000ff\"/></svg></svg>";

    @Test
    public void fillsTheWidgetOnDenseScreens() throws Exception {
        for (float density : new float[]{1f, 2.625f, 3.5f}) {
            int w = Math.round(360 * density), h = Math.round(180 * density);
            Bitmap b = WidgetRenderer.toBitmap(SVG, w, h);
            assertEquals(w, b.getWidth());
            assertEquals("mitten, täthet " + density, Color.RED, b.getPixel(w / 2, h / 2));
            assertEquals("uppe till höger", Color.RED, b.getPixel(w - 3, 3));
            assertEquals("inre svg", Color.BLUE, b.getPixel(w - 3, h - 3));
            assertEquals("inre svg, ovanför rutan", Color.RED, b.getPixel(w - 3, Math.round(h * 0.72f)));
        }
    }

    @Test
    public void shadowSurroundsTheTextButLeavesItOnTop() {
        Bitmap b = Bitmap.createBitmap(60, 60, Bitmap.Config.ARGB_8888);
        new android.graphics.Canvas(b).drawRect(20, 20, 40, 40, paint(Color.WHITE));
        Bitmap s = WidgetRenderer.withShadow(b, Color.BLACK, 1f);
        assertEquals(Color.WHITE, s.getPixel(30, 30));
        assertEquals("svart runt om", 0, Color.red(s.getPixel(30, 43)));
        org.junit.Assert.assertTrue(Color.alpha(s.getPixel(30, 43)) > 30);
        assertEquals("genomskinligt längre bort", 0, Color.alpha(s.getPixel(2, 2)));
    }

    private static android.graphics.Paint paint(int color) {
        android.graphics.Paint p = new android.graphics.Paint();
        p.setColor(color);
        return p;
    }

    /** För att titta: SVG_IN=mapp SVG_OUT=mapp ritar alla .svg i mappen som på en telefon (täthet 2,625), och ikonerna. */
    @Test
    public void dump() throws Exception {
        String in = System.getenv("SVG_IN"), out = System.getenv("SVG_OUT");
        if (in == null || out == null) return;
        android.content.Context c = org.robolectric.RuntimeEnvironment.getApplication();
        int[] icons = {R.mipmap.ic_launcher, R.drawable.ic_stat_weather, R.drawable.ic_launcher_monochrome};
        for (int k = 0; k < icons.length; k++) {
            android.graphics.drawable.Drawable d = c.getDrawable(icons[k]);
            Bitmap b = Bitmap.createBitmap(432, 432, Bitmap.Config.ARGB_8888);
            d.setBounds(0, 0, 432, 432);
            d.draw(new android.graphics.Canvas(b));
            save(b, new File(out, "icon-" + k + ".png"));
        }
        for (File f : new File(in).listFiles((d, n) -> n.endsWith(".svg"))) {
            String svg = new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8);
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("width=\"([\\d.]+)\" height=\"([\\d.]+)\"").matcher(svg);
            m.find();
            Bitmap b = WidgetRenderer.toBitmap(svg, Math.round(Float.parseFloat(m.group(1)) * 2.625f), Math.round(Float.parseFloat(m.group(2)) * 2.625f));
            if (f.getName().contains("shadow")) b = WidgetRenderer.withShadow(b, f.getName().contains("light") ? Color.WHITE : Color.BLACK, 2.625f);
            save(b, new File(out, f.getName().replace(".svg", ".png")));
        }
    }

    private static void save(Bitmap b, File f) throws Exception {
        try (FileOutputStream o = new FileOutputStream(f)) {
            b.compress(Bitmap.CompressFormat.PNG, 100, o);
        }
    }
}
