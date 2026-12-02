package com.srikanth.tracear;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.view.MotionEvent;
import android.view.View;

/** Corner handles for manual fitting. Only visible and touchable in manual mode. */
public class OverlayView extends View {

    public interface Mapper {
        /** Returns {scale, offsetX, offsetY} from tracking-image pixels to this view, or null. */
        float[] mapping();
    }

    private final Tracker tracker;
    private final Mapper mapper;
    private boolean editing = false;

    private final float[] img = new float[8];
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private int drag = -1;
    private float lastX, lastY;
    private final float d;

    public OverlayView(Context c, Tracker tracker, Mapper mapper) {
        super(c);
        this.tracker = tracker;
        this.mapper = mapper;
        d = getResources().getDisplayMetrics().density;
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeWidth(2 * d);
        line.setColor(0xFF4F8CFF);
        line.setPathEffect(new android.graphics.DashPathEffect(new float[]{10 * d, 6 * d}, 0));
        fill.setColor(0x554F8CFF);
        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(3 * d);
        ring.setColor(Color.WHITE);
    }

    public void setEditing(boolean e) {
        editing = e;
        invalidate();
    }

    public boolean isEditing() { return editing; }

    /** Starting box in the middle of the screen, shaped like the sketch (h/w ratio). */
    public boolean placeDefault(float ratio) {
        float[] m = mapper.mapping();
        if (m == null || getWidth() == 0) return false;
        float W = getWidth(), H = getHeight();
        float w = W * 0.7f, h = w * ratio;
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
        if (!editing) return;
        float[] m = mapper.mapping();
        if (m == null || !tracker.getCorners(img)) return;
        path.reset();
        for (int i = 0; i < 4; i++) {
            float x = img[i * 2] * m[0] + m[1], y = img[i * 2 + 1] * m[0] + m[2];
            if (i == 0) path.moveTo(x, y); else path.lineTo(x, y);
        }
        path.close();
        canvas.drawPath(path, line);
        float r = 16 * d;
        for (int i = 0; i < 4; i++) {
            float x = img[i * 2] * m[0] + m[1], y = img[i * 2 + 1] * m[0] + m[2];
            canvas.drawCircle(x, y, r, fill);
            canvas.drawCircle(x, y, r, ring);
        }
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        if (!editing) return false;
        float[] m = mapper.mapping();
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
