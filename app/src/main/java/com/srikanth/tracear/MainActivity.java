package com.srikanth.tracear;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.ComponentActivity;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.Preview;
import androidx.camera.core.resolutionselector.AspectRatioStrategy;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;

import com.google.common.util.concurrent.ListenableFuture;

import org.opencv.android.OpenCVLoader;
import org.opencv.core.Core;
import org.opencv.core.CvType;
import org.opencv.core.Mat;

import java.io.InputStream;
import java.nio.ByteBuffer;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends ComponentActivity implements Tracker.Listener {

    private static final int REQ_CAMERA = 1;
    private static final int REQ_IMAGE = 2;

    private PreviewView preview;
    private OverlayView overlay;
    private Tracker tracker;
    private TextView status;
    private Button lockBtn, lineBtn, lightBtn;
    private Camera camera;
    private boolean torch = false, locked = false, cornersPlaced = false;
    private Bitmap original, lineArt;
    private boolean lineMode = false;
    private final ExecutorService analysisExec = Executors.newSingleThreadExecutor();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        boolean cvOk = OpenCVLoader.initLocal();
        tracker = new Tracker(this);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        preview = new PreviewView(this);
        preview.setScaleType(PreviewView.ScaleType.FILL_CENTER);
        root.addView(preview);
        overlay = new OverlayView(this, tracker);
        root.addView(overlay);

        status = new TextView(this);
        status.setTextColor(Color.WHITE);
        status.setTextSize(15);
        status.setPadding(dp(16), dp(36), dp(16), dp(14));
        status.setBackgroundColor(0x99000000);
        status.setText(cvOk ? "Starting camera…" : "Tracking engine failed to load");
        root.addView(status, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));

        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(12), dp(10), dp(12), dp(20));
        panel.setBackgroundColor(0xAA000000);
        panel.addView(slider("See-through", 50, p -> overlay.setAlphaPercent(p)));

        LinearLayout row1 = new LinearLayout(this);
        row1.setPadding(0, dp(6), 0, 0);
        addButtons(row1,
                button("Image", v -> pickImage()),
                button("Find paper", v -> {
                    if (locked) { toast("Unlock first"); return; }
                    status.setText("Looking for paper edges…");
                    tracker.requestFindPaper();
                }),
                button("Turn", v -> overlay.turn()));
        panel.addView(row1);

        LinearLayout row2 = new LinearLayout(this);
        row2.setPadding(0, dp(8), 0, 0);
        lineBtn = button("Line art", v -> toggleLineArt());
        lightBtn = button("Light", v -> toggleTorch());
        lockBtn = button("Lock", v -> toggleLock());
        addButtons(row2, lineBtn, lightBtn, lockBtn);
        panel.addView(row2);

        root.addView(panel, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        setContentView(root);

        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            startCamera();
        } else {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == REQ_CAMERA) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) startCamera();
            else status.setText("Camera permission is needed");
        }
    }

    // ---------- camera ----------
    private void startCamera() {
        ListenableFuture<ProcessCameraProvider> f = ProcessCameraProvider.getInstance(this);
        f.addListener(() -> {
            try {
                ProcessCameraProvider provider = f.get();
                ResolutionSelector previewSel = new ResolutionSelector.Builder()
                        .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                        .build();
                ResolutionSelector analysisSel = new ResolutionSelector.Builder()
                        .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                        .setResolutionStrategy(new ResolutionStrategy(new android.util.Size(640, 480),
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER))
                        .build();

                Preview pv = new Preview.Builder().setResolutionSelector(previewSel).build();
                pv.setSurfaceProvider(preview.getSurfaceProvider());

                ImageAnalysis analysis = new ImageAnalysis.Builder()
                        .setResolutionSelector(analysisSel)
                        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                        .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_YUV_420_888)
                        .build();
                analysis.setAnalyzer(analysisExec, this::analyze);

                provider.unbindAll();
                camera = provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, pv, analysis);
                status.setText("Tap Image to pick a sketch");
            } catch (Exception e) {
                status.setText("Camera failed: " + e.getMessage());
            }
        }, ContextCompat.getMainExecutor(this));
    }

    private void analyze(ImageProxy image) {
        try {
            ImageProxy.PlaneProxy plane = image.getPlanes()[0];
            int w = image.getWidth(), h = image.getHeight(), stride = plane.getRowStride();
            ByteBuffer buf = plane.getBuffer();
            byte[] row = new byte[w];
            Mat gray = new Mat(h, w, CvType.CV_8UC1);
            byte[] all = new byte[w * h];
            for (int y = 0; y < h; y++) {
                buf.position(y * stride);
                buf.get(row, 0, w);
                System.arraycopy(row, 0, all, y * w, w);
            }
            gray.put(0, 0, all);

            int rot = image.getImageInfo().getRotationDegrees();
            Mat upright = new Mat();
            if (rot == 90) Core.rotate(gray, upright, Core.ROTATE_90_CLOCKWISE);
            else if (rot == 180) Core.rotate(gray, upright, Core.ROTATE_180);
            else if (rot == 270) Core.rotate(gray, upright, Core.ROTATE_90_COUNTERCLOCKWISE);
            else gray.copyTo(upright);
            gray.release();

            boolean first = tracker.imageSize() == null;
            tracker.onFrame(upright);
            upright.release();
            if (first) runOnUiThread(() -> overlay.invalidate());
        } catch (Throwable t) {
            // skip bad frame
        } finally {
            image.close();
        }
    }

    // ---------- tracker callbacks (analysis thread) ----------
    @Override public void onCornersChanged() { overlay.postInvalidate(); }

    @Override public void onStatus(String text) { runOnUiThread(() -> status.setText(text)); }

    @Override public void onPaperFound(boolean found) {
        runOnUiThread(() -> {
            if (found) {
                cornersPlaced = true;
                status.setText("Paper found. Check the corners, then tap Lock");
            } else {
                status.setText("Couldn't find the paper edges. Drag the 4 corners yourself");
            }
        });
    }

    // ---------- actions ----------
    private void toggleLock() {
        if (original == null) { toast("Pick an image first"); return; }
        locked = !locked;
        overlay.setEditing(!locked);
        tracker.resetStatus();
        tracker.setTracking(locked);
        lockBtn.setText(locked ? "Unlock" : "Lock");
        lockBtn.setBackground(pill(locked ? 0xFF4F8CFF : 0x33FFFFFF));
        if (!locked) status.setText("Drag the corners onto your paper or wall area, then Lock");
    }

    private void toggleTorch() {
        if (camera == null || !camera.getCameraInfo().hasFlashUnit()) { toast("No flashlight"); return; }
        torch = !torch;
        camera.getCameraControl().enableTorch(torch);
        lightBtn.setBackground(pill(torch ? 0xFF4F8CFF : 0x33FFFFFF));
    }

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
        if (bmp == null) { toast("Couldn't open that image"); return; }
        original = bmp;
        lineArt = null;
        lineMode = false;
        lineBtn.setText("Line art");
        overlay.setSketch(original);
        if (!cornersPlaced) {
            overlay.defaultCorners();
            cornersPlaced = tracker.getCorners(new float[8]);
        }
        status.setText("Drag the 4 corners onto your paper or wall area (or tap Find paper), then Lock");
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
            Bitmap b;
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                b = BitmapFactory.decodeStream(in, null, o2);
            }
            if (b == null) return null;
            float k = Math.min(1f, (float) max / Math.max(b.getWidth(), b.getHeight()));
            if (k < 1f) b = Bitmap.createScaledBitmap(b, Math.round(b.getWidth() * k), Math.round(b.getHeight() * k), true);
            return b.copy(Bitmap.Config.ARGB_8888, false);
        } catch (Exception e) {
            return null;
        }
    }

    private void toggleLineArt() {
        if (original == null) { toast("Pick an image first"); return; }
        lineMode = !lineMode;
        lineBtn.setText(lineMode ? "Photo" : "Line art");
        if (lineMode && lineArt == null) {
            toast("Making line art…");
            new Thread(() -> {
                Bitmap la = LineArt.make(original);
                runOnUiThread(() -> { lineArt = la; if (lineMode) overlay.setSketch(lineArt); });
            }).start();
        } else {
            overlay.setSketch(lineMode ? lineArt : original);
        }
    }

    // ---------- UI helpers ----------
    interface IntListener { void on(int p); }

    private View slider(String label, int start, IntListener l) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextColor(Color.WHITE);
        t.setTextSize(13);
        row.addView(t, new LinearLayout.LayoutParams(dp(92), ViewGroup.LayoutParams.WRAP_CONTENT));
        SeekBar sb = new SeekBar(this);
        sb.setMax(100);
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

    private void addButtons(LinearLayout row, Button... buttons) {
        row.setOrientation(LinearLayout.HORIZONTAL);
        for (Button b : buttons) {
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(48), 1f);
            lp.setMargins(dp(4), 0, dp(4), 0);
            row.addView(b, lp);
        }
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

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_SHORT).show(); }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        analysisExec.shutdown();
    }
}
