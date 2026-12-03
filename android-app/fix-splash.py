#!/usr/bin/env python3
"""
修复 Android 12+ 原生启动页的默认蓝色 X 和白色背景。

Capacitor 模板只写了：
  <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
      <item name="android:background">@drawable/splash</item>
  </style>
Android 12 会忽略这个 android:background，改用系统 SplashScreen 的
windowSplashScreenBackground + windowSplashScreenAnimatedIcon，于是显示
白色背景和 Capacitor 默认图标（蓝色 X）。

这个脚本：
1. 生成 1x1 透明图标 @drawable/splash_transparent
2. 重写 values/styles.xml 与 values-v31/styles.xml 的启动主题
3. 把所有 splash*.png 覆盖为 #0a2247 纯色，作为旧系统兜底

在 GitHub Actions 的 `npx capacitor-assets generate --android` 之后运行。
"""
import base64
import os
import re
import shutil
import struct
import zlib

RES = os.path.join("android", "app", "src", "main", "res")
BG = "#0a2247"
BG_RGB = (10, 34, 71)
TRANSPARENT_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk"
    "YGD4DwABAgEAHfP7WQAAAABJRU5ErkJggg=="
)

# 所有安卓版本统一成"深蓝底 + 居中浩海 logo"：
# Android ≤11 的 windowBackground 指向 layer-list（纯色底 + 居中 logo）；
# Android 12+ 的系统 splash icon 也指向同一个 logo，观感一致
LAUNCH_STYLE = """    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@drawable/splash_background</item>
        <item name="android:windowBackground">@drawable/splash_background</item>
        <item name="windowSplashScreenBackground">%s</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/splash_logo</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
    </style>""" % BG

V31_STYLE = """<resources>
    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:windowSplashScreenBackground">%s</item>
        <item name="android:windowSplashScreenAnimatedIcon">@drawable/splash_logo</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
    </style>
</resources>
""" % BG


LOGO_BG_XML = '''<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:drawable="@color/hh_splash_bg"/>
    <item
        android:drawable="@drawable/splash_logo"
        android:gravity="center"
        android:width="160dp"
        android:height="160dp"/>
</layer-list>
'''


def write_splash_assets():
    drawable = os.path.join(RES, "drawable")
    os.makedirs(drawable, exist_ok=True)
    # logo：优先用 capacitor-assets 的源图（浩海 logo），没有就退回透明
    logo_dst = os.path.join(drawable, "splash_logo.png")
    src = os.path.join("assets", "icon.png")
    if os.path.exists(src):
        shutil.copyfile(src, logo_dst)
    else:
        with open(logo_dst, "wb") as f:
            f.write(TRANSPARENT_PNG)
    with open(os.path.join(drawable, "splash_background.xml"), "w", encoding="utf-8") as f:
        f.write(LOGO_BG_XML)


def patch_colors():
    values = os.path.join(RES, "values")
    os.makedirs(values, exist_ok=True)
    path = os.path.join(values, "colors.xml")
    existing = ""
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            existing = f.read()
    if "hh_splash_bg" in existing:
        return
    line = '    <color name="hh_splash_bg">%s</color>\n' % BG
    if "</resources>" in existing:
        existing = existing.replace("</resources>", line + "</resources>")
    else:
        existing = "<resources>\n" + line + "</resources>\n"
    with open(path, "w", encoding="utf-8") as f:
        f.write(existing)


def patch_styles():
    values = os.path.join(RES, "values")
    os.makedirs(values, exist_ok=True)
    path = os.path.join(values, "styles.xml")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            xml = f.read()
        xml2 = re.sub(
            r'\s*<style\s+name="AppTheme\.NoActionBarLaunch"[\s\S]*?</style>',
            "\n" + LAUNCH_STYLE,
            xml,
            count=1,
        )
        if xml2 == xml:
            xml2 = xml.replace("</resources>", LAUNCH_STYLE + "\n</resources>")
        with open(path, "w", encoding="utf-8") as f:
            f.write(xml2)

    v31 = os.path.join(RES, "values-v31")
    os.makedirs(v31, exist_ok=True)
    with open(os.path.join(v31, "styles.xml"), "w", encoding="utf-8") as f:
        f.write(V31_STYLE)


def solid_png(path, rgb, w=1080, h=1920):
    def chunk(typ, data):
        return (
            struct.pack(">I", len(data))
            + typ
            + data
            + struct.pack(">I", zlib.crc32(typ + data) & 0xFFFFFFFF)
        )

    row = b"\x00" + bytes(rgb) * w
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(row * h, 9))
        + chunk(b"IEND", b"")
    )
    with open(path, "wb") as f:
        f.write(png)


def patch_splash_images():
    if not os.path.isdir("android"):
        return
    for root, _dirs, files in os.walk("android"):
        for fn in files:
            low = fn.lower()
            if low.startswith("splash") and low.endswith(".png") and low not in ("splash_transparent.png", "splash_logo.png"):
                try:
                    solid_png(os.path.join(root, fn), BG_RGB)
                except Exception as e:
                    print("skip splash image:", e)


if __name__ == "__main__":
    if not os.path.isdir(RES):
        print("skip: Android res not found (expected after npx cap add android)")
    else:
        write_splash_assets()
        patch_colors()
        patch_styles()
        patch_splash_images()
        print("splash fixed: centered logo + #0a2247 background on all Android versions")
