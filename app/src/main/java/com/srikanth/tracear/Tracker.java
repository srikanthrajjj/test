package com.srikanth.tracear;

import org.opencv.calib3d.Calib3d;
import org.opencv.core.Core;
import org.opencv.core.CvType;
import org.opencv.core.Mat;
import org.opencv.core.MatOfByte;
import org.opencv.core.MatOfFloat;
import org.opencv.core.MatOfPoint;
import org.opencv.core.MatOfPoint2f;
import org.opencv.core.Point;
import org.opencv.core.Scalar;
import org.opencv.core.Size;
import org.opencv.core.TermCriteria;
import org.opencv.imgproc.Imgproc;
import org.opencv.video.Video;

import java.util.ArrayList;
import java.util.List;

/**
 * Keeps 4 corners (in tracking-image pixels) stuck to a flat surface.
 *
 * SEARCH: looks for a paper / taped rectangle and reports it; auto-locks once it is steady.
 * TRACK:  every frame predicts the corners with optical flow, then snaps them to the real
 *         paper edges when it can see them. Smoothed with a One Euro filter (low jitter when
 *         still, low lag when moving).
 */
public class Tracker {

    public static final int IDLE = 0, SEARCH = 1, TRACK = 2;

    public interface Listener {
        void onAutoLocked();
        void onStatus(String text);
    }

    private final Listener listener;
    private volatile int mode = IDLE;
    private volatile boolean frozen = false;

    // Shared with UI thread (guarded by this)
    private final float[] shown = new float[8];      // smoothed corners, TL TR BR BL
    private boolean hasCorners = false;
    private final float[] candidate = new float[8];  // live detection while searching
    private boolean hasCandidate = false;
    private int imgW, imgH;
    private boolean pendingReset = false;

    // Tracking state (analysis thread only)
    private final Point[] raw = new Point[4];
    private Mat prevGray;
    private MatOfPoint2f prevPts;
    private int stableCount = 0;
    private Point[] lastDetect;
    private final OneEuro[] filters = new OneEuro[8];
    private long lastTimeNs = 0;
    private int frameNo = 0;
    private int lostFrames = 0;
    private String lastStatus = "";

    public Tracker(Listener l) {
        listener = l;
        for (int i = 0; i < 8; i++) filters[i] = new OneEuro(0.8, 0.03, 1.0);
    }

    // ---------------- API (any thread) ----------------
    public int getMode() { return mode; }

    public void setFrozen(boolean f) {
        frozen = f;
        if (!f) { pendingReset = true; lastStatus = ""; }
    }

    public void setMode(int m) {
        synchronized (this) {
            mode = m;
            stableCount = 0;
            lastDetect = null;
            hasCandidate = false;
            pendingReset = true;
        }
        lastStatus = "";
    }

    public synchronized boolean getCorners(float[] out) {
        if (!hasCorners) return false;
        System.arraycopy(shown, 0, out, 0, 8);
        return true;
    }

    public synchronized boolean getCandidate(float[] out) {
        if (!hasCandidate) return false;
        System.arraycopy(candidate, 0, out, 0, 8);
        return true;
    }

    /** Manual placement from the UI. */
    public synchronized void setCorners(float[] c) {
        System.arraycopy(c, 0, shown, 0, 8);
        hasCorners = true;
        pendingReset = true;
    }

    public synchronized int[] imageSize() { return imgW == 0 ? null : new int[]{imgW, imgH}; }

    // ---------------- per frame (analysis thread) ----------------
    public void onFrame(Mat gray) {
        boolean reset;
        synchronized (this) {
            imgW = gray.cols();
            imgH = gray.rows();
            reset = pendingReset;
            pendingReset = false;
            if (reset && hasCorners) {
                for (int i = 0; i < 4; i++) raw[i] = new Point(shown[i * 2], shown[i * 2 + 1]);
            }
        }
        long now = System.nanoTime();
        double dt = lastTimeNs == 0 ? 1 / 30.0 : Math.max(1e-3, (now - lastTimeNs) / 1e9);
        lastTimeNs = now;
        frameNo++;

        if (reset) {
            for (OneEuro f : filters) f.reset();
            releaseFlow();
        }

        int m = mode;
        if (m == SEARCH) {
            search(gray);
        } else if (m == TRACK && raw[0] != null) {
            track(gray, dt);
        }

        if (prevGray == null) prevGray = new Mat();
        gray.copyTo(prevGray);
    }

