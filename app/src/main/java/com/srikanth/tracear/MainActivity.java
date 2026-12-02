package com.srikanth.tracear;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.opengl.GLSurfaceView;
import android.os.Bundle;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;

import com.google.ar.core.ArCoreApk;
import com.google.ar.core.Config;
import com.google.ar.core.Session;

import java.io.InputStream;

public class MainActivity extends Activity {

    private static final int REQ_CAMERA = 1;
    private static final int REQ_IMAGE = 2;

    private GLSurfaceView glView;
    private ArRenderer renderer;
    private Session session;
    private boolean installRequested = false;

    private TextView status;
    private Button lockBtn, lineBtn;
    private Bitmap original, lineArt;
    private boolean lineMode = false;

    private volatile boolean geometryChanged = false;
    private volatile int viewW, viewH;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        FrameLayout root = new FrameLayout(this);
        glView = new GLSurfaceView(this);
        glView.setPreserveEGLContextOnPause(true);
        glView.setEGLContextClientVersion(2);
        glView.setEGLConfigChooser(8, 8, 8, 8, 16, 0);
        renderer = new ArRenderer(this, text -> runOnUiThread(() -> status.setText(text)));
        glView.setRenderer(renderer);
        glView.setRenderMode(GLSurfaceView.RENDERMODE_CONTINUOUSLY);
        glView.setOnTouchListener((v, e) -> {
            if (e.getAction() == MotionEvent.ACTION_UP) {
                if (renderer.locked) {
                    toast("Unlock to move the sketch");
                } else {
                    renderer.taps.offer(MotionEvent.obtain(e));
                }
            }
            return true;
        });
        root.addView(glView);

