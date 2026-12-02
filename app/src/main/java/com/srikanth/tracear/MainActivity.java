package com.srikanth.tracear;

import android.Manifest;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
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
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.resolutionselector.AspectRatioStrategy;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import com.google.common.util.concurrent.ListenableFuture;

import org.opencv.android.OpenCVLoader;
import org.opencv.core.Core;
import org.opencv.core.Mat;
import org.opencv.core.Size;
import org.opencv.imgproc.Imgproc;

import java.io.InputStream;
import java.nio.ByteBuffer;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends ComponentActivity implements Tracker.Listener, OverlayView.Mapper {

    private static final int ST_NONE = 0, ST_SEARCH = 1, ST_MANUAL = 2, ST_LOCKED = 3;

    // Views
    private SurfaceView surface;
    private OverlayView overlay;
    private TextView status;
    private Button autoBtn, manualBtn, lockBtn, lineBtn, lightBtn, standBtn;
    private boolean stand = false;
    private FrameLayout helpCard, samplesCard;
    private final androidx.activity.OnBackPressedCallback helpBack = new androidx.activity.OnBackPressedCallback(false) {
        @Override public void handleOnBackPressed() {
            if (helpCard.getVisibility() == View.VISIBLE) showHelp(false); else showSamples(false);
        }
    };

    // State
    private final Tracker tracker = new Tracker(this);
    private volatile int state = ST_NONE;
    private volatile Bitmap sketch;
    private volatile int sketchAlpha = 140;
    private volatile int turn = 0;
    private Bitmap original, lineArt;
    private boolean lineMode = false, torch = false;
    private Camera camera;

    // Render (analysis thread)
    private final ExecutorService analysisExec = Executors.newSingleThreadExecutor();
    private volatile boolean surfaceReady = false;
    private volatile int surfW, surfH;
    private Bitmap frameBmp;
    private byte[] packed;
    private Mat rgba, small, graySmall, gray;
    private final Matrix frameMatrix = new Matrix(), warp = new Matrix();
    private final Paint framePaint = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final Paint sketchPaint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
    private final Paint candFill = new Paint(Paint.ANTI_ALIAS_FLAG), candLine = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float[] cornersTmp = new float[8];
    private final Matrix lastWarp = new Matrix(), unitMap = new Matrix();
    private volatile float sizeFrac = 0.94f;
    private Bitmap lastWarpSketch;
    private boolean haveLastWarp = false;

    private ActivityResultLauncher<PickVisualMediaRequest> picker;
    private ActivityResultLauncher<String> permission;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        boolean cvOk = OpenCVLoader.initLocal();
        if (cvOk) {
            rgba = new Mat();
            small = new Mat();
            graySmall = new Mat();
            gray = new Mat();
        }

        picker = registerForActivityResult(new ActivityResultContracts.PickVisualMedia(), this::onImagePicked);
        permission = registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
            if (granted) startCamera(); else showPermissionHelp();
        });

        float d = getResources().getDisplayMetrics().density;
        candFill.setColor(0x3322D3A0);
        candLine.setColor(0xFF22D3A0);
        candLine.setStyle(Paint.Style.STROKE);
        candLine.setStrokeWidth(3 * d);

        // ---- layout ----
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        surface = new SurfaceView(this);
        surface.getHolder().addCallback(new SurfaceHolder.Callback() {
            public void surfaceCreated(SurfaceHolder h) { }
            public void surfaceChanged(SurfaceHolder h, int f, int w, int hh) { surfW = w; surfH = hh; surfaceReady = true; }
            public void surfaceDestroyed(SurfaceHolder h) { surfaceReady = false; }
        });
        root.addView(surface);

        overlay = new OverlayView(this, tracker, this);
        root.addView(overlay);

        // top bar
        LinearLayout top = new LinearLayout(this);
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.setPadding(dp(12), dp(8), dp(12), dp(8));
        status = new TextView(this);
        status.setTextColor(Color.WHITE);
        status.setTextSize(14);
        status.setPadding(dp(14), dp(10), dp(14), dp(10));
        status.setBackground(pill(0xB3000000, 20));
        status.setText(cvOk ? "Starting camera…" : "Tracking engine failed to load. Please reinstall.");
        top.addView(status, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        standBtn = button("Stand", v -> toggleStand());
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(dp(76), dp(44));
        sp.leftMargin = dp(8);
        top.addView(standBtn, sp);
        Button help = button("?", v -> showHelp(true));
        LinearLayout.LayoutParams hp = new LinearLayout.LayoutParams(dp(44), dp(44));
        hp.leftMargin = dp(8);
        top.addView(help, hp);
        root.addView(top, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));

        // bottom panel
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(12), dp(12), dp(12), dp(12));
        panel.setBackground(topRounded(0xD9101318));
        panel.addView(slider("See-through", 55, p -> sketchAlpha = Math.round(30 + p / 100f * 225)));
        panel.addView(slider("Size", 91, p -> sizeFrac = 0.3f + p / 100f * 0.7f));

        LinearLayout r1 = new LinearLayout(this);
        r1.setPadding(0, dp(8), 0, 0);
        Button imageBtn = button("Image", v -> pickImage());
        autoBtn = button("Auto fit", v -> startAuto());
        manualBtn = button("Manual", v -> startManual());
        lockBtn = button("Lock", v -> toggleLock());
        addRow(r1, imageBtn, autoBtn, manualBtn, lockBtn);
        panel.addView(r1);

        LinearLayout r2 = new LinearLayout(this);
        r2.setPadding(0, dp(8), 0, 0);
        lineBtn = button("Line art", v -> toggleLineArt());
        Button turnBtn = button("Turn", v -> turn = (turn + 1) % 4);
        lightBtn = button("Light", v -> toggleTorch());
        Button samplesBtn = button("Samples", v -> showSamples(true));
        addRow(r2, samplesBtn, lineBtn, turnBtn, lightBtn);
        panel.addView(r2);

        root.addView(panel, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));

        samplesCard = buildSamples();
        root.addView(samplesCard);
        helpCard = buildHelp();
        root.addView(helpCard);
        getOnBackPressedDispatcher().addCallback(this, helpBack);

        ViewCompat.setOnApplyWindowInsetsListener(root, (v, ins) -> {
            Insets b = ins.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            top.setPadding(dp(12) + b.left, dp(8) + b.top, dp(12) + b.right, dp(8));
            panel.setPadding(dp(12) + b.left, dp(12), dp(12) + b.right, dp(12) + b.bottom);
            return ins;
        });

        setContentView(root);
        refreshButtons();

        SharedPreferences prefs = getSharedPreferences("tracear", MODE_PRIVATE);
        if (!prefs.getBoolean("seenHelp", false)) showHelp(true);

        if (!cvOk) return;
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            startCamera();
        } else {
            permission.launch(Manifest.permission.CAMERA);
        }
    }

    // ---------------- camera ----------------
    private void startCamera() {
        ListenableFuture<ProcessCameraProvider> f = ProcessCameraProvider.getInstance(this);
        f.addListener(() -> {
            try {
                ProcessCameraProvider provider = f.get();
                ResolutionSelector sel = new ResolutionSelector.Builder()
                        .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                        .setResolutionStrategy(new ResolutionStrategy(new android.util.Size(1280, 960),
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
                        .build();
                ImageAnalysis analysis = new ImageAnalysis.Builder()
                        .setResolutionSelector(sel)
                        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                        .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
                        .build();
                analysis.setAnalyzer(analysisExec, this::analyze);
                provider.unbindAll();
                camera = provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, analysis);
                if (state == ST_NONE) setStatus("Tap Image to pick a sketch");
            } catch (Exception e) {
                setStatus("Camera failed to start: " + e.getMessage());
            }
        }, ContextCompat.getMainExecutor(this));
    }

    private void analyze(ImageProxy image) {
        try {
            int w = image.getWidth(), h = image.getHeight();
            int rot = image.getImageInfo().getRotationDegrees();
            ImageProxy.PlaneProxy plane = image.getPlanes()[0];
            ByteBuffer buf = plane.getBuffer();
            int stride = plane.getRowStride();

            if (frameBmp == null || frameBmp.getWidth() != w || frameBmp.getHeight() != h) {
                frameBmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            }
            // Tracking image first, straight from the camera buffer (no extra full-size copy)
            buf.rewind();
            Mat wrapped = new Mat(h, w, org.opencv.core.CvType.CV_8UC4, buf, stride);
            Imgproc.resize(wrapped, small, new Size(w / 2.0, h / 2.0), 0, 0, Imgproc.INTER_AREA);
            wrapped.release();
            Imgproc.cvtColor(small, graySmall, Imgproc.COLOR_RGBA2GRAY);
            if (rot == 90) Core.rotate(graySmall, gray, Core.ROTATE_90_CLOCKWISE);
            else if (rot == 180) Core.rotate(graySmall, gray, Core.ROTATE_180);
            else if (rot == 270) Core.rotate(graySmall, gray, Core.ROTATE_90_COUNTERCLOCKWISE);
            else graySmall.copyTo(gray);

            buf.rewind();
            if (stride == w * 4) {
                frameBmp.copyPixelsFromBuffer(buf);
            } else {
                if (packed == null || packed.length != w * h * 4) packed = new byte[w * h * 4];
                for (int y = 0; y < h; y++) {
                    buf.position(y * stride);
                    buf.get(packed, y * w * 4, w * 4);
                }
                frameBmp.copyPixelsFromBuffer(ByteBuffer.wrap(packed));
            }

            tracker.onFrame(gray);
            render(rot);
            if (overlay.isEditing()) overlay.postInvalidate();
        } catch (Throwable t) {
            // skip a bad frame
        } finally {
            image.close();
        }
    }

    /** Draws the camera frame and the sketch from the SAME frame, so they never drift apart. */
    private void render(int rot) {
        if (!surfaceReady) return;
        float[] m = mapping();
        int[] ts = tracker.imageSize();
        if (m == null || ts == null) return;
        SurfaceHolder holder = surface.getHolder();
        Canvas c;
        try {
            c = android.os.Build.VERSION.SDK_INT >= 26 ? holder.lockHardwareCanvas() : holder.lockCanvas();
        } catch (Exception e) {
            return;
        }
        if (c == null) return;
        try {
            c.drawColor(Color.BLACK);
            frameMatrix.reset();
            frameMatrix.postRotate(rot);
            RectF r = new RectF(0, 0, frameBmp.getWidth(), frameBmp.getHeight());
            frameMatrix.mapRect(r);
            frameMatrix.postTranslate(-r.left, -r.top);
            float k = m[0] * ts[0] / r.width();
            frameMatrix.postScale(k, k);
            frameMatrix.postTranslate(m[1], m[2]);
            c.drawBitmap(frameBmp, frameMatrix, framePaint);

            int st = state;
            Bitmap sk = sketch;
            boolean haveQuad;
            if (st == ST_SEARCH) {
                haveQuad = tracker.getCandidate(cornersTmp);
                if (haveQuad) {
                    Path p = quadPath(cornersTmp, m);
                    c.drawPath(p, candFill);
                    c.drawPath(p, candLine);
                }
            } else {
                haveQuad = tracker.getCorners(cornersTmp);
            }
            if (sk != null && haveQuad && st != ST_NONE) {
                float bw = sk.getWidth(), bh = sk.getHeight();
                float[] src = {0, 0, bw, 0, bw, bh, 0, bh};
                float[] q = new float[8];
                int t = turn;
                for (int i = 0; i < 4; i++) {
                    int j = (i + t) % 4;
                    q[i * 2] = cornersTmp[j * 2] * m[0] + m[1];
                    q[i * 2 + 1] = cornersTmp[j * 2 + 1] * m[0] + m[2];
                }
                // Keep the sketch's own shape: fit it inside the paper, centred, no stretching
                float wTop = len(q, 0, 1), wBot = len(q, 3, 2), hL = len(q, 0, 3), hR = len(q, 1, 2);
                float paperAR = (hL + hR) / Math.max(1f, wTop + wBot);
                float skAR = bh / bw;
                float uw = Math.min(1f, paperAR / skAR) * sizeFrac;
                float vh = uw * skAR / paperAR;
                float u0 = (1 - uw) / 2, v0 = (1 - vh) / 2;
                float[] dst = {u0, v0, u0 + uw, v0, u0 + uw, v0 + vh, u0, v0 + vh};
                if (unitMap.setPolyToPoly(new float[]{0, 0, 1, 0, 1, 1, 0, 1}, 0, q, 0, 4)) unitMap.mapPoints(dst);
                else dst = q;
                boolean finite = true;
                for (float v : dst) if (Float.isNaN(v) || Float.isInfinite(v)) finite = false;
                boolean ok = finite && warp.setPolyToPoly(src, 0, dst, 0, 4);
                if (ok) {
                    lastWarp.set(warp);
                    lastWarpSketch = sk;
                    haveLastWarp = true;
                }
                if (ok || (haveLastWarp && lastWarpSketch == sk)) {
                    sketchPaint.setAlpha(st == ST_SEARCH ? Math.min(sketchAlpha, 110) : sketchAlpha);
                    c.drawBitmap(sk, ok ? warp : lastWarp, sketchPaint);
                }
            }
        } finally {
            holder.unlockCanvasAndPost(c);
        }
    }

    private static float len(float[] q, int a, int b) {
        return (float) Math.hypot(q[a * 2] - q[b * 2], q[a * 2 + 1] - q[b * 2 + 1]);
    }

    private Path quadPath(float[] q, float[] m) {
        Path p = new Path();
        for (int i = 0; i < 4; i++) {
            float x = q[i * 2] * m[0] + m[1], y = q[i * 2 + 1] * m[0] + m[2];
            if (i == 0) p.moveTo(x, y); else p.lineTo(x, y);
        }
        p.close();
        return p;
    }

    /** Tracking-image pixels to screen: {scale, offsetX, offsetY}. Fills the screen like a camera app. */
    @Override
    public float[] mapping() {
        int[] ts = tracker.imageSize();
        int W = surfW > 0 ? surfW : overlay.getWidth(), H = surfH > 0 ? surfH : overlay.getHeight();
        if (ts == null || W == 0 || H == 0) return null;
        float s = Math.max((float) W / ts[0], (float) H / ts[1]);
        return new float[]{s, (W - ts[0] * s) / 2f, (H - ts[1] * s) / 2f};
    }

    // ---------------- tracker callbacks (analysis thread) ----------------
    @Override
    public void onAutoLocked() {
        runOnUiThread(() -> {
            state = ST_LOCKED;
            overlay.setEditing(false);
            overlay.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
            setStatus("Locked to your paper. Start tracing");
            refreshButtons();
        });
    }

    @Override
    public void onStatus(String text) {
        runOnUiThread(() -> { if (state == ST_SEARCH || state == ST_LOCKED) setStatus(text); });
    }

    // ---------------- actions ----------------
    private void startAuto() {
        if (sketch == null) { toast("Pick an image first"); return; }
        state = ST_SEARCH;
        overlay.setEditing(false);
        tracker.setMode(Tracker.SEARCH);
        setStatus("Point at your paper. Keep all 4 corners on screen");
        refreshButtons();
    }

    private void startManual() {
        if (sketch == null) { toast("Pick an image first"); return; }
        tracker.setMode(Tracker.IDLE);
        if (!tracker.getCorners(cornersTmp)) {
            if (!overlay.placeDefault((float) sketch.getHeight() / sketch.getWidth())) {
                toast("Camera not ready yet");
                return;
            }
        }
        state = ST_MANUAL;
        overlay.setEditing(true);
        setStatus("Drag the 4 corners onto your area, then tap Lock");
        refreshButtons();
    }

    private void toggleLock() {
        if (state == ST_LOCKED) {
            startManual();
            setStatus("Unlocked. Adjust the corners, then Lock again");
            return;
        }
        if (state != ST_MANUAL || !tracker.getCorners(cornersTmp)) {
            toast("Use Auto fit or Manual first");
            return;
        }
        state = ST_LOCKED;
        overlay.setEditing(false);
        tracker.setMode(Tracker.TRACK);
        setStatus("Locked. Start tracing");
        refreshButtons();
    }

    private void refreshButtons() {
        style(autoBtn, state == ST_SEARCH);
        style(manualBtn, state == ST_MANUAL);
        style(lockBtn, state == ST_LOCKED);
        lockBtn.setText(state == ST_LOCKED ? "Unlock" : "Lock");
    }

    private void pickImage() {
        picker.launch(new PickVisualMediaRequest.Builder()
                .setMediaType(ActivityResultContracts.PickVisualMedia.ImageOnly.INSTANCE)
                .build());
    }

    private void onImagePicked(Uri uri) {
        if (uri == null) return;
        Bitmap bmp = loadScaled(uri, 1600);
        if (bmp == null) { toast("Couldn't open that image"); return; }
        useSketch(bmp);
    }

    private void useSketch(Bitmap bmp) {
        original = bmp;
        lineArt = null;
        lineMode = false;
        lineBtn.setText("Line art");
        style(lineBtn, false);
        sketch = original;
        if (state == ST_NONE || state == ST_SEARCH) startAuto();
        else if (state == ST_LOCKED) setStatus("Sketch changed. Still locked");
    }

    private Bitmap loadScaled(Uri uri, int max) {
        try {
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            try (InputStream in = getContentResolver().openInputStream(uri)) { BitmapFactory.decodeStream(in, null, o); }
            int sample = 1;
            while (o.outWidth / sample > max * 2 || o.outHeight / sample > max * 2) sample *= 2;
            BitmapFactory.Options o2 = new BitmapFactory.Options();
            o2.inSampleSize = sample;
            Bitmap b;
            try (InputStream in = getContentResolver().openInputStream(uri)) { b = BitmapFactory.decodeStream(in, null, o2); }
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
        style(lineBtn, lineMode);
        if (lineMode && lineArt == null) {
            toast("Making line art…");
            new Thread(() -> {
                Bitmap la = LineArt.make(original);
                runOnUiThread(() -> { lineArt = la; if (lineMode) sketch = lineArt; });
            }).start();
        } else {
            sketch = lineMode ? lineArt : original;
        }
    }

    /** Phone on a stand: freeze the sketch completely, zero movement. */
    private void toggleStand() {
        stand = !stand;
        tracker.setFrozen(stand);
        style(standBtn, stand);
        toast(stand ? "Stand mode on. Sketch frozen. Keep the phone still" : "Stand mode off. Tracking again");
    }

    private void toggleTorch() {
        if (camera == null || !camera.getCameraInfo().hasFlashUnit()) { toast("No flashlight on this phone"); return; }
        torch = !torch;
        camera.getCameraControl().enableTorch(torch);
        style(lightBtn, torch);
    }

    private void showPermissionHelp() {
        setStatus("Camera access is needed to trace. Tap here to open Settings");
        status.setOnClickListener(v -> {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null));
            startActivity(i);
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (camera == null && rgba != null && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
                == PackageManager.PERMISSION_GRANTED) {
            status.setOnClickListener(null);
            startCamera();
        }
    }

    // ---------------- sample gallery ----------------
    private FrameLayout buildSamples() {
        FrameLayout dim = new FrameLayout(this);
        dim.setBackgroundColor(0xF2101318);
        dim.setVisibility(View.GONE);
        dim.setClickable(true);

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);

        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        head.setPadding(dp(20), dp(48), dp(16), dp(12));
        TextView title = new TextView(this);
        title.setText("Pick something to draw");
        title.setTextColor(Color.WHITE);
        title.setTextSize(20);
        title.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        head.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        Button close = button("Close", v -> showSamples(false));
        head.addView(close, new LinearLayout.LayoutParams(dp(84), dp(44)));
        col.addView(head);

        android.widget.ScrollView scroll = new android.widget.ScrollView(this);
        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(dp(12), 0, dp(12), dp(40));
        scroll.addView(list);
        col.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        java.util.List<String[]> items = new java.util.ArrayList<>();
        try (java.io.BufferedReader r = new java.io.BufferedReader(
                new java.io.InputStreamReader(getAssets().open("samples/index.txt")))) {
            String line;
            while ((line = r.readLine()) != null) {
                String[] p = line.split("\\|");
                if (p.length == 2) items.add(p);
            }
        } catch (Exception ignored) { }

        addSection(list, "Easy line drawings", items, false);
        addSection(list, "Colour paintings", items, true);

        dim.addView(col);
        ViewCompat.setOnApplyWindowInsetsListener(head, (v, ins) -> {
            Insets b = ins.getInsets(WindowInsetsCompat.Type.systemBars());
            head.setPadding(dp(20), dp(12) + b.top, dp(16), dp(12));
            list.setPadding(dp(12), 0, dp(12), dp(40) + b.bottom);
            return ins;
        });
        return dim;
    }

    private void addSection(LinearLayout list, String name, java.util.List<String[]> items, boolean paint) {
        TextView h = new TextView(this);
        h.setText(name);
        h.setTextColor(0xFFD7DCE5);
        h.setTextSize(15);
        h.setPadding(dp(8), dp(16), 0, dp(8));
        list.addView(h);
        LinearLayout row = null;
        int n = 0;
        for (String[] it : items) {
            if (it[0].startsWith("paint-") != paint) continue;
            if (n % 3 == 0) {
                row = new LinearLayout(this);
                row.setOrientation(LinearLayout.HORIZONTAL);
                list.addView(row);
            }
            row.addView(sampleTile(it[0], it[1]), tileParams());
            n++;
        }
        while (row != null && n % 3 != 0) { row.addView(new View(this), tileParams()); n++; }
    }

    private LinearLayout.LayoutParams tileParams() {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        lp.setMargins(dp(6), dp(6), dp(6), dp(6));
        return lp;
    }

    private View sampleTile(String key, String label) {
        LinearLayout tile = new LinearLayout(this);
        tile.setOrientation(LinearLayout.VERTICAL);
        tile.setGravity(Gravity.CENTER_HORIZONTAL);
        tile.setPadding(dp(8), dp(8), dp(8), dp(8));
        tile.setBackground(pill(0xFFFFFFFF, 16));
        android.widget.ImageView img = new android.widget.ImageView(this);
        img.setAdjustViewBounds(true);
        try (InputStream in = getAssets().open("samples/" + key + ".png")) {
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inSampleSize = 4; // small thumbnail
            img.setImageBitmap(BitmapFactory.decodeStream(in, null, o));
        } catch (Exception ignored) { }
        tile.addView(img, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(90)));
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextColor(0xFF1B1B1B);
        t.setTextSize(12);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, dp(6), 0, 0);
        tile.addView(t);
        tile.setOnClickListener(v -> {
            try (InputStream in = getAssets().open("samples/" + key + ".png")) {
                Bitmap b = BitmapFactory.decodeStream(in);
                if (b != null) {
                    showSamples(false);
                    useSketch(b.copy(Bitmap.Config.ARGB_8888, false));
                }
            } catch (Exception e) {
                toast("Couldn't open that sample");
            }
        });
        return tile;
    }

    private void showSamples(boolean show) {
        samplesCard.setVisibility(show ? View.VISIBLE : View.GONE);
        updateBack();
    }

    private void updateBack() {
        helpBack.setEnabled(helpCard.getVisibility() == View.VISIBLE || samplesCard.getVisibility() == View.VISIBLE);
    }

    // ---------------- help / onboarding ----------------
    private FrameLayout buildHelp() {
        FrameLayout dim = new FrameLayout(this);
        dim.setBackgroundColor(0xCC000000);
        dim.setVisibility(View.GONE);
        dim.setClickable(true);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(22), dp(22), dp(22), dp(18));
        card.setBackground(pill(0xFF1A1E26, 24));

        TextView title = new TextView(this);
        title.setText("How to trace");
        title.setTextColor(Color.WHITE);
        title.setTextSize(22);
        title.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        card.addView(title);

        String[] steps = {
                "1.  Tap Image to pick your own picture, or Samples for easy drawings.",
                "2.  Paper or book: point the camera so all 4 corners are on screen. The app finds the edges and locks by itself.",
                "3.  Wall: tap Manual, drag the 4 corners where you want the drawing, then tap Lock.",
                "4.  Use the slider to make the sketch lighter or darker, then trace it.",
                "Tip: on a phone stand, tap Stand to freeze the sketch completely. On a plain wall, stick 4 pieces of tape as a frame and use Auto fit."
        };
        for (String s : steps) {
            TextView t = new TextView(this);
            t.setText(s);
            t.setTextColor(0xFFD7DCE5);
            t.setTextSize(15);
            t.setPadding(0, dp(12), 0, 0);
            card.addView(t);
        }
        Button ok = button("Got it", v -> showHelp(false));
        ok.setBackground(pill(0xFF4F8CFF, 14));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
        lp.topMargin = dp(20);
        card.addView(ok, lp);

        FrameLayout.LayoutParams cp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        cp.setMargins(dp(20), 0, dp(20), 0);
        dim.addView(card, cp);
        return dim;
    }

    private void showHelp(boolean show) {
        helpCard.setVisibility(show ? View.VISIBLE : View.GONE);
        updateBack();
        if (!show) getSharedPreferences("tracear", MODE_PRIVATE).edit().putBoolean("seenHelp", true).apply();
    }


    // ---------------- UI helpers ----------------
    interface IntListener { void on(int p); }

    private View slider(String label, int start, IntListener l) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextColor(0xFFD7DCE5);
        t.setTextSize(13);
        row.addView(t, new LinearLayout.LayoutParams(dp(92), ViewGroup.LayoutParams.WRAP_CONTENT));
        SeekBar sb = new SeekBar(this);
        sb.setMax(100);
        sb.setProgress(start);
        sb.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar s, int p, boolean u) { l.on(p); }
            public void onStartTrackingTouch(SeekBar s) { }
            public void onStopTrackingTouch(SeekBar s) { }
        });
        l.on(start);
        row.addView(sb, new LinearLayout.LayoutParams(0, dp(44), 1f));
        return row;
    }

    private void addRow(LinearLayout row, Button... buttons) {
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
        b.setPadding(0, 0, 0, 0);
        b.setStateListAnimator(null);
        b.setBackground(pill(0x2EFFFFFF, 14));
        b.setOnClickListener(l);
        return b;
    }

    private void style(Button b, boolean on) { b.setBackground(pill(on ? 0xFF4F8CFF : 0x2EFFFFFF, 14)); }

    private GradientDrawable pill(int color, int radiusDp) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(radiusDp));
        return g;
    }

    private GradientDrawable topRounded(int color) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        float r = dp(22);
        g.setCornerRadii(new float[]{r, r, r, r, 0, 0, 0, 0});
        return g;
    }

    private void setStatus(String s) { status.setText(s); }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_SHORT).show(); }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        analysisExec.shutdown();
    }
}