    // ---------------- search + auto lock ----------------
    private void search(Mat gray) {
        List<Point[]> quads = detectQuads(gray, 0.05);
        Point[] best = null;
        double bestArea = 0;
        for (Point[] q : quads) {
            if (!wellInside(q)) continue;
            double a = area(q);
            if (a > bestArea) { bestArea = a; best = q; }
        }
        if (best == null) {
            stableCount = 0;
            lastDetect = null;
            synchronized (this) { hasCandidate = false; }
            status("Looking for paper… fit the whole sheet on screen");
            return;
        }
        best = orderTLTRBRBL(best);
        refine(gray, best);

        double diag = Math.hypot(imgW, imgH);
        if (lastDetect != null && meanDist(lastDetect, best) < diag * 0.012) stableCount++;
        else stableCount = 0;
        lastDetect = best;

        synchronized (this) {
            for (int i = 0; i < 4; i++) { candidate[i * 2] = (float) best[i].x; candidate[i * 2 + 1] = (float) best[i].y; }
            hasCandidate = true;
        }
        status("Paper found. Hold steady…");

        if (stableCount >= 10) {
            synchronized (this) {
                for (int i = 0; i < 4; i++) {
                    raw[i] = best[i].clone();
                    shown[i * 2] = (float) best[i].x;
                    shown[i * 2 + 1] = (float) best[i].y;
                }
                hasCorners = true;
                hasCandidate = false;
                mode = TRACK;
            }
            for (OneEuro f : filters) f.reset();
            releaseFlow();
            lastStatus = "";
            listener.onAutoLocked();
        }
    }

    // ---------------- tracking ----------------
    private void track(Mat gray, double dt) {
        if (frozen) {            // Stand mode: phone is on a stand, keep the sketch perfectly still
            status("Stand mode. Sketch is frozen in place");
            return;
        }
        double size = Math.sqrt(Math.max(1, area(raw)));
        Point[] flowPred = null;
        double motion = 0;

        // 1) Optical flow prediction (frame to frame)
        if (prevGray != null && !prevGray.empty() && prevPts != null && prevPts.rows() >= 8) {
            MatOfPoint2f next = new MatOfPoint2f();
            MatOfByte st = new MatOfByte();
            MatOfFloat err = new MatOfFloat();
            Video.calcOpticalFlowPyrLK(prevGray, gray, prevPts, next, st, err, new Size(21, 21), 3,
                    new TermCriteria(TermCriteria.COUNT | TermCriteria.EPS, 20, 0.03), 0, 1e-4);
            Point[] a = prevPts.toArray(), b = next.toArray();
            byte[] ok = st.toArray();
            List<Point> ga = new ArrayList<>(), gb = new ArrayList<>();
            List<Double> moves = new ArrayList<>();
            for (int i = 0; i < ok.length && i < b.length; i++) {
                if (ok[i] == 1 && inImage(b[i])) { ga.add(a[i]); gb.add(b[i]); moves.add(dist(a[i], b[i])); }
            }
            if (gb.size() >= 8) {
                java.util.Collections.sort(moves);
                motion = moves.get(moves.size() / 2); // median point movement this frame
                MatOfPoint2f ma = new MatOfPoint2f(), mb = new MatOfPoint2f();
                ma.fromList(ga);
                mb.fromList(gb);
                Mat inl = new Mat();
                Mat H = Calib3d.findHomography(ma, mb, Calib3d.RANSAC, 2.5, inl, 2000, 0.995);
                if (!H.empty()) {
                    MatOfPoint2f src = new MatOfPoint2f(raw), dst = new MatOfPoint2f();
                    Core.perspectiveTransform(src, dst, H);
                    Point[] p = dst.toArray();
                    // reject wild jumps: corners can't fly far in one frame
                    if (sane(p) && meanDist(p, raw) < size * 0.25) flowPred = p;
                    byte[] in = new byte[(int) inl.total()];
                    inl.get(0, 0, in);
                    List<Point> keep = new ArrayList<>();
                    for (int i = 0; i < in.length && i < gb.size(); i++) if (in[i] != 0) keep.add(gb.get(i));
                    prevPts = new MatOfPoint2f();
                    prevPts.fromList(keep);
                } else {
                    prevPts = mb;
                }
            } else {
                prevPts = null;
            }
        }

        Point[] predicted = flowPred != null ? flowPred : copy(raw);

        // 2) Snap toward the real paper edges when they are clearly visible
        boolean snapped = false;
        Point[] edge = findMatchingQuad(gray, predicted, size);
        if (edge != null) {
            refine(gray, edge);
            double w = flowPred != null ? 0.5 : 1.0; // blend with flow to avoid jumps
            for (int i = 0; i < 4; i++) {
                predicted[i] = new Point(predicted[i].x + (edge[i].x - predicted[i].x) * w,
                        predicted[i].y + (edge[i].y - predicted[i].y) * w);
            }
            snapped = true;
        }

        // 3) Phone is still: ignore tiny changes so the sketch does not shimmer
        boolean still = flowPred != null && motion < 0.35;
        if (!still) for (int i = 0; i < 4; i++) raw[i] = predicted[i];

        synchronized (this) {
            for (int i = 0; i < 4; i++) {
                shown[i * 2] = (float) filters[i * 2].filter(raw[i].x, dt);
                shown[i * 2 + 1] = (float) filters[i * 2 + 1].filter(raw[i].y, dt);
            }
        }

        // 4) Keep enough texture points around the area for the next frame
        if (prevPts == null || prevPts.rows() < 60 || frameNo % 8 == 0) seedPoints(gray);

        if (snapped || flowPred != null) lostFrames = 0; else lostFrames++;
        if (snapped) status("Locked to the paper edges. Trace away");
        else if (flowPred != null) status("Locked. Trace away");
        else if (lostFrames > 15) status("Holding last spot. Point back at your paper");
    }

