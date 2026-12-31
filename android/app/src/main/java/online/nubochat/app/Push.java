package online.nubochat.app;

import android.content.Context;
import android.content.SharedPreferences;

import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;

import org.json.JSONException;
import org.json.JSONObject;

// Firebase-ის პარამეტრები სერვერიდან მოდის და ტელეფონში ინახება,
// ამიტომ google-services.json APK-ში არ იდება.
final class Push {
    private static final String STORE = "push";
    private static final String KEY = "config";

    private Push() {
    }

    static boolean configure(Context context, String config) {
        context.getSharedPreferences(STORE, Context.MODE_PRIVATE).edit().putString(KEY, config).apply();
        return start(context);
    }

    static boolean start(Context context) {
        if (!FirebaseApp.getApps(context).isEmpty()) return true;
        SharedPreferences store = context.getSharedPreferences(STORE, Context.MODE_PRIVATE);
        String saved = store.getString(KEY, null);
        if (saved == null) return false;
        try {
            JSONObject c = new JSONObject(saved);
            FirebaseApp.initializeApp(context.getApplicationContext(), new FirebaseOptions.Builder()
                    .setApiKey(c.getString("apiKey"))
                    .setApplicationId(c.getString("appId"))
                    .setProjectId(c.getString("projectId"))
                    .setGcmSenderId(c.getString("senderId"))
                    .build());
            return true;
        } catch (JSONException | IllegalArgumentException e) {
            store.edit().remove(KEY).apply();
            return false;
        }
    }
}
