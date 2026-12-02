package com.srikanth.tracear;

import android.graphics.Bitmap;

/** Turns a photo into dark outlines on a transparent background (Sobel edges). */
public final class LineArt {
    private LineArt() {}

    public static Bitmap make(Bitmap src) {
        int w = src.getWidth(), h = src.getHeight();
        int[] px = new int[w * h];
        src.getPixels(px, 0, w, 0, 0, w, h);

        float[] g = new float[w * h];
        for (int i = 0; i < px.length; i++) {
            int c = px[i];
            g[i] = ((c >> 16) & 255) * 0.299f + ((c >> 8) & 255) * 0.587f + (c & 255) * 0.114f;
        }
        float[] b = new float[w * h];
        for (int y = 1; y < h - 1; y++) {
            for (int x = 1; x < w - 1; x++) {
                float s = 0;
                for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) s += g[(y + j) * w + x + i];
                b[y * w + x] = s / 9f;
            }
        }
        int[] out = new int[w * h];
        for (int y = 2; y < h - 2; y++) {
            for (int x = 2; x < w - 2; x++) {
                int i = y * w + x;
                float gx = -b[i - w - 1] - 2 * b[i - 1] - b[i + w - 1] + b[i - w + 1] + 2 * b[i + 1] + b[i + w + 1];
                float gy = -b[i - w - 1] - 2 * b[i - w] - b[i - w + 1] + b[i + w - 1] + 2 * b[i + w] + b[i + w + 1];
                float m = (float) Math.sqrt(gx * gx + gy * gy);
                int a = m < 40 ? 0 : (int) Math.min(255, m * 1.6f);
                // Dark outline
                out[i] = (a << 24) | (0x10 << 16) | (0x10 << 8) | 0x10;
            }
        }
        return Bitmap.createBitmap(out, w, h, Bitmap.Config.ARGB_8888);
    }
}