    /** Looks for the paper edges near where we expect them (on a smaller image, for speed). */
    private Point[] findMatchingQuad(Mat gray, Point[] predicted, double size) {
        Mat half = new Mat();
        Imgproc.resize(gray, half, new Size(gray.cols() / 2.0, gray.rows() / 2.0), 0, 0, Imgproc.INTER_AREA);
        List<Point[]> quads = detectQuadsIn(half, 0.02);
        half.release();
        Point[] best = null;
        double bestD = Double.MAX_VALUE;
        for (Point[] q : quads) {
            for (Point p : q) { p.x *= 2; p.y *= 2; }
            Point[] aligned = alignTo(q, predicted);
            double d = meanDist(aligned, predicted);
            double ar = area(aligned) / Math.max(1, area(predicted));
            if (d < bestD && ar > 0.8 && ar < 1.25) { bestD = d; best = aligned; }
        }
        return (best != null && bestD < Math.max(6, size * 0.07)) ? best : null;
    }

    private static Point[] copy(Point[] a) {
        Point[] r = new Point[a.length];
        for (int i = 0; i < a.length; i++) r[i] = a[i].clone();
        return r;
    }

    private void seedPoints(Mat gray) {
        Point mid = new Point(0, 0);
        for (Point p : raw) { mid.x += p.x / 4; mid.y += p.y / 4; }
        Point[] grown = new Point[4];
        for (int i = 0; i < 4; i++) grown[i] = new Point(mid.x + (raw[i].x - mid.x) * 1.12, mid.y + (raw[i].y - mid.y) * 1.12);
        Mat mask = Mat.zeros(gray.size(), CvType.CV_8UC1);
        Imgproc.fillConvexPoly(mask, new MatOfPoint(grown), new Scalar(255));
        MatOfPoint feats = new MatOfPoint();
        Imgproc.goodFeaturesToTrack(gray, feats, 250, 0.005, 7, mask, 3, false, 0.04);
        mask.release();
        Point[] f = feats.toArray();
        List<Point> all = new ArrayList<>();
        if (prevPts != null) for (Point p : prevPts.toArray()) all.add(p);
        for (Point p : f) all.add(p);
        if (all.size() > 300) all = all.subList(all.size() - 300, all.size());
        prevPts = new MatOfPoint2f();
        prevPts.fromList(all);
    }

    private void releaseFlow() { prevPts = null; }

    // ---------------- detection ----------------
    private List<Point[]> detectQuads(Mat gray, double minAreaFrac) { return detectQuadsIn(gray, minAreaFrac); }

    private List<Point[]> detectQuadsIn(Mat gray, double minAreaFrac) {
        List<Point[]> out = new ArrayList<>();
        Mat blur = new Mat(), edges = new Mat();
        Imgproc.GaussianBlur(gray, blur, new Size(5, 5), 0);
        Imgproc.Canny(blur, edges, 30, 100);
        Imgproc.dilate(edges, edges, Imgproc.getStructuringElement(Imgproc.MORPH_RECT, new Size(3, 3)));
        List<MatOfPoint> contours = new ArrayList<>();
        Mat hier = new Mat();
        Imgproc.findContours(edges, contours, hier, Imgproc.RETR_LIST, Imgproc.CHAIN_APPROX_SIMPLE);
        blur.release();
        edges.release();
        hier.release();

        double minArea = gray.cols() * gray.rows() * minAreaFrac;
        for (MatOfPoint cnt : contours) {
            if (Math.abs(Imgproc.contourArea(cnt)) < minArea) continue;
            MatOfPoint2f c2 = new MatOfPoint2f(cnt.toArray());
            double peri = Imgproc.arcLength(c2, true);
            MatOfPoint2f approx = new MatOfPoint2f();
            Imgproc.approxPolyDP(c2, approx, 0.025 * peri, true);
            Point[] pts = approx.toArray();
            if (pts.length != 4) continue;
            if (!Imgproc.isContourConvex(new MatOfPoint(pts))) continue;
            if (minAngleCos(pts) > 0.6) continue; // reject very skewed shapes
            out.add(pts);
        }
        return out;
    }

