package bo.com.fastpay.repartidor;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.PowerManager;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * M1: some phones (Xiaomi, Samsung, Huawei) stop the delivery GPS service even with its notification
 * unless the app is excluded from battery optimization. It asks Android for the exemption directly (a system
 * "Permitir / Rechazar" dialog, REQUEST_IGNORE_BATTERY_OPTIMIZATIONS — allowed for live delivery tracking);
 * if a phone does not offer that dialog, it opens this app's info screen (Batería → Sin restricciones).
 */
@CapacitorPlugin(name = "BatteryOptimization")
public class BatteryOptimizationPlugin extends Plugin {

    @PluginMethod
    public void isIgnoring(PluginCall call) {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        JSObject ret = new JSObject();
        ret.put("ignoring", pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        call.resolve(ret);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Uri app = Uri.parse("package:" + getContext().getPackageName());
        Intent[] tries = {
            new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, app),
            new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app),
            new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
        };
        for (Intent intent : tries) {
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                call.resolve();
                return;
            } catch (Exception ignored) {
                // next option
            }
        }
        call.reject("No se pudo abrir la configuración de batería");
    }

    /** M2: Android 14+ asks the user to allow full-screen notices (the "incoming delivery" screen). */
    @PluginMethod
    public void canUseFullScreen(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("allowed", DeliveryAlerts.canUseFullScreen(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void openFullScreenSettings(PluginCall call) {
        Uri app = Uri.parse("package:" + getContext().getPackageName());
        Intent[] tries = {
            new Intent("android.settings.MANAGE_APP_USE_FULL_SCREEN_INTENT", app),
            new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app),
        };
        for (Intent intent : tries) {
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                call.resolve();
                return;
            } catch (Exception ignored) {
                // next option
            }
        }
        call.reject("No se pudo abrir la configuración de avisos");
    }
}
