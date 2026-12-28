package com.stamhoofd.stamhoofd;

import com.getcapacitor.BridgeActivity;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;
import stamhoofd.FileOpenerPlugin;

public class MainActivity extends BridgeActivity {

    void setDarkMode() {
        WebView webView = this.bridge.getWebView();
        WebSettings webSettings = webView.getSettings();
        webSettings.setDomStorageEnabled(true);
        webSettings.setAllowFileAccess(true);
        webSettings.setAllowContentAccess(true);
        webSettings.setMediaPlaybackRequiresUserGesture(false);
        webSettings.setJavaScriptCanOpenWindowsAutomatically(true);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FileOpenerPlugin.class);
        super.onCreate(savedInstanceState);
        enableWebAuthentication();
        receiveKeyboardInsets();
    }

    /**
     * Before Android 11, a window with adjustNothing never hears about the keyboard, so the Keyboard plugin
     * can't report its height. adjustResize does tell the window, but would also make the web view smaller.
     * The keyboard is removed from the insets again after the plugin saw them, so it stays on top of the web view,
     * like on newer versions of Android.
     */
    private void receiveKeyboardInsets() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return;
        }
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        ViewCompat.setOnApplyWindowInsetsListener(getWindow().getDecorView(), (view, insets) ->
                ViewCompat.onApplyWindowInsets(
                        view,
                        new WindowInsetsCompat.Builder(insets).setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE).build()
                )
        );
    }

    private void enableWebAuthentication() {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
            WebSettingsCompat.setWebAuthenticationSupport(
                    this.bridge.getWebView().getSettings(),
                    WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP
            );
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        setDarkMode();
    }

    @Override
    public void onResume() {
        super.onResume();
        setDarkMode();
        this.updateDarkMode();
    }

    @Override
    public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        this.updateDarkMode();
    }

    private void updateDarkMode() {
        // for some reason we need to explicitly do this
        Window window = getWindow();
        window.setNavigationBarColor(ContextCompat.getColor(this, R.color.navigationBarColor));
        window.setStatusBarColor(ContextCompat.getColor(this, R.color.statusBar));

        // Update status bar color
        int nightModeFlags =
                window.getContext().getResources().getConfiguration().uiMode &
                        Configuration.UI_MODE_NIGHT_MASK;
        if (nightModeFlags == Configuration.UI_MODE_NIGHT_YES) {
            window.getDecorView().setSystemUiVisibility(0);
        } else {
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);

        }
    }
}
