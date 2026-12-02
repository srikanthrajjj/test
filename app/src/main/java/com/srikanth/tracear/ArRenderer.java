package com.srikanth.tracear;

import android.graphics.Bitmap;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.opengl.GLSurfaceView;
import android.opengl.GLUtils;
import android.opengl.Matrix;
import android.view.MotionEvent;

import com.google.ar.core.Anchor;
import com.google.ar.core.Camera;
import com.google.ar.core.Coordinates2d;
import com.google.ar.core.DepthPoint;
import com.google.ar.core.Frame;
import com.google.ar.core.HitResult;
import com.google.ar.core.Plane;
import com.google.ar.core.Point;
import com.google.ar.core.Pose;
import com.google.ar.core.Session;
import com.google.ar.core.Trackable;
import com.google.ar.core.TrackingState;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.concurrent.ArrayBlockingQueue;

import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;

/** Draws the camera feed, finds walls/surfaces, and pins the sketch where the user taps. */
public class ArRenderer implements GLSurfaceView.Renderer {

    public interface Listener { void onStatus(String text); }

    private final MainActivity activity;
    private final Listener listener;
    private Session session;

    // Shared with the UI thread
    public final ArrayBlockingQueue<MotionEvent> taps = new ArrayBlockingQueue<>(8);
    public volatile Bitmap pendingBitmap;
    public volatile float opacity = 0.5f;
    public volatile float sizeMeters = 0.5f;
    public volatile float rotationDeg = 0f;
    public volatile boolean locked = false;
    public volatile boolean clearRequested = false;

    private Anchor anchor;
    private float aspect = 1f; // height / width of the image
    private boolean hasImage = false;
    private String lastStatus = "";
    private int viewW = 1, viewH = 1;

    // Camera background
    private int camTex, bgProgram, bgPos, bgUv, bgSampler;
    private final FloatBuffer bgQuad = floatBuf(new float[]{-1, -1, 1, -1, -1, 1, 1, 1});
    private final FloatBuffer bgUvBuf = floatBuf(new float[8]);

    // Sketch quad
    private int imgTex, qProgram, qPos, qUv, qMvp, qAlpha, qSampler;
    private final FloatBuffer qVerts = floatBuf(new float[]{
            -0.5f, -0.5f, 0, 0.5f, -0.5f, 0, -0.5f, 0.5f, 0, 0.5f, 0.5f, 0});
    private final FloatBuffer qUvs = floatBuf(new float[]{0, 1, 1, 1, 0, 0, 1, 0});

    private final float[] proj = new float[16], view = new float[16], model = new float[16],
            tmp = new float[16], mvp = new float[16], vp = new float[16];

    public ArRenderer(MainActivity activity, Listener listener) {
        this.activity = activity;
        this.listener = listener;
    }

    public void setSession(Session s) { this.session = s; }

