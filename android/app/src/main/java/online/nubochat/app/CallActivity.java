package online.nubochat.app;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.lang.ref.WeakReference;

// შემომავალი ზარის ეკრანი: დაბლოკილ ტელეფონზეც ჩანს. პასუხი მთავარ აპს გადაეცემა.
public class CallActivity extends Activity {
    private static WeakReference<CallActivity> current = new WeakReference<>(null);
    private String id;

    static void close(String call) {
        new Handler(Looper.getMainLooper()).post(() -> {
            CallActivity open = current.get();
            if (open != null && call.equals(open.id)) open.finish();
        });
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        handle(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handle(intent);
    }

    private void handle(Intent intent) {
        id = intent.getStringExtra("call");
        if (!NuboCall.validId(id)) {
            finish();
            return;
        }
        current = new WeakReference<>(this);
        if ("answer".equals(intent.getAction())) {
            answer();
            return;
        }
        draw(intent);
        new Handler(Looper.getMainLooper()).postDelayed(this::finish, 45000);
    }

    private void draw(Intent intent) {
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setGravity(Gravity.CENTER_HORIZONTAL);
        page.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[] {Color.parseColor("#6D4AFF"), Color.parseColor("#15142B")}));
        page.setPadding(dp(24), dp(96), dp(24), dp(56));

        String name = intent.getStringExtra("title");
        TextView face = text(name == null || name.isEmpty() ? "N" : name.substring(0, name.offsetByCodePoints(0, 1)), 44, Color.parseColor("#6D4AFF"));
        face.setGravity(Gravity.CENTER);
        face.setBackground(oval(Color.WHITE));
        page.addView(face, new LinearLayout.LayoutParams(dp(112), dp(112)));
        TextView who = text(name, 30, Color.WHITE);
        who.setTypeface(Typeface.DEFAULT_BOLD);
        who.setPadding(0, dp(24), 0, dp(8));
        page.addView(who);
        page.addView(text(intent.getStringExtra("body"), 17, Color.parseColor("#D9D4FF")));

        page.addView(new View(this), new LinearLayout.LayoutParams(1, 0, 1));

        LinearLayout row = new LinearLayout(this);
        row.addView(button("✕", intent.getStringExtra("decline"), "#FF4D5E", v -> decline()),
                new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        row.addView(button("✆", intent.getStringExtra("answer"), "#22C55E", v -> answer()),
                new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        page.addView(row, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT));
        setContentView(page);
    }

    private View button(String sign, String label, String color, View.OnClickListener tap) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView round = text(sign, 32, Color.WHITE);
        round.setGravity(Gravity.CENTER);
        round.setBackground(oval(Color.parseColor(color)));
        round.setContentDescription(label);
        round.setOnClickListener(tap);
        box.addView(round, new LinearLayout.LayoutParams(dp(76), dp(76)));
        TextView under = text(label, 14, Color.WHITE);
        under.setPadding(0, dp(10), 0, 0);
        box.addView(under);
        return box;
    }

    private TextView text(String value, int size, int color) {
        TextView t = new TextView(this);
        t.setText(value);
        t.setTextSize(size);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        return t;
    }

    private static GradientDrawable oval(int color) {
        GradientDrawable d = new GradientDrawable();
        d.setShape(GradientDrawable.OVAL);
        d.setColor(color);
        return d;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void answer() {
        long call = Long.parseLong(id);
        NuboCall.answer(call);
        NuboCall.stop(this, id);
        // ნამდვილ ზარს დაბლოკილ ეკრანზეც უპასუხებ; შემოწმების ზარზე აპის სანახავად ტელეფონი იხსნება.
        if (Build.VERSION.SDK_INT >= 26 && call == 0) {
            getSystemService(KeyguardManager.class).requestDismissKeyguard(this, null);
        }
        startActivity(new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        finish();
    }

    private void decline() {
        sendBroadcast(new Intent(this, NuboActions.class).setAction("decline").putExtra("call", id));
        finish();
    }
}
