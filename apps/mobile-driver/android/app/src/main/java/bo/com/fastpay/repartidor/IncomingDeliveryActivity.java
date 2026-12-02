package bo.com.fastpay.repartidor;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * "Incoming delivery" screen shown over the lock screen (full-screen intent): turns the screen on,
 * rings and vibrates for up to 30 s. "Ver entrega" unlocks and opens the app on the delivery;
 * "Más tarde" silences it and leaves the notification in the shade.
 */
public class IncomingDeliveryActivity extends Activity {

    private static final long RING_MS = 30_000;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private MediaPlayer player;
    private Vibrator vibrator;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        render();
        startAlert();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        render();
        startAlert();
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private void render() {
        Bundle extras = getIntent().getExtras() != null ? getIntent().getExtras() : new Bundle();
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setPadding(dp(24), dp(48), dp(24), dp(32));
        root.setBackgroundColor(Color.parseColor("#0234B4"));

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher_round);
        root.addView(logo, new LinearLayout.LayoutParams(dp(96), dp(96)));

        TextView title = new TextView(this);
        title.setText(extras.getString("title", "Nuevo envío asignado"));
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        title.setPadding(0, dp(24), 0, dp(12));
        root.addView(title);

        TextView body = new TextView(this);
        body.setText(extras.getString("body", ""));
        body.setTextColor(Color.parseColor("#E6ECFF"));
        body.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        body.setGravity(Gravity.CENTER);
        body.setLineSpacing(0, 1.2f);
        root.addView(body);

        LinearLayout.LayoutParams wide = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(60));
        wide.topMargin = dp(36);
        Button open = button("Ver entrega", Color.parseColor("#E11D2D"), Color.WHITE);
        open.setOnClickListener(v -> openDelivery());
        root.addView(open, wide);

        LinearLayout.LayoutParams wide2 = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(56));
        wide2.topMargin = dp(12);
        Button later = button("Más tarde", Color.TRANSPARENT, Color.WHITE);
        later.setOnClickListener(v -> { stopAlert(); finish(); });
        root.addView(later, wide2);

        setContentView(root);
    }

    private Button button(String text, int bg, int fg) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextColor(fg);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable shape = new GradientDrawable();
        shape.setCornerRadius(dp(14));
        shape.setColor(bg);
        if (bg == Color.TRANSPARENT) shape.setStroke(dp(2), Color.WHITE);
        b.setBackground(shape);
        return b;
    }

    private void startAlert() {
        stopAlert();
        try {
            Uri tone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            if (tone == null) tone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            player = new MediaPlayer();
            player.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            player.setDataSource(this, tone);
            player.setLooping(true);
            player.prepare();
            player.start();
        } catch (Exception ignored) {
            player = null;
        }
        vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        if (vibrator != null) {
            long[] pattern = {0, 600, 400, 600, 1200};
            if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
            else vibrator.vibrate(pattern, 0);
        }
        handler.postDelayed(this::stopAlert, RING_MS);
    }

    private void stopAlert() {
        handler.removeCallbacksAndMessages(null);
        if (player != null) {
            try { player.stop(); } catch (Exception ignored) { }
            player.release();
            player = null;
        }
        if (vibrator != null) vibrator.cancel();
    }

    private void openDelivery() {
        stopAlert();
        Bundle extras = getIntent().getExtras() != null ? new Bundle(getIntent().getExtras()) : new Bundle();
        String tag = extras.getString(DeliveryAlerts.EXTRA_TAG);
        extras.remove(DeliveryAlerts.EXTRA_TAG);
        Runnable go = () -> {
            DeliveryAlerts.cancel(this, tag);
            startActivity(DeliveryAlerts.tapIntent(this, extras));
            finish();
        };
        KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && km != null && km.isKeyguardLocked()) {
            km.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
                @Override public void onDismissSucceeded() { go.run(); }
            });
        } else {
            go.run();
        }
    }

    @Override
    protected void onDestroy() {
        stopAlert();
        super.onDestroy();
    }
}
