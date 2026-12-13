package com.srikanth.football3d;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/** Receives a goal clip from the game (base64 chunks) and shares it or saves it to the gallery. */
public class ClipBridge {
    private final Activity activity;
    private File file;
    private FileOutputStream out;

    public ClipBridge(Activity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public synchronized void clipBegin() {
        try {
            closeQuietly();
            File dir = new File(activity.getCacheDir(), "clips");
            if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("No clips folder");
            file = new File(dir, "upload.part");
            out = new FileOutputStream(file);
        } catch (Exception e) {
            toast("Could not start the clip: " + e.getMessage());
        }
    }

    @JavascriptInterface
    public synchronized void clipChunk(String b64) {
        try {
            if (out != null) out.write(Base64.decode(b64, Base64.DEFAULT));
        } catch (Exception e) {
            toast("Could not write the clip: " + e.getMessage());
        }
    }

    @JavascriptInterface
    public synchronized void clipEnd(String action, String mime, String ext) {
        try {
            closeQuietly();
            if (file == null) return;
            File done = new File(file.getParentFile(), "FloppyFC_goal." + ("webm".equals(ext) ? "webm" : "mp4"));
            if (done.exists()) done.delete();
            if (!file.renameTo(done)) throw new IllegalStateException("rename failed");
            if ("save".equals(action) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                saveToGallery(done, mime);
            } else {
                if ("save".equals(action)) toast("Pick Files or Drive to keep your clip");
                share(done, mime);
            }
        } catch (Exception e) {
            toast("Could not finish the clip: " + e.getMessage());
        }
    }

    private void share(File f, String mime) {
        Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".clips", f);
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType(mime);
        send.putExtra(Intent.EXTRA_STREAM, uri);
        send.putExtra(Intent.EXTRA_TEXT, "Can you score this? ⚽ #FloppyFC");
        send.setClipData(ClipData.newRawUri("Floppy FC goal", uri));
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(send, "Share your goal");
        activity.runOnUiThread(() -> activity.startActivity(chooser));
    }

    private void saveToGallery(File f, String mime) throws Exception {
        ContentResolver cr = activity.getContentResolver();
        ContentValues v = new ContentValues();
        String ext = f.getName().endsWith(".webm") ? ".webm" : ".mp4";
        v.put(MediaStore.Video.Media.DISPLAY_NAME, "FloppyFC_" + System.currentTimeMillis() + ext);
        v.put(MediaStore.Video.Media.MIME_TYPE, mime);
        v.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/FloppyFC");
        v.put(MediaStore.Video.Media.IS_PENDING, 1);
        Uri uri = cr.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
        if (uri == null) throw new IllegalStateException("Gallery refused the file");
        try (OutputStream os = cr.openOutputStream(uri); InputStream in = new FileInputStream(f)) {
            if (os == null) throw new IllegalStateException("No output stream");
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
        }
        v.clear();
        v.put(MediaStore.Video.Media.IS_PENDING, 0);
        cr.update(uri, v, null, null);
        toast("Saved to Gallery: Movies/FloppyFC");
    }

    private void closeQuietly() {
        try {
            if (out != null) out.close();
        } catch (Exception ignored) {
        }
        out = null;
    }

    private void toast(String msg) {
        activity.runOnUiThread(() -> Toast.makeText(activity, msg, Toast.LENGTH_LONG).show());
    }
}
