/* 全息鲸鱼欢迎层：粒子海豚（DeepSeek 风格圆润造型）+ 星空 + 手势交互
   模型：Quaternius Dolphin（CC0），点云由 tools/whale-sample.cjs 预采样到 whale-particles.bin
   桌面端专用；由 index.html 末尾的懒加载脚本按需载入，手机端不加载本文件 */
(function () {
    'use strict';

    var overlay, canvas, enterBtn, backBtn, hintEl, loadingEl, gestureBtn;
    var camBox, camVideo, camDraw, camCtx = null; // 摄像头预览小窗（video 镜像 + 手骨骨架 canvas）
    var three = null, renderer = null, scene = null, camera = null;
    var whaleGroup = null, whaleMat = null, starMat = null;
    var rafId = 0, running = false, ready = false;
    var openMode = 'welcome';   // welcome：首访开场；space：从旧层入口之外打开（目前只有 welcome）
    var underMode = 'start';    // 关闭时还原哪个底层屏

    // 交互状态：openness 0=握拳 1=张开，attractor 为屏幕 NDC
    var input = { x: 0.5, y: 0.42, openness: 0.5, source: 'mouse', mouseDown: false, spinning: false };
    var cur = { open: 0, gather: 0, attractor: null, worldAttractor: null, starPoint: null, spin: 0, spinZ: 0, zoom: 1 }; // 平滑后的值
    var spinTrack = { target: 0, targetZ: 0 }; // 双手旋转的累计目标角：target 绕Y（左右），targetZ 绕Z（俯仰）
    var zoomTrack = { base: null, target: 1 }; // 双手同动的缩放：base 是进入手势时的两手间距，拉开=放大、合拢=缩小
    var prevTwo = null; // 上一帧双手掌心（镜像屏幕坐标），用于配对找"动的那只手"
    var mpState = 'off'; // off / loading / on / failed

    function $(id) { return document.getElementById(id); }
    function isDesktop() {
        var ua = navigator.userAgent || '';
        var iPad = /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
        return window.innerWidth >= 900 && !/Android|iPhone|iPad|iPod|Mobile/i.test(ua) && !iPad;
    }

    /* ---------- 着色器 ---------- */
    var WHALE_VERT = [
        'attribute vec3 aDir;',
        'attribute float aPhase;',
        'uniform float uTime;',
        'uniform float uOpen;',
        'uniform float uGather;',
        'uniform vec3 uAttractor;',
        'uniform float uSwim;',
        'uniform float uSize;',
        'uniform float uPixelRatio;',
        'varying float vBright;',
        'varying float vShade;',
        'varying float vGlint;',
        'void main(){',
        '  // 沿身体长度方向的行波：尾部摆幅大，头部稳，制造游动的柔韧感',
        '  float along = position.z;',
        '  float tail = smoothstep(0.30, -0.45, along);',
        '  float wave = sin(uTime * 2.4 - along * 5.0);',
        '  vec3 swimPos = position;',
        '  swimPos.x += wave * uSwim * (0.22 + tail * 1.45);',
        '  swimPos.y += sin(uTime * 2.0 - along * 4.2) * uSwim * 0.5 * (0.25 + tail);',
        '  // 身体轻微起伏呼吸，避免像一块僵硬的板',
        '  swimPos.yz *= 1.0 + sin(uTime * 1.35 - along * 3.0) * 0.035;',
        '  // 张手：沿各自随机方向散开',
        '  vec3 openPos = swimPos + aDir * uOpen * (0.55 + aPhase * 1.75);',
        '  // 握拳：收向手心，聚成一个紧凑亮点（半径别给大，×8.3 缩放后要还是"点"）',
        '  vec3 gatherPos = uAttractor + aDir * 0.022 + aDir * aPhase * 0.025;',
        '  vec3 p = mix(openPos, gatherPos, uGather);',
        '  p = mix(swimPos, p, max(uOpen, uGather));',
        '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
        '  gl_Position = projectionMatrix * mv;',
        '  gl_PointSize = uSize * uPixelRatio * (9.0 / max(0.001, -mv.z));',
        '  // 全息感：中心亮、边缘暗，散开时略暗',
        '  vBright = 1.0 - aPhase * 0.45 - uOpen * 0.25;',
        '  // 真实感：背部深、腹部浅（模型 y 向上），加一点每粒子微闪避免塑料感',
        '  vShade = smoothstep(-0.22, 0.20, position.y);',
        '  vGlint = 0.86 + 0.14 * sin(uTime * 2.6 + aPhase * 25.0);',
        '}'
    ].join('\n');

    var WHALE_FRAG = [
        'precision mediump float;',
        'varying float vBright;',
        'varying float vShade;',
        'varying float vGlint;',
        'void main(){',
        '  vec2 d = gl_PointCoord - vec2(0.5);',
        '  float r = length(d);',
        '  if (r > 0.5) discard;',
        '  float core = smoothstep(0.5, 0.05, r);',
        '  // 真实海豚配色：腹部近白、背部深蓝，再叠一层青色全息光',
        '  vec3 belly = vec3(0.74, 0.90, 1.0);',
        '  vec3 back = vec3(0.10, 0.36, 0.82);',
        '  vec3 col = mix(belly, back, vShade);',
        '  col = mix(col, vec3(0.62, 0.85, 1.0), clamp(vBright, 0.0, 1.0) * 0.4);',
        '  gl_FragColor = vec4(col, core * (0.5 + vBright * 0.5) * vGlint);',
        '}'
    ].join('\n');

    var STAR_VERT = [
        'attribute float aPhase;',
        'attribute float aSize;',
        'uniform float uTime;',
        'uniform float uPixelRatio;',
        'uniform float uGather;',
        'uniform vec3 uPoint;',
        'varying float vTw;',
        'varying float vWarm;',
        'void main(){',
        '  // 握拳时全部星星收向聚拢点（和鲸鱼同一个屏幕位置）；偏移给小，聚出来是一个点不是一团雾',
        '  vec3 p = position;',
        '  vec3 off = vec3(sin(aPhase * 17.0), cos(aPhase * 23.0), sin(aPhase * 31.0)) * 0.18;',
        '  p = mix(p, uPoint + off * (0.2 + aPhase * 0.8), uGather);',
        '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
        '  gl_Position = projectionMatrix * mv;',
        '  float tw = 0.55 + 0.45 * sin(uTime * (0.6 + aPhase * 1.6) + aPhase * 40.0);',
        '  vTw = tw;',
        '  vWarm = smoothstep(0.86, 0.98, fract(aPhase * 3.7));',
        '  gl_PointSize = aSize * uPixelRatio * (0.9 + tw * 0.5);',
        '}'
    ].join('\n');

    var STAR_FRAG = [
        'precision mediump float;',
        'varying float vTw;',
        'varying float vWarm;',
        'uniform vec3 uColor;',
        'void main(){',
        '  vec2 d = gl_PointCoord - vec2(0.5);',
        '  float r = length(d);',
        '  if (r > 0.5) discard;',
        '  // 少数暖色星（近红巨星的感觉），其余保持冷白蓝',
        '  vec3 col = mix(uColor, vec3(1.0, 0.83, 0.60), vWarm);',
        '  gl_FragColor = vec4(col, r < 0.18 ? 1.0 : (1.0 - r) * 2.0 * vTw);',
        '}'
    ].join('\n');

    /* ---------- 场景 ---------- */
    function buildScene(count, positions) {
        three = window.THREE;
        renderer = new three.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
        renderer.setSize(window.innerWidth, window.innerHeight, false);
        renderer.setClearColor(0x04101f, 1);

        scene = new three.Scene();
        camera = new three.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 300);
        camera.position.set(0, 0.35, 9);
        camera.lookAt(0, 0, 0);
        cur.attractor = new three.Vector3(0, 0, 0);
        cur.worldAttractor = new three.Vector3(0, 0, 0);
        cur.starPoint = new three.Vector3(0, 0, 0);

        // 背景星空：球壳分布 + 闪烁；银河带占比高一些，肉眼要能看出一条带
        var STAR_N = 24000;
        var starPos = new Float32Array(STAR_N * 3);
        var starPhase = new Float32Array(STAR_N);
        var starSize = new Float32Array(STAR_N);
        for (var i = 0; i < STAR_N; i++) {
            var r = 22 + Math.random() * 60;
            var th = Math.random() * Math.PI * 2;
            var dx, dy, dz, inBand = Math.random() < 0.45;
            if (inBand) {
                // 银河带：45% 的星集中到一条环带附近，密度不均才像真的夜空
                var g = (Math.random() + Math.random() + Math.random() - 1.5) * 0.13;
                dx = Math.cos(th);
                dz = Math.sin(th);
                dy = g;
            } else {
                var ph = Math.acos(2 * Math.random() - 1);
                dx = Math.sin(ph) * Math.cos(th);
                dy = Math.cos(ph);
                dz = Math.sin(ph) * Math.sin(th);
            }
            // 整条带绕 x 轴倾斜 26°，别横平竖直
            var T = 0.45;
            var y2 = dy * Math.cos(T) - dz * Math.sin(T);
            var z2 = dy * Math.sin(T) + dz * Math.cos(T);
            var len = Math.sqrt(dx * dx + y2 * y2 + z2 * z2) || 1;
            starPos[i * 3] = dx / len * r;
            starPos[i * 3 + 1] = y2 / len * r;
            starPos[i * 3 + 2] = z2 / len * r;
            starPhase[i] = Math.random();
            var s = Math.random();
            // 平方分布：多数偏暗，少数亮星；带里的星稍微亮一点，强化银河的雾感
            starSize[i] = 0.8 + s * s * 3.4 + (inBand ? 0.35 : 0);
        }
        var starGeo = new three.BufferGeometry();
        starGeo.setAttribute('position', new three.BufferAttribute(starPos, 3));
        starGeo.setAttribute('aPhase', new three.BufferAttribute(starPhase, 1));
        starGeo.setAttribute('aSize', new three.BufferAttribute(starSize, 1));
        starMat = new three.ShaderMaterial({
            vertexShader: STAR_VERT,
            fragmentShader: STAR_FRAG,
            uniforms: {
                uTime: { value: 0 },
                uPixelRatio: { value: renderer.getPixelRatio() },
                uColor: { value: new three.Color(0.78, 0.88, 1.0) },
                uGather: { value: 0 },
                uPoint: { value: new three.Vector3(0, 0, 0) }
            },
            transparent: true,
            depthWrite: false
        });
        var stars = new three.Points(starGeo, starMat);
        scene.add(stars);
        scene.userData.stars = stars;

        // 鲸鱼粒子
        var dirs = new Float32Array(count * 3);
        var phase = new Float32Array(count);
        for (var j = 0; j < count; j++) {
            var dx = Math.random() * 2 - 1, dy = Math.random() * 2 - 1, dz = Math.random() * 2 - 1;
            var len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
            dirs[j * 3] = dx / len; dirs[j * 3 + 1] = dy / len; dirs[j * 3 + 2] = dz / len;
            phase[j] = Math.random();
        }
        var geo = new three.BufferGeometry();
        geo.setAttribute('position', new three.BufferAttribute(positions, 3));
        geo.setAttribute('aDir', new three.BufferAttribute(dirs, 3));
        geo.setAttribute('aPhase', new three.BufferAttribute(phase, 1));
        whaleMat = new three.ShaderMaterial({
            vertexShader: WHALE_VERT,
            fragmentShader: WHALE_FRAG,
            uniforms: {
                uTime: { value: 0 },
                uOpen: { value: 0 },
                uGather: { value: 0 },
                uAttractor: { value: cur.attractor },
                uSwim: { value: 0.12 },
                uSize: { value: 1.9 },
                uPixelRatio: { value: renderer.getPixelRatio() }
            },
            transparent: true,
            depthWrite: false,
            blending: three.AdditiveBlending
        });
        whaleGroup = new three.Group();
        whaleGroup.add(new three.Points(geo, whaleMat));
        // 模型长度轴在 z，转成沿 x 横向巡游；整体占屏约 2/3
        whaleGroup.rotation.y = -Math.PI / 2;
        whaleGroup.scale.setScalar(8.3);
        whaleGroup.position.set(0, -0.1, 0);
        scene.add(whaleGroup);

        window.addEventListener('resize', onResize);
        bindPointer();
    }

    function onResize() {
        if (!renderer) return;
        renderer.setSize(window.innerWidth, window.innerHeight, false);
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
    }

    /* ---------- 屏幕点 → 鲸鱼局部 / 星空局部 / 世界坐标（聚拢点共用同一屏幕位置） ---------- */
    var _unproj = null; // 复用向量，避免每帧分配触发 GC 卡顿
    function updateAttractor(nx, ny) {
        if (!_unproj) _unproj = new three.Vector3();
        _unproj.set(nx, ny, 0.5).unproject(camera);
        var dir = _unproj.sub(camera.position).normalize();
        var dist = -camera.position.z / dir.z;
        cur.worldAttractor.copy(camera.position).add(dir.multiplyScalar(dist));
        whaleGroup.worldToLocal(cur.attractor.copy(cur.worldAttractor));
        // 星空的收拢点必须转到星空对象自己的局部坐标：星星还带一个闲置自转
        // （stars.rotation.y = t*0.008，页面开越久转越多），喂 world/scene 坐标都会错位分团
        var starsObj = scene.userData.stars;
        if (starsObj) starsObj.worldToLocal(cur.starPoint.copy(cur.worldAttractor));
        else scene.worldToLocal(cur.starPoint.copy(cur.worldAttractor));
    }

    /* ---------- 鼠标兜底 ---------- */
    function bindPointer() {
        overlay.addEventListener('pointermove', function (e) {
            if (mpState === 'on') return;
            input.x = e.clientX / window.innerWidth;
            input.y = 1 - e.clientY / window.innerHeight;
            input.source = 'mouse';
        }, { passive: true });
        overlay.addEventListener('pointerdown', function (e) {
            if (e.target === enterBtn || e.target === backBtn || e.target === gestureBtn) return;
            input.mouseDown = true;
        });
        window.addEventListener('pointerup', function () { input.mouseDown = false; });
    }

    /* ---------- 摄像头预览小窗：把 21 点手骨骨架画在镜像画面上 ---------- */
    var HAND_BONES = [
        [0, 1], [1, 2], [2, 3], [3, 4],
        [0, 5], [5, 6], [6, 7], [7, 8],
        [5, 9], [9, 10], [10, 11], [11, 12],
        [9, 13], [13, 14], [14, 15], [15, 16],
        [13, 17], [17, 18], [18, 19], [19, 20],
        [0, 17]
    ];

    function drawCamHands(hands) {
        if (!camCtx) return;
        var w = camDraw.width, h = camDraw.height;
        camCtx.clearRect(0, 0, w, h);
        if (!hands || !hands.length) return;
        camCtx.lineWidth = 2;
        camCtx.strokeStyle = 'rgba(225, 244, 255, .82)';
        camCtx.fillStyle = 'rgba(150, 220, 255, .95)';
        for (var k = 0; k < hands.length; k++) {
            var lm = hands[k], i;
            for (i = 0; i < HAND_BONES.length; i++) {
                var a = lm[HAND_BONES[i][0]], b = lm[HAND_BONES[i][1]];
                camCtx.beginPath();
                camCtx.moveTo((1 - a.x) * w, a.y * h);
                camCtx.lineTo((1 - b.x) * w, b.y * h);
                camCtx.stroke();
            }
            for (i = 0; i < lm.length; i++) {
                camCtx.beginPath();
                camCtx.arc((1 - lm[i].x) * w, lm[i].y * h, i % 4 === 0 ? 3.2 : 2.2, 0, 6.283);
                camCtx.fill();
            }
        }
    }

    /* ---------- 手势（MediaPipe Hands，点按钮才加载） ---------- */
    var video = null, mpHands = null, sendBusy = false;

    function loadScriptOnce(src, onload, onerror) {
        var s = document.createElement('script');
        s.src = src;
        s.onload = onload;
        s.onerror = onerror || function () {};
        document.head.appendChild(s);
    }

    function startGesture() {
        if (mpState === 'loading' || mpState === 'on') return;
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            setHint('当前环境不支持摄像头，继续用鼠标互动');
            return;
        }
        mpState = 'loading';
        setHint('正在加载手势模型…');
        var MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240';
        loadScriptOnce(MP + '/hands.js', function () {
            mpHands = new window.Hands({ locateFile: function (f) { return MP + '/' + f; } });
            // modelComplexity 0 = 精简模型，推理快一截，交互更跟手
            mpHands.setOptions({ maxNumHands: 2, modelComplexity: 0, minDetectionConfidence: 0.55, minTrackingConfidence: 0.5 });
            mpHands.onResults(onHandResults);
            navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } }).then(function (stream) {
                video = camVideo || document.createElement('video');
                video.setAttribute('playsinline', '');
                video.setAttribute('autoplay', '');
                video.muted = true;
                // 先把小窗显示出来再接流播放：隐藏状态下 play() 在部分浏览器里会一直黑屏
                if (overlay) overlay.classList.add('hh-cam-on');
                video.srcObject = stream;
                var pp = video.play();
                if (pp && pp.catch) {
                    pp.catch(function () {
                        // 自动播放被策略拦截：让用户点一下小窗再播（一次性监听）
                        var retry = function () { video.play(); if (camBox) camBox.removeEventListener('click', retry); };
                        if (camBox) camBox.addEventListener('click', retry);
                        setHint('自动播放被拦了，点一下右下角小窗就能看到画面');
                    });
                }
                mpState = 'on';
                input.source = 'hand';
                if (gestureBtn) { gestureBtn.classList.add('on'); gestureBtn.textContent = '手势已开启（点此关闭）'; }
                setHint('单手：张开→散开，握拳→收成一点；双手拉开→放大、合拢→缩小；一手不动一手动→旋转');
                requestSend();
            }).catch(function () {
                mpState = 'failed';
                setHint('摄像头未授权，已退回鼠标模式');
            });
        }, function () {
            mpState = 'failed';
            setHint('手势模型加载失败，继续用鼠标互动');
        });
    }

    function stopGesture() {
        if (video && video.srcObject) {
            video.srcObject.getTracks().forEach(function (t) { t.stop(); });
            video.srcObject = null;
        }
        mpState = 'off';
        input.source = 'mouse';
        input.mouseDown = false;
        if (overlay) overlay.classList.remove('hh-cam-on');
        if (camCtx && camDraw) camCtx.clearRect(0, 0, camDraw.width, camDraw.height);
        if (gestureBtn) { gestureBtn.classList.remove('on'); gestureBtn.textContent = '开启手势模式'; }
        setHint(openMode === 'welcome' ? '移动鼠标靠近鲸鱼，按住鼠标让粒子聚拢' : '');
    }

    function requestSend() {
        if (mpState !== 'on' || !running) return;
        if (!sendBusy && video && video.readyState >= 2) {
            sendBusy = true;
            mpHands.send({ image: video }).then(function () { sendBusy = false; }).catch(function () { sendBusy = false; });
        }
        setTimeout(requestSend, 33);
    }

    // 张开度：指尖到掌根距离 / 掌根到中指根距离，握拳约 0.6，张开约 1.8
    // 手势映射：
    //   单手：张开→散开；握拳→鲸鱼与星空一起收成一点
    //   双手：一手不动当锚点，另一只手左右/上下移动→整体旋转（鲸鱼和星空一起）
    function onHandResults(res) {
        var hands = res.multiHandLandmarks;
        if (!hands || !hands.length) {
            drawCamHands(null);
            input.spinning = false;
            prevTwo = null;
            return;
        }
        drawCamHands(hands);
        var pts = [], i;
        for (i = 0; i < hands.length; i++) {
            pts.push({ x: 1 - hands[i][9].x, y: 1 - hands[i][9].y }); // 镜像，符合直觉
        }
        if (pts.length >= 2) {
            input.spinning = true;
            twoHandRotate(pts);
            return;
        }
        input.spinning = false;
        prevTwo = null;

        var lm = hands[0];
        input.x = pts[0].x;
        input.y = pts[0].y;
        var palm = Math.hypot(lm[0].x - lm[9].x, lm[0].y - lm[9].y) || 1e-6;
        var tips = [4, 8, 12, 16, 20];
        var sum = 0;
        for (i = 0; i < tips.length; i++) {
            sum += Math.hypot(lm[tips[i]].x - lm[0].x, lm[tips[i]].y - lm[0].y);
        }
        var ratio = sum / tips.length / palm;
        // 阈值整体上移：不用握得很死也能触发聚拢（实测拳头 ratio 常在 0.6~0.8 之间）
        input.openness = Math.max(0, Math.min(1, (ratio - 0.7) / 1.1));
    }

    // 双手旋转：和上一帧做最近邻配对，位移大的那只手是"动的"，另一只当锚点
    function twoHandRotate(pts) {
        if (!prevTwo) { prevTwo = pts.slice(); return; }
        var used = [false, false], d = [null, null];
        for (var i = 0; i < 2; i++) {
            var best = -1, bd = 1e9;
            for (var j = 0; j < 2; j++) {
                if (used[j]) continue;
                var dd = Math.hypot(pts[i].x - prevTwo[j].x, pts[i].y - prevTwo[j].y);
                if (dd < bd) { bd = dd; best = j; }
            }
            used[best] = true;
            d[i] = { dx: pts[i].x - prevTwo[best].x, dy: pts[i].y - prevTwo[best].y };
        }
        prevTwo = pts.slice();
        var m0 = Math.abs(d[0].dx) + Math.abs(d[0].dy);
        var m1 = Math.abs(d[1].dx) + Math.abs(d[1].dy);
        // 两只手都在明显地动（位移量可比）→ 缩放手势；一只手主导 → 旋转手势
        if (Math.min(m0, m1) > 0.004 && Math.min(m0, m1) / Math.max(m0, m1) > 0.4) {
            var dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            if (zoomTrack.base === null) zoomTrack.base = dist;
            zoomTrack.target = Math.max(0.5, Math.min(1.8, dist / zoomTrack.base));
            // 视差跟随两手中点
            input.x = (pts[0].x + pts[1].x) / 2;
            input.y = (pts[0].y + pts[1].y) / 2;
            return;
        }
        zoomTrack.base = null; // 回到单手主导，下次双手同动重新取间距基准
        var mvIdx = m0 >= m1 ? 0 : 1;
        var mv = d[mvIdx];
        // 过滤跟踪抖动；动的那只手左右→绕Y转，上下→绕Z俯仰
        if (Math.abs(mv.dx) > 0.004 && Math.abs(mv.dx) < 0.15) spinTrack.target -= mv.dx * 2.6;
        if (Math.abs(mv.dy) > 0.004 && Math.abs(mv.dy) < 0.15) {
            spinTrack.targetZ = Math.max(-1.25, Math.min(1.25, spinTrack.targetZ + mv.dy * 2.2));
        }
        // 视差跟随动的那只手
        input.x = pts[mvIdx].x;
        input.y = pts[mvIdx].y;
    }

    /* ---------- 主循环 ---------- */
    var clock = { last: 0 };
    function loop(now) {
        if (!running) return;
        rafId = requestAnimationFrame(loop);
        var t = now * 0.001;
        var dt = Math.min(0.05, t - (clock.last || t));
        clock.last = t;

        // 平滑手势输入：张手散开 / 握拳聚拢（连续值，不做开关跳变）
        var targetOpen = 0, targetGather = 0;
        if (input.source === 'hand') {
            if (input.spinning) {
                // 旋转模式下先让粒子回到本体，避免边转边散
                targetOpen = 0;
                targetGather = 0;
            } else {
                targetOpen = Math.max(0, (input.openness - 0.55) / 0.45);
                // 握拳"必满档"：openness 低于 0.16 直接全收，避免只收到六成、鲸鱼糊成一个大球
                targetGather = input.openness < 0.16 ? 1 : Math.max(0, 1 - (input.openness - 0.16) / 0.29);
            }
        } else {
            if (input.mouseDown) { targetGather = 1; }
            else { targetOpen = 0.04 + Math.sin(t * 0.7) * 0.02; } // 平时只轻微呼吸，别把本体撑大
        }
        cur.open += (targetOpen - cur.open) * Math.min(1, dt * 4.5);
        cur.gather += (targetGather - cur.gather) * Math.min(1, dt * 8); // 收拢响应加快
        // 双手旋转：绕Y左右转 + 绕Z俯仰，鲸鱼和整片星空一起转（转场景即两者同步）
        // 平滑系数压低一点，让旋转带点惯性滑行，视觉上更顺
        cur.spin += (spinTrack.target - cur.spin) * Math.min(1, dt * 4.5);
        cur.spinZ += (spinTrack.targetZ - cur.spinZ) * Math.min(1, dt * 4.5);
        cur.zoom += (zoomTrack.target - cur.zoom) * Math.min(1, dt * 5);
        scene.rotation.y = cur.spin;
        scene.rotation.z = cur.spinZ;
        updateAttractor((input.x - 0.5) * 2, (input.y - 0.5) * 2);

        whaleMat.uniforms.uTime.value = t;
        whaleMat.uniforms.uOpen.value = cur.open;
        whaleMat.uniforms.uGather.value = cur.gather;
        whaleMat.uniforms.uAttractor.value.copy(cur.attractor);
        starMat.uniforms.uTime.value = t;
        starMat.uniforms.uGather.value = cur.gather;
        starMat.uniforms.uPoint.value.copy(cur.starPoint);

        // 鲸鱼慢速巡游 + 相机视差（姿态更活，带侧倾和轻微俯仰）
        whaleGroup.scale.setScalar(8.3 * cur.zoom); // 双手拉合缩放（限 0.5~1.8 倍）
        whaleGroup.position.x = Math.sin(t * 0.13) * 0.85;
        whaleGroup.position.y = -0.1 + Math.sin(t * 0.31) * 0.27;
        whaleGroup.rotation.z = Math.sin(t * 0.55) * 0.07;
        whaleGroup.rotation.x = Math.sin(t * 0.42) * 0.045;
        scene.userData.stars.rotation.y = t * 0.008;
        camera.position.x += ((input.x - 0.5) * 0.7 - camera.position.x) * Math.min(1, dt * 2.2);
        camera.position.y += (0.35 + (input.y - 0.5) * 0.45 - camera.position.y) * Math.min(1, dt * 2.2);
        camera.lookAt(0, 0, 0);

        renderer.render(scene, camera);
    }

    function startLoop() {
        if (running) return;
        running = true;
        clock.last = 0;
        rafId = requestAnimationFrame(loop);
    }
    function stopLoop() {
        running = false;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
    }
    document.addEventListener('visibilitychange', function () {
        if (document.hidden) stopLoop();
        else if (overlay && overlay.classList.contains('open')) startLoop();
    });

    /* ---------- 开关欢迎层（对齐旧 stellar 层的行为） ---------- */
    function setHint(text) { if (hintEl) hintEl.textContent = text || ''; }

    function open(mode) {
        if (!ready || !isDesktop() || overlay.classList.contains('open')) return;
        openMode = mode || 'welcome';
        var startScreen = $('start-screen'), mainScreen = $('main-screen');
        underMode = mainScreen && mainScreen.style.display === 'block' ? 'main' : 'start';
        overlay.classList.add('open');
        document.body.classList.add('hh-whale-open');
        if (backBtn) backBtn.style.display = openMode === 'welcome' ? 'none' : 'inline-block';
        setHint(openMode === 'welcome' ? '移动鼠标靠近鲸鱼，按住鼠标让粒子聚拢' : '');
        enterBtn.classList.remove('show');
        startLoop();
    }

    function close() {
        if (!overlay.classList.contains('open')) return;
        overlay.classList.remove('open');
        document.body.classList.remove('hh-whale-open');
        enterBtn.classList.remove('show');
        stopLoop();
        var startScreen = $('start-screen'), mainScreen = $('main-screen');
        if (!startScreen || !mainScreen) return;
        if (underMode === 'main') {
            startScreen.style.display = 'none';
            mainScreen.style.display = 'block';
            mainScreen.style.opacity = '1';
        } else {
            mainScreen.style.display = 'none';
            mainScreen.style.opacity = '0';
            startScreen.style.display = 'flex';
            startScreen.style.opacity = '1';
        }
    }

    /* ---------- 启动：等 three + 点云就绪 ---------- */
    function boot() {
        overlay = $('hh-whale-overlay');
        canvas = $('hh-whale-canvas');
        enterBtn = $('hh-whale-enter');
        backBtn = $('hh-whale-back');
        hintEl = $('hh-whale-hint');
        loadingEl = $('hh-whale-loading');
        gestureBtn = $('hh-whale-gesture');
        camBox = $('hh-whale-cam');
        camVideo = $('hh-whale-cam-video');
        camDraw = $('hh-whale-cam-draw');
        camCtx = camDraw ? camDraw.getContext('2d') : null;
        if (camDraw) { camDraw.width = 432; camDraw.height = 324; }
        if (!overlay || !window.THREE) return;
        enterBtn.addEventListener('click', close);
        if (backBtn) backBtn.addEventListener('click', close);
        if (gestureBtn) gestureBtn.addEventListener('click', function () {
            if (mpState === 'on') stopGesture();
            else if (mpState === 'off') startGesture();
        });

        fetch('assets/whale-particles.bin?v=20261206b')
            .then(function (r) { return r.arrayBuffer(); })
            .then(function (buf) {
                var count = new DataView(buf).getUint32(4, true);
                var f32 = new Float32Array(buf, 8, count * 6);
                var pos = new Float32Array(count * 3);
                // 每点 6 个 float：前 3 个是位置，后 3 个是法线占位
                for (var i = 0; i < count; i++) {
                    pos[i * 3] = f32[i * 6];
                    pos[i * 3 + 1] = f32[i * 6 + 1];
                    pos[i * 3 + 2] = f32[i * 6 + 2];
                }
                buildScene(count, pos);
                ready = true;
                overlay.classList.add('hh-whale-ready');
                open('welcome');
                // 稍等鲸鱼成型再亮出进入按钮
                setTimeout(function () { enterBtn.classList.add('show'); }, 2200);
            })
            .catch(function (err) {
                console.warn('鲸鱼粒子加载失败', err);
                overlay.classList.add('hh-whale-fallback');
                overlay.classList.add('hh-whale-ready');
                setHint('鲸鱼加载失败，请刷新重试');
                setTimeout(function () { enterBtn.classList.add('show'); }, 400);
            });
    }

    function loadThreeThenBoot() {
        if (window.THREE) { boot(); return; }
        loadScriptOnce('vendor/three.min.js', boot, function () {
            console.warn('three.js 加载失败');
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', loadThreeThenBoot);
    } else {
        loadThreeThenBoot();
    }

    // 供 index.html 或其他脚本调用
    window.hhHolo = { open: open, close: close, isDesktop: isDesktop };})();