    @Override
    public void onSurfaceCreated(GL10 gl, EGLConfig config) {
        GLES20.glClearColor(0f, 0f, 0f, 1f);

        int[] t = new int[2];
        GLES20.glGenTextures(2, t, 0);
        camTex = t[0];
        imgTex = t[1];

        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, camTex);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);

        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, imgTex);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);

        bgProgram = program(
                "attribute vec4 aPos; attribute vec2 aUv; varying vec2 vUv;" +
                        "void main(){ gl_Position = aPos; vUv = aUv; }",
                "#extension GL_OES_EGL_image_external : require\n" +
                        "precision mediump float; varying vec2 vUv; uniform samplerExternalOES uTex;" +
                        "void main(){ gl_FragColor = texture2D(uTex, vUv); }");
        bgPos = GLES20.glGetAttribLocation(bgProgram, "aPos");
        bgUv = GLES20.glGetAttribLocation(bgProgram, "aUv");
        bgSampler = GLES20.glGetUniformLocation(bgProgram, "uTex");

        qProgram = program(
                "uniform mat4 uMvp; attribute vec4 aPos; attribute vec2 aUv; varying vec2 vUv;" +
                        "void main(){ gl_Position = uMvp * aPos; vUv = aUv; }",
                "precision mediump float; varying vec2 vUv; uniform sampler2D uTex; uniform float uAlpha;" +
                        "void main(){ vec4 c = texture2D(uTex, vUv); gl_FragColor = vec4(c.rgb, c.a * uAlpha); }");
        qPos = GLES20.glGetAttribLocation(qProgram, "aPos");
        qUv = GLES20.glGetAttribLocation(qProgram, "aUv");
        qMvp = GLES20.glGetUniformLocation(qProgram, "uMvp");
        qAlpha = GLES20.glGetUniformLocation(qProgram, "uAlpha");
        qSampler = GLES20.glGetUniformLocation(qProgram, "uTex");
    }

    @Override
    public void onSurfaceChanged(GL10 gl, int width, int height) {
        GLES20.glViewport(0, 0, width, height);
        viewW = width;
        viewH = height;
        activity.onDisplayChanged(width, height);
    }

    @Override
    public void onDrawFrame(GL10 gl) {
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT | GLES20.GL_DEPTH_BUFFER_BIT);
        if (session == null) return;
        activity.applyDisplayGeometry(session);

        Bitmap b = pendingBitmap;
        if (b != null) {
            pendingBitmap = null;
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, imgTex);
            GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, b, 0);
            aspect = (float) b.getHeight() / b.getWidth();
            hasImage = true;
        }

        if (clearRequested) {
            clearRequested = false;
            if (anchor != null) { anchor.detach(); anchor = null; }
        }

        Frame frame;
        try {
            session.setCameraTextureName(camTex);
            frame = session.update();
        } catch (Throwable e) {
            status("Camera problem: " + e.getMessage());
            return;
        }
        Camera camera = frame.getCamera();

        if (frame.hasDisplayGeometryChanged()) {
            bgQuad.position(0);
            bgUvBuf.position(0);
            frame.transformCoordinates2d(Coordinates2d.OPENGL_NORMALIZED_DEVICE_COORDINATES, bgQuad,
                    Coordinates2d.TEXTURE_NORMALIZED, bgUvBuf);
        }
        if (frame.getTimestamp() != 0) drawBackground();

        if (camera.getTrackingState() != TrackingState.TRACKING) {
            taps.clear();
            status("Move your phone slowly so it can see the room");
            return;
        }

        MotionEvent tap = taps.poll();
        if (tap != null && hasImage && !locked) {
            placeAt(frame, camera, tap.getX(), tap.getY());
        }
        if (tap != null) tap.recycle();

        if (!hasImage) {
            status("Tap Image to pick a sketch");
        } else if (anchor == null) {
            status(surfaceFound() ? "Surface found. Tap the wall or paper to pin the sketch"
                    : "Point at the wall and move slowly to find it");
        } else if (anchor.getTrackingState() == TrackingState.TRACKING) {
            status(locked ? "Locked. Start tracing" : "Pinned. Adjust, then Lock. Tap again to move it");
        } else {
            status("Lost the spot. Point back at it");
        }

        if (anchor == null || !hasImage || anchor.getTrackingState() != TrackingState.TRACKING) return;

        camera.getProjectionMatrix(proj, 0, 0.05f, 100f);
        camera.getViewMatrix(view, 0);
        anchor.getPose().toMatrix(model, 0);
        Matrix.translateM(model, 0, 0f, 0f, 0.002f); // sit just in front of the surface
        Matrix.rotateM(model, 0, rotationDeg, 0f, 0f, 1f);
        Matrix.scaleM(model, 0, sizeMeters, sizeMeters * aspect, 1f);
        Matrix.multiplyMM(vp, 0, proj, 0, view, 0);
        Matrix.multiplyMM(mvp, 0, vp, 0, model, 0);
        drawQuad();
    }

    private boolean surfaceFound() {
        for (Plane p : session.getAllTrackables(Plane.class)) {
            if (p.getTrackingState() == TrackingState.TRACKING && p.getSubsumedBy() == null) return true;
        }
        return false;
    }

    private void placeAt(Frame frame, Camera camera, float x, float y) {
        HitResult chosen = null;
        for (HitResult hit : frame.hitTest(x, y)) {
            Trackable tr = hit.getTrackable();
            if (tr instanceof Plane && ((Plane) tr).isPoseInPolygon(hit.getHitPose())) { chosen = hit; break; }
            if (tr instanceof DepthPoint) { chosen = hit; break; }
            if (tr instanceof Point && ((Point) tr).getOrientationMode()
                    == Point.OrientationMode.ESTIMATED_SURFACE_NORMAL) { chosen = hit; break; }
        }
        if (chosen == null) {
            status("No surface there yet. Move slowly and try again");
            return;
        }

        Pose hp = chosen.getHitPose();
        float[] n = hp.getYAxis();
        float[] pos = hp.getTranslation();
        float[] camPos = camera.getPose().getTranslation();
        float[] toCam = {camPos[0] - pos[0], camPos[1] - pos[1], camPos[2] - pos[2]};
        if (dot(n, toCam) < 0) { n[0] = -n[0]; n[1] = -n[1]; n[2] = -n[2]; }
        normalize(n);

        float[] up;
        if (Math.abs(n[1]) < 0.6f) {
            // Wall: keep the image upright with gravity
            up = new float[]{0, 1, 0};
        } else {
            // Floor or table: image top points away from the user
            float[] z = camera.getPose().getZAxis();
            up = new float[]{-z[0], -z[1], -z[2]};
        }
        float d = dot(up, n);
        up = new float[]{up[0] - n[0] * d, up[1] - n[1] * d, up[2] - n[2] * d};
        if (len(up) < 1e-3f) up = new float[]{0, 0, -1};
        normalize(up);
        float[] right = cross(up, n);
        normalize(right);

        float[] q = quatFromBasis(right, up, n);
        Pose pose = new Pose(pos, q);
        if (anchor != null) anchor.detach();
        anchor = chosen.getTrackable().createAnchor(pose);
    }

    private void drawBackground() {
        GLES20.glDisable(GLES20.GL_DEPTH_TEST);
        GLES20.glDepthMask(false);
        GLES20.glUseProgram(bgProgram);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, camTex);
        GLES20.glUniform1i(bgSampler, 0);
        bgQuad.position(0);
        bgUvBuf.position(0);
        GLES20.glVertexAttribPointer(bgPos, 2, GLES20.GL_FLOAT, false, 0, bgQuad);
        GLES20.glVertexAttribPointer(bgUv, 2, GLES20.GL_FLOAT, false, 0, bgUvBuf);
        GLES20.glEnableVertexAttribArray(bgPos);
        GLES20.glEnableVertexAttribArray(bgUv);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
        GLES20.glDisableVertexAttribArray(bgPos);
        GLES20.glDisableVertexAttribArray(bgUv);
        GLES20.glDepthMask(true);
    }

    private void drawQuad() {
        GLES20.glEnable(GLES20.GL_BLEND);
        GLES20.glBlendFunc(GLES20.GL_SRC_ALPHA, GLES20.GL_ONE_MINUS_SRC_ALPHA);
        GLES20.glDisable(GLES20.GL_CULL_FACE);
        GLES20.glUseProgram(qProgram);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, imgTex);
        GLES20.glUniform1i(qSampler, 0);
        GLES20.glUniformMatrix4fv(qMvp, 1, false, mvp, 0);
        GLES20.glUniform1f(qAlpha, opacity);
        qVerts.position(0);
        qUvs.position(0);
        GLES20.glVertexAttribPointer(qPos, 3, GLES20.GL_FLOAT, false, 0, qVerts);
        GLES20.glVertexAttribPointer(qUv, 2, GLES20.GL_FLOAT, false, 0, qUvs);
        GLES20.glEnableVertexAttribArray(qPos);
        GLES20.glEnableVertexAttribArray(qUv);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
        GLES20.glDisableVertexAttribArray(qPos);
        GLES20.glDisableVertexAttribArray(qUv);
        GLES20.glDisable(GLES20.GL_BLEND);
    }

    private void status(String s) {
        if (!s.equals(lastStatus)) {
            lastStatus = s;
            listener.onStatus(s);
        }
    }

    // ---------- helpers ----------
    private static FloatBuffer floatBuf(float[] a) {
        FloatBuffer f = ByteBuffer.allocateDirect(a.length * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
        f.put(a).position(0);
        return f;
    }

    private static int shader(int type, String src) {
        int s = GLES20.glCreateShader(type);
        GLES20.glShaderSource(s, src);
        GLES20.glCompileShader(s);
        int[] ok = new int[1];
        GLES20.glGetShaderiv(s, GLES20.GL_COMPILE_STATUS, ok, 0);
        if (ok[0] == 0) throw new RuntimeException("Shader error: " + GLES20.glGetShaderInfoLog(s));
        return s;
    }

    private static int program(String vs, String fs) {
        int p = GLES20.glCreateProgram();
        GLES20.glAttachShader(p, shader(GLES20.GL_VERTEX_SHADER, vs));
        GLES20.glAttachShader(p, shader(GLES20.GL_FRAGMENT_SHADER, fs));
        GLES20.glLinkProgram(p);
        return p;
    }

    private static float dot(float[] a, float[] b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

    private static float len(float[] a) { return (float) Math.sqrt(dot(a, a)); }

    private static void normalize(float[] a) {
        float l = len(a);
        if (l > 0) { a[0] /= l; a[1] /= l; a[2] /= l; }
    }

    private static float[] cross(float[] a, float[] b) {
        return new float[]{a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]};
    }

    /** Quaternion (x, y, z, w) for a rotation whose columns are the X, Y, Z axes. */
    private static float[] quatFromBasis(float[] x, float[] y, float[] z) {
        float m00 = x[0], m10 = x[1], m20 = x[2];
        float m01 = y[0], m11 = y[1], m21 = y[2];
        float m02 = z[0], m12 = z[1], m22 = z[2];
        float tr = m00 + m11 + m22;
        float qx, qy, qz, qw;
        if (tr > 0) {
            float s = (float) Math.sqrt(tr + 1.0) * 2;
            qw = 0.25f * s; qx = (m21 - m12) / s; qy = (m02 - m20) / s; qz = (m10 - m01) / s;
        } else if (m00 > m11 && m00 > m22) {
            float s = (float) Math.sqrt(1.0 + m00 - m11 - m22) * 2;
            qw = (m21 - m12) / s; qx = 0.25f * s; qy = (m01 + m10) / s; qz = (m02 + m20) / s;
        } else if (m11 > m22) {
            float s = (float) Math.sqrt(1.0 + m11 - m00 - m22) * 2;
            qw = (m02 - m20) / s; qx = (m01 + m10) / s; qy = 0.25f * s; qz = (m12 + m21) / s;
        } else {
            float s = (float) Math.sqrt(1.0 + m22 - m00 - m11) * 2;
            qw = (m10 - m01) / s; qx = (m02 + m20) / s; qy = (m12 + m21) / s; qz = 0.25f * s;
        }
        float l = (float) Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
        return new float[]{qx / l, qy / l, qz / l, qw / l};
    }
}
