package online.nubochat.app;

import android.app.Application;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.os.Build;

public class NuboApplication extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager.class).createNotificationChannel(
                    new NotificationChannel("messages", "შეტყობინებები", NotificationManager.IMPORTANCE_HIGH));
        }
        NuboCall.createChannel(this);
        // დახურულ აპზე შეტყობინება რომ მოვიდეს, Firebase აქვე უნდა ჩაირთოს.
        Push.start(this);
    }
}
