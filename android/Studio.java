package pro.studioplayer.app;

import android.app.Activity;
import android.media.midi.*;
import java.util.ArrayList;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.*;
import java.io.*;
import java.util.Arrays;

public class Studio extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView web;
    private PermissionRequest mic;
    private ValueCallback<Uri[]> chooser;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);
        web.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.addJavascriptInterface(new Downloads(), "StudioAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest r) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest r) {
                Uri uri = r.getUrl();
                String path = uri.getPath();
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && path != null
                    && path.matches("/(index.html|assets/[a-zA-Z0-9._-]+)")) {
                    String type = path.endsWith(".js") ? "text/javascript" :
                        path.endsWith(".png") ? "image/png" :
                        path.endsWith(".svg") ? "image/svg+xml" :
                        path.endsWith(".css") ? "text/css" : "text/html";
                    try {
                        return new WebResourceResponse(type,type.equals("image/png") ? null : "UTF-8",getAssets().open(path.substring(1)));
                    } catch (IOException ignored) {}
                }
                return new WebResourceResponse("text/plain","UTF-8",null);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest req) {
                if (!HOST.equals(req.getOrigin().getHost()) || mic != null ||
                    !Arrays.asList(req.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                    req.deny(); return;
                }
                if (checkSelfPermission("android.permission.RECORD_AUDIO")==PackageManager.PERMISSION_GRANTED)
                    req.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                else {
                    mic = req;
                    requestPermissions(new String[]{"android.permission.RECORD_AUDIO"}, 4);
                }
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest req) {
                if (mic == req) mic = null;
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams p) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,p.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);
                startActivityForResult(intent, 5);
                return true;
            }
        });
        web.loadUrl("https://"+HOST+"/index.html");
    }

    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results) {
        if (code==4 && mic!=null) {
            if (results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED)
                mic.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            else mic.deny();
            mic=null;
        }
    }

    @Override protected void onActivityResult(int code,int result,Intent intent) {
        if (code==5 && chooser!=null) {
            Uri[] files = null;
            if (result==RESULT_OK && intent!=null) {
                ClipData clip=intent.getClipData();
                if (clip!=null) {
                    files=new Uri[clip.getItemCount()];
                    for(int i=0;i<files.length;i++) files[i]=clip.getItemAt(i).getUri();
                } else if(intent.getData()!=null) files=new Uri[]{intent.getData()};
            }
            chooser.onReceiveValue(files);
            chooser=null;
        }
    }

    private final ArrayList<MidiDevice> devices=new ArrayList<>();
    private final ArrayList<MidiOutputPort> ports=new ArrayList<>();
    private void closeMidi(){
        for(MidiOutputPort port:ports)try{port.close();}catch(IOException ignored){}
        for(MidiDevice device:devices)try{device.close();}catch(IOException ignored){}
        ports.clear();
        devices.clear();
    }
    private void status(String text){
        web.evaluateJavascript("document.getElementById('status').textContent="+org.json.JSONObject.quote(text),null);
    }
    public class Downloads {
        @JavascriptInterface public void connectMidi() {
            runOnUiThread(() -> {
                closeMidi();
                MidiManager manager=getSystemService(MidiManager.class);
                if(manager==null) {status("MIDI unavailable"); return;}
                status("No MIDI inputs open");
                for(MidiDeviceInfo info:manager.getDevices()){
                    if(info.getOutputPortCount()==0)continue;
                    manager.openDevice(info,device -> {
                        if(device==null || isDestroyed())return;
                        devices.add(device);
                        for(int i=0;i<info.getOutputPortCount();i++){
                            MidiOutputPort port=device.openOutputPort(i);
                            if(port==null)continue;
                            ports.add(port);
                            port.connect(new MidiReceiver(){
                                int status,first=-1;
                                @Override public void onSend(byte[] bytes,int offset,int count,long stamp){
                                    for(int j=offset;j<offset+count;j++){
                                        int b=bytes[j]&255;
                                        if(b>=248)continue;
                                        if(b>=128){status=b&240;first=-1;continue;}
                                        if(status!=144 && status!=128)continue;
                                        if(first<0){first=b;continue;}
                                        String call="window.receiveMidi("+first+","+(status==144?b/127.0:0)+")";
                                        web.post(()->web.evaluateJavascript(call,null));
                                        first=-1;
                                    }
                                }
                            });
                            status(ports.size()+" MIDI inputs connected");
                        }
                    },new android.os.Handler(getMainLooper()));
                }
            });
        }

        private Uri file;
        private OutputStream stream;
        private boolean failed;
        private final ContentResolver resolver=getContentResolver();

        @JavascriptInterface public void begin(String name,String mime) {
            if (!Arrays.asList("session.studio","studio-mix.wav","studio-mix.mp3").contains(name)) return;
            ContentValues values=new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME,name);
            values.put(MediaStore.MediaColumns.MIME_TYPE,mime);
            values.put(MediaStore.MediaColumns.IS_PENDING,1);
            failed=false;
            try {
                file=resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values);
                stream=resolver.openOutputStream(file);
            } catch(Exception e) {failed=true;}
        }
        @JavascriptInterface public void write(String text) {
            if (!failed) try {stream.write(Base64.decode(text,Base64.DEFAULT));}
            catch(Exception e) {failed=true;}
        }
        @JavascriptInterface public boolean finish() {
            try {
                if(stream!=null) stream.close();
                if(file==null)return false;
                if(failed){resolver.delete(file,null,null);return false;}
                ContentValues values=new ContentValues();
                values.put(MediaStore.MediaColumns.IS_PENDING,0);
                return resolver.update(file,values,null,null)==1;
            } catch(Exception e) {return false;}
            finally {file=null;stream=null;}
        }
    }
    @Override protected void onDestroy() {
        closeMidi();
        web.destroy();
        super.onDestroy();
    }
}
