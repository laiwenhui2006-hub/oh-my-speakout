# Speak Out (OpenAI) 维护说明

本仓库是 [landyking/speak-out-plugin-for-obsidian](https://github.com/landyking/speak-out-plugin-for-obsidian)（MIT）的本地分支，基于上游 tag `1.0.3`（`cca8107`），新增 OpenAI 语音引擎，原有的系统语音（Web Speech）引擎保留，并作为 OpenAI 失败时的兜底。

| 项 | 值 |
|---|---|
| 源码 | `oh-my-speakout`，分支 `main` |
| 上游 remote | `upstream` → `https://github.com/landyking/speak-out-plugin-for-obsidian.git` |
| 插件 ID / 名称 | `speakout-openai` / `Speak Out (OpenAI)`（与上游 `speakout` 不同，避免社区插件更新覆盖） |
| 版本 | `1.1.0`，`minAppVersion` `1.11.4`（SecretStorage 从该版本起提供） |
| 部署位置 | `<库>/.obsidian/plugins/speakout-openai/` |

## 改动范围

| 文件 | 作用 |
|---|---|
| `src/speech-engine/openai.ts` | `OpenAISpeechEngine`：查缓存 → 请求 `POST {baseUrl}/audio/speech` → 写缓存 → 播放；失败时转交系统语音 |
| `src/speech-engine/openai-cache.ts` | 缓存键计算与 `tts-cache/` 目录读写、统计、清空 |
| `src/speech-engine.ts` | 注册 `openai` 引擎，注入依赖 `SpeechEngineDeps` |
| `src/speech.ts` | `SpeechService` 接收引擎依赖；请求语言直接取标记语言或默认语言 |
| `src/speech-engine/browser.ts` | 选中音色在本机不存在时仍按标记语言朗读（跨设备同步设置时避免无声） |
| `src/settings.ts` | 新增 `openaiApiKeySecret`、`openaiBaseUrl`、`openaiModel`、`openaiInstructions`、`openaiSpeed` 及规范化 |
| `src/settings-tab.ts`、`src/settings-tab-openai.ts` | 选中 OpenAI 引擎时显示的设置区 |
| `src/main.ts` | 创建缓存目录对象、从 SecretStorage 取 key、把依赖传给服务与设置页 |
| `manifest.json`、`versions.json`、`package*.json` | 插件 ID 与版本 |

## 工作方式

1. 点击朗读按钮 → `SpeechService.speak` → 当前引擎为 `openai` 时进入 `OpenAISpeechEngine.speak`。
2. 计算缓存键：对 `['v1', 'mp3', model, voice, instructions, speed, text]` 的 JSON 做 SHA-256。不含 base URL 和 API key。
3. 命中 `<插件目录>/tts-cache/<key>.mp3` → 直接用 `adapter.getResourcePath` 播放，**不发请求，也不需要 API key**。
4. 未命中 → 检查文本长度（≤ 4096 个字符）和 API key → `requestUrl` 请求（同一键的并发请求合并为一次）→ 校验 `Content-Type` 为音频且非空 → 先写 `.tmp` 再改名为正式文件 → 播放。
5. 任一步失败（无 key 且无缓存、超长、HTTP/网络错误、非音频响应、播放失败）→ 弹出 Notice “OpenAI speech failed (…). Using system voice.”，再用系统语音按标记语言（或默认语言）朗读。
6. 连续点击时只播放最后一次；被取代的请求结果仍会写入缓存。

缓存随 `.obsidian` 同步，所以一台设备上生成过的音频在其他设备上可直接播放。播放失败时不自动删除缓存文件（文件可能正在同步）；需要时在设置页点 **Clear cache**，或直接删除 `tts-cache/` 目录。

## 设置与 API key

设置 → Speak Out (OpenAI)：

1. **Speech engine** 选 `OpenAI`。
2. **OpenAI API key**：选择或新建一个 Obsidian secret（例如 `openai`）。`data.json` 只保存 secret 名称；key 本身保存在每台设备的本地安全存储中，**不同步**。每台设备需各自新建**同名** secret 并填入 key。
3. **OpenAI base URL**：默认 `https://api.openai.com/v1`；可改为任何兼容 `/audio/speech` 的服务或代理。
4. **OpenAI model**：下拉选择 `gpt-4o-mini-tts`（默认）、`gpt-4o-mini-tts-2025-12-15`、`tts-1`、`tts-1-hd`，或选 `Custom` 后手动输入模型名（用于兼容服务）。列表来自 `src/speech-engine/openai.ts` 的 `OPENAI_SPEECH_MODELS`，对应 OpenAI API 参考中的 `SpeechModel`（2026-11-28 核对）；OpenAI 新增或下线模型时改这里。`tts-1` 系列不支持 instructions。
5. **Voice**：13 个内置音色，`System default` 即 `alloy`。
6. **OpenAI voice instructions**、**OpenAI speed**（0.25–4）。修改 model、voice、instructions 或 speed 都会产生新的缓存条目。

## 构建与部署

```bash
cd oh-my-speakout
npm ci            # 首次或依赖变化后
npm run build     # tsc 类型检查 + esbuild 生成 main.js
npm run lint      # eslint（含 eslint-plugin-obsidianmd）

PLUGIN=<库>/.obsidian/plugins/speakout-openai
mkdir -p "$PLUGIN"
cp main.js manifest.json styles.css "$PLUGIN"/
```

部署后在 Obsidian 中关闭再开启插件（或重启 Obsidian）。不要复制 `data.json`，也不要覆盖 `tts-cache/`。其他设备通过同步收到文件后，同样需要重启 Obsidian 或重新开关插件。

## 跟进上游

```bash
git fetch upstream --tags
git log --oneline main..upstream/main      # 查看上游新提交
git rebase upstream/main                   # 或 git merge upstream/main
npm ci && npm run build && npm run lint
```

冲突最可能出现在 `src/speech.ts`、`src/speech-engine.ts`、`src/settings.ts`、`src/settings-tab.ts`、`manifest.json`。合并时保持插件 ID `speakout-openai`，版本号在上游版本之上递增（SemVer），并同步更新 `versions.json`、`package.json`、`package-lock.json`。

## 验证清单

- [ ] `npm run build`、`npm run lint` 均无错误。
- [ ] 设置页：选择 OpenAI 后出现 API key、base URL、model、instructions、speed、Generated audio cache 六项。
- [ ] 首次朗读某段文字：发出一次请求，`tts-cache/` 新增一个 `.mp3`。
- [ ] 再次朗读同一段文字：不发请求，直接播放缓存（可以断网或删除 API key 来确认）。
- [ ] 无 API key 且无缓存、或 base URL 指向错误地址：出现 Notice，并改用系统语音朗读。
- [ ] 其他设备：已生成过的段落可直接播放；未生成过的段落需要在该设备上配置同名 secret。

测试时不要调用真实 OpenAI：可以在本地起一个返回 MP3 的兼容服务，把 base URL 指向 `http://127.0.0.1:<端口>/v1`，测完清空缓存。

## 已知风险

- **数据外发与费用**：使用 OpenAI 引擎时，未缓存段落的文字会发送到所配置的 base URL，并按 OpenAI 的价格计费。
- **模型下线**：据 OpenAI 文档，`tts-1`、`tts-1-hd`、`gpt-4o-mini-tts` 已标为 deprecated，计划 2027-01-06 下线；官方推荐的 Realtime 模型不支持 `/audio/speech`。届时需改用其他兼容服务（修改 base URL / model），或为 Realtime 接口另写引擎。
- **缓存同步与 git**：`tts-cache/` 位于 `.obsidian/plugins/speakout-openai/` 下，会被库的同步工具同步；库的 `.gitignore` 目前未忽略它，提交库时会带上 MP3 文件。如不需要，可在库的 `.gitignore` 中加入 `.obsidian/plugins/speakout-openai/tts-cache/`。
- **缓存键不含 base URL**：更换服务后，同参数的旧音频仍会被复用；需要重新生成时先清空缓存。
- **单段长度**：超过 4096 个字符的段落不分段，直接使用系统语音。
- **Obsidian 版本**：低于 1.11.4 时插件不会加载（SecretStorage 不可用）。
