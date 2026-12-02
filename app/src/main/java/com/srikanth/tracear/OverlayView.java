package com.srikanth.tracear;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.view.MotionEvent;
import android.view.View;

/** Draws the sketch stretched to the 4 corners, plus draggable corner handles while editing. */
public class OverlayView extends View {

    private final Tracker tracker;
    private Bitmap sketch;
    private int alpha = 128;
    private int turn = 0; // 0..3, which corner the image top-left goes to
    private boolean editing = true;

    private final float[] img = new float[8];   // corners in camera-image pixels
    private final float[] scr = new float[8];   // corners on screen
    private final Matrix warp = new Matrix();
    private final Paint bmpPaint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint handleFill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint handleRing = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();

    private int dragIndex = -1; // 0..3 corner, 4 = whole shape
    private float lastX, lastY;

    public OverlayView(Context c, Tracker tracker) {
        super(c);
        this.tracker = tracker;
        float d = getResources().getDisplayMetrics().density;
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeWidth(2 * d);
        line.setColor(0xFF4F8CFF);
        handleFill.setColor(0x664F8CFF);
        handleRing.setStyle(Paint.Style.STROKE);
        handleRing.setStrokeWidth(3 * d);
        handleRing.setColor(Color.WHITE);
    }

    public void setSketch(Bitmap b) { sketch = b; invalidate(); }
    public void setAlphaPercent(int p) { alpha = Math.round(25 + p / 100f * 230); invalidate(); }
    public void turn() { turn = (turn + 1) % 4; invalidate(); }
    public void setEditing(boolean e) { editing = e; invalidate(); }

    // ---------- camera image <-> screen ----------
    private float scale, ox, oy;

    private boolean updateMapping() {
        int[] size = tracker.imageSize();
        if (size == null || getWidth() == 0) return false;
        float W = getWidth(), H = getHeight();
        scale = Math.max(W / size[0], H / size[1]); // same as the preview's fill-center
        ox = (W - size[0] * scale) / 2f;
        oy = (H - size[1] * scale) / 2f;
        return true;
    }

    /** Places a starting box in the middle of the screen, shaped like the sketch. */
    public void defaultCorners() {
        if (!updateMapping()) return;
        float W = getWidth(), H = getHeight();
        float ar = sketch == null ? 1.414f : (float) sketch.getHeight() / sketch.getWidth();
        float w = W * 0.7f, h = w * ar;
        if (h > H * 0.55f) { h = H * 0.55f; w = h / ar; }
        float l = (W - w) / 2, t = (H - h) / 2 - H * 0.05f;
        float[] s = {l, t, l + w, t, l + w, t + h, l, t + h};
        float[] c = new float[8];
        for (int i = 0; i < 4; i++) {
            c[i * 2] = (s[i * 2] - ox) / scale;
            c[i * 2 + 1] = (s[i * 2 + 1] - oy) / scale;
        }
        tracker.setCorners(c);
        invalidate();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        if (!updateMapping() || !tracker.getCorners(img)) return;
        for (int i = 0; i < 4; i++) {
            scr[i * 2] = img[i * 2] * scale + ox;
            scr[i * 2 + 1] = img[i * 2 + 1] * scale + oy;
        }

        if (sketch != null) {
            float bw = sketch.getWidth(), bh = sketch.getHeight();
            float[] src = {0, 0, bw, 0, bw, bh, 0, bh};
            float[] dst = new float[8];
            for (int i = 0; i < 4; i++) {
                int k = (i + turn) % 4;
                dst[i * 2] = scr[k * 2];
                dst[i * 2 + 1] = scr[k * 2 + 1];
            }
            if (warp.setPolyToPoly(src, 0, dst, 0, 4)) {
                bmpPaint.setAlpha(alpha);
                canvas.drawBitmap(sketch, warp, bmpPaint);
            }
        }

        if (editing) {
            path.reset();
            path.moveTo(scr[0], scr[1]);
            for (int i = 1; i < 4; i++) path.lineTo(scr[i * 2], scr[i * 2 + 1]);
            path.close();
            canvas.drawPath(path, line);
            float r = 18 * getResources().getDisplayMetrics().density;
            for (int i = 0; i < 4; i++) {
                canvas.drawCircle(scr[i * 2], scr[i * 2 + 1], r, handleFill);
                canvas.drawCircle(scr[i * 2], scr[i * 2 + 1], r, handleRing);
            }
        }
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        if (!editing || !updateMapping() || !tracker.getCorners(img)) return false;
        float x = e.getX(), y = e.getY();
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: {
                dragIndex = -1;
                float best = 48 * getResources().getDisplayMetrics().density;
                for (int i = 0; i < 4; i++) {
                    float dx = img[i * 2] * scale + ox - x, dy = img[i * 2 + 1] * scale + oy - y;
                    float d = (float) Math.hypot(dx, dy);
                    if (d < best) { best = d; dragIndex = i; }
                }
                if (dragIndex < 0 && insideQuad(x, y)) dragIndex = 4;
                lastX = x;
                lastY = y;
                return dragIndex >= 0;
            }
            case MotionEvent.ACTION_MOVE: {
                if (dragIndex < 0) return false;
                float dx = (x - lastX) / scale, dy = (y - lastY) / scale;
                lastX = x;
                lastY = y;
                if (dragIndex == 4) {
                    for (int i = 0; i < 4; i++) { img[i * 2] += dx; img[i * 2 + 1] += dy; }
                } else {
                    img[dragIndex * 2] += dx;
                    img[dragIndex * 2 + 1] += dy;
                }
                tracker.setCorners(img);
                invalidate();
                return true;
            }
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                dragIndex = -1;
                return true;
        }
        return false;
    }

    private boolean insideQuad(float x, float y) {
        boolean in = false;
        for (int i = 0, j = 3; i < 4; j = i++) {
            float xi = img[i * 2] * scale + ox, yi = img[i * 2 + 1] * scale + oy;
            float xj = img[j * 2] * scale + ox, yj = img[j * 2 + 1] * scale + oy;
            if ((yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) in = !in;
        }
        return in;
    }
}
