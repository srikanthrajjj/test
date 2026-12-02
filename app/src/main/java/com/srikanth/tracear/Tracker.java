package com.srikanth.tracear;

import org.opencv.calib3d.Calib3d;
import org.opencv.core.Core;
import org.opencv.core.CvType;
import org.opencv.core.Mat;
import org.opencv.core.MatOfByte;
import org.opencv.core.MatOfFloat;
import org.opencv.core.MatOfInt;
import org.opencv.core.MatOfPoint;
import org.opencv.core.MatOfPoint2f;
import org.opencv.core.Point;
import org.opencv.core.Scalar;
import org.opencv.core.Size;
import org.opencv.core.TermCriteria;
import org.opencv.imgproc.Imgproc;
import org.opencv.video.Video;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Keeps 4 corners (in tracking-image pixels) on a flat surface.
 *
 * SEARCH: finds the paper (two detectors + straight-line corner fitting), shows a steady
 *         preview, and auto-locks once it has been stable for a moment.
 * TRACK:  "smart still" behaviour.
 *         - Phone still  -> corners frozen. Nothing moves, nothing flickers.
 *         - Phone moving -> corners follow the camera motion (optical flow + homography).
 *         - Phone stops  -> one gentle re-fit to the real paper edges, then frozen again.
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
    private final float[] shown = new float[8];      // TL TR BR BL
    private boolean hasCorners = false;
    private final float[] candidate = new float[8];
    private boolean hasCandidate = false;
    private int imgW, imgH;
    private boolean pendingReset = false;

    // Analysis thread only
    private final Point[] raw = new Point[4];
    private Point[] target;          // re-fit animation target
    private Mat prevGray;
    private MatOfPoint2f prevPts;
    private int frameNo = 0;
    private int stillFrames = 0;
    private boolean refitDone = true;
    private String lastStatus = "";

    // Search smoothing
    private Point[] candAvg;
    private int candStable = 0, candMissing = 0;

    public Tracker(Listener l) { listener = l; }

    // ---------------- API ----------------
    public int getMode() { return mode; }

    public synchronized void setMode(int m) {
        mode = m;
        candAvg = null;
        candStable = 0;
        candMissing = 0;
        hasCandidate = false;
        pendingReset = true;
        lastStatus = "";
    }

    public synchronized void setFrozen(boolean f) {
        frozen = f;
        if (!f) pendingReset = true;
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

    public synchronized void setCorners(float[] c) {
        System.arraycopy(c, 0, shown, 0, 8);
        hasCorners = true;
        pendingReset = true;
    }

    public synchronized int[] imageSize() { return imgW == 0 ? null : new int[]{imgW, imgH}; }

    // ---------------- per frame ----------------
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
        frameNo++;
        if (reset) {
            prevPts = null;
            target = null;
            stillFrames = 0;
            refitDone = true;
        }

        int m = mode;
        if (m == SEARCH) search(gray);
        else if (m == TRACK && raw[0] != null) track(gray);

        if (prevGray == null) prevGray = new Mat();
        gray.copyTo(prevGray);
    }

    // ---------------- search + auto lock ----------------
    private void search(Mat gray) {
        Point[] best = null;
        double bestScore = 0;
        for (Point[] q : findPapers(gray, 0.06)) {
            if (!wellInside(q)) continue;
            double score = area(q);
            if (candAvg != null) score /= (1 + meanDist(alignTo(q, candAvg), candAvg) / 20.0); // prefer the same paper
            if (score > bestScore) { bestScore = score; best = q; }
        }

        if (best == null) {
            candMissing++;
            candStable = 0;
            if (candMissing > 20) {          // only hide after ~0.7 s, so the preview never blinks
                candAvg = null;
                synchronized (this) { hasCandidate = false; }
                status("Looking for paper… keep all 4 corners on screen");
            }
            return;
        }
        candMissing = 0;
        best = candAvg == null ? orderTLTRBRBL(best) : alignTo(best, candAvg);

        double diag = Math.hypot(imgW, imgH);
        if (candAvg != null && meanDist(best, candAvg) < diag * 0.025) candStable++;
        else candStable = 0;

        if (candAvg == null || meanDist(best, candAvg) > diag * 0.08) {
            candAvg = best;
        } else {
            for (int i = 0; i < 4; i++) {   // running average = steady preview
                candAvg[i].x = candAvg[i].x * 0.6 + best[i].x * 0.4;
                candAvg[i].y = candAvg[i].y * 0.6 + best[i].y * 0.4;
            }
        }
        synchronized (this) {
            for (int i = 0; i < 4; i++) { candidate[i * 2] = (float) candAvg[i].x; candidate[i * 2 + 1] = (float) candAvg[i].y; }
            hasCandidate = true;
        }
        status("Paper found. Hold steady…");

        if (candStable >= 8) {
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
            prevPts = null;
            target = null;
            stillFrames = 0;
            refitDone = true;
            lastStatus = "";
            listener.onAutoLocked();
        }
    }

    // ---------------- smart tracking ----------------
    private void track(Mat gray) {
        if (frozen) {
            status("Stand mode. Sketch is frozen in place");
            return;
        }
        double size = Math.sqrt(Math.max(1, area(raw)));
        double motion = 0;
        Mat H = null;

        if (prevGray != null && !prevGray.empty() && prevPts != null && prevPts.rows() >= 10) {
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
            if (gb.size() >= 10) {
                Collections.sort(moves);
                motion = moves.get(moves.size() / 2);
                MatOfPoint2f ma = new MatOfPoint2f(), mb = new MatOfPoint2f();
                ma.fromList(ga);
                mb.fromList(gb);
                Mat inl = new Mat();
                Mat h = Calib3d.findHomography(ma, mb, Calib3d.RANSAC, 2.0, inl, 2000, 0.995);
                if (!h.empty()) {
                    H = h;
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

        boolean moving = H != null && motion > 0.6;
        if (moving) stillFrames = 0; else stillFrames++;

        if (moving) {
            Point[] p = apply(H, raw);
            if (p != null && sane(p) && meanDist(p, raw) < size * 0.3) {
                for (int i = 0; i < 4; i++) raw[i] = p[i];
                if (target != null) target = apply(H, target);
            }
            refitDone = false;
            status("Following your paper…");
        } else if (!refitDone && stillFrames == 5) {
            // Phone just settled: one precise re-fit to the real edges
            Point[] edge = matchPaper(gray, raw, size);
            if (edge != null) target = edge;
            refitDone = true;
        }

        // Gentle animation toward the re-fit target (no snapping, no flicker)
        if (target != null) {
            double maxErr = 0;
            for (int i = 0; i < 4; i++) {
                raw[i] = new Point(raw[i].x + (target[i].x - raw[i].x) * 0.3, raw[i].y + (target[i].y - raw[i].y) * 0.3);
                maxErr = Math.max(maxErr, dist(raw[i], target[i]));
            }
            if (maxErr < 0.2) target = null;
        }

        if (!moving && target == null) status("Locked. Trace away");

        synchronized (this) {
            for (int i = 0; i < 4; i++) { shown[i * 2] = (float) raw[i].x; shown[i * 2 + 1] = (float) raw[i].y; }
        }

        if (prevPts == null || prevPts.rows() < 80 || (moving && frameNo % 6 == 0)) seedPoints(gray);
    }

    private Point[] apply(Mat H, Point[] pts) {
        try {
            MatOfPoint2f src = new MatOfPoint2f(pts), dst = new MatOfPoint2f();
            Core.perspectiveTransform(src, dst, H);
            return dst.toArray();
        } catch (Throwable t) {
            return null;
        }
    }

    private void seedPoints(Mat gray) {
        Point mid = new Point(0, 0);
        for (Point p : raw) { mid.x += p.x / 4; mid.y += p.y / 4; }
        Point[] grown = new Point[4];
        for (int i = 0; i < 4; i++) grown[i] = new Point(mid.x + (raw[i].x - mid.x) * 1.15, mid.y + (raw[i].y - mid.y) * 1.15);
        Mat mask = Mat.zeros(gray.size(), CvType.CV_8UC1);
        Imgproc.fillConvexPoly(mask, new MatOfPoint(grown), new Scalar(255));
        MatOfPoint feats = new MatOfPoint();
        Imgproc.goodFeaturesToTrack(gray, feats, 300, 0.004, 7, mask, 3, false, 0.04);
        mask.release();
        List<Point> all = new ArrayList<>();
        if (prevPts != null) Collections.addAll(all, prevPts.toArray());
        Collections.addAll(all, feats.toArray());
        if (all.size() > 350) all = all.subList(all.size() - 350, all.size());
        prevPts = new MatOfPoint2f();
        prevPts.fromList(all);
    }

    /**
     * Finds the paper near the expected corners. If one corner is hidden (hand, pencil), the other
     * three are trusted and the hidden one keeps its tracked spot, shifted with the paper.
     */
    private Point[] matchPaper(Mat gray, Point[] expected, double size) {
        Point[] best = null;
        double bestScore = Double.MAX_VALUE;
        double tol = Math.max(6, size * 0.06);
        for (Point[] q : findPapers(gray, 0.02)) {
            Point[] a = alignTo(q, expected);
            boolean[] good = new boolean[4];
            int nGood = 0;
            for (int i = 0; i < 4; i++) { good[i] = dist(a[i], expected[i]) < tol; if (good[i]) nGood++; }
            Point[] res;
            if (nGood == 4) {
                res = a;
            } else if (nGood == 3) {
                double dx = 0, dy = 0;
                int bad = -1;
                for (int i = 0; i < 4; i++) {
                    if (good[i]) { dx += (a[i].x - expected[i].x) / 3; dy += (a[i].y - expected[i].y) / 3; }
                    else bad = i;
                }
                res = new Point[4];
                for (int i = 0; i < 4; i++) res[i] = a[i].clone();
                res[bad] = new Point(expected[bad].x + dx, expected[bad].y + dy);
            } else {
                continue;
            }
            double sc = meanDist(res, expected);
            if (sc < bestScore) { bestScore = sc; best = res; }
        }
        return best;
    }

    // ---------------- paper detection ----------------
    /** Two detectors (edges + brightness), corners refined by fitting straight lines to each side. */
    private List<Point[]> findPapers(Mat gray, double minAreaFrac) {
        List<Point[]> out = new ArrayList<>();
        Mat blur = new Mat();
        Imgproc.GaussianBlur(gray, blur, new Size(5, 5), 0);

        Mat edges = new Mat();
        Imgproc.Canny(blur, edges, 30, 90);
        Imgproc.dilate(edges, edges, Imgproc.getStructuringElement(Imgproc.MORPH_RECT, new Size(3, 3)));
        collectQuads(edges, minAreaFrac, out, false);
        edges.release();

        Mat bin = new Mat();
        Imgproc.threshold(blur, bin, 0, 255, Imgproc.THRESH_BINARY | Imgproc.THRESH_OTSU);
        Imgproc.morphologyEx(bin, bin, Imgproc.MORPH_OPEN, Imgproc.getStructuringElement(Imgproc.MORPH_RECT, new Size(5, 5)));
        collectQuads(bin, minAreaFrac, out, true);
        bin.release();
        blur.release();
        return out;
    }

    private void collectQuads(Mat binary, double minAreaFrac, List<Point[]> out, boolean filled) {
        List<MatOfPoint> contours = new ArrayList<>();
        Mat hier = new Mat();
        Imgproc.findContours(binary, contours, hier, Imgproc.RETR_LIST, Imgproc.CHAIN_APPROX_NONE);
        hier.release();
        double minArea = binary.cols() * binary.rows() * minAreaFrac;
        for (MatOfPoint cnt : contours) {
            double cArea = Math.abs(Imgproc.contourArea(cnt));
            Point[] cpAll = cnt.toArray();
            if (filled && cArea < minArea) continue;
            if (!filled) {
                // edge contours may be open lines: judge them by their bounding size instead
                org.opencv.core.Rect br = Imgproc.boundingRect(cnt);
                if ((double) br.width * br.height < minArea) continue;
            }
            Point[] cp = cnt.toArray();
            MatOfInt hi = new MatOfInt();
            Imgproc.convexHull(cnt, hi);
            int[] idx = hi.toArray();
            Point[] hp = new Point[idx.length];
            for (int i = 0; i < idx.length; i++) hp[i] = cp[idx[i]];
            MatOfPoint2f h2 = new MatOfPoint2f(hp);
            double peri = Imgproc.arcLength(h2, true);
            MatOfPoint2f approx = new MatOfPoint2f();
            Imgproc.approxPolyDP(h2, approx, 0.03 * peri, true);
            Point[] q = approx.toArray();
            if (q.length != 4) continue;
            if (!Imgproc.isContourConvex(new MatOfPoint(q))) continue;
            if (maxAngleCos(q) > 0.5) continue;
            if (area(q) < minArea) continue;
            if (filled && cArea < area(q) * 0.85) continue; // must really be a filled quad, not a random blob
            Point[] refined = fitSides(cp, q);
            out.add(refined != null ? refined : q);
        }
    }

    /** Fits a straight line along each side; corners = line intersections (exact, even if a corner is covered). */
    private static Point[] fitSides(Point[] contour, Point[] q) {
        double[][] lines = new double[4][];
        for (int s = 0; s < 4; s++) {
            Point a = q[s], b = q[(s + 1) % 4];
            double len = dist(a, b);
            if (len < 10) return null;
            List<Point> pts = new ArrayList<>();
            for (Point p : contour) {
                double t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len);
                if (t < 0.12 || t > 0.88) continue;
                double d = Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len;
                if (d < 4) pts.add(p);
            }
            if (pts.size() < 8) return null;
            Mat line = new Mat();
            MatOfPoint2f mp = new MatOfPoint2f();
            mp.fromList(pts);
            Imgproc.fitLine(mp, line, Imgproc.DIST_HUBER, 0, 0.01, 0.01);
            float[] l = new float[4];
            line.get(0, 0, l);
            lines[s] = new double[]{l[0], l[1], l[2], l[3]};
        }
        Point[] r = new Point[4];
        for (int i = 0; i < 4; i++) {
            Point p = intersect(lines[(i + 3) % 4], lines[i]);
            if (p == null || dist(p, q[i]) > 15) return null;
            r[i] = p;
        }
        return r;
    }

    private static Point intersect(double[] l1, double[] l2) {
        double d = l1[0] * l2[1] - l1[1] * l2[0];
        if (Math.abs(d) < 1e-6) return null;
        double t = ((l2[2] - l1[2]) * l2[1] - (l2[3] - l1[3]) * l2[0]) / d;
        return new Point(l1[2] + l1[0] * t, l1[3] + l1[1] * t);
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

    private static Point[] alignTo(Point[] q, Point[] ref) {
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
        double m = 3;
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

    private static double maxAngleCos(Point[] p) {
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
}
