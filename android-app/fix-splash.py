#!/usr/bin/env python3
"""
启动页主题：白底 + 应用图标。

Capacitor 模板只写了：
  <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
      <item name="android:background">@drawable/splash</item>
  </style>
Android 12 会忽略这个 android:background，改用系统 SplashScreen 的
windowSplashScreenBackground + windowSplashScreenAnimatedIcon，于是显示
默认背景和 Capacitor 默认图标（蓝色 X）。

手机端欢迎页本身是白底，启动页也用白底衔接；图标换成应用自己的
launcher 图标，避免出现 Capacitor 默认的蓝色 X。

这个脚本：
1. 把背景色 hh_splash_bg=#ffffff 写进 colors.xml
2. 重写 values/styles.xml 与 values-v31/styles.xml 的启动主题：
   纯色背景 + @mipmap/ic_launcher（自适应图标，各 OEM 兼容）
3. 把所有 splash*.png 覆盖为 #ffffff 纯色，作为旧系统兜底

在 GitHub Actions 的 `npx capacitor-assets generate --android` 之后运行。
"""
import os
import re
import struct
import zlib

RES = os.path.join("android", "app", "src", "main", "res")
BG = "#ffffff"
BG_RGB = (255, 255, 255)

# 启动屏只保留系统/兼容库认的标准属性：纯色背景 + 自适应 launcher 图标。
# 不要用 PNG 位图做 windowSplashScreenAnimatedIcon——荣耀/华为等 OEM 的启动屏框架
# 遇到 BitmapDrawable 会直接崩溃（2026-12 实测：部分机型启动闪退）
# windowNoTitle/windowActionBar 必须显式关掉：Theme.SplashScreen 不继承 NoActionBar，
# Android 10 等旧系统会在启动窗口上露出标题栏（应用名 + WebView 加载进度条）
LAUNCH_STYLE = """    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@color/hh_splash_bg</item>
        <item name="android:windowBackground">@color/hh_splash_bg</item>
        <item name="windowSplashScreenBackground">%s</item>
        <item name="windowSplashScreenAnimatedIcon">@mipmap/ic_launcher</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
    </style>""" % BG

V31_LAUNCH_STYLE = """    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:windowSplashScreenBackground">%s</item>
        <item name="windowSplashScreenAnimatedIcon">@mipmap/ic_launcher</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
    </style>""" % BG

V31_STYLE = "<resources>\n" + V31_LAUNCH_STYLE + "\n</resources>\n"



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
        xml2, hit = re.subn(
            r'\s*<style\s+name="AppTheme\.NoActionBarLaunch"[\s\S]*?</style>',
            "\n" + LAUNCH_STYLE,
            xml,
            count=1,
        )
        if hit == 0:
            xml2 = xml.replace("</resources>", LAUNCH_STYLE + "\n</resources>")
        with open(path, "w", encoding="utf-8") as f:
            f.write(xml2)

    v31 = os.path.join(RES, "values-v31")
    os.makedirs(v31, exist_ok=True)
    v31_path = os.path.join(v31, "styles.xml")
    if os.path.exists(v31_path):
        with open(v31_path, encoding="utf-8") as f:
            xml = f.read()
        xml2, hit = re.subn(
            r'\s*<style\s+name="AppTheme\.NoActionBarLaunch"[\s\S]*?</style>',
            "\n" + V31_LAUNCH_STYLE,
            xml,
            count=1,
        )
        if hit == 0:
            xml2 = xml.replace("</resources>", V31_LAUNCH_STYLE + "\n</resources>")
        with open(v31_path, "w", encoding="utf-8") as f:
            f.write(xml2)
    else:
        with open(v31_path, "w", encoding="utf-8") as f:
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
        patch_colors()
        patch_styles()
        patch_splash_images()
        print("splash fixed: #ffffff background + launcher icon on all Android versions")