        // Top: status line
        status = new TextView(this);
        status.setTextColor(Color.WHITE);
        status.setTextSize(15);
        status.setPadding(dp(16), dp(36), dp(16), dp(14));
        status.setBackgroundColor(0x99000000);
        status.setText("Starting camera…");
        root.addView(status, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));

        // Bottom: sliders and buttons
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(12), dp(10), dp(12), dp(20));
        panel.setBackgroundColor(0xAA000000);

        panel.addView(slider("See-through", 50, 100, p -> renderer.opacity = 0.1f + p / 100f * 0.9f));
        panel.addView(slider("Size", 25, 100, p -> renderer.sizeMeters = 0.1f + p / 100f * 1.9f));
        panel.addView(slider("Rotate", 50, 100, p -> renderer.rotationDeg = (p - 50) * 3.6f));

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setPadding(0, dp(8), 0, 0);
        Button pick = button("Image", v -> pickImage());
        lineBtn = button("Line art", v -> toggleLineArt());
        lockBtn = button("Lock", v -> toggleLock());
        Button reset = button("Remove", v -> {
            renderer.clearRequested = true;
            if (renderer.locked) toggleLock();
        });
        for (Button b : new Button[]{pick, lineBtn, lockBtn, reset}) {
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(48), 1f);
            lp.setMargins(dp(4), 0, dp(4), 0);
            row.addView(b, lp);
        }
        panel.addView(row);
        root.addView(panel, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));

        setContentView(root);
    }

    // ---------- AR session lifecycle ----------
    @Override
    protected void onResume() {
        super.onResume();
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
            return;
        }
        if (session == null) {
            try {
                ArCoreApk.InstallStatus st = ArCoreApk.getInstance().requestInstall(this, !installRequested);
                if (st == ArCoreApk.InstallStatus.INSTALL_REQUESTED) {
                    installRequested = true;
                    return;
                }
                session = new Session(this);
                Config cfg = new Config(session);
                cfg.setPlaneFindingMode(Config.PlaneFindingMode.HORIZONTAL_AND_VERTICAL);
                cfg.setFocusMode(Config.FocusMode.AUTO);
                cfg.setUpdateMode(Config.UpdateMode.LATEST_CAMERA_IMAGE);
                // Depth helps pin to plain walls with no texture
                if (session.isDepthModeSupported(Config.DepthMode.AUTOMATIC)) {
                    cfg.setDepthMode(Config.DepthMode.AUTOMATIC);
                }
                session.configure(cfg);
                renderer.setSession(session);
            } catch (Exception e) {
                status.setText("AR not available on this phone: " + e.getMessage());
                return;
            }
        }
        try {
            session.resume();
        } catch (Exception e) {
            status.setText("Camera not available. Close other camera apps and reopen.");
            session = null;
            return;
        }
        glView.onResume();
        geometryChanged = true;
        hideSystemBars();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (session != null) {
            glView.onPause();
            session.pause();
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (session != null) {
            session.close();
            session = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == REQ_CAMERA && (results.length == 0 || results[0] != PackageManager.PERMISSION_GRANTED)) {
            status.setText("Camera permission is needed for AR tracing");
        }
    }

    /** Called on the GL thread. */
    void onDisplayChanged(int w, int h) {
        viewW = w;
        viewH = h;
        geometryChanged = true;
    }

    /** Called on the GL thread before each frame. */
    void applyDisplayGeometry(Session s) {
        if (geometryChanged && viewW > 0) {
            geometryChanged = false;
            s.setDisplayGeometry(getWindowManager().getDefaultDisplay().getRotation(), viewW, viewH);
        }
    }

    // ---------- image ----------
    private void pickImage() {
        Intent i = new Intent(Intent.ACTION_GET_CONTENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("image/*");
        startActivityForResult(Intent.createChooser(i, "Pick a sketch"), REQ_IMAGE);
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != REQ_IMAGE || result != RESULT_OK || data == null || data.getData() == null) return;
        Bitmap bmp = loadScaled(data.getData(), 1600);
        if (bmp == null) {
            toast("Couldn't open that image");
            return;
        }
        original = bmp;
        lineArt = null;
        lineMode = false;
        lineBtn.setText("Line art");
        renderer.pendingBitmap = original;
        toast("Now tap the wall or paper to pin it");
    }

    private Bitmap loadScaled(Uri uri, int max) {
        try {
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                BitmapFactory.decodeStream(in, null, o);
            }
            int sample = 1;
            while (o.outWidth / sample > max * 2 || o.outHeight / sample > max * 2) sample *= 2;
            BitmapFactory.Options o2 = new BitmapFactory.Options();
            o2.inSampleSize = sample;
            o2.inPreferredConfig = Bitmap.Config.ARGB_8888;
            Bitmap b;
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                b = BitmapFactory.decodeStream(in, null, o2);
            }
            if (b == null) return null;
            float k = Math.min(1f, (float) max / Math.max(b.getWidth(), b.getHeight()));
            if (k < 1f) {
                b = Bitmap.createScaledBitmap(b, Math.round(b.getWidth() * k), Math.round(b.getHeight() * k), true);
            }
            return b.copy(Bitmap.Config.ARGB_8888, false);
        } catch (Exception e) {
            return null;
        }
    }

    private void toggleLineArt() {
        if (original == null) {
            toast("Pick an image first");
            return;
        }
        lineMode = !lineMode;
        lineBtn.setText(lineMode ? "Photo" : "Line art");
        if (lineMode && lineArt == null) {
            toast("Making line art…");
            new Thread(() -> {
                Bitmap la = LineArt.make(original);
                runOnUiThread(() -> {
                    lineArt = la;
                    if (lineMode) renderer.pendingBitmap = lineArt;
                });
            }).start();
        } else {
            renderer.pendingBitmap = lineMode ? lineArt : original;
        }
    }

    private void toggleLock() {
        renderer.locked = !renderer.locked;
        lockBtn.setText(renderer.locked ? "Unlock" : "Lock");
        lockBtn.setBackground(pill(renderer.locked ? 0xFF4F8CFF : 0x33FFFFFF));
    }

    // ---------- UI helpers ----------
    interface IntListener { void on(int p); }

    private View slider(String label, int start, int max, IntListener l) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextColor(Color.WHITE);
        t.setTextSize(13);
        row.addView(t, new LinearLayout.LayoutParams(dp(92), ViewGroup.LayoutParams.WRAP_CONTENT));
        SeekBar sb = new SeekBar(this);
        sb.setMax(max);
        sb.setProgress(start);
        sb.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar s, int p, boolean u) { l.on(p); }
            public void onStartTrackingTouch(SeekBar s) {}
            public void onStopTrackingTouch(SeekBar s) {}
        });
        l.on(start);
        row.addView(sb, new LinearLayout.LayoutParams(0, dp(40), 1f));
        return row;
    }

    private Button button(String text, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setTextSize(14);
        b.setBackground(pill(0x33FFFFFF));
        b.setOnClickListener(l);
        return b;
    }

    private GradientDrawable pill(int color) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(14));
        return g;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private void toast(String s) {
        Toast.makeText(this, s, Toast.LENGTH_SHORT).show();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @SuppressWarnings("deprecation")
    private void hideSystemBars() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }
}
