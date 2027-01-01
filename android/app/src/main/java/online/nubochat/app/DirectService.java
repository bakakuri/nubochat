package online.nubochat.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.webkit.CookieManager;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

// როცა Google push-ის მისამართს ვერ გვაძლევს, აპი სერვერთან ღია კავშირს ინახავს და
// შეტყობინებებს და ზარებს იქიდან იღებს. ამ დროს ზოლში მუდმივი პატარა წარწერა ჩანს.
public class DirectService extends Service {
    private static final String STORE = "direct";
    private static final String ON = "on";
    private static final String LAST = "last";
    private static final String CHANNEL = "direct";
    private static final int ID = 7100;

    private volatile boolean running;
    private volatile HttpURLConnection current;
    private Thread thread;
    private ConnectivityManager.NetworkCallback network;

    private static SharedPreferences store(Context context) {
        return context.getSharedPreferences(STORE, Context.MODE_PRIVATE);
    }

    static boolean on(Context context) {
        return store(context).getBoolean(ON, false);
    }

    static void set(Context context, boolean on) {
        store(context).edit().putBoolean(ON, on).apply();
        if (on) start(context);
        else context.stopService(new Intent(context, DirectService.class));
    }

    static void start(Context context) {
        Intent intent = new Intent(context, DirectService.class);
        try {
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent);
            else context.startService(intent);
        } catch (RuntimeException ignored) {
            // ტელეფონმა ფონიდან გაშვება არ დაუშვა; აპის გახსნისას ჩაირთვება.
        }
    }

    // ტელეფონის გადატვირთვის ან აპის განახლების მერე.
    public static class Restart extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (on(context)) start(context);
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(ID, ongoing(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(ID, ongoing());
        } catch (RuntimeException e) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!on(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (thread == null) {
            running = true;
            thread = new Thread(this::listen, "nubo-direct");
            thread.start();
            // ქსელი შეიცვალა (Wi-Fi ↔ მობილური): ძველი კავშირი მკვდარია.
            network = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network n) {
                    drop();
                }
            };
            getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(network);
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        if (network != null) getSystemService(ConnectivityManager.class).unregisterNetworkCallback(network);
        if (thread != null) thread.interrupt();
        drop();
        super.onDestroy();
    }

    private void drop() {
        HttpURLConnection c = current;
        if (c != null) new Thread(c::disconnect).start();
    }

    private Notification ongoing() {
        if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager.class).createNotificationChannel(
                    new NotificationChannel(CHANNEL, "პირდაპირი კავშირი", NotificationManager.IMPORTANCE_LOW));
        }
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        return b.setSmallIcon(R.drawable.ic_stat_nubo)
                .setContentTitle("Nubo")
                .setContentText("შეტყობინებებისთვის დაკავშირებულია")
                .setOngoing(true)
                .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class),
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
                .build();
    }

    private void listen() {
        long wait = 2000;
        PowerManager.WakeLock awake = getSystemService(PowerManager.class)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "nubo:direct");
        awake.setReferenceCounted(false);
        while (running) {
            try {
                String cookie = CookieManager.getInstance().getCookie(NuboMessaging.SITE + "/");
                if (cookie == null) throw new IOException("no session");
                HttpURLConnection c = (HttpURLConnection) new URL(NuboMessaging.SITE
                        + "/api/push/stream?last=" + store(this).getLong(LAST, 0)).openConnection();
                current = c;
                c.setConnectTimeout(15000);
                c.setReadTimeout(110000); // სერვერი ყოველ 50 წამში გვეხმიანება
                c.setInstanceFollowRedirects(false);
                c.setRequestProperty("Cookie", cookie);
                int status = c.getResponseCode();
                if (status == 401 || status == 403 || status == 410) {
                    set(this, false); // გამოსულია ან Google უკვე მუშაობს
                    return;
                }
                if (status != 200) throw new IOException("status " + status);
                try (BufferedReader in = new BufferedReader(
                        new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
                    for (String line; running && (line = in.readLine()) != null; ) {
                        wait = 2000;
                        if (!line.startsWith("data: ")) continue;
                        awake.acquire(20000);
                        try {
                            deliver(new JSONObject(line.substring(6)));
                        } catch (JSONException | RuntimeException ignored) {
                            // ერთი გაფუჭებული შეტყობინება კავშირს არ წყვეტს
                        } finally {
                            awake.release();
                        }
                    }
                }
            } catch (IOException | RuntimeException ignored) {
                // ინტერნეტი გაწყდა: ცოტა ხანში თავიდან
            } finally {
                current = null;
            }
            try {
                Thread.sleep(wait);
            } catch (InterruptedException e) {
                return;
            }
            wait = Math.min(wait * 2, 60000);
        }
    }

    private void deliver(JSONObject item) throws JSONException {
        JSONObject json = item.getJSONObject("data");
        Map<String, String> data = new HashMap<>();
        for (Iterator<String> keys = json.keys(); keys.hasNext(); ) {
            String key = keys.next();
            data.put(key, json.getString(key));
        }
        store(this).edit().putLong(LAST, item.getLong("id")).apply();
        NuboMessaging.handle(this, data);
    }
}
