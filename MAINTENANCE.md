# Oh My Speakout 维护说明

Oh My Speakout 是独立的 Obsidian 插件（MIT），从 [landyking/speak-out-plugin-for-obsidian](https://github.com/landyking/speak-out-plugin-for-obsidian)（Speak Out，BSD-3-Clause）tag `1.0.3`（`cca8107`）开发而来，保留了其 `[文字](speak:…)` 与 `data-speak-out` 标记语法；播放层、高亮、编辑器命令、语音服务与缓存是在此基础上重写或新增的。开发期间曾以 ID `speakout-openai`（显示名 Speak Out (OpenAI)，1.1.0–1.2.0）使用；改为独立项目后版本从 1.0.0 重新起算。

| 项 | 值 |
|---|---|
| 源码 | https://github.com/laiwenhui2006-hub/oh-my-speakout ，分支 `main`（保留了 Speak Out 的提交历史） |
| 来源项目 remote | `upstream` → `https://github.com/landyking/speak-out-plugin-for-obsidian.git`（只作参考） |
| 插件 ID / 名称 | `oh-my-speakout` / `Oh My Speakout` |
| 版本 | `1.0.0`，`minAppVersion` `1.11.4`（SecretStorage 从该版本起提供） |
| 许可证 | MIT（`LICENSE`）；来源项目的 BSD-3-Clause 声明与 Aloud TTS 的 MIT 声明保留在 `THIRD_PARTY_NOTICES.md`，发布时必须一起分发 |
| 安装位置 | `<库>/.obsidian/plugins/oh-my-speakout/` |
| 第三方代码 | 语音服务请求代码改编自 [Aloud TTS](https://github.com/adrianlyjak/obsidian-aloud-tts)（MIT，v0.15.1，`0bd97a4`），见 `THIRD_PARTY_NOTICES.md` 和各文件头注释 |

## 模块

| 目录 / 文件 | 作用 |
|---|---|
| `src/main.ts` | 生命周期：加载设置，创建缓存、合成器工厂、播放器，注册 UI、淘汰任务和设置页 |
| `src/settings.ts` | 设置结构 `SpeakOutSettings`、默认值、`speakout-openai` 1.1.x 设置迁移 |
| `src/settings-tab.ts` | 设置页骨架；各分区由 `providers/`、`playback/`、`cache/` 的 `render*Settings` 渲染 |
| `src/playback/` | 播放器 `SpeakOutPlayer`（分句、预取下一句、暂停 / 跳句、单句范围播放、失败转系统语音）、Markdown → 朗读文本及偏移映射、分句与按位置取句、CM6 高亮与 Live Preview 按钮、阅读视图标记按钮与点句播放、句子菜单、选区转标记（`mark-selection.ts`，禁止嵌套）、命令与状态栏、系统语音列表 |
| `src/providers/` | 9 个语音服务（`openai`、`openai-compatible`、`gemini`、`elevenlabs`、`azure`、`polly`、`minimax`、`fish`、`hume`）、注册表与配置规范化、合成器（缓存 → 请求 → 写缓存，同键并发合并）、引擎设置 UI |
| `src/cache/` | `VaultAudioCache`（库内音频缓存与每设备访问记录）、定时淘汰、缓存设置 UI |
| `test/acceptance/` | 集成方写的验收测试，固定各模块对外合同；`test/<模块>/` 为各模块自己的测试 |

## 工作方式

1. 触发：命令 **Speak note** / **Speak selection**、编辑器右键菜单、阅读视图与 Live Preview 的标记按钮。编辑器内整篇、选区和 Live Preview 标记都先经 `toSpeechText` 去掉 Markdown 语法，并保留每个字符在原文中的偏移，用于高亮。
2. 分句：`splitSentences` 用 `Intl.Segmenter` 按句切分（。！？.!? 断句，逗号不断），超过引擎单次上限的句子再按空白切开。
3. 标记：**Mark selection for speech**（命令与右键菜单）把单行选区包成 `[文字](speak:)`。选区与已有标记、其他链接 / wikilink / 图片、`data-speak-out` 元素、行内代码或代码块有重叠，或含 `[`/`]`、跨行时拒绝（右键菜单不显示该项，命令弹 Notice）。
4. 单句播放：阅读视图点标记文字中的某句只播该句（`caretRangeFromPoint` 定位）；阅读视图和 Live Preview 右键喇叭按钮弹出 **Play all** 与各句菜单。播放器以 `range` 只播该范围内的分段，此时跳过整段旧缓存查找。
5. 播放：
   - 系统语音：逐句 `speechSynthesis.speak`。
   - 远程引擎：每句一次 `load()`，播放当前句时预取下一句。
   - 标记段落先用整段文字查缓存，命中就整段播放，所以 `speakout-openai` 1.1.x 生成的整段 OpenAI 缓存仍然可用。
6. 失败：远程合成或播放失败时，弹一次 Notice “Speech failed (…). Using system voice.”，剩余句子改用系统语音。
7. 高亮：编辑器（源码 / Live Preview）用 CM6 mark decoration；阅读视图只对标记段落用 CSS Custom Highlight API。播放中编辑该笔记会停止播放。

## 缓存与淘汰

- 位置：`<插件目录>/tts-cache/<key>.mp3|wav`。库在多台设备间同步时，缓存随 `.obsidian` 一起同步，一台设备生成的音频其他设备可直接播放。
- 缓存键：SHA-256(JSON(parts))。
  - 送入引擎和计算键之前，文本先做 NFC 规范化、空白折叠为单个空格并去首尾空白（`normalizeSpeechText`），所以同一句话无论来自哪篇笔记、哪个标记或选区，都指向同一个文件。
  - OpenAI 保持 `speakout-openai` 1.1.x 的 `['v1','mp3',model,voice,instructions,speed,text]`，旧缓存继续命中（整段旧缓存查找用原文，不做规范化）。
  - 其他服务用 `['v2', providerId, …影响音频的设置, voice, text]`；Azure 额外包含语言，所以同一句话用不同语言标记时是不同文件。
  - 键里不含 API key。
- 访问记录：每台设备只写自己的 `tts-cache/access/<deviceId>.json`，所以同步不会冲突。
  - `deviceId` 存在 Obsidian 本地存储（`app.saveLocalStorage`），不同步。
  - 播放时只记录到内存，最多 60 秒后写盘；插件卸载时也会写盘。
- 淘汰：启动约 5 秒后执行一次，之后每 6 小时一次。
  - 某条音频的最后使用时间 = max(文件 mtime, 所有设备的访问记录)。
  - 超过 **Remove audio unused for (days)**（默认 20，0 = 不淘汰）就删除；同时清理超过 1 天的 `.tmp`。
  - 任一设备的访问记录损坏时，本轮不删除音频。
  - 另一台设备最近 1 分钟内的播放，或尚未同步过来的播放，看不到；按天计的阈值下影响可以忽略。

## 设置与 API key

**Speech engine** 选择引擎后，下方出现该服务的设置项（由各 provider 的 `fields` 声明，统一渲染）。

- API key 类字段使用 Obsidian secret storage：`data.json` 只保存 secret 名称；key 本身保存在每台设备本地，**不同步**。每台设备需各自新建**同名** secret。
- 旧版本的 `openaiApiKeySecret`、`openaiBaseUrl`、`openaiModel`、`openaiInstructions`、`openaiSpeed`、`voiceId` 在首次加载时迁移到 `providerConfigs.openai` 和 `voiceIds.openai`。
- 有在线音色列表的服务（ElevenLabs、Azure、Polly、Hume、Fish）在设置页打开时请求一次，结果在本次会话内缓存；**Refresh** 重新获取。

## 构建与部署

```bash
cd oh-my-speakout
npm ci            # 首次或依赖变化后
npm run build     # tsc 类型检查 + esbuild 生成 main.js
npm run lint      # eslint（含 eslint-plugin-obsidianmd）
npm test          # vitest，不发网络请求

PLUGIN="<库>/.obsidian/plugins/oh-my-speakout"
mkdir -p "$PLUGIN"
cp main.js manifest.json styles.css "$PLUGIN"/
```

部署后在 Obsidian 中关闭再开启插件（或重启 Obsidian）。不要复制 `data.json`，也不要覆盖 `tts-cache/`。其他设备通过同步收到文件后，同样需要重启 Obsidian 或重新开关插件。

## 发布

1. 按 SemVer 更新 `manifest.json`、`versions.json`、`package.json`、`package-lock.json` 的版本号（可用 `npm version <x.y.z>`，`version-bump.mjs` 会同步 manifest 与 versions）。
2. `npm run build && npm run lint && npm test`。
3. 创建与版本号完全相同的 tag（不加 `v`）和 GitHub release，附上 `main.js`、`manifest.json`、`styles.css` 三个文件。

## 参考来源项目

本项目不再跟随上游合并。需要参考 Speak Out 的新改动时：

```bash
git fetch upstream --tags
git log --oneline main..upstream/main      # 查看来源项目新提交
```

有用的修复按需手工移植到 `src/`（播放相关在 `src/playback/`），保留 `THIRD_PARTY_NOTICES.md` 中的来源声明；版本号按本项目的 SemVer 递增，并同步 `manifest.json`、`versions.json`、`package.json`、`package-lock.json`。

## 验证清单

- [ ] `npm run build`、`npm run lint`（0 error）、`npm test` 均通过。
- [ ] 编辑器（源码与 Live Preview）：**Speak note** 逐句高亮并滚动；**Speak selection** 只读选区；暂停 / 继续、上一句 / 下一句、停止均生效；播放中编辑笔记会停止。
- [ ] Live Preview：`[文字](speak:fr-FR)` 后出现喇叭按钮，点按钮或链接朗读，再点停止。
- [ ] 阅读视图：链接标记和 `data-speak-out` 标记有按钮，按标记语言朗读，并高亮当前句；点标记里的某句只播该句；右键按钮出现 **Play all** 与各句。
- [ ] 选区右键 **Mark selection for speech** 生成 `[文字](speak:)`；选区在已有标记、链接或代码里时菜单不出现该项。
- [ ] 同一句话出现在两个地方（如笔记正文和标记里）时，只生成一个缓存文件。
- [ ] 远程引擎：首次朗读每句发一次请求，`tts-cache/` 新增文件；再次朗读不发请求。无 key 或地址错误时出现一次 Notice 并改用系统语音。
- [ ] `speakout-openai` 1.1.x 生成的整段缓存在标记段落上仍直接播放。
- [ ] 缓存：`tts-cache/access/<deviceId>.json` 出现；**Remove unused now**、**Clear cache** 可用。

测试时不要调用真实服务：可以在本地起一个返回 MP3 的 OpenAI 兼容服务，选 **OpenAI-compatible**，base URL 填 `http://127.0.0.1:<端口>/v1`，测完清空缓存。

## 已知风险

- **数据外发与费用**：使用远程引擎时，未缓存句子的文字会发送到对应服务并按其价格计费。
- **OpenAI 模型下线**：据 OpenAI 文档，`tts-1`、`tts-1-hd`、`gpt-4o-mini-tts` 计划于 2027-01-06 下线；官方推荐的 Realtime 模型不支持 `/audio/speech`。届时改用其他服务，或为 Realtime 接口另写 provider。
- **缓存键不含 base URL（仅 OpenAI）**：为兼容旧缓存，更换 OpenAI base URL 后同参数旧音频仍被复用。OpenAI-compatible 引擎的键包含 base URL。
- **缓存同步与 git**：`tts-cache/` 在库内，会被库的同步工具同步；如果库用 git 管理且不想提交音频，把 `.obsidian/plugins/oh-my-speakout/tts-cache/` 加入 `.gitignore`。
- **按句请求**：远程引擎每句一次请求，请求数多于整段请求；有并发 / 频率限制的服务可能报错（报错后改用系统语音）。
- **设备 ID 键名**：`app.saveLocalStorage` 仍用 `speakout-openai-cache-device-id`，从 `speakout-openai` 迁移过来的设备沿用原设备 ID 和访问记录；不要改名，否则会新建设备记录。
- **阅读视图高亮**：整篇和选区朗读在阅读视图无高亮；标记高亮依赖 CSS Custom Highlight API。
- **Obsidian 版本**：低于 1.11.4 时插件不会加载（SecretStorage 不可用）。
