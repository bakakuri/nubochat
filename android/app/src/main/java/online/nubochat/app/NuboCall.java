package online.nubochat.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Person;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

import java.util.Map;

// შემომავალი ზარი დახურულ აპზე: რეკავს, ვიბრირებს და დაბლოკილ ეკრანზეც ჩნდება.
final class NuboCall {
    static final String CHANNEL = "calls";
    private static final long[] VIBRATION = {0, 900, 700, 900, 700};
    private static final long RING_MS = 45000;

    // „პასუხი“ დააჭირეს: საიტი ამ ზარს უპასუხებს, როგორც კი გაიხსნება.
    private static long answerId;
    private static long answerAt;

    private NuboCall() {
    }

    static synchronized void answer(long id) {
        answerId = id;
        answerAt = System.currentTimeMillis();
    }

    static synchronized long pending() {
        return System.currentTimeMillis() - answerAt < RING_MS ? answerId : 0;
    }

    static synchronized void answered() {
        answerId = 0;
    }

    static void createChannel(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL, "ზარები", NotificationManager.IMPORTANCE_HIGH);
        channel.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        channel.enableVibration(true);
        channel.setVibrationPattern(VIBRATION);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    static boolean validId(String id) {
        return id != null && id.matches("[0-9]{1,15}");
    }

    static void ring(Context context, Map<String, String> data, String title, String body) {
        String id = data.get("call");
        if (!validId(id)) return;
        boolean video = "1".equals(data.get("video"));
        Intent screen = intent(context, "ring", id, title, body, data);
        Intent answer = intent(context, "answer", id, title, body, data);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent show = PendingIntent.getActivity(context, 0, screen, flags);
        PendingIntent yes = PendingIntent.getActivity(context, 0, answer, flags);
        PendingIntent no = PendingIntent.getBroadcast(context, 0, new Intent(context, NuboActions.class)
                .setAction("decline").setData(Uri.parse("nubo://call/" + id + "/decline")).putExtra("call", id), flags);

        NotificationManager manager = context.getSystemService(NotificationManager.class);
        // ახალი სტილი (დიდი მწვანე და წითელი ღილაკები) ყველა ტელეფონზე არ გადის — მაშინ ჩვეულებრივი.
        if (Build.VERSION.SDK_INT >= 31) {
            try {
                Notification.Builder b = base(context, title, body, show);
                Person caller = new Person.Builder().setName(title).setImportant(true).build();
                b.setStyle(Notification.CallStyle.forIncomingCall(caller, no, yes).setIsVideo(video));
                manager.notify("call-" + id, 1, insist(b.build()));
                return;
            } catch (RuntimeException ignored) {
            }
        }
        Notification.Builder b = base(context, title, body, show);
        b.addAction(new Notification.Action.Builder(R.drawable.ic_stat_nubo, data.get("decline"), no).build());
        b.addAction(new Notification.Action.Builder(R.drawable.ic_stat_nubo, data.get("answer"), yes).build());
        manager.notify("call-" + id, 1, insist(b.build()));
    }

    private static Notification.Builder base(Context context, String title, String body, PendingIntent show) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(context, CHANNEL) : new Notification.Builder(context);
        b.setSmallIcon(R.drawable.ic_stat_nubo)
                .setContentTitle(title)
                .setContentText(body)
                .setCategory(Notification.CATEGORY_CALL)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setContentIntent(show)
                .setFullScreenIntent(show, true);
        if (Build.VERSION.SDK_INT >= 26) {
            b.setTimeoutAfter(RING_MS);
        } else {
            b.setPriority(Notification.PRIORITY_MAX).setVibrate(VIBRATION)
                    .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE));
        }
        return b;
    }

    // ზარის ხმა მეორდება, სანამ არ უპასუხებ ან არ შეწყდება.
    private static Notification insist(Notification n) {
        n.flags |= Notification.FLAG_INSISTENT;
        return n;
    }

    private static Intent intent(Context context, String what, String id, String title, String body, Map<String, String> data) {
        return new Intent(context, CallActivity.class)
                .setAction(what)
                .setData(Uri.parse("nubo://call/" + id + "/" + what))
                .putExtra("call", id)
                .putExtra("title", title)
                .putExtra("body", body)
                .putExtra("answer", data.get("answer"))
                .putExtra("decline", data.get("decline"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    static void stop(Context context, String id) {
        context.getSystemService(NotificationManager.class).cancel("call-" + id, 1);
        CallActivity.close(id);
    }
}
