package io.github.erikae9.vader.widget;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import androidx.javascriptengine.IsolateStartupParameters;
import androidx.javascriptengine.JavaScriptIsolate;
import androidx.javascriptengine.JavaScriptSandbox;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Androids JavaScript-motor med webbplatsens skript inlästa. Att starta den tar
 * tid, så den får vara igång en liten stund: då svarar nästa tryck i en widget
 * snabbare. Bara en motor i taget får finnas i appen, därför är allt synkroniserat.
 */
final class JsEngine {
    private static final String[] SCRIPTS = {
        "public/forecast-sources.js", "public/js/core.js", "public/js/warnings.js", "public/js/meteogram.js",
        "public/js/native-widgets.js", "public/js/native-widgets-large.js", "public/js/native-widgets-row.js",
        "public/js/native-notices.js",
    };
    private static final long KEEP_MS = 45_000;

    private static JavaScriptSandbox sandbox;
    private static JavaScriptIsolate isolate;
    private static final ExecutorService CLOSER = Executors.newSingleThreadExecutor();
    private static Handler handler;
    private static final Runnable IDLE = () -> CLOSER.execute(JsEngine::close);

    private JsEngine() {}

    /** Kör ett uttryck som ger en sträng. */
    static synchronized String eval(Context c, String code) throws Exception {
        if (handler == null) handler = new Handler(Looper.getMainLooper());
        handler.removeCallbacks(IDLE);
        boolean warm = isolate != null;
        try {
            return run(c, code);
        } catch (Exception e) {
            close();
            if (!warm) throw e;
            return run(c, code);   // motorn hade stängts av systemet: starta en ny
        } finally {
            handler.postDelayed(IDLE, KEEP_MS);
        }
    }

    private static String run(Context c, String code) throws Exception {
        if (isolate == null) {
            sandbox = JavaScriptSandbox.createConnectedInstanceAsync(c.getApplicationContext()).get(30, TimeUnit.SECONDS);
            IsolateStartupParameters params = new IsolateStartupParameters();
            if (sandbox.isFeatureSupported(JavaScriptSandbox.JS_FEATURE_ISOLATE_MAX_HEAP_SIZE)) params.setMaxHeapSizeBytes(64L << 20);
            JavaScriptIsolate fresh = sandbox.createIsolate(params);
            StringBuilder s = new StringBuilder("var window = globalThis;\n");
            for (String f : SCRIPTS) s.append(asset(c, f)).append("\n;\n");
            fresh.evaluateJavaScriptAsync(s.append("'ok';").toString()).get(30, TimeUnit.SECONDS);
            isolate = fresh;
        }
        return isolate.evaluateJavaScriptAsync(code).get(30, TimeUnit.SECONDS);
    }

    private static synchronized void close() {
        try { if (isolate != null) isolate.close(); } catch (Exception ignored) {}
        try { if (sandbox != null) sandbox.close(); } catch (Exception ignored) {}
        isolate = null;
        sandbox = null;
    }

    private static String asset(Context c, String path) throws Exception {
        try (InputStream in = c.getAssets().open(path)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }
}
