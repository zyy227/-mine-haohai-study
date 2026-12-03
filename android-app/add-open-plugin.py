#!/usr/bin/env python3
"""
给 Capacitor 工程注入 HhOpen 插件，分两条路：

- openWith：系统 chooser 预览文档，优先列出已安装的 WPS，也会列出 QQ 浏览器、系统浏览器。
  WPS / QQ 浏览器自带转 PDF 功能，网页不负责转换。
- download：用 Android DownloadManager 保存到手机的“下载/浩海study”，不依赖网页 fetch。

在 GitHub Actions 的 `npx cap add android` 之后运行；无工程时静默跳过。
"""
import os

PACKAGE = "com.haohai.study"
JAVA_DIR = os.path.join("android", "app", "src", "main", "java", *PACKAGE.split("."))
os.makedirs(JAVA_DIR, exist_ok=True)

PLUGIN = '''package com.haohai.study;

import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;


import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;

@CapacitorPlugin(name = "HhOpen")
public class HhOpenPlugin extends Plugin {
    @PluginMethod()
    public void openWith(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.trim().isEmpty()) {
            call.reject("empty_url");
            return;
        }
        try {
            Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            view.addCategory(Intent.CATEGORY_BROWSABLE);
            Intent chooser = Intent.createChooser(view, "选择应用预览（可转 PDF / WPS）");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

            // WPS 不一定声明了可浏览的 http(s) intent-filter，放到 chooser 首位保证能看到它
            ArrayList<Intent> initial = new ArrayList<>();
            String[] wpsPackages = {"cn.wps.moffice_eng", "cn.wps.moffice"};
            for (String pkg : wpsPackages) {
                Intent wps = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                wps.setPackage(pkg);
                wps.addCategory(Intent.CATEGORY_BROWSABLE);
                if (getContext().getPackageManager().resolveActivity(wps, 0) != null) {
                    initial.add(wps);
                }
            }
            if (!initial.isEmpty()) {
                chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, initial.toArray(new Intent[0]));
            }

            getContext().startActivity(chooser);
            JSObject ok = new JSObject();
            ok.put("ok", true);
            call.resolve(ok);
        } catch (ActivityNotFoundException e) {
            call.reject("no_browser");
        }
    }

    @PluginMethod()
    public void download(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.trim().isEmpty()) {
            call.reject("empty_url");
            return;
        }
        String name = call.getString("name");
        if (name == null || name.trim().isEmpty()) name = "浩海资料";
        name = name.replaceAll("[\\\\/:*?\\"<>|]", "_");

        try {
            DownloadManager dm = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            req.setTitle(name);
            req.setDescription("浩海 study 资料");
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            // 不指定 setDestinationInExternalPublicDir：Android 10+ 写公共目录要存储权限，
            // 拿不到时 DownloadManager 静默失败（表现为点了没反应）。交给系统默认下载位置。
            long downloadId = dm.enqueue(req);

            JSObject ok = new JSObject();
            ok.put("ok", true);
            ok.put("id", String.valueOf(downloadId));
            call.resolve(ok);
        } catch (Exception e) {
            call.reject("download_failed");
        }
    }
}
'''
open(os.path.join(JAVA_DIR, "HhOpenPlugin.java"), "w", encoding="utf-8").write(PLUGIN)

MAIN = os.path.join(JAVA_DIR, "MainActivity.java")
if os.path.exists(MAIN):
    src = open(MAIN, encoding="utf-8").read()
    if "registerPlugin(HhOpenPlugin.class)" not in src:
        if "super.onCreate(savedInstanceState);" in src:
            src = src.replace("super.onCreate(savedInstanceState);",
                              "registerPlugin(HhOpenPlugin.class);\n        super.onCreate(savedInstanceState);", 1)
        else:
            src = src.replace("public class MainActivity extends BridgeActivity {",
                              "public class MainActivity extends BridgeActivity {\n"
                              "    @Override\n"
                              "    public void onCreate(Bundle savedInstanceState) {\n"
                              "        registerPlugin(HhOpenPlugin.class);\n"
                              "        super.onCreate(savedInstanceState);\n"
                              "    }", 1)
            if "import android.os.Bundle;" not in src:
                src = src.replace("import com.getcapacitor.BridgeActivity;",
                                  "import android.os.Bundle;\n\nimport com.getcapacitor.BridgeActivity;", 1)
        open(MAIN, "w", encoding="utf-8").write(src)
    print("HhOpenPlugin.java + MainActivity registered")
else:
    print("HhOpenPlugin.java written (MainActivity not generated yet)")
