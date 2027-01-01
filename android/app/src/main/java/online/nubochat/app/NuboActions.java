package online.nubochat.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.RemoteInput;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;

// შეტყობინების ღილაკები: აპის გახსნის გარეშე.
public class NuboActions extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String what = intent.getAction();
        String chat = intent.getStringExtra("chat");
        if ("decline".equals(what)) {
            decline(context, intent.getStringExtra("call"));
            return;
        }
        if (what == null || !NuboMessaging.validChat(chat)) return;
        Bundle input = RemoteInput.getResultsFromIntent(intent);
        CharSequence typed = input == null ? null : input.getCharSequence(NuboMessaging.REPLY_KEY);
        String text = typed == null ? "" : typed.toString().trim();
        // შემოწმების შეტყობინება: ღილაკი მუშაობს, სერვერზე არაფერი იგზავნება.
        if ("1".equals(intent.getStringExtra("test"))) {
            done(context, chat, intent.getStringExtra("title"), "✓ " + what);
            return;
        }

        PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                boolean group = chat.startsWith("g");
                long id = Long.parseLong(group ? chat.substring(1) : chat);
                if ("reply".equals(what)) {
                    if (text.isEmpty()) return;
                    NuboMessaging.request("/api/messages", new JSONObject().put(group ? "group" : "to", id).put("body", text));
                    NuboMessaging.request("/api/read", new JSONObject().put(group ? "group" : "with", id));
                    done(context, chat, intent.getStringExtra("title"), "✓ " + text);
                } else if ("read".equals(what)) {
                    NuboMessaging.request("/api/read", new JSONObject().put(group ? "group" : "with", id));
                    NuboMessaging.cancel(context, chat);
                } else if ("mute".equals(what)) {
                    NuboMessaging.request("/api/chat-prefs",
                            new JSONObject().put(group ? "group" : "with", id).put("muted", true).put("hours", 8));
                    NuboMessaging.cancel(context, chat);
                }
            } catch (IOException | JSONException | NumberFormatException e) {
                done(context, chat, intent.getStringExtra("title"), "✕ " + intent.getStringExtra("failed"));
            } finally {
                pending.finish();
            }
        }).start();
    }

    // ზარის უარყოფა აპის გახსნის გარეშე.
    private void decline(Context context, String call) {
        if (!NuboCall.validId(call)) return;
        NuboCall.stop(context, call);
        long id = Long.parseLong(call);
        if (id == 0) return; // შემოწმების ზარი
        PendingResult pending = goAsync();
        new Thread(() -> {
            try {
                NuboMessaging.request("/api/call/end", new JSONObject().put("id", id).put("cid", "phonedecline"));
            } catch (IOException | JSONException ignored) {
                // კავშირი არ არის: ზარი 45 წამში თავისით დასრულდება.
            } finally {
                pending.finish();
            }
        }).start();
    }

    // პასუხის შემდეგ შეტყობინება უნდა განახლდეს, თორემ ტელეფონი „იგზავნებას“ აჩვენებს.
    private static void done(Context context, String chat, String title, String line) {
        Notification.Builder b = NuboMessaging.builder(context)
                .setContentTitle(title)
                .setContentText(line)
                .setOnlyAlertOnce(true)
                .setAutoCancel(true);
        if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(line.startsWith("✓") ? 3000 : 20000);
        context.getSystemService(NotificationManager.class).notify("chat-" + chat, 0, b.build());
    }
}
