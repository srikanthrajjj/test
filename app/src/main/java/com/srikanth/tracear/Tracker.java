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
import org.opencv.imgproc.Imgproc;
import org.opencv.video.Video;

import java.util.ArrayList;
import java.util.List;

/**
 * Keeps the 4 corners of the tracing area (in camera-image pixels) stuck to the real surface.
 * Tracks texture points around the area with optical flow and fits a homography.
 */
public class Tracker {

    public interface Listener {
        void onCornersChanged();
        void onStatus(String text);
        void onPaperFound(boolean found);
    }

    private final Listener listener;
    private final float[] corners = new float[8]; // TL, TR, BR, BL (x,y)
    private boolean hasCorners = false;
    private int imgW, imgH;

    private volatile boolean tracking = false;
    private volatile boolean needInit = false;
    private volatile boolean findPaperRequested = false;

    private Mat prevGray;
    private MatOfPoint2f prevPts, refPts;
    private Point[] refCorners;
    private String lastStatus = "";

    public Tracker(Listener l) { listener = l; }

    // ---------- shared state ----------
    public synchronized boolean getCorners(float[] out) {
        if (!hasCorners) return false;
        System.arraycopy(corners, 0, out, 0, 8);
        return true;
    }

    public synchronized void setCorners(float[] c) {
        System.arraycopy(c, 0, corners, 0, 8);
        hasCorners = true;
        if (tracking) needInit = true;
    }

    public synchronized int[] imageSize() { return imgW == 0 ? null : new int[]{imgW, imgH}; }

    public void setTracking(boolean on) {
        tracking = on;
        needInit = on;
    }

    public void requestFindPaper() { findPaperRequested = true; }

    // ---------- per frame (analysis thread) ----------
    public void onFrame(Mat gray) {
        synchronized (this) {
            imgW = gray.cols();
            imgH = gray.rows();
        }

        if (findPaperRequested) {
            findPaperRequested = false;
            float[] q = findPaper(gray);
            if (q != null) {
                setCorners(q);
                listener.onCornersChanged();
            }
            listener.onPaperFound(q != null);
        }

        if (!tracking || !hasCorners) {
            release();
            prevGray = gray.clone();
            return;
        }

        if (needInit || prevGray == null || prevPts == null) {
            init(gray);
            return;
        }

        MatOfPoint2f next = new MatOfPoint2f();
        MatOfByte st = new MatOfByte();
        MatOfFloat err = new MatOfFloat();
        Video.calcOpticalFlowPyrLK(prevGray, gray, prevPts, next, st, err, new Size(21, 21), 3);

        Point[] p0 = refPts.toArray(), p1 = next.toArray();
        byte[] ok = st.toArray();
        List<Point> goodRef = new ArrayList<>(), goodNext = new ArrayList<>();
        for (int i = 0; i < ok.length && i < p1.length; i++) {
            if (ok[i] == 1 && inside(p1[i])) {
                goodRef.add(p0[i]);
                goodNext.add(p1[i]);
            }
        }

        if (goodNext.size() >= 10) {
            MatOfPoint2f r = new MatOfPoint2f(), n = new MatOfPoint2f();
            r.fromList(goodRef);
            n.fromList(goodNext);
            Mat H = Calib3d.findHomography(r, n, Calib3d.RANSAC, 3.0);
            if (!H.empty()) {
                MatOfPoint2f src = new MatOfPoint2f(refCorners), dst = new MatOfPoint2f();
                Core.perspectiveTransform(src, dst, H);
                Point[] c = dst.toArray();
                if (sane(c)) {
                    synchronized (this) {
                        for (int i = 0; i < 4; i++) {
                            // light smoothing to remove jitter
                            corners[i * 2] = (float) (corners[i * 2] * 0.3 + c[i].x * 0.7);
                            corners[i * 2 + 1] = (float) (corners[i * 2 + 1] * 0.3 + c[i].y * 0.7);
                        }
                    }
                    listener.onCornersChanged();
                }
            }
            status("Tracking. Start tracing");
            refPts = r;
            prevPts = n;
        } else {
            status("Lost track. Point back at the area and hold steady");
            needInit = true;
        }
        if (goodNext.size() < 60) needInit = true; // refresh points before they run out

        if (prevGray != null) prevGray.release();
        prevGray = gray.clone();
    }