    /** Sub-pixel corner refinement for a crisp, exact fit. */
    private void refine(Mat gray, Point[] q) {
        try {
            MatOfPoint2f m = new MatOfPoint2f(q);
            Imgproc.cornerSubPix(gray, m, new Size(4, 4), new Size(-1, -1),
                    new TermCriteria(TermCriteria.COUNT | TermCriteria.EPS, 20, 0.05));
            Point[] r = m.toArray();
            for (int i = 0; i < 4; i++) if (r[i].x == r[i].x && dist(r[i], q[i]) < 6) q[i] = r[i];
        } catch (Throwable ignored) { }
    }

    // ---------------- geometry helpers ----------------
    private static Point[] orderTLTRBRBL(Point[] q) {
        Point tl = q[0], br = q[0], tr = q[0], bl = q[0];
        for (Point p : q) {
            if (p.x + p.y < tl.x + tl.y) tl = p;
            if (p.x + p.y > br.x + br.y) br = p;
            if (p.y - p.x < tr.y - tr.x) tr = p;
            if (p.y - p.x > bl.y - bl.x) bl = p;
        }
        return new Point[]{tl.clone(), tr.clone(), br.clone(), bl.clone()};
    }

    /** Re-orders a detected quad so each corner matches the closest tracked corner (keeps sketch from flipping). */
    private static Point[] alignTo(Point[] q, Point[] ref) {
        // make q clockwise like ref
        Point[] c = q.clone();
        if (signedArea(c) * signedArea(ref) < 0) { Point t = c[1]; c[1] = c[3]; c[3] = t; }
        Point[] best = null;
        double bd = Double.MAX_VALUE;
        for (int s = 0; s < 4; s++) {
            Point[] r = new Point[4];
            for (int i = 0; i < 4; i++) r[i] = c[(i + s) % 4].clone();
            double d = meanDist(r, ref);
            if (d < bd) { bd = d; best = r; }
        }
        return best;
    }

    private boolean wellInside(Point[] q) {
        double m = 2;
        for (Point p : q) if (p.x < m || p.y < m || p.x > imgW - m || p.y > imgH - m) return false;
        return true;
    }

    private boolean inImage(Point p) { return p.x >= 0 && p.y >= 0 && p.x < imgW && p.y < imgH; }

    private boolean sane(Point[] c) {
        double a = area(c);
        if (a < imgW * imgH * 0.003 || a > imgW * imgH * 40) return false;
        return Imgproc.isContourConvex(new MatOfPoint(c));
    }

    private static double signedArea(Point[] c) {
        double s = 0;
        for (int i = 0; i < 4; i++) { Point a = c[i], b = c[(i + 1) % 4]; s += a.x * b.y - b.x * a.y; }
        return s / 2;
    }

    private static double area(Point[] c) { return Math.abs(signedArea(c)); }

    private static double meanDist(Point[] a, Point[] b) {
        double s = 0;
        for (int i = 0; i < 4; i++) s += dist(a[i], b[i]);
        return s / 4;
    }

    private static double dist(Point a, Point b) { return Math.hypot(a.x - b.x, a.y - b.y); }

    private static double minAngleCos(Point[] p) {
        double worst = 0;
        for (int i = 0; i < 4; i++) {
            Point a = p[(i + 3) % 4], b = p[i], c = p[(i + 1) % 4];
            double x1 = a.x - b.x, y1 = a.y - b.y, x2 = c.x - b.x, y2 = c.y - b.y;
            double cos = Math.abs((x1 * x2 + y1 * y2) / (Math.hypot(x1, y1) * Math.hypot(x2, y2) + 1e-9));
            worst = Math.max(worst, cos);
        }
        return worst;
    }

    private void status(String s) {
        if (!s.equals(lastStatus)) {
            lastStatus = s;
            listener.onStatus(s);
        }
    }

    /** One Euro filter: smooth when still, responsive when moving. */
    static final class OneEuro {
        private final double minCut, beta, dCut;
        private double x, dx;
        private boolean init = false;

        OneEuro(double minCut, double beta, double dCut) { this.minCut = minCut; this.beta = beta; this.dCut = dCut; }

        void reset() { init = false; }

        double filter(double v, double dt) {
            if (!init) { init = true; x = v; dx = 0; return v; }
            double d = (v - x) / dt;
            double ad = alpha(dCut, dt);
            dx = ad * d + (1 - ad) * dx;
            double cut = minCut + beta * Math.abs(dx);
            double a = alpha(cut, dt);
            x = a * v + (1 - a) * x;
            return x;
        }

        private static double alpha(double cutoff, double dt) {
            double tau = 1.0 / (2 * Math.PI * cutoff);
            return 1.0 / (1.0 + tau / dt);
        }
    }
}
