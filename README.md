<p align="center">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/cover.png">
  <img src="docs/cover.webp" width="100%" alt="HachiPet for Antigravity · 哈基米桌宠 IDE 内嵌插件版">
</picture>
</p>

<h2 align="center">HachiPet for Antigravity · 哈基米桌宠（IDE 内嵌插件版）</h2>

<p align="center">
  <strong>把 <a href="https://github.com/Hajimi0721owo/HachiPet">HachiPet v0.4.0</a> 直接嵌进 Antigravity 工作区：拎一下长一截、跳上输入框与左侧项目栏、默认专注监视后台复数会话干活。</strong>
</p>

<p align="center">
  <a href="#快速安装"><strong>快速安装</strong></a> · <a href="#antigravity-专属适配与优化">插件特性</a> · <a href="#三种皮肤和小动作">皮肤与玩法</a> · <a href="#本地预览与测试">预览与测试</a> · <a href="#与原版桌面端的差异">与原版差异</a> · <a href="#许可与署名">许可与署名</a>
</p>

> **说明**：本分支（`antigravity-plugin`，已设为本 Fork 默认分支）基于上游 **[Hajimi0721owo/HachiPet](https://github.com/Hajimi0721owo/HachiPet) v0.4.0** 改编，**不修改原版玩法数值与素材**，仅新增零依赖 Node.js Sidecar + CDP 悬浮插件外壳，并对 `web/` 渲染引擎做了少量适配与稳定性修复。`main` 分支保留为上游镜像，方便后续同步原版更新。

---

## 快速安装

零外部 npm 依赖、无需编译，直接克隆到 Antigravity 本地插件目录即可（Sidecar 自动复用仓库根目录的 `web/` 资源）：

### Windows (PowerShell)

```powershell
git clone https://github.com/Koikokokokoro/HachiPet.git "$env:USERPROFILE\.gemini\config\plugins\agy-hachipet"
```

### macOS / Linux

```bash
git clone https://github.com/Koikokokokoro/HachiPet.git ~/.gemini/config/plugins/agy-hachipet
```

### 启用方式

1. 打开 Antigravity 的 **插件管理（Plugins）** 页面，启用 **HachiPet Floating Pet**（`agy-hachipet`）。
2. 重载窗口或重启 Antigravity，工作区右下角即会出现哈基米，顶栏右上角出现 `🐱 哈基米` 控制胶囊。

---

## Antigravity 专属适配与优化

- **全窗口透明悬浮 + 精确点击穿透**：舞台固定铺满整个工作区且不可移动；仅在桌宠上报的 `hit` 矩形区域接管鼠标，空白区域完全透传给 Antigravity。
- **顶栏右上角胶囊，不挡左下角「设置」**：`🐱 哈基米` 胶囊自动停靠在顶栏右上角 `⋮` 按钮左侧（带 `-webkit-app-region: no-drag`），单击向下展开菜单、双击躲起来/出来；在无顶栏的独立预览页自动回退左下角。
- **输入框 & 左侧项目/会话栏多级单向跳台**：
  - 实时追踪聊天输入框（`.surface-composer`）上沿与左侧项目栏每一行可见项目/Session 作为单向落脚地面（从上方落下可站稳，从下方走过不会误弹上去，地面阴影平滑过渡）。
  - 输入框多行增高时桌宠同步抬升，不穿模掉落；在左侧栏支持在各行之间自主上下跳跃。
  - **滚轮穿透 + 满帧 1:1 跟滚**：光标停在桌宠身上滚轮会自动穿透滚动下方列表；桌宠站在左侧栏 session 行上时会按 1:1 位移随列表上下滚动，滚动期间自动提升至屏幕原生刷新率，停滚 280ms 后自动回落 6–8 FPS 省电。
- **窗口边界防裁切与出窗方向投影**：
  - 使用 2D 完整顶点包围盒渲染，在输入框上跳跃或高处活动不会裁切头顶与发髻。
  - 拖拽时限制身体留在窗口内；鼠标拖出真实窗口边界后按锚点→鼠标方向射线投影贴边，不再出现靠近边缘即失效的问题；拖拽期间启用全屏 `no-drag` 护盾防止误触系统标题栏拖拽。
- **后台优先 + 复数会话追踪（插件自包含 `hooks.json`）**：
  - 使用插件目录自带的 `hooks.json`（不改用户全局 `~/.gemini/config/hooks.json`，禁用插件即自动失效），仅转发匿名生命周期事件（`PreInvocation` / `PostInvocation` / `Stop`）给本地 Sidecar，不读对话内容，自动过滤内部子代理（`conversationId !== rootConversationId`）。
  - 菜单提供三档切换：**`仅后台会话`（默认） / `全部会话` / `关闭`**。默认自动排除当前正在看的焦点会话，只在后台有长任务运行时亮粉色呼吸点并计时（如 `后台 2个 0:58`），切入该会话时自动退出监视；多会话并行时各自独立计时，单任务先完成时气泡明确报出对应项目/会话名（如 `alpha-backend 干完啦！· 还有 1 个在忙`）。
  - 后台有会话运行时，菜单顶部自动列出 **「进行中的后台会话」** 及各自耗时，**单击即可一键跳转到对应会话**。
- **跨源 iframe 生命周期与重启自愈**：
  - 主窗口真实可见性同步到 iframe（窗口隐藏/最小化时彻底 0 FPS 省电，切回前台立即恢复）。
  - 内置 `rAF` 停滞看门狗、按需合成层无感唤醒与 WebGL 上下文丢失重载，解决 Electron 重启后偶发「能右键开菜单但操作无响应」的问题。

---

## 三种皮肤和小动作

完整保留原版 HachiPet v0.4.0 的全部三套皮肤、10 句本地语音与互动玩法（右键桌宠或单击顶栏 `🐱 哈基米` 胶囊打开菜单）：

<p align="center">
  <img src="docs/skins.webp" width="100%" alt="原版哈基米与糖猫玩偶双皮肤互动一览：坐姿、拎起变长、抱大肥鱼与逗猫棒、趴睡与屏顶倒挂">
</p>

| 皮肤 | 右键可选小动作 | 拎起来会怎样 |
| --- | --- | --- |
| **原版** | 滚圈圈、弹簧步、吃小鱼干、洗澡 | 猛地一拎就变长，松手弹回一小团 |
| **糖猫玩偶** | 滚圈圈、弹簧步、跳舞（完整独舞包） | 和原版一样可拉伸，支持打包帧动画跳舞 |
| **人形** | 吃小鱼干、伸懒腰、转圈圈、打瞌睡、打游戏、变魔术、吹泡泡 | 摸头冒爱心、戳烦会生气、拎起会蹬腿 |

## Star 趋势

<a href="https://www.star-history.com/#Hajimi0721owo/HachiPet&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=hajimi0721owo/hachipet&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=hajimi0721owo/hachipet&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=hajimi0721owo/hachipet&type=Date" />
 </picture>
</a>

---

## 与原版桌面端的差异

| 维度 | 原版 HachiPet（桌面悬浮窗） | 本插件版（`agy-hachipet`） |
| --- | --- | --- |
| **运行范围** | Windows / macOS 全局桌面窗口 | 嵌入 Antigravity 工作区窗口内 |
| **进程形态** | 原生 EXE / APP（WebView2 / WKWebView） | 单个零依赖 Node.js Sidecar + CDP 注入 |
| **等 AI 机制** | 配置全局 CLI Hooks + 本地配对 | 插件自包含 `hooks.json` + Sidecar 汇总，默认**仅监视后台会话**，支持复数会话与菜单一键跳转 |
| **工作区交互** | 屏幕底部与屏幕边缘 | 额外支持输入框与左侧项目/会话栏多级单向平台 + 滚轮跟滚 |
| **音频解锁** | 原生宿主自动允许 | 默认静音；开启「出声」若被 Chromium 挂起，点击左上角提示按钮即可解锁 |

---

## 本地预览与测试

### 独立预览（不挂载 Antigravity）

```bash
cd sidecars/hachipet
node main.mjs --standalone --port 18520
```

打开浏览器访问 `http://127.0.0.1:18520/preview` 即可体验悬浮层（`--standalone` 默认关闭 CDP 注入，不会干扰运行中的 Antigravity）。

### 离线单元测试与布局回归

```bash
cd sidecars/hachipet
node test_plugin.mjs
node verify_viewport.mjs
```

### 实机 CDP 回归（需 Antigravity 运行并已启用本插件）

```bash
cd sidecars/hachipet
node verify_live.mjs
node verify_interaction.mjs
node verify_preferences.mjs
node verify_resize.mjs
node verify_edges.mjs
node verify_avoid.mjs
```

---

## 数据与隐私

- 静态资源服务仅绑定 `127.0.0.1` 随机空闲端口，零外网请求、零遥测上报。
- CDP 注入目标仅限本机 Antigravity 工作区页面 `/c/<id>`；父子 frame 双向校验 `origin`、`source` 与 `nonce`，所有命令走固定白名单，不使用 `eval`。
- 皮肤、大小、静音、长度偏好与最长拉伸记录保存在 Antigravity 页面的 `localStorage`（`agyHachiPet:pref:v1`）中，重启或切换端口不丢失；Sidecar 运行状态写入 `~/.gemini/antigravity/plugin_data/agy-hachipet/floating_status.json`。

---

## 许可与署名

本 Fork 基于 **[Hajimi0721owo/HachiPet](https://github.com/Hajimi0721owo/HachiPet) v0.4.0** 改编，原版程序、美术与语音素材均按上游原始许可完整保留：

| 内容 | 许可与范围 |
| :--- | :--- |
| 自有程序、文档与本分支新增插件代码 | [MIT License](LICENSE)（使用与分发时保留许可与版权声明） |
| v0.3.0 已有的两套皮肤与大肥鱼玩具 | [CC BY-NC-SA 4.0](ARTWORK_LICENSE.md)（署名、非商业性使用、相同方式共享；全文见 [LICENSES/CC-BY-NC-SA-4.0.txt](LICENSES/CC-BY-NC-SA-4.0.txt)） |
| v0.4.0 新增人形、动作图与糖猫舞蹈 | 见 [ARTWORK_LICENSE.md](ARTWORK_LICENSE.md)，第三方元素不在项目的 MIT 或 CC 授权内 |
| 10 句 AI 合成成品语音 | [VOICE_LICENSE.md](VOICE_LICENSE.md)（允许创作、作品收益与免费分享；出售音色、收费合成或代配须先获书面同意） |

- 上游原项目：[Hajimi0721owo/HachiPet](https://github.com/Hajimi0721owo/HachiPet)（Copyright © 2026 Hajimi0721owo and contributors）
- 角色原案 **@ZipZipPipe** · 大肥鱼原角色 **@上善无形** · 配音由工作室使用 [HachiMic](https://github.com/Hajimi0721owo/HachiMic) 制作
- 糖猫舞蹈参考了《英雄联盟》中格温的舞蹈，未附游戏录像或原配乐，Riot Games 未赞助或认可本项目。详见 [ARTWORK_LICENSE.md](ARTWORK_LICENSE.md) 与 [NOTICE.md](NOTICE.md)。