    private void init(Mat gray) {
        Point[] c;
        synchronized (this) {
            c = new Point[4];
            for (int i = 0; i < 4; i++) c[i] = new Point(corners[i * 2], corners[i * 2 + 1]);
        }
        // Look for detail inside the area and a margin around it (paper edges, table, tape marks)
        Point mid = new Point((c[0].x + c[1].x + c[2].x + c[3].x) / 4, (c[0].y + c[1].y + c[2].y + c[3].y) / 4);
        Point[] grown = new Point[4];
        for (int i = 0; i < 4; i++) {
            grown[i] = new Point(mid.x + (c[i].x - mid.x) * 1.35, mid.y + (c[i].y - mid.y) * 1.35);
        }
        Mat mask = Mat.zeros(gray.size(), CvType.CV_8UC1);
        Imgproc.fillConvexPoly(mask, new MatOfPoint(grown), new Scalar(255));
        MatOfPoint feats = new MatOfPoint();
        Imgproc.goodFeaturesToTrack(gray, feats, 400, 0.005, 6, mask, 3, false, 0.04);
        mask.release();

        Point[] f = feats.toArray();
        if (f.length < 12) {
            status("Not enough detail to track. Add a few tape marks or include the paper edges");
            needInit = true;
            if (prevGray != null) prevGray.release();
            prevGray = gray.clone();
            return;
        }
        refPts = new MatOfPoint2f(f);
        prevPts = new MatOfPoint2f(f);
        refCorners = c;
        if (prevGray != null) prevGray.release();
        prevGray = gray.clone();
        needInit = false;
        status("Tracking. Start tracing");
    }

    private void release() {
        prevPts = null;
        refPts = null;
        if (prevGray != null) { prevGray.release(); prevGray = null; }
    }

    private boolean inside(Point p) {
        return p.x >= 0 && p.y >= 0 && p.x < imgW && p.y < imgH;
    }

    /** Reject wild jumps: the quad must stay convex and reasonably sized. */
    private boolean sane(Point[] c) {
        double area = 0;
        for (int i = 0; i < 4; i++) {
            Point a = c[i], b = c[(i + 1) % 4];
            area += a.x * b.y - b.x * a.y;
        }
        area = Math.abs(area) / 2;
        if (area < imgW * imgH * 0.005 || area > imgW * imgH * 20) return false;
        MatOfPoint q = new MatOfPoint(
                new Point(c[0].x, c[0].y), new Point(c[1].x, c[1].y),
                new Point(c[2].x, c[2].y), new Point(c[3].x, c[3].y));
        return Imgproc.isContourConvex(q);
    }

    /** Finds the biggest 4-sided shape (paper, book page). Returns TL, TR, BR, BL or null. */
    private float[] findPaper(Mat gray) {
        Mat blur = new Mat(), edges = new Mat();
        Imgproc.GaussianBlur(gray, blur, new Size(5, 5), 0);
        Imgproc.Canny(blur, edges, 40, 120);
        Imgproc.dilate(edges, edges, Imgproc.getStructuringElement(Imgproc.MORPH_RECT, new Size(3, 3)));
        List<MatOfPoint> contours = new ArrayList<>();
        Imgproc.findContours(edges, contours, new Mat(), Imgproc.RETR_LIST, Imgproc.CHAIN_APPROX_SIMPLE);
        blur.release();
        edges.release();

        double best = gray.cols() * gray.rows() * 0.06;
        Point[] bestQuad = null;
        for (MatOfPoint cnt : contours) {
            MatOfPoint2f c2 = new MatOfPoint2f(cnt.toArray());
            double peri = Imgproc.arcLength(c2, true);
            MatOfPoint2f approx = new MatOfPoint2f();
            Imgproc.approxPolyDP(c2, approx, 0.02 * peri, true);
            Point[] pts = approx.toArray();
            if (pts.length != 4) continue;
            MatOfPoint ap = new MatOfPoint(pts);
            if (!Imgproc.isContourConvex(ap)) continue;
            double a = Math.abs(Imgproc.contourArea(ap));
            if (a > best) { best = a; bestQuad = pts; }
        }
        if (bestQuad == null) return null;

        // Order: TL (min x+y), BR (max x+y), TR (min y-x), BL (max y-x)
        Point tl = bestQuad[0], br = bestQuad[0], tr = bestQuad[0], bl = bestQuad[0];
        for (Point p : bestQuad) {
            if (p.x + p.y < tl.x + tl.y) tl = p;
            if (p.x + p.y > br.x + br.y) br = p;
            if (p.y - p.x < tr.y - tr.x) tr = p;
            if (p.y - p.x > bl.y - bl.x) bl = p;
        }
        return new float[]{(float) tl.x, (float) tl.y, (float) tr.x, (float) tr.y,
                (float) br.x, (float) br.y, (float) bl.x, (float) bl.y};
    }

    private void status(String s) {
        if (!s.equals(lastStatus)) {
            lastStatus = s;
            listener.onStatus(s);
        }
    }

    public void resetStatus() { lastStatus = ""; }
}
