# HachiPet Floating Pet for Antigravity (`agy-hachipet`)

基于 **[Hajimi0721owo/HachiPet](https://github.com/Hajimi0721owo/HachiPet) v0.4.0** 改编的 Antigravity IDE 内嵌悬浮桌宠插件。保留原版 WebGL2 渲染、三套皮肤（原版 / 糖猫玩偶 / 人形）、全部小动作、糖猫舞蹈、逗猫棒、拉伸回弹与本地语音，采用单个零依赖 Node.js Sidecar + CDP 注入方式嵌入 Antigravity 工作区。

---

## 核心适配与优化特性

- **全窗口透明舞台 + 点击穿透**：舞台固定铺满整个 Antigravity 窗口，仅在桌宠上报的 `hit` 矩形区域接收鼠标事件，其余区域完全点击穿透。
- **不遮挡设置按钮的顶栏胶囊**：`🐱 哈基米` 胶囊自动停靠在顶栏右上角 `⋮` 按钮左侧（带 `-webkit-app-region: no-drag`），单击向下展开菜单、双击躲起来/出来，不遮挡左下角「设置」按钮（独立预览或无顶栏时自动回退左下角）。
- **窗口边界防裁切与出窗方向投影**：
  - 2D 完整顶点包围盒渲染（在输入框或高处跳跃不裁头/耳）。
  - 拎起拖拽时动态限制身体不出窗口边缘；鼠标拖出真实窗口边界后，按锚点到鼠标方向射线投影贴边，不因靠近边缘而突然失效，且拖拽期间覆盖全屏 `no-drag` 护盾防止误触系统标题栏拖拽。
- **输入框 & 左侧项目/会话栏多级单向平台**：
  - `.surface-composer` 输入框上沿与左侧栏可见的每个项目标题行 / Session 会话行均为单向落脚地面（支持自主跳上/跳下与地面阴影平滑过渡）。
  - 输入框多行增高时桌宠同步抬升，不穿模掉落。
  - 鼠标停在桌宠身上滚轮时自动穿透滚动下方侧栏/对话流；站在 session 行上随侧栏上下滚动时 1:1 跟随，且滚动期间自动切换满帧刷新（停止后回落 6–8 FPS 省电）。
- **免 Hooks、按窗口隔离的「陪我等 AI（当前窗口）」**：
  - 不写入全局 Hooks、不读取任何聊天内容，仅在本窗口内观察输入框停止按钮状态（含 2 秒消失防抖与手动取消识别）。
  - 任务进行时顶栏胶囊亮粉色呼吸点并实时计时，满 45 秒按原版规则自动起身敲电脑并亮起 `Antigravity 在干活` 状态牌；同时上报窗口空闲时长以触发「一点点（离开才长）」与人形偷懒彩蛋。
- **跨源 iframe 生命周期与重启自愈**：
  - 主窗口真实可见性同步到 iframe（隐藏时彻底 0 FPS 省电，切回前台立即恢复）。
  - 内置 `rAF` 卡死看门狗、合成层按需唤醒与 WebGL 上下文丢失恢复，解决 Electron 重启后偶发「能右键开菜单但操作无响应」的问题。

---

## 安装与启用

直接将本仓库 `antigravity-plugin` 分支克隆到 Antigravity 本地插件目录即可（插件自动复用仓库根目录的 `web/` 资源，无需额外复制或 `npm install`）：

```bash
git clone -b antigravity-plugin https://github.com/Koikokokokoro/HachiPet.git ~/.gemini/config/plugins/agy-hachipet
```

Windows PowerShell 示例：

```powershell
git clone -b antigravity-plugin https://github.com/Koikokokokoro/HachiPet.git "$env:USERPROFILE\.gemini\config\plugins\agy-hachipet"
```

然后在 Antigravity 插件管理页启用 **HachiPet Floating Pet**，重载窗口或重启 Antigravity 即可生效。

---

## 本地预览与测试

### 独立预览（不挂载 Antigravity）

```bash
cd sidecars/hachipet
node main.mjs --standalone --port 18520
```

浏览器打开 `http://127.0.0.1:18520/preview` 即可体验悬浮层。

### 自动化测试

```bash
cd sidecars/hachipet
node --check main.mjs
node --check cdp_injector.mjs
node --check floating_widget.js
node --check ../../web/adapter.js
node --check ../../web/pet.js
node --check ../../web/body.js
node test_plugin.mjs
node verify_viewport.mjs
```

在已挂载到 Antigravity 工作区的实时环境中，还可执行：

```bash
node verify_live.mjs
node verify_interaction.mjs
node verify_preferences.mjs
node verify_resize.mjs
node verify_edges.mjs
node verify_avoid.mjs
```

---

## 数据与隐私

- 静态资源服务仅绑定 `127.0.0.1` 随机空闲端口，零外部网络请求。
- CDP 注入目标仅限本机 Antigravity 工作区页面 `/c/<id>`，父子 frame 双向校验 `origin`、`source` 与 `nonce`，命令走固定白名单，不使用 `eval`。
- 偏好与拉伸记录保存在 Antigravity 页面的 `localStorage` 中；Sidecar 运行状态写入 `~/.gemini/antigravity/plugin_data/agy-hachipet/floating_status.json`。

---

## 许可与署名

本分支基于 **[Hajimi0721owo/HachiPet](https://github.com/Hajimi0721owo/HachiPet) v0.4.0** 改编，原版 `web/` 渲染、物理、动作、美术与语音素材均按原项目许可完整保留，并遵循上游全部协议拆分：

- **软件代码与文档**：[MIT License](LICENSE)（Copyright © 2026 Hajimi0721owo and contributors；本分支新增 Antigravity 适配代码同样以 MIT 发布）
- **人物与大肥鱼美术**：[ARTWORK_LICENSE.md](ARTWORK_LICENSE.md) 与 [CC BY-NC-SA 4.0](LICENSES/CC-BY-NC-SA-4.0.txt)（角色原案 **@ZipZipPipe**，大肥鱼原角色 **@上善无形**）
- **语音素材**：[VOICE_LICENSE.md](VOICE_LICENSE.md)
- **第三方声明**：[NOTICE.md](NOTICE.md)
