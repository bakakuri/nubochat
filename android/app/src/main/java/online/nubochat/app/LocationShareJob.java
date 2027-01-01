package online.nubochat.app;

import android.Manifest;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Scanner;

// დახურულ აპზე მდებარეობის გაზიარება: დაახლოებით 30 წუთში ერთხელ ერთი წერტილი სერვერს.
// მუშაობს მხოლოდ მანამ, სანამ ადამიანს გაზიარება ჩართული აქვს.
public class LocationShareJob extends JobService {
    private static final String STORE = "sharing";
    private static final String UNTIL = "until";
    private static final int JOB = 7001;
    private static final long EVERY = 30 * 60 * 1000L;
    private static final long WAIT = 60 * 1000L; // მდებარეობას ამდენ ხანს ველოდებით

    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable cleanup;

    private static SharedPreferences store(Context context) {
        return context.getSharedPreferences(STORE, Context.MODE_PRIVATE);
    }

    // საიტი გვეუბნება, რომელ დრომდე გრძელდება გაზიარება (0 — გამოირთო).
    static void set(Context context, long until) {
        store(context).edit().putLong(UNTIL, until).apply();
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (until <= System.currentTimeMillis()) {
            scheduler.cancel(JOB);
            return;
        }
        if (scheduler.getPendingJob(JOB) != null) return;
        scheduler.schedule(new JobInfo.Builder(JOB, new ComponentName(context, LocationShareJob.class))
                .setPeriodic(EVERY)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true) // ტელეფონის გადატვირთვის მერეც
                .build());
    }

    static boolean allowed(Context context) {
        boolean any = context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        return any && (Build.VERSION.SDK_INT < 29
                || context.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED);
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        if (store(this).getLong(UNTIL, 0) <= System.currentTimeMillis()) {
            set(this, 0);
            return false;
        }
        if (!allowed(this)) return false;
        String cookie = CookieManager.getInstance().getCookie(MainActivity.HOME);
        if (cookie == null) return false;
        locate(location -> {
            if (location == null) {
                jobFinished(params, false);
                return;
            }
            new Thread(() -> {
                send(location, cookie);
                jobFinished(params, false);
            }).start();
        });
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        if (cleanup != null) cleanup.run();
        return false;
    }

    private interface Found {
        void at(Location location);
    }

    @SuppressWarnings({"MissingPermission", "deprecation"}) // ნებართვა allowed()-ით არის შემოწმებული
    private void locate(Found found) {
        LocationManager manager = getSystemService(LocationManager.class);
        String provider = manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER) ? LocationManager.NETWORK_PROVIDER
                : manager.isProviderEnabled(LocationManager.GPS_PROVIDER) ? LocationManager.GPS_PROVIDER : null;
        if (provider == null) {
            found.at(null);
            return;
        }
        boolean[] done = {false};
        Found once = location -> {
            if (done[0]) return;
            done[0] = true;
            if (cleanup != null) cleanup.run();
            found.at(location);
        };
        Runnable timeout = () -> once.at(null);
        handler.postDelayed(timeout, WAIT);
        if (Build.VERSION.SDK_INT >= 30) {
            CancellationSignal cancel = new CancellationSignal();
            cleanup = () -> {
                cleanup = null;
                handler.removeCallbacks(timeout);
                cancel.cancel();
            };
            manager.getCurrentLocation(provider, cancel, getMainExecutor(), once::at);
        } else {
            LocationListener listener = new LocationListener() {
                @Override
                public void onLocationChanged(Location location) {
                    once.at(location);
                }

                @Override
                public void onStatusChanged(String p, int status, Bundle extras) {
                }

                @Override
                public void onProviderEnabled(String p) {
                }

                @Override
                public void onProviderDisabled(String p) {
                }
            };
            cleanup = () -> {
                cleanup = null;
                handler.removeCallbacks(timeout);
                manager.removeUpdates(listener);
            };
            manager.requestSingleUpdate(provider, listener, Looper.getMainLooper());
        }
    }

    // სერვერი თუ ამბობს, რომ გაზიარება აღარ არის (ან სესია დასრულდა), სამუშაო უქმდება.
    private void send(Location location, String cookie) {
        HttpURLConnection http = null;
        try {
            byte[] body = new JSONObject()
                    .put("lat", location.getLatitude())
                    .put("lon", location.getLongitude())
                    .put("acc", Math.round(location.getAccuracy()))
                    .toString().getBytes(StandardCharsets.UTF_8);
            http = (HttpURLConnection) new URL("https://" + MainActivity.HOST + "/api/location").openConnection();
            http.setConnectTimeout(20000);
            http.setReadTimeout(20000);
            http.setInstanceFollowRedirects(false);
            http.setRequestMethod("POST");
            http.setRequestProperty("Content-Type", "application/json");
            http.setRequestProperty("X-Nubo", "1");
            http.setRequestProperty("Cookie", cookie);
            http.setDoOutput(true);
            try (OutputStream out = http.getOutputStream()) {
                out.write(body);
            }
            int code = http.getResponseCode();
            boolean over = code == 401;
            if (code == 200) {
                try (InputStream in = http.getInputStream(); Scanner reply = new Scanner(in, "UTF-8").useDelimiter("\\A")) {
                    over = reply.hasNext() && !new JSONObject(reply.next()).optBoolean("sharing", true);
                }
            }
            if (over) set(this, 0);
        } catch (IOException | JSONException ignored) {
            // შემდეგ ჯერზე ისევ ვცდით
        } finally {
            if (http != null) http.disconnect();
        }
    }
}
