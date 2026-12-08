# AGENTS.md

项目类型：学生静态网页项目，技术栈：HTML + 原生 CSS + 原生 JavaScript
目标：做出学生自主开发的效果，压低模板化、工业化 AI 感，不做商用网站。

## 代码风格约定

1. 命名：class、id 贴合页面内容，尽量语义直白；避开 hero、card-wrapper、section-item 这类烂大街模板命名。
2. 样式：不自动添加多余渐变、柔和阴影、hover 动画、平滑过渡、装饰性特效；除非用户明确提需求。
3. 间距：不必强行统一成标准 16/24px 这类规整值，允许自然、随性一点的间距，不追求极致对称。
4. 注释：只写难懂、容易踩坑的逻辑；删掉教程式废话注释，不要大段解释基础 HTML、CSS 常识。
5. 结构：不需要过度封装、抽象通用工具类；是小项目，写法朴素直白优先，不用工业级规范。
6. 不要自动新增页面板块、功能、弹窗、额外交互，严格跟随用户给出的需求。

## 页面文案约定

1. 网页文字平实，拒绝宣传感、华丽排比、空泛口号。
2. 介绍文字像学生项目自述，不要写成商业产品介绍。
3. 不强行升华，不堆砌修饰词。

## 工作流程规则

1. 每次接收任务，优先读取本文件，本文件优先级高于默认模板偏好。每次处理代码前先读取它。
2. 如果我们在对话里新增、修改了项目规范、样式要求，主动追加/更新到这份文件，不要只留在对话里。后续我们约定新的开发要求，直接更新写进本文件。
3. 修改已有页面时，优先保留原有布局、配色、功能；只做优化，不擅自改版重构。
4. 输出代码时，不要一次性大面积重写原有代码；改动尽量局部。
5. 发现代码模板感很重时，主动标注出来，给出调整方向。

## 主界面视觉方向（2026-12 定）

1. 主界面走校园清新简约：深蓝主色（#1a3c63 / #0f2a44），辅助色低饱和，不用默认 Bootstrap 绿。
2. 背景用根目录 `背景.jpg`，叠深蓝蒙版压暗，保证白字可读；蒙版比例见 `assets/hh-campus.css`。
3. 卡片细边（1px rgba 20,38,63,.08）+ 轻投影，不要厚阴影、不要 hover 位移。
4. 三张内容卡片内边距故意不同（18 / 22 / 16），避免一模一样的卡片网格。
5. 外观改动统一写在 `assets/hh-campus.css` 覆盖层，加载在内联样式之后；不回改旧 CSS 文件。
6. **只改手机端时，必须包 `@media (max-width: 820px)`。`body.hh-mobile-shell` 在桌面端也会被 `hh-mobile.js` 添加，不能单独当作移动端判定条件。**
7. 同一资源两端不同外观时（如 logo），别直接改共享文件：保留原文件给桌面，另建移动端文件，用手机端媒体查询里的 `content: url(...)` 替换，避免桌面被连带修改。

## 全息鲸鱼欢迎层（2026-12 定）

1. 桌面端首访欢迎层是 `#hh-whale-overlay`（`assets/holo-welcome.js` + `assets/holo-welcome.css`）。旧 stellar 星空层已于 2026-12-07 下线删除（stellar.js / stellar.css 已删，index.html 里 #stellar-overlay、"🌌 星空"按钮、hhOpenOldStellar 加载逻辑一并移除）；hh-design.css / hh-campus.css 里残留的 `.stellar-nav-btn` 死规则无害，未回改旧 CSS。
2. 鲸鱼点云来自 `assets/whale-particles.bin`（Quaternius Dolphin，CC0），重新生成：`node tools/whale-sample.cjs <glb> <bin> [点数]`；换模型后必须提升 holo-welcome.js 里 fetch 的 bin 版本号，否则浏览器缓存旧数据。
3. bin 格式：`[WHP1][uint32 点数][每点 3×float32 位置 + 3×float32 法线占位]`，位置已中心化并归一化（最长边=1）；解析时每点取 6 个 float 的前 3 个，不能隔个取。
4. 手势用 MediaPipe Hands（jsdelivr CDN，maxNumHands=2），点"开启手势模式"才请求摄像头；摄像头拒绝或 CDN 失败自动退回鼠标模式（移动=吸引子，按住=聚拢）。开启后右下角出现摄像头预览小窗 `#hh-whale-cam`（video 镜像 + canvas 画 21 点手骨骨架 `HAND_BONES`）。单手：张开=散开、握拳=鲸鱼与星空一起收成一点（openness<0.16 直接满档收拢）。**坐标系坑：鲸鱼收拢点 uAttractor 是 whaleGroup 局部坐标、星空收拢点 uPoint 必须转到星空对象自己的局部坐标（`scene.userData.stars.worldToLocal`）——星星带闲置自转（stars.rotation.y=t*0.008）且 scene 可能有双手旋转残留，喂 world/scene 坐标都会错位、分出第二个团。**双手旋转：一手不动当锚点（帧间最近邻配对找"动的手"），另一只手左右移→`scene.rotation.y`、上下移→`scene.rotation.z`（俯仰，限 ±1.25），鲸鱼和星空一起转。双手同时动（两手位移量可比，比值 >0.4）→ 缩放：两手间距/进入时间距 = zoom（限 0.5~1.8 倍，zoomTrack.base 进手势时取、回单手即清），作用于 `whaleGroup.scale`，只放大鲸鱼不动星空；双手模式下暂停张合映射，避免边转边散。
5. 鲸鱼本体缩放到约 2/3 屏宽（scale 8.3，会乘 cur.zoom）；未操作时的 idle 散开量必须很小（0.04 左右），否则点云会被"撑大"看起来像 80% 屏，调尺寸时先检查这项。
6. holo-welcome.js 的关闭/还原屏幕逻辑：按打开时 main-screen 是否可见还原 start/main 屏（原来对齐旧 stellar 层，旧层删后这套行为保留）。
7. 本模块桌面端专用：加载判定（宽 ≥900 且非移动 UA），手机端不下载 three/点云/本脚本。

## 禁止清单

- 禁止无脑套用流行前端模板结构
- 禁止自动增加美化动画、装饰元素
- 禁止刻意写得极度工整、教科书化
- 禁止编造不存在的功能、数据、项目成果

## 项目补充（既有技术约束）

- `index.backup-*.html`、`*.backup-*.sql`、`备份/` 只读，不修改、不删除。
- 前端只允许出现 publishable key；service_role 只存在于 Cloudflare Pages Functions 的环境变量中。
- 前端访问 Supabase 优先走 `/api/supabase` 代理；文件、图片 URL 用 `safeUrl()` 转代理。
- 根目录不引入 npm、框架或打包工具；前端保持原生 HTML/CSS/JS。
- 修改数据库结构时新增 SQL 文件，不猜测线上表结构。
