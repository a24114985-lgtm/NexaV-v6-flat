package com.nexav.app;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.*;
import android.widget.Toast;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;

/** The WebView is kept in a static field so a live call survives when the screen is closed. */
public class MainActivity extends Activity {
    private static final String HOST = "app.nexav.local";
    private static final Handler UI = new Handler(Looper.getMainLooper());
    private static WebView web;
    private static MainActivity current;
    private static boolean inCall;
    private static PermissionRequest pending;
    private static ValueCallback<Uri[]> fileCallback;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        current = this;
        if (web == null) {
            web = create(this);
            web.loadUrl("https://" + HOST + "/index.html");
        } else {
            ((MutableContextWrapper) web.getContext()).setBaseContext(this);
            detach();
        }
        setContentView(web);
        List<String> need = new ArrayList<>();
        need.add(Manifest.permission.RECORD_AUDIO);
        if (Build.VERSION.SDK_INT >= 33) need.add(Manifest.permission.POST_NOTIFICATIONS);
        requestPermissions(need.toArray(new String[0]), 1);
    }

    private static void detach() {
        if (web == null) return;
        ViewParent parent = web.getParent();
        if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(web);
    }

    private static WebView create(Context first) {
        final Context app = first.getApplicationContext();
        WebView view = new WebView(new MutableContextWrapper(first));
        view.setBackgroundColor(0xFF07080D);
        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        view.addJavascriptInterface(new Bridge(app), "NexaNative");
        view.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (!HOST.equals(u.getHost())) return null;
                String path = u.getPath();
                String p = path == null || path.equals("/") ? "index.html" : path.substring(1);
                String type = p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript"
                        : p.endsWith(".css") ? "text/css" : p.endsWith(".png") ? "image/png" : "text/plain";
                try {
                    InputStream in = app.getAssets().open(p);
                    return new WebResourceResponse(type, "utf-8", in);
                } catch (Exception e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", new HashMap<String, String>(), null);
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (HOST.equals(r.getUrl().getHost())) return false;
                if (r.isForMainFrame()) open(app, r.getUrl().toString());
                return r.isForMainFrame();
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(final PermissionRequest r) {
                UI.post(() -> {
                    if (!HOST.equals(r.getOrigin().getHost())) { r.deny(); return; }
                    if (hasMic(app)) grantMic(r);
                    else if (current != null) { pending = r; current.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 2); }
                    else r.deny();
                });
            }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (current == null) return false;
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE);
                try { current.startActivityForResult(i, 3); } catch (Exception e) { fileCallback = null; return false; }
                return true;
            }
        });
        return view;
    }

    private static boolean hasMic(Context c) { return c.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED; }

    private static void grantMic(PermissionRequest r) { r.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE}); }

    /** Called from the notification button. */
    static void endCall() { UI.post(() -> { if (web != null) web.evaluateJavascript("Agent.stop()", null); }); }

    private static void destroyIfIdle() {
        if (current == null && !inCall && web != null) { detach(); web.destroy(); web = null; }
    }

    @Override public void onRequestPermissionsResult(int code, String[] p, int[] res) {
        if (code != 2 || pending == null) return;
        if (res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) grantMic(pending); else pending.deny();
        pending = null;
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code == 3 && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileCallback = null;
        }
    }

    // Back keeps the app running in the background
    @Override public void onBackPressed() { moveTaskToBack(true); }

    @Override protected void onDestroy() {
        if (current == this) {
            current = null;
            detach();
            if (web != null) ((MutableContextWrapper) web.getContext()).setBaseContext(getApplicationContext());
            if (!inCall) destroyIfIdle();
        }
        super.onDestroy();
    }

    private static void start(Context app, Intent i) {
        if (current != null) current.startActivity(i);
        else app.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    private static void open(Context app, String url) {
        String scheme = Uri.parse(url).getScheme();
        if (!"https".equals(scheme) && !"mailto".equals(scheme) && !"tel".equals(scheme) && !"sms".equals(scheme)) return;
        try { start(app, new Intent(Intent.ACTION_VIEW, Uri.parse(url))); }
        catch (Exception e) { Toast.makeText(app, "No app found for this action", Toast.LENGTH_SHORT).show(); }
    }

    private static void shareText(Context app, String subject, String text) {
        Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, subject).putExtra(Intent.EXTRA_TEXT, text);
        try { start(app, Intent.createChooser(i, subject)); }
        catch (Exception e) { Toast.makeText(app, "Could not share", Toast.LENGTH_SHORT).show(); }
    }

    static class Bridge {
        private final Context app;
        Bridge(Context app) { this.app = app; }

        @JavascriptInterface public void startCall() { UI.post(() -> {
            if (!hasMic(app)) return;
            inCall = true;
            try { app.startForegroundService(new Intent(app, CallService.class)); } catch (Exception e) { inCall = false; }
        }); }
        @JavascriptInterface public void stopCall() { UI.post(() -> {
            inCall = false;
            app.stopService(new Intent(app, CallService.class));
            UI.postDelayed(MainActivity::destroyIfIdle, 60000);
        }); }
        @JavascriptInterface public void openUrl(String u) { UI.post(() -> open(app, u)); }
        @JavascriptInterface public void share(String t) { UI.post(() -> shareText(app, "Nexa V", t)); }
        @JavascriptInterface public void copy(String t) { UI.post(() ->
            app.getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Nexa V", t))); }
        @JavascriptInterface public boolean saveFile(String name, String mime, String text) {
            if (Build.VERSION.SDK_INT < 29) { UI.post(() -> shareText(app, name, text)); return false; }
            try {
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                Uri uri = app.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                try (OutputStream out = app.getContentResolver().openOutputStream(uri)) { out.write(text.getBytes("UTF-8")); }
                return true;
            } catch (Exception e) {
                UI.post(() -> Toast.makeText(app, "Could not save the file", Toast.LENGTH_SHORT).show());
                return false;
            }
        }
        @JavascriptInterface public void notify(String title, String text) {
            NotificationManager nm = app.getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel("alert", "Alerts", NotificationManager.IMPORTANCE_HIGH));
            nm.notify((int) (System.currentTimeMillis() % 100000) + 2, new Notification.Builder(app, "alert")
                    .setContentTitle(title).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text))
                    .setSmallIcon(android.R.drawable.ic_dialog_info).setAutoCancel(true).build());
        }
        @JavascriptInterface public void battery() { UI.post(() -> {
            try { start(app, new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); }
            catch (Exception e) { start(app, new Intent(Settings.ACTION_SETTINGS)); }
        }); }
    }
}
