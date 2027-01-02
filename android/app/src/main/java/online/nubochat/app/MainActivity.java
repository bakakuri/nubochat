package online.nubochat.app;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.app.DownloadManager;
import android.app.KeyguardManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.os.CancellationSignal;
import android.hardware.biometrics.BiometricPrompt;
import android.hardware.biometrics.BiometricManager;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.TextView;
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

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {
    static final String HOST = "nubochat.online";
    static final String HOME = "https://" + HOST + "/";
    private static final int PICK_FILE = 1;
    private static final int ASK_NOTIFICATIONS = 2;
    private static final int ASK_MEDIA = 3;
    private static final int ASK_LOCATION = 4;

    // აპი ეკრანზეა: შეტყობინებას საიტი თვითონ აჩვენებს.
    static volatile boolean visible;

    private WebView web;
    private java.util.function.Consumer<String> remote;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest mediaRequest;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;
    private View fullView; // ვიდეო მთელ ეკრანზე
    private WebChromeClient.CustomViewCallback fullCallback;
    private TextView cover; // დაბლოკილ ეკრანზე ჩატები არ უნდა გამოჩნდეს, სანამ ზარი არ აიწყობა
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable giveUp = () -> lockScreen(false);
    private volatile String tokenError;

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
                    Intent pick = params.createIntent();
                    // რამდენიმე ფაილის არჩევა (მაგ. სიმღერების ატვირთვა).
                    if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    startActivityForResult(pick, PICK_FILE);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        web.addJavascriptInterface(new Bridge(), "NuboNative");
        // მუსიკის შეტყობინების და ყურსასმენის ღილაკები საიტის პლეერს.
        remote = name -> web.evaluateJavascript("window.nuboMusic && window.nuboMusic('" + name + "')", null);
        MusicService.listener = remote;
        if (DirectService.on(this)) DirectService.start(this); // ტელეფონმა თუ გათიშა, ისევ ჩაირთოს

        String chat = chatFrom(getIntent());
        if (chat != null) web.loadUrl(HOME + chat);
        else if (state == null || web.restoreState(state) == null) web.loadUrl(HOME);
        // „პასუხი“ დააჭირეს დახურულ აპზე: საიტი გახსნისთანავე უპასუხებს.
        if (NuboCall.pending() > 0) lockScreen(true);
    }

    // ზარის დროს აპი დაბლოკილ ეკრანზეც ჩანს; ზარის შემდეგ ისევ იმალება.
    private void lockScreen(boolean on) {
        handler.removeCallbacks(giveUp);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(on);
            setTurnScreenOn(on);
        } else if (on) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        if (on && cover == null && getSystemService(KeyguardManager.class).isKeyguardLocked()) {
            cover = new TextView(this);
            cover.setText("Nubo ✆ …");
            cover.setTextSize(24);
            cover.setTextColor(Color.WHITE);
            cover.setGravity(Gravity.CENTER);
            cover.setBackgroundColor(Color.parseColor("#15142B"));
            addContentView(cover, new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        }
        if (on) handler.postDelayed(giveUp, 25000);
        else uncover();
    }

    private void uncover() {
        if (cover == null) return;
        ((ViewGroup) cover.getParent()).removeView(cover);
        cover = null;
    }

    private void sendToken() {
        FirebaseMessaging.getInstance().getToken()
                .addOnSuccessListener(token -> {
                    tokenError = null;
                    web.evaluateJavascript("window.nuboPushToken && window.nuboPushToken(" + JSONObject.quote(token) + ")", null);
                })
                .addOnFailureListener(e -> {
                    tokenError = String.valueOf(e.getMessage());
                    web.evaluateJavascript("window.nuboPushFailed && window.nuboPushFailed()", null);
                });
    }

    private boolean granted(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean channelOn(String id) {
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationChannel channel = getSystemService(NotificationManager.class).getNotificationChannel(id);
        return channel == null || channel.getImportance() >= NotificationManager.IMPORTANCE_DEFAULT;
    }

    // პარამეტრების გვერდის გახსნა; თუ ტელეფონს ასეთი გვერდი არ აქვს, აპის საერთო გვერდი.
    private void openPhoneSettings(String which) {
        Uri me = Uri.parse("package:" + getPackageName());
        List<Intent> tries = new ArrayList<>();
        if ("media".equals(which)) {
            if (!granted(Manifest.permission.RECORD_AUDIO) || !granted(Manifest.permission.CAMERA)) {
                requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA}, ASK_NOTIFICATIONS);
                return;
            }
        } else if ("location".equals(which)) {
            // ჯერ ჩვეულებრივი ნებართვა, მერე „ყოველთვის დაშვება“ (Android ცალკე ითხოვს).
            if (!hasLocation()) {
                requestPermissions(new String[] {Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION}, ASK_NOTIFICATIONS);
                return;
            }
            if (Build.VERSION.SDK_INT >= 29 && !granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION)) {
                requestPermissions(new String[] {Manifest.permission.ACCESS_BACKGROUND_LOCATION}, ASK_NOTIFICATIONS);
                return;
            }
        } else if ("notify".equals(which)) {
            if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS)
                    && shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
                requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTIFICATIONS);
                return;
            }
            if (Build.VERSION.SDK_INT >= 26) {
                tries.add(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
            }
        } else if ("battery".equals(which)) {
            tries.add(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, me));
        } else if ("fullscreen".equals(which)) {
            if (Build.VERSION.SDK_INT >= 34) tries.add(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, me));
        } else if ("autostart".equals(which)) {
            // ზოგი მწარმოებელი დახურულ აპს საერთოდ არ აღვიძებს, სანამ „ავტოგაშვება“ არ ჩაირთვება.
            String[][] screens = {
                    {"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
                    {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
                    {"com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"},
                    {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
                    {"com.hihonor.systemmanager", "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
            };
            for (String[] screen : screens) tries.add(new Intent().setClassName(screen[0], screen[1]));
        } else if ("miui".equals(which)) {
            tries.add(new Intent("miui.intent.action.APP_PERM_EDITOR")
                    .setClassName("com.miui.securitycenter", "com.miui.permcenter.permissions.PermissionsEditorActivity")
                    .putExtra("extra_pkgname", getPackageName()));
        }
        tries.add(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, me));
        for (Intent intent : tries) {
            try {
                startActivity(intent);
                return;
            } catch (ActivityNotFoundException | SecurityException ignored) {
            }
        }
    }

    // საიტიდან გამოძახება: ჩართე შეტყობინებები და დააბრუნე ტოკენი.
    private CancellationSignal finger;

    private void askFinger() {
        if (Build.VERSION.SDK_INT < 28) return;
        if (finger != null) finger.cancel();
        finger = new CancellationSignal();
        new BiometricPrompt.Builder(this)
                .setTitle("Nubo")
                .setNegativeButton("PIN", getMainExecutor(), (dialog, which) -> { })
                .build()
                .authenticate(finger, getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        web.evaluateJavascript("window.nuboBiometric && window.nuboBiometric(true)", null);
                    }
                });
    }

    public class Bridge {
        // ფაილის ჩამოტვირთვა: მხოლოდ ჩვენი საიტის ატვირთული ფაილები.
        @JavascriptInterface
        public void download(String path, String name) {
            if (path == null || !path.matches("/api/files/[a-f0-9]{32}\\.(mp4|webm|bin)\\?dl=1")) return;
            runOnUiThread(() -> startDownload(path, name));
        }

        // აპის ვერსია და მუდმივი გასაღებით აწყობილია თუ არა: საიტი ახალი ვერსიის შესათავაზებლად ადარებს.
        @JavascriptInterface
        public int version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            } catch (PackageManager.NameNotFoundException e) {
                return 0;
            }
        }

        @JavascriptInterface
        public boolean stable() {
            return (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0;
        }

        // ---- აპის ჩაკეტვა ----
        // თითის ანაბეჭდი: Android 9-დან, თუ ტელეფონში ჩაწერილია.
        @JavascriptInterface
        public boolean canBiometric() {
            if (Build.VERSION.SDK_INT >= 29) {
                BiometricManager manager = getSystemService(BiometricManager.class);
                return manager != null && manager.canAuthenticate() == BiometricManager.BIOMETRIC_SUCCESS;
            }
            return Build.VERSION.SDK_INT >= 28 && getPackageManager().hasSystemFeature(PackageManager.FEATURE_FINGERPRINT);
        }

        @JavascriptInterface
        public void biometric() {
            runOnUiThread(MainActivity.this::askFinger);
        }

        // ჩაკეტილ აპზე შეტყობინებაში ტექსტი არ ჩანს და ბოლო აპების სიაში ეკრანი დაფარულია.
        @JavascriptInterface
        public void lockState(boolean on) {
            getSharedPreferences("lock", MODE_PRIVATE).edit().putBoolean("on", on).apply();
            if (Build.VERSION.SDK_INT >= 33) runOnUiThread(() -> setRecentsScreenshotEnabled(!on));
        }

        // ზარის დროს ეკრანი არ ქრება.
        @JavascriptInterface
        public void inCall(boolean on) {
            runOnUiThread(() -> {
                if (on) {
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    handler.removeCallbacks(giveUp);
                    uncover();
                } else {
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    lockScreen(false);
                }
            });
        }

        // საიტმა უნდა იცოდეს, რომ აპს ღილაკებიანი შეტყობინების აწყობა შეუძლია.
        @JavascriptInterface
        public int actions() {
            return 2; // 2: ზარის ეკრანიც
        }

        // რომელ ზარზე დააჭირეს „პასუხს“ (0 — არცერთზე).
        @JavascriptInterface
        public long pending() {
            return NuboCall.pending();
        }

        @JavascriptInterface
        public void answered() {
            NuboCall.answered();
        }

        // ზარი უკვე საიტის ეკრანზე ჩანს: ტელეფონის რეკვა ჩერდება.
        @JavascriptInterface
        public void stopRing(String id) {
            if (NuboCall.validId(id)) NuboCall.stop(MainActivity.this, id);
        }

        // მდებარეობის გაზიარება ჩაირთო ან გამოირთო: დახურულ აპზე 30 წუთში ერთხელ განახლება.
        @JavascriptInterface
        public void sharing(String until) {
            long value;
            try {
                value = Long.parseLong(until);
            } catch (NumberFormatException e) {
                return;
            }
            LocationShareJob.set(getApplicationContext(), value);
        }

        @JavascriptInterface
        public boolean backgroundLocation() {
            return LocationShareJob.allowed(MainActivity.this);
        }

        // „შეტყობინებების შემოწმება“: რა არის ჩართული ტელეფონში.
        @JavascriptInterface
        public String status() {
            NotificationManager manager = getSystemService(NotificationManager.class);
            try {
                return new JSONObject()
                        .put("notify", manager.areNotificationsEnabled())
                        .put("messages", channelOn(NuboMessaging.CHANNEL))
                        .put("calls", channelOn(NuboCall.CHANNEL))
                        .put("battery", getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName()))
                        .put("fullscreen", Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent())
                        .put("media", granted(Manifest.permission.RECORD_AUDIO) && granted(Manifest.permission.CAMERA))
                        .put("maker", Build.MANUFACTURER)
                        .put("error", tokenError == null ? JSONObject.NULL : tokenError)
                        .put("direct", DirectService.on(MainActivity.this))
                        .toString();
            } catch (JSONException e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void openSettings(String which) {
            runOnUiThread(() -> openPhoneSettings(which));
        }

        // რა უკრავს: ცარიელი — პლეერი დაიხურა.
        @JavascriptInterface
        public void music(String json) {
            if (json == null || json.length() > 300_000) return;
            runOnUiThread(() -> MusicService.update(getApplicationContext(), json));
        }

        // ჩატი წაკითხულია: მისი შეტყობინება ქრება.
        @JavascriptInterface
        public void read(String chat) {
            if (NuboMessaging.validChat(chat)) NuboMessaging.cancel(MainActivity.this, chat);
        }

        // Google-თან კავშირი თუ არ არის, სერვერთან პირდაპირი კავშირი.
        @JavascriptInterface
        public void direct(boolean on) {
            runOnUiThread(() -> DirectService.set(MainActivity.this, on));
        }

        @JavascriptInterface
        public void enablePush(String config) {
            runOnUiThread(() -> {
                if (!Push.configure(MainActivity.this, config)) return;
                if (Build.VERSION.SDK_INT >= 33
                        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTIFICATIONS);
                }
                sendToken();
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
        long call = NuboCall.pending();
        if (call > 0) {
            lockScreen(true);
            web.evaluateJavascript("window.nuboAnswer && window.nuboAnswer(" + call + ")", null);
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != PICK_FILE || fileCallback == null) return;
        Uri[] chosen = WebChromeClient.FileChooserParams.parseResult(result, data);
        ClipData many = result == RESULT_OK && data != null ? data.getClipData() : null;
        if (many != null && many.getItemCount() > 0) {
            chosen = new Uri[many.getItemCount()];
            for (int i = 0; i < chosen.length; i++) chosen[i] = many.getItemAt(i).getUri();
        }
        fileCallback.onReceiveValue(chosen);
        fileCallback = null;
    }

    @Override
    public void onBackPressed() {
        if (fullView != null) leaveFullScreen();
        else if (web.canGoBack()) web.goBack();
        else if (MusicService.active()) moveTaskToBack(true); // მუსიკა უკრავს: აპი იმალება და არა იხურება
        else super.onBackPressed();
    }

    // აპი დაიხურა: საიტთან ერთად მუსიკაც ითიშება.
    @Override
    protected void onDestroy() {
        if (MusicService.listener == remote) {
            MusicService.listener = null;
            MusicService.update(getApplicationContext(), "");
        }
        super.onDestroy();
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
