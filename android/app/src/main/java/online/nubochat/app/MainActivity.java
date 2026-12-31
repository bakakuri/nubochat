package online.nubochat.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONObject;

import java.util.Arrays;

public class MainActivity extends Activity {
    private static final String HOST = "nubochat.online";
    private static final String HOME = "https://" + HOST + "/";
    private static final int PICK_FILE = 1;
    private static final int ASK_NOTIFICATIONS = 2;
    private static final int ASK_MICROPHONE = 3;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest micRequest;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " NuboApp");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if ("https".equals(url.getScheme()) && HOST.equals(url.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (ActivityNotFoundException ignored) {
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!request.isForMainFrame()) return;
                String page = "<meta name='viewport' content='width=device-width'>"
                        + "<body style='font-family:sans-serif;text-align:center;padding:80px 24px'>"
                        + "<h2>Nubo</h2><p>ინტერნეტთან კავშირი არ არის</p>"
                        + "<p><a href='" + HOME + "'>თავიდან ცდა</a></p>";
                view.loadDataWithBaseURL(null, page, "text/html", "UTF-8", null);
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            // მიკროფონი ეძლევა მხოლოდ ჩვენს საიტს, ხმოვანი შეტყობინებისთვის.
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                Uri origin = request.getOrigin();
                if (!"https".equals(origin.getScheme()) || !HOST.equals(origin.getHost())
                        || !Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                    request.deny();
                    return;
                }
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    return;
                }
                if (micRequest != null) micRequest.deny();
                micRequest = request;
                requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, ASK_MICROPHONE);
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), PICK_FILE);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        web.addJavascriptInterface(new Bridge(), "NuboNative");

        String chat = chatFrom(getIntent());
        if (chat != null) web.loadUrl(HOME + chat);
        else if (state == null || web.restoreState(state) == null) web.loadUrl(HOME);
    }

    // საიტიდან გამოძახება: ჩართე შეტყობინებები და დააბრუნე ტოკენი.
    public class Bridge {
        @JavascriptInterface
        public void enablePush(String config) {
            runOnUiThread(() -> {
                if (!Push.configure(MainActivity.this, config)) return;
                if (Build.VERSION.SDK_INT >= 33
                        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTIFICATIONS);
                }
                FirebaseMessaging.getInstance().getToken().addOnSuccessListener(token -> web.evaluateJavascript(
                        "window.nuboPushToken && window.nuboPushToken(" + JSONObject.quote(token) + ")", null));
            });
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != ASK_MICROPHONE || micRequest == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            micRequest.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            micRequest.deny();
        }
        micRequest = null;
    }

    // შეტყობინებაზე დაჭერისას რომელი ჩატი გაიხსნას ("12" ადამიანია, "g3" ჯგუფი).
    private static String chatFrom(Intent intent) {
        String chat = intent == null ? null : intent.getStringExtra("chat");
        if (chat == null || !chat.matches("g?[0-9]{1,12}")) return null;
        return chat.startsWith("g") ? "#/group/" + chat.substring(1) : "#/chat/" + chat;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String chat = chatFrom(intent);
        if (chat != null) web.evaluateJavascript("location.hash = '" + chat + "'", null);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != PICK_FILE || fileCallback == null) return;
        fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        fileCallback = null;
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }
}
