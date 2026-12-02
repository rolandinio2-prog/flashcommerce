package bo.com.fastpay.repartidor;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;

import java.util.Map;

/**
 * M2: a new delivery for the driver is shown like an incoming call. The API sends a data-only FCM
 * message (so this code runs even with the app closed); this builds the notification with a
 * full-screen intent that turns the screen on and shows {@link IncomingDeliveryActivity} over the
 * lock screen. Tapping it opens the app on that delivery: the extras mimic an FCM tap
 * ("google.message_id" + data) so the Capacitor push plugin reports pushNotificationActionPerformed.
 */
final class DeliveryAlerts {

    static final String CHANNEL_ID = "deliveries_v2";
    static final String EXTRA_TAG = "fastpay.tag";

    private DeliveryAlerts() {}

    /** Same channel the web layer creates (Android keeps the first definition). */
    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Envíos asignados", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Avisos de envíos nuevos para aceptar");
        channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        channel.enableVibration(true);
        channel.enableLights(true);
        channel.setLightColor(Color.parseColor("#0234B4"));
        nm.createNotificationChannel(channel);
    }

    static boolean canUseFullScreen(Context context) {
        if (Build.VERSION.SDK_INT < 34) return true;
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        return nm != null && nm.canUseFullScreenIntent();
    }

    /** Opens the app as if the notification had been tapped (handled by the push plugin). */
    static Intent tapIntent(Context context, Bundle data) {
        Intent open = new Intent(context, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        open.putExtras(data);
        if (!open.hasExtra("google.message_id")) open.putExtra("google.message_id", "fastpay-" + System.currentTimeMillis());
        return open;
    }

    static int notificationId(String tag) {
        return tag == null ? 1 : (tag.hashCode() & 0x7fffffff);
    }

    static void show(Context context, String messageId, Map<String, String> data) {
        String title = data.get("title");
        if (title == null || title.isEmpty()) return;
        String body = data.containsKey("body") ? data.get("body") : "";
        String tag = data.containsKey("tag") ? data.get("tag") : "fastpay";

        Bundle extras = new Bundle();
        for (Map.Entry<String, String> e : data.entrySet()) extras.putString(e.getKey(), e.getValue());
        extras.putString("google.message_id", messageId != null ? messageId : "fastpay-" + System.currentTimeMillis());

        ensureChannel(context);
        int id = notificationId(tag);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent open = PendingIntent.getActivity(context, id, tapIntent(context, extras), flags);

        Intent incoming = new Intent(context, IncomingDeliveryActivity.class);
        incoming.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
        incoming.putExtras(extras);
        incoming.putExtra(EXTRA_TAG, tag);
        PendingIntent fullScreen = PendingIntent.getActivity(context, id + 1, incoming, flags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_fastpay)
            .setColor(Color.parseColor("#0234B4"))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setContentIntent(open)
            .setFullScreenIntent(fullScreen, true);

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        nm.notify(tag, id, builder.build());

        // Without the full-screen permission the notice would wait on a dark screen: light it briefly.
        if (!canUseFullScreen(context)) wakeScreen(context);
    }

    @SuppressWarnings("deprecation")
    private static void wakeScreen(Context context) {
        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        if (pm == null || pm.isInteractive()) return;
        PowerManager.WakeLock lock = pm.newWakeLock(
            PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE,
            "fastpay:delivery-alert");
        lock.acquire(8000);
    }

    static void cancel(Context context, String tag) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(tag, notificationId(tag));
    }
}
