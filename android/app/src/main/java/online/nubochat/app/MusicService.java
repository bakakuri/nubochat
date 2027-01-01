package online.nubochat.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Base64;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.function.Consumer;

// Nubo მუსიკა: თვითონ დაკვრა საიტშია, სერვისი მხოლოდ აპს აცოცხლებს გამორთულ ეკრანზე,
// აჩვენებს ღილაკებიან შეტყობინებას და ყურსასმენის ღილაკებს საიტს გადასცემს.
public class MusicService extends Service {
    private static final String CHANNEL = "music";
    private static final String STATE = "state";
    private static final int ID = 7200;

    // MainActivity: ბრძანებას საიტს გადასცემს (play, pause, next, prev, stop, noisy).
    static Consumer<String> listener;
    private static MusicService running;
    private static boolean wanted;

    private MediaSession session;
    private PowerManager.WakeLock awake;
    private BroadcastReceiver noisy;
    private AudioManager.OnModeChangedListener calls;
    private String title = "Nubo";
    private String artist = "";
    private Bitmap cover;
    private boolean playing;

    // მხოლოდ მთავარი ნაკადიდან. ცარიელი ტექსტი — მუსიკა დაიხურა.
    static void update(Context context, String json) {
        wanted = !json.isEmpty();
        if (running != null) {
            if (wanted) running.apply(json);
            else running.close();
            return;
        }
        if (!wanted) return;
        Intent intent = new Intent(context, MusicService.class).putExtra(STATE, json);
        try {
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent);
            else context.startService(intent);
        } catch (RuntimeException ignored) {
            // ფონიდან გაშვება ტელეფონმა არ დაუშვა; აპის გახსნისას ჩაირთვება.
        }
    }

    static boolean active() {
        return running != null;
    }

    static void command(String name) {
        if (listener != null && running != null) listener.accept(name);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = this;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Nubo მუსიკა", NotificationManager.IMPORTANCE_LOW);
            channel.setShowBadge(false);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
        session = new MediaSession(this, "NuboMusic");
        session.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                command("play");
            }

            @Override
            public void onPause() {
                command("pause");
            }

            @Override
            public void onSkipToNext() {
                command("next");
            }

            @Override
            public void onSkipToPrevious() {
                command("prev");
            }

            @Override
            public void onStop() {
                command("stop");
            }
        });
        session.setActive(true);
        awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "nubo:music");
        awake.setReferenceCounted(false);
        // ყურსასმენი გამოძვრა: დინამიკში არ უნდა აყვირდეს.
        noisy = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                command("noisy");
            }
        };
        IntentFilter unplugged = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(noisy, unplugged, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(noisy, unplugged);
        // ტელეფონზე დარეკეს ან ზარი დაიწყო.
        if (Build.VERSION.SDK_INT >= 31) {
            calls = mode -> {
                if (mode != AudioManager.MODE_NORMAL) command("noisy");
            };
            getSystemService(AudioManager.class).addOnModeChangedListener(getMainExecutor(), calls);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        running = this;
        String state = intent == null ? null : intent.getStringExtra(STATE);
        if (state != null) read(state);
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(ID, notification());
        } catch (RuntimeException e) {
            close();
            return START_NOT_STICKY;
        }
        String action = intent == null ? null : intent.getAction();
        if (!wanted || intent == null) close();
        else if (action != null) command(action);
        return START_NOT_STICKY;
    }

    // აპი „ბოლო აპებიდან“ მოაშორეს: საიტიც ითიშება, მუსიკაც.
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        close();
    }

    @Override
    public void onDestroy() {
        if (running == this) running = null;
        if (noisy != null) unregisterReceiver(noisy);
        if (Build.VERSION.SDK_INT >= 31 && calls != null) getSystemService(AudioManager.class).removeOnModeChangedListener(calls);
        if (awake.isHeld()) awake.release();
        session.release();
        super.onDestroy();
    }

    private void close() {
        running = null;
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void apply(String json) {
        read(json);
        getSystemService(NotificationManager.class).notify(ID, notification());
    }

    private void read(String json) {
        try {
            JSONObject data = new JSONObject(json);
            String next = data.optString("title", "Nubo");
            if (!next.equals(title)) cover = null;
            title = next;
            artist = data.optString("artist", "");
            playing = data.optBoolean("playing", false);
            String picture = data.optString("cover", "");
            if (!picture.isEmpty()) {
                byte[] bytes = Base64.decode(picture, Base64.DEFAULT);
                cover = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            }
        } catch (JSONException | IllegalArgumentException ignored) {
            // გაფუჭებული მონაცემი: წინა რჩება
        }
        if (playing) awake.acquire(30 * 60 * 1000L);
        else if (awake.isHeld()) awake.release();
        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist);
        if (cover != null) metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cover);
        session.setMetadata(metadata.build());
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                        | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_STOP)
                .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        PlaybackState.PLAYBACK_POSITION_UNKNOWN, playing ? 1f : 0f)
                .build());
    }

    private Notification.Action button(int picture, String label, String action) {
        PendingIntent press = PendingIntent.getService(this, action.hashCode(), new Intent(this, MusicService.class).setAction(action),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Action.Builder(Icon.createWithResource(this, picture), label, press).build();
    }

    private Notification notification() {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        b.setSmallIcon(R.drawable.ic_stat_nubo)
                .setContentTitle(title)
                .setContentText(artist)
                .setShowWhen(false)
                .setOnlyAlertOnce(true)
                .setOngoing(playing)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class)
                        .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
                .addAction(button(android.R.drawable.ic_media_previous, "წინა", "prev"))
                .addAction(playing ? button(android.R.drawable.ic_media_pause, "პაუზა", "pause")
                        : button(android.R.drawable.ic_media_play, "დაკვრა", "play"))
                .addAction(button(android.R.drawable.ic_media_next, "შემდეგი", "next"))
                .addAction(button(android.R.drawable.ic_menu_close_clear_cancel, "დახურვა", "stop"))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2));
        if (cover != null) b.setLargeIcon(cover);
        return b.build();
    }
}
