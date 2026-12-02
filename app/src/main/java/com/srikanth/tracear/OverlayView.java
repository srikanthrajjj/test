package com.srikanth.tracear;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.view.MotionEvent;
import android.view.View;

/**
 * Draws on top of the real camera preview:
 *  - the sketch, fitted inside the 4 corners (keeps its own shape, high quality filtering)
 *  - the green "paper found" outline while searching
 *  - draggable corner handles in manual mode
 */
public class OverlayView extends View {

    public interface Host {
        /** {scale, offsetX, offsetY} from tracking-image pixels to this view, or null. */
        float[] mapping();
        Bitmap sketch();
        int sketchAlpha();
        int turn();
        float sizeFrac();
        int state(); // 0 none, 1 search, 2 manual, 3 locked
    }

    private final Tracker tracker;
    private final Host host;

    private final float[] img = new float[8];
    private final float[] q = new float[8];
    private final Matrix warp = new Matrix(), unit = new Matrix(), lastWarp = new Matrix();
    private Bitmap lastSketch;
    private boolean haveLast = false;

    private final Paint sketchPaint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG | Paint.DITHER_FLAG);
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint candFill = new Paint(Paint.ANTI_ALIAS_FLAG), candLine = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), ring = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private final float d;
    private int drag = -1;
    private float lastX, lastY;

    public OverlayView(Context c, Tracker tracker, Host host) {
        super(c);
        this.tracker = tracker;
        this.host = host;
        d = getResources().getDisplayMetrics().density;
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeWidth(2 * d);
        line.setColor(0xFF4F8CFF);
        line.setPathEffect(new DashPathEffect(new float[]{10 * d, 6 * d}, 0));
        candFill.setColor(0x2622D3A0);
        candLine.setStyle(Paint.Style.STROKE);
        candLine.setStrokeWidth(3 * d);
        candLine.setColor(0xFF22D3A0);
        fill.setColor(0x554F8CFF);
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(3 * d);
        ring.setColor(Color.WHITE);
    }

    /** Starting box in the middle of the screen, shaped like the sketch (h/w ratio). */
    public boolean placeDefault(float ratio) {
        float[] m = host.mapping();
        if (m == null || getWidth() == 0) return false;
        float W = getWidth(), H = getHeight();
        float w = W * 0.75f, h = w * ratio;
        if (h > H * 0.5f) { h = H * 0.5f; w = h / ratio; }
        float l = (W - w) / 2, t = (H - h) / 2 - H * 0.06f;
        float[] s = {l, t, l + w, t, l + w, t + h, l, t + h};
        float[] c = new float[8];
        for (int i = 0; i < 4; i++) {
            c[i * 2] = (s[i * 2] - m[1]) / m[0];
            c[i * 2 + 1] = (s[i * 2 + 1] - m[2]) / m[0];
        }
        tracker.setCorners(c);
        invalidate();
        return true;
    }

    @Override
    protected void onDraw(Canvas canvas) {
        float[] m = host.mapping();
        if (m == null) return;
        int st = host.state();
        boolean have;
        if (st == 1) {
            have = tracker.getCandidate(img);
            if (have) {
                toScreen(m);
                quadPath(q);
                canvas.drawPath(path, candFill);
                canvas.drawPath(path, candLine);
            }
        } else {
            have = tracker.getCorners(img);
            if (have) toScreen(m);
        }

        Bitmap sk = host.sketch();
        if (sk != null && have && st != 0) {
            float[] t = new float[8];
            int turn = host.turn();
            for (int i = 0; i < 4; i++) {
                int j = (i + turn) % 4;
                t[i * 2] = q[j * 2];
                t[i * 2 + 1] = q[j * 2 + 1];
            }
            float bw = sk.getWidth(), bh = sk.getHeight();
            float wTop = len(t, 0, 1), wBot = len(t, 3, 2), hL = len(t, 0, 3), hR = len(t, 1, 2);
            float paperAR = (hL + hR) / Math.max(1f, wTop + wBot);
            float skAR = bh / bw;
            float uw = Math.min(1f, paperAR / skAR) * host.sizeFrac();
            float vh = uw * skAR / paperAR;
            float u0 = (1 - uw) / 2, v0 = (1 - vh) / 2;
            float[] dst = {u0, v0, u0 + uw, v0, u0 + uw, v0 + vh, u0, v0 + vh};
            boolean ok = unit.setPolyToPoly(new float[]{0, 0, 1, 0, 1, 1, 0, 1}, 0, t, 0, 4);
            if (ok) {
                unit.mapPoints(dst);
                for (float v : dst) if (Float.isNaN(v) || Float.isInfinite(v)) ok = false;
            }
            ok = ok && warp.setPolyToPoly(new float[]{0, 0, bw, 0, bw, bh, 0, bh}, 0, dst, 0, 4);
            if (ok) { lastWarp.set(warp); lastSketch = sk; haveLast = true; }
            if (ok || (haveLast && lastSketch == sk)) {
                sketchPaint.setAlpha(st == 1 ? Math.min(host.sketchAlpha(), 110) : host.sketchAlpha());
                canvas.drawBitmap(sk, ok ? warp : lastWarp, sketchPaint);
            }
        }

        if (st == 2 && have) {
            quadPath(q);
            canvas.drawPath(path, line);
            float r = 16 * d;
            for (int i = 0; i < 4; i++) {
                canvas.drawCircle(q[i * 2], q[i * 2 + 1], r, fill);
                canvas.drawCircle(q[i * 2], q[i * 2 + 1], r, ring);
            }
        }
    }

    private void toScreen(float[] m) {
        for (int i = 0; i < 4; i++) {
            q[i * 2] = img[i * 2] * m[0] + m[1];
            q[i * 2 + 1] = img[i * 2 + 1] * m[0] + m[2];
        }
    }

    private void quadPath(float[] p) {
        path.reset();
        path.moveTo(p[0], p[1]);
        for (int i = 1; i < 4; i++) path.lineTo(p[i * 2], p[i * 2 + 1]);
        path.close();
    }

    private static float len(float[] p, int a, int b) {
        return (float) Math.hypot(p[a * 2] - p[b * 2], p[a * 2 + 1] - p[b * 2 + 1]);
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        if (host.state() != 2) return false;
        float[] m = host.mapping();
        if (m == null || !tracker.getCorners(img)) return false;
        float x = e.getX(), y = e.getY();
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: {
                drag = -1;
                float best = 44 * d;
                for (int i = 0; i < 4; i++) {
                    float dd = (float) Math.hypot(img[i * 2] * m[0] + m[1] - x, img[i * 2 + 1] * m[0] + m[2] - y);
                    if (dd < best) { best = dd; drag = i; }
                }
                if (drag < 0 && inside(x, y, m)) drag = 4;
                lastX = x;
                lastY = y;
                return drag >= 0;
            }
            case MotionEvent.ACTION_MOVE: {
                if (drag < 0) return false;
                float dx = (x - lastX) / m[0], dy = (y - lastY) / m[0];
                lastX = x;
                lastY = y;
                if (drag == 4) {
                    for (int i = 0; i < 4; i++) { img[i * 2] += dx; img[i * 2 + 1] += dy; }
                } else {
                    img[drag * 2] += dx;
                    img[drag * 2 + 1] += dy;
                }
                tracker.setCorners(img);
                invalidate();
                return true;
            }
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                drag = -1;
                return true;
        }
        return false;
    }

    private boolean inside(float x, float y, float[] m) {
        boolean in = false;
        for (int i = 0, j = 3; i < 4; j = i++) {
            float xi = img[i * 2] * m[0] + m[1], yi = img[i * 2 + 1] * m[0] + m[2];
            float xj = img[j * 2] * m[0] + m[1], yj = img[j * 2 + 1] * m[0] + m[2];
            if ((yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) in = !in;
        }
        return in;
    }
}
