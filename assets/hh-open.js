/* 浩海 study · 统一文件打开入口
   预览：APP 内原生 chooser（优先列出已安装的 WPS，也有 QQ 浏览器/系统浏览器）→ Browser 插件 → 本页/提示。
   下载：APP 内 DownloadManager → 浏览器 blob 下载 → 链接回退。
   转 PDF 是 WPS / QQ 浏览器自带功能，网页这边只负责把文件交给它们。
   配置：window.HH_OPEN 可覆盖 forceSelf / useSystemBrowser。
   浏览器预览不能用 window.open(..., 'noopener')——Chrome/Edge 会返回 null 触发误判，变成开两个页面。
*/
(function () {
  'use strict';

  var DEFAULT = {
    forceSelf: false,          // 强制本页打开（浏览器也不新开标签）
    useSystemBrowser: true     // APP 内优先用系统浏览器；避免 WebView 打开 PDF/DOC 卡死
  };
  var CFG = DEFAULT;
  try {
    var u = window.HH_OPEN || {};
    Object.keys(u).forEach(function (k) { CFG[k] = u[k]; });
  } catch (e) {}
  window.HH_OPEN = CFG;

  function showMsg(text, type) {
    if (typeof window.showToast === 'function') window.showToast(text, type || 'info');
    else if (typeof window.p0Toast === 'function') window.p0Toast(text, type || 'info');
  }

  function cleanName(name, url) {
    var raw = String(name || '').trim();
    if (!raw) {
      try { raw = decodeURIComponent(new URL(url, location.origin).pathname.split('/').pop() || ''); } catch (e) { raw = ''; }
    }
    raw = raw.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
    try {
      var path = new URL(url, location.origin).pathname;
      var ext = path.match(/\.[a-z0-9]{2,5}$/i);
      if (ext && !new RegExp(ext[0].replace('.', '\\.') + '$', 'i').test(raw)) raw += ext[0];
    } catch (e) {}
    return raw.slice(0, 80) || '浩海资料';
  }

  function inApp() {
    try {
      if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function') {
        return !!window.Capacitor.isNativePlatform();
      }
    } catch (e) {}
    // 兜底：UA 里含 Capacitor/设备 App 标识，且不是普通移动端浏览器
    var ua = navigator.userAgent || '';
    return /CapacitorApp|haohai-app/i.test(ua);
  }

  function normalize(raw) {
    var url = String(raw == null ? '' : raw).trim();
    if (!url) return '';
    // 本地双击 index.html（file://）预览时没有 /api 代理，
    // safeUrl 转出的相对路径会变成打不开的 file:///.../api/...（"无标题"空白标签），
    // 所以本地直接保留原始直链，电脑上也能正常预览/下载
    if (location.protocol === 'file:' && /^https?:\/\//i.test(url)) return url;
    // 走站点自己的 URL 白名单/代理改写；没有则在本地做基础白名单
    if (typeof window.safeUrl === 'function') return window.safeUrl(url);
    if (/^(https?:\/\/|\/|#|\.\/)/i.test(url)) return url;
    return '';
  }

  /**
   * 统一打开文件/链接
   * @param {string} rawUrl 原始链接
   * @param {Event} ev 点击事件（传入会自动 preventDefault，避免旧 href/target 生效）
   * @param {number} itemId 可选的埋点 id
   */
  function openFile(rawUrl, ev, itemId) {
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    // 阻止事件冒泡，避免父级的卡片点击/ swipe 逻辑被触发
    if (ev && typeof ev.stopPropagation === 'function') { try { ev.stopPropagation(); } catch (e) {} }

    var url = normalize(rawUrl);
    if (!url || url === '#') {
      showMsg('这个文件没有可用的链接', 'err');
      return false;
    }

    // 埋点：站内下载统计（失败静默）
    if (itemId && typeof window.trackMetric === 'function') {
      try { window.trackMetric('download', itemId); } catch (e) {}
    }

    var app = inApp();
    var absolute = url;
    try { absolute = new URL(url, location.origin).href; } catch (e) {}

    function fallback() {
      var previewable = /\.(png|jpe?g|gif|webp|bmp|svg|txt|html?|pdf)(\?|#|$)/i.test(url);
      if (previewable) {
        window.location.href = absolute;
      } else {
        // doc/ppt 之类浏览器本身也预览不了，说清楚怎么办，别让用户干等
        showMsg('没反应？请在系统弹窗里选 WPS 或 QQ 浏览器；WPS 里可以转 PDF');
      }
    }

    function plugins() {
      return (window.Capacitor && window.Capacitor.Plugins) || {};
    }

    function tryBrowser() {
      var Browser = plugins().Browser;
      if (CFG.useSystemBrowser && Browser && typeof Browser.open === 'function') {
        try {
          var opening = Browser.open({ url: absolute });
          if (opening && typeof opening.catch === 'function') opening.catch(fallback);
          return;
        } catch (e) { /* 继续往下 */ }
      }
      fallback();
    }

    if (app) {
      // 新版本：系统弹窗让用户自己选 QQ 浏览器 / 系统浏览器 / WPS
      var HhOpen = plugins().HhOpen;
      if (HhOpen && typeof HhOpen.openWith === 'function') {
        try {
          var asking = HhOpen.openWith({ url: absolute });
          if (asking && typeof asking.catch === 'function') asking.catch(tryBrowser);
          return true;
        } catch (e) { /* 原生不可用时回退 */ }
      }
      // 老版本：没有 chooser 插件，退回自定义标签页
      tryBrowser();
      return true;
    }
    if (CFG.forceSelf) {
      window.location.href = absolute;
      return true;
    }

    // 浏览器：图片/PDF/文本这些能直接看的类型才开新标签。
    // doc/docx/ppt 这类文件浏览器打开只会触发下载，新标签停在“无标题”，
    // 再手动点下载栏的“打开”又出一个 WPS 窗口，看起来像打开了两个网页。
    // 所以这类文件在浏览器里直接走下载，不留空白标签。
    var inlinePreview = /\.(pdf|png|jpe?g|gif|webp|bmp|svg|txt|html?)(\?|#|$)/i.test(url);
    if (!inlinePreview) {
      downloadFile(absolute, null, 0, cleanName('', absolute));
      showMsg('浏览器不能直接预览这个文档，已开始下载；打开后可用 WPS 查看或转 PDF', 'info');
      return true;
    }

    // 浏览器：只开一个标签。
    // 注意：features 里带 noopener 时，Chrome/Edge 的 window.open 会返回 null，
    // 下面的“被拦截则本页打开”就会误判，结果新标签 + 本页都跳过去，变成两个页面。
    var w = window.open(absolute, '_blank');
    if (w) {
      try { w.opener = null; } catch (e) {}
    } else {
      window.location.href = absolute;
    }
    return true;
  }

  /**
   * 下载文件：APP 内交给原生 DownloadManager，浏览器里尽量直接存成本地文件
   * @param {string} rawUrl 原始链接
   * @param {Event} ev 点击事件
   * @param {number} itemId 埋点 id（详情页已统计时传 0）
   * @param {string} name 资料名，用来当下载文件名
   */
  function downloadFile(rawUrl, ev, itemId, name) {
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (ev && typeof ev.stopPropagation === 'function') { try { ev.stopPropagation(); } catch (e) {} }

    var url = normalize(rawUrl);
    if (!url || url === '#') {
      showMsg('这个文件没有可用的下载链接', 'err');
      return false;
    }
    if (itemId && typeof window.trackMetric === 'function') {
      try { window.trackMetric('download', itemId); } catch (e) {}
    }

    var absolute = url;
    try { absolute = new URL(url, location.origin).href; } catch (e) {}
    var fileName = cleanName(name, absolute);

    function browserDownload() {
      showMsg('正在下载：' + fileName);
      if (typeof fetch === 'function') {
        fetch(absolute).then(function (res) {
          if (!res.ok) throw new Error('http ' + res.status);
          return res.blob();
        }).then(function (blob) {
          var objectUrl = URL.createObjectURL(blob);
          var link = document.createElement('a');
          link.href = objectUrl; link.download = fileName;
          document.body.appendChild(link); link.click(); document.body.removeChild(link);
          setTimeout(function () { URL.revokeObjectURL(objectUrl); }, 60000);
        }).catch(function () {
          var link = document.createElement('a');
          link.href = absolute; link.download = fileName; link.target = '_blank'; link.rel = 'noopener';
          document.body.appendChild(link); link.click(); document.body.removeChild(link);
          showMsg('自动下载没成功？请在打开的应用里选“保存到手机”', 'info');
        });
        return;
      }
      var a = document.createElement('a');
      a.href = absolute; a.download = fileName; a.target = '_blank'; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    }

    if (inApp()) {
      var HhOpen = plugins().HhOpen;
      if (HhOpen && typeof HhOpen.download === 'function') {
        try {
          var saving = HhOpen.download({ url: absolute, name: fileName });
          if (saving && typeof saving.catch === 'function') saving.catch(browserDownload);
          return true;
        } catch (e) { /* 原生不可用时回退 */ }
      }
      // 旧 APK 没有原生下载，WebView 里 <a download> 基本没反应；
      // 交给系统浏览器处理，至少能保存，并说清楚怎样才能一键下载。
      var Browser = plugins().Browser;
      if (Browser && typeof Browser.open === 'function') {
        try {
          var opening = Browser.open({ url: absolute });
          if (opening && typeof opening.catch === 'function') opening.catch(browserDownload);
          showMsg('请在打开的页面里保存到手机；更新 APK 后可直接下载', 'info');
          return true;
        } catch (e) {}
      }
      showMsg('当前 APP 版本太旧，下载请更新 APK 后再试', 'info');
      return true;
    }
    browserDownload();
    return true;
  }

  window.hhOpenFile = openFile;
  window.hhDownloadFile = downloadFile;

  // 事件委托：把页面里所有带 data-open-file 的元素接管过来（含动态生成的卡片）
  // 这样即使 p0.js 里的链接还没改完，加上这个属性即可，实现最小改动
  function delegated(e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-open-file]') : null;
    if (!el) return;
    var raw = el.getAttribute('data-open-file');
    var id = Number(el.getAttribute('data-file-id') || 0) || 0;
    openFile(raw, e, id);
  }
  document.addEventListener('click', delegated, false);
})();
