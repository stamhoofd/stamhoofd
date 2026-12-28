package com.stamhoofd.stamhoofd;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.os.Build;
import android.view.View;
import android.view.WindowManager;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class MainActivityTest {

    @Test
    public void enablesWebAuthenticationWhenSupported() {
        Assume.assumeTrue(WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION));

        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> assertEquals(
                    WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP,
                    WebSettingsCompat.getWebAuthenticationSupport(activity.getBridge().getWebView().getSettings())
            ));
        }
    }

    /** Before Android 11, only a window with adjustResize hears about the keyboard, but the keyboard has to stay on top of the web view. */
    @Test
    public void receivesTheKeyboardWithoutResizingTheWebViewBeforeAndroid11() {
        Assume.assumeTrue(Build.VERSION.SDK_INT < Build.VERSION_CODES.R);

        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                int mode = activity.getWindow().getAttributes().softInputMode;
                assertEquals(
                        WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE,
                        mode & WindowManager.LayoutParams.SOFT_INPUT_MASK_ADJUST
                );

                View webView = activity.getBridge().getWebView();
                int height = webView.getHeight();
                assertTrue(height > 0);

                View decorView = activity.getWindow().getDecorView();
                Insets bars = ViewCompat.getRootWindowInsets(decorView).getInsets(WindowInsetsCompat.Type.systemBars());
                ViewCompat.dispatchApplyWindowInsets(
                        decorView,
                        new WindowInsetsCompat.Builder()
                                .setStableInsets(bars)
                                .setSystemWindowInsets(Insets.of(bars.left, bars.top, bars.right, bars.bottom + 800))
                                .build()
                );
                // Right away, before Android sends the real insets again
                decorView.measure(
                        View.MeasureSpec.makeMeasureSpec(decorView.getWidth(), View.MeasureSpec.EXACTLY),
                        View.MeasureSpec.makeMeasureSpec(decorView.getHeight(), View.MeasureSpec.EXACTLY)
                );
                decorView.layout(decorView.getLeft(), decorView.getTop(), decorView.getRight(), decorView.getBottom());
                assertEquals(height, webView.getHeight());
            });
        }
    }
}
