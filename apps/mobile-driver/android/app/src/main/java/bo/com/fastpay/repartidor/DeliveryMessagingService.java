package bo.com.fastpay.repartidor;

import androidx.annotation.NonNull;

import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

/**
 * Replaces the push plugin's service (see AndroidManifest): the plugin still gets every message and
 * token (super), and data-only notices from the API are shown by {@link DeliveryAlerts}.
 */
public class DeliveryMessagingService extends MessagingService {

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        if (remoteMessage.getNotification() == null && remoteMessage.getData().containsKey("title")) {
            DeliveryAlerts.show(this, remoteMessage.getMessageId(), remoteMessage.getData());
        }
    }
}
