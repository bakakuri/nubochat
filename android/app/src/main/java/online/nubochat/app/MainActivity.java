package online.nubochat.app;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.graphics.Color;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.webkit.JavascriptInterface;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.WindowManager;

import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {
    private static final String HOST = "nubochat.online";
    private static final String HOME = "https://" + HOST + "/";
    private static final int PICK_FILE = 1;
    private static final int ASK_NOTIFICATIONS = 2;
    private static final int ASK_MEDIA = 3;
    private static final int ASK_LOCATION = 4;

    // აპი ეკრანზეა: შეტყობინებას საიტი თვითონ აჩვენებს.
    static volatile boolean visible;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest mediaRequest;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;
    private View fullView; // ვიდეო მთელ ეკრანზე
    private WebChromeClient.CustomViewCallback fullCallback;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true); // არჩეული ფაილის წასაკითხად; გვერდზე content: ბმულებს CSP კრძალავს
        s.setGeolocationEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // ზარის ხმა თავისით ჩაირთოს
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
            // მიკროფონი და კამერა ეძლევა მხოლოდ ჩვენს საიტს: ხმოვანისა და ზარებისთვის.
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                Uri origin = request.getOrigin();
                if (!"https".equals(origin.getScheme()) || !HOST.equals(origin.getHost())) {
                    request.deny();
                    return;
                }
                List<String> missing = new ArrayList<>();
                for (String resource : request.getResources()) {
                    String permission = permissionFor(resource);
                    if (permission != null && checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
                        missing.add(permission);
                    }
                }
                if (missing.isEmpty()) {
                    grantAllowed(request);
                    return;
                }
                if (mediaRequest != null) mediaRequest.deny();
                mediaRequest = request;
                requestPermissions(missing.toArray(new String[0]), ASK_MEDIA);
            }

            // მდებარეობაც მხოლოდ ჩვენს საიტს ეძლევა, რუკისთვის.
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                Uri url = Uri.parse(origin);
                if (!"https".equals(url.getScheme()) || !HOST.equals(url.getHost())) {
                    callback.invoke(origin, false, false);
                    return;
                }
                if (hasLocation()) {
                    callback.invoke(origin, true, false);
                    return;
                }
                if (geoCallback != null) geoCallback.invoke(geoOrigin, false, false);
                geoCallback = callback;
                geoOrigin = origin;
                requestPermissions(new String[] {Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION}, ASK_LOCATION);
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                fullView = view;
                fullCallback = callback;
                view.setBackgroundColor(Color.BLACK);
                ((FrameLayout) getWindow().getDecorView()).addView(view, new FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            }

            @Override
            public void onHideCustomView() {
                leaveFullScreen();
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
        // ფაილის ჩამოტვირთვა: მხოლოდ ჩვენი საიტის ატვირთული ფაილები.
        @JavascriptInterface
        public void download(String path, String name) {
            if (path == null || !path.matches("/api/files/[a-f0-9]{32}\\.(mp4|webm|bin)\\?dl=1")) return;
            runOnUiThread(() -> startDownload(path, name));
        }

        // ზარის დროს ეკრანი არ ქრება.
        @JavascriptInterface
        public void inCall(boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        // საიტმა უნდა იცოდეს, რომ აპს ღილაკებიანი შეტყობინების აწყობა შეუძლია.
        @JavascriptInterface
        public int actions() {
            return 1;
        }

        // ჩატი წაკითხულია: მისი შეტყობინება ქრება.
        @JavascriptInterface
        public void read(String chat) {
            if (NuboMessaging.validChat(chat)) NuboMessaging.cancel(MainActivity.this, chat);
        }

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

    private void startDownload(String path, String name) {
        String safe = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        if (safe.isEmpty() || safe.startsWith(".")) safe = "file" + safe;
        DownloadManager.Request request = new DownloadManager.Request(Uri.parse("https://" + HOST + path));
        String cookie = CookieManager.getInstance().getCookie(HOME);
        if (cookie != null) request.addRequestHeader("Cookie", cookie);
        request.setTitle(safe);
        request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        try {
            if (Build.VERSION.SDK_INT >= 29) request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safe);
            else request.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, safe);
            getSystemService(DownloadManager.class).enqueue(request);
            Toast.makeText(this, "⬇ " + safe, Toast.LENGTH_SHORT).show();
        } catch (RuntimeException e) {
            Toast.makeText(this, "✕ " + safe, Toast.LENGTH_SHORT).show();
        }
    }

    private void leaveFullScreen() {
        if (fullView == null) return;
        ((FrameLayout) getWindow().getDecorView()).removeView(fullView);
        fullView = null;
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        fullCallback.onCustomViewHidden();
        fullCallback = null;
    }

    private boolean hasLocation() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private static String permissionFor(String resource) {
        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) return Manifest.permission.RECORD_AUDIO;
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) return Manifest.permission.CAMERA;
        return null;
    }

    // საიტს ვაძლევთ მხოლოდ იმას, რისი ნებართვაც ადამიანმა მისცა.
    private void grantAllowed(PermissionRequest request) {
        List<String> allowed = new ArrayList<>();
        for (String resource : request.getResources()) {
            String permission = permissionFor(resource);
            if (permission != null && checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) {
                allowed.add(resource);
            }
        }
        if (allowed.isEmpty()) request.deny();
        else request.grant(allowed.toArray(new String[0]));
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == ASK_LOCATION && geoCallback != null) {
            geoCallback.invoke(geoOrigin, hasLocation(), false);
            geoCallback = null;
        }
        if (code != ASK_MEDIA || mediaRequest == null) return;
        grantAllowed(mediaRequest);
        mediaRequest = null;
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
        if (fullView != null) leaveFullScreen();
        else if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
    }

    @Override
    protected void onPause() {
        super.onPause();
        visible = false;
        CookieManager.getInstance().flush();
    }
}
