package online.nubochat.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.CookieManager;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;

// ტელეფონის შეტყობინება ღილაკებით. ტექსტი Google-ის გავლით არ მოდის:
// ტელეფონი მას პირდაპირ ჩვენი სერვერიდან კითხულობს.
public class NuboMessaging extends FirebaseMessagingService {
    static final String SITE = "https://nubochat.online";
    static final String CHANNEL = "messages";
    static final String REPLY_KEY = "text";

    @Override
    public void onMessageReceived(RemoteMessage message) {
        handle(this, message.getData());
    }

    // იგივე მონაცემები Google-იდანაც მოდის და პირდაპირი კავშირიდანაც (DirectService).
    static void handle(Context context, Map<String, String> data) {
        String chat = data.get("chat");
        String title = data.get("title");
        String type = data.get("type");
        String call = data.get("call");
        if ("call-end".equals(type)) {
            if (NuboCall.validId(call)) ended(context, call, chat, title, data);
            return;
        }
        // შემოწმების შეტყობინება ღია აპზეც ჩანს.
        boolean test = "1".equals(data.get("test")) || "0".equals(call);
        if (!validChat(chat) || title == null || (MainActivity.visible && !test)) return;
        String body = data.get("body");
        // აპი ჩაკეტილია: წერილის ტექსტს არ ვაჩენთ.
        boolean locked = context.getSharedPreferences("lock", Context.MODE_PRIVATE).getBoolean("on", false);
        if ("call".equals(type)) {
            NuboCall.ring(context, data, title, body == null ? "" : body);
            return;
        }
        if (data.containsKey("reply") && !locked) {
            String text = fetchText(chat, data.get("id"));
            if (text != null) {
                String sender = data.get("sender");
                body = chat.startsWith("g") && sender != null ? sender + ": " + text : text;
            }
        }
        show(context, chat, title, body == null ? "" : body, data);
    }

    // ზარი შეწყდა ან სხვაგან უპასუხეს: რეკვა ჩერდება; უპასუხოზე რჩება „გამოტოვებული“.
    private static void ended(Context context, String call, String chat, String title, Map<String, String> data) {
        NuboCall.stop(context, call);
        if (!"1".equals(data.get("missed")) || !validChat(chat) || title == null || MainActivity.visible) return;
        Intent open = new Intent(context, MainActivity.class)
                .setData(Uri.parse("nubo://chat/" + chat))
                .putExtra("chat", chat)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification.Builder b = builder(context)
                .setContentTitle(title)
                .setContentText(data.get("body"))
                .setContentIntent(PendingIntent.getActivity(context, 0, open,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_MISSED_CALL);
        context.getSystemService(NotificationManager.class).notify("missed-" + chat, 0, b.build());
    }

    static boolean validChat(String chat) {
        return chat != null && chat.matches("g?[0-9]{1,12}");
    }

    static void cancel(Context context, String chat) {
        context.getSystemService(NotificationManager.class).cancel("chat-" + chat, 0);
    }

    static Notification.Builder builder(Context context) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(context, CHANNEL) : new Notification.Builder(context);
        b.setSmallIcon(R.drawable.ic_stat_nubo);
        return b;
    }

    private static void show(Context context, String chat, String title, String body, Map<String, String> data) {
        Intent open = new Intent(context, MainActivity.class)
                .setData(Uri.parse("nubo://chat/" + chat))
                .putExtra("chat", chat)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent content = PendingIntent.getActivity(context, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        // დაბლოკილ ეკრანზე (თუ ტელეფონი შიგთავსს მალავს) ტექსტი არ ჩანს.
        Notification hidden = builder(context).setContentTitle(title).setContentText(data.get("generic")).build();
        Notification.Builder b = builder(context)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(content)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_MESSAGE)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(hidden);
        if (Build.VERSION.SDK_INT < 26) {
            b.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        }

        if (data.containsKey("reply")) {
            RemoteInput input = new RemoteInput.Builder(REPLY_KEY).setLabel(data.get("hint")).build();
            b.addAction(new Notification.Action.Builder(R.drawable.ic_stat_nubo, data.get("reply"),
                    action(context, chat, "reply", data)).addRemoteInput(input).build());
            b.addAction(new Notification.Action.Builder(R.drawable.ic_stat_nubo, data.get("read"),
                    action(context, chat, "read", data)).build());
            b.addAction(new Notification.Action.Builder(R.drawable.ic_stat_nubo, data.get("mute"),
                    action(context, chat, "mute", data)).build());
        }
        context.getSystemService(NotificationManager.class).notify("chat-" + chat, 0, b.build());
    }

    private static PendingIntent action(Context context, String chat, String what, Map<String, String> data) {
        Bundle extra = new Bundle();
        extra.putString("chat", chat);
        extra.putString("title", data.get("title"));
        extra.putString("failed", data.get("failed"));
        extra.putString("test", data.get("test"));
        Intent intent = new Intent(context, NuboActions.class)
                .setAction(what)
                .setData(Uri.parse("nubo://chat/" + chat + "/" + what))
                .putExtras(extra);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        // პასუხის ველს სისტემა ამატებს, ამიტომ ის ცვლადი უნდა იყოს.
        if ("reply".equals(what)) {
            if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
        } else {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(context, 0, intent, flags);
    }

    private static String fetchText(String chat, String id) {
        if (id == null) return null;
        try {
            String query = chat.startsWith("g") ? "group=" + chat.substring(1) : "with=" + chat;
            JSONArray messages = new JSONObject(request("/api/messages?" + query, null)).getJSONArray("messages");
            for (int i = messages.length() - 1; i >= 0; i--) {
                JSONObject m = messages.getJSONObject(i);
                if (!id.equals(String.valueOf(m.optLong("id")))) continue;
                String body = m.optString("body", "");
                return body.isEmpty() || !m.isNull("file") ? null : body;
            }
        } catch (IOException | JSONException e) {
            return null; // ზოგადი წარწერა დარჩება
        }
        return null;
    }

    // მოთხოვნა შენი შესვლის სესიით (იგივე cookie, რაც აპშია).
    static String request(String path, JSONObject post) throws IOException {
        String cookie = CookieManager.getInstance().getCookie(SITE + "/");
        if (cookie == null) throw new IOException("no session");
        HttpURLConnection c = (HttpURLConnection) new URL(SITE + path).openConnection();
        try {
            c.setConnectTimeout(5000);
            c.setReadTimeout(5000);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Cookie", cookie);
            if (post != null) {
                c.setRequestMethod("POST");
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                c.setRequestProperty("X-Nubo", "1");
                try (OutputStream out = c.getOutputStream()) {
                    out.write(post.toString().getBytes(StandardCharsets.UTF_8));
                }
            }
            if (c.getResponseCode() != 200) throw new IOException("status " + c.getResponseCode());
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] part = new byte[8192];
                for (int n; (n = in.read(part)) > 0; ) all.write(part, 0, n);
            }
            return new String(all.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            c.disconnect();
        }
    }
}
