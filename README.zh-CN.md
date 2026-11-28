# Oh My Speakout

[English](README.md) | 简体中文

Oh My Speakout 是一个 Obsidian 朗读插件：可以朗读整篇笔记、选中的文字或标记过的段落，支持暂停、停止和按句跳转，并高亮正在朗读的句子。

默认使用 Obsidian 提供的系统语音，不发任何网络请求。也可以选择远程语音服务：OpenAI、Gemini、ElevenLabs、Azure、AWS Polly、MiniMax、Fish Audio、Hume，或任何兼容 OpenAI 接口的服务。生成的音频缓存在库中，超过设定天数没有播放就自动删除。维护说明见 [MAINTENANCE.md](MAINTENANCE.md)。

## 项目来源

Oh My Speakout 是一个独立插件（ID `oh-my-speakout`），基于 Landy 的 [Speak Out](https://github.com/landyking/speak-out-plugin-for-obsidian)（1.0.3 版，BSD-3-Clause）开发。标记语法沿用 Speak Out；播放、高亮、编辑器命令和语音服务是在此基础上重写或新增的。Gemini、ElevenLabs、Azure、AWS Polly、MiniMax、Fish Audio 和 Hume 的请求处理代码改编自 [Aloud TTS](https://github.com/adrianlyjak/obsidian-aloud-tts)（MIT）。本项目与上述两个项目没有隶属关系，也未获得其认可或背书。

## 朗读笔记和选区

以下命令可以从命令面板、快捷键或移动端工具栏使用：

| 命令 | 作用 |
|---|---|
| **Speak note** | 从头朗读当前笔记。跳过 Markdown 语法、frontmatter、代码块、图片、注释和 HTML 标签；链接文字和 wikilink 别名会读出来。 |
| **Speak selection** | 朗读编辑器或阅读视图中选中的文字。 |
| **Pause or resume speech** | 暂停或继续。 |
| **Stop speech** | 停止播放。 |
| **Next sentence**、**Previous sentence** | 跳到下一句，或从上一句重新开始。 |

**Mark selection for speech**、**Speak selection** 和 **Speak note** 也在编辑器右键菜单中。桌面端朗读时，状态栏会出现上一句、暂停、停止、下一句按钮。

文字按句切分。在编辑器中（源码模式和 Live Preview），正在朗读的句子会高亮并滚动到可见位置；朗读过程中编辑该笔记会停止播放。在阅读视图中，只有标记段落有高亮；整篇和选区朗读没有高亮。

开始新的朗读会停止上一次朗读。

## 标记可朗读的文字

标记会在段落旁加一个喇叭按钮。两种标记方式默认都开启，可以在设置中关闭其中一种，但至少保留一种。

创建链接标记：在编辑器中选中文字，从右键菜单或命令面板选择 **Mark selection for speech**，选区会变成 `[选中的文字](speak:)`。标记不能嵌套：选区为空、跨行、含 `[` 或 `]`，或与已有标记、其他链接 / wikilink、HTML 标记、代码重叠时，菜单里不显示这一项，执行命令会弹出提示。

### Markdown 链接标记

```markdown
[这句话可以朗读。](speak:)
[这句话也可以朗读。](speak-out:)
[Bonjour tout le monde.](speak:fr-FR)
```

在 `speak:` 或 `speak-out:` 后加语言代码，就用该语言朗读。链接标记在阅读视图和 Live Preview 中都可用：链接后有喇叭按钮，点击链接会朗读而不是打开链接。

### HTML data 属性

```html
<span data-speak-out>这句话可以在阅读视图中朗读。</span>
<mark data-speak>这句高亮的话也可以朗读。</mark>
<span data-speak-out lang="fr-FR">Bonjour tout le monde.</span>
```

HTML 标记只在阅读视图中有喇叭按钮。`lang` 属性指定语言；没有时使用设置中的 **Default language**。

点击正在播放段落的按钮会停止播放。

### 只朗读标记中的某一句

一个标记可以包含多句话，例如 `[第一句。第二句。第三句。](speak:)`。句子在 `.`、`!`、`?`、`。`、`！`、`？` 处断开，逗号不断句。

- 阅读视图：点击标记文字中的某一句，只朗读这一句；点击喇叭按钮朗读整段。
- 阅读视图和 Live Preview：右键（移动端长按）喇叭按钮，选择 **Play all** 或其中一句。

## 语音引擎

在 **设置 → Oh My Speakout → Speech engine** 中选择引擎。

| 引擎 | 需要 | 说明 |
|---|---|---|
| Browser | 无 | 系统语音，不发网络请求。可用语音取决于操作系统。 |
| OpenAI | API key | 模型 `gpt-4o-mini-tts`、`gpt-4o-mini-tts-2025-12-15`、`tts-1`、`tts-1-hd` 或自定义名称；可设语音指令和语速。OpenAI 计划在 2027-01-06 下线这些语音模型。 |
| OpenAI-compatible | Base URL、模型；API key 可选 | 任何实现了 `POST /audio/speech` 的服务。音色手动填写。 |
| Gemini | API key | Gemini TTS 模型；可选风格指令。 |
| ElevenLabs | API key | 音色列表从你的账户加载。 |
| Azure | API key、区域 | 该区域的神经网络语音；请求会带上标记语言或默认语言。 |
| AWS Polly | Access key ID、Secret access key、区域 | 支持 neural、standard、generative、long-form 引擎。 |
| MiniMax | API key、Group ID | 系统音色。 |
| Fish Audio | API key、音色 ID | 音色（参考模型）可手动填写，或从账户加载。 |
| Hume | API key | 音色库或自定义音色；可选音色描述。 |

API key 存放在 Obsidian 的 secret storage 中（需要 Obsidian 1.11.4 及以上）。设置里只保存 secret 名称；每台设备都要新建同名 secret。

用 **Listen** 试听当前音色，用 **Refresh** 重新加载音色列表。

远程引擎失败时（缺少 key、文本过长、HTTP 或网络错误、音频无法播放），Oh My Speakout 弹出一次提示，剩余部分改用系统语音朗读。

## 音频缓存

远程引擎生成的音频保存在 `<插件目录>/tts-cache/`，文件名是文本和所有影响音频的设置的 SHA-256 哈希（不含 API key）。音频逐句生成，按朗读的文字识别；换行、连续空格和 Unicode 写法差异会先统一，所以同一句话出现在不同笔记、标记或选区中时，播放的是同一个文件。播放缓存音频不发请求、也不需要 API key，所以库同步后，一台设备生成的音频在其他设备上可以直接使用。开发期 1.1 版（插件 ID `speakout-openai`）为整个标记段落生成的音频仍然可以播放。

每台设备把各缓存文件的最后播放时间记录在 `tts-cache/access/` 下自己的文件中，所以同步时不会产生冲突。所有设备都超过 **Remove audio unused for (days)**（默认 20 天；0 表示永久保留）没有播放的音频，会在启动后不久和之后每 6 小时被删除。**Remove unused now** 立即执行清理，**Clear cache** 删除全部缓存音频。

## 设置

- **Markdown link markers**、**HTML data attribute markers**：分别启用两种标记方式。
- **Speech engine**、**Voice**、**Listen**、**Refresh**：选择并试听引擎和音色。
- 引擎设置：所选远程引擎的 API key、base URL、模型等选项。
- **Default language**：没有标记语言时使用的语言，或 **System default**。
- **Highlight current sentence**、**Scroll to current sentence**：朗读时高亮并跟随当前句。
- **System voice rate**：系统语音语速。
- **Remove audio unused for (days)**、缓存用量、**Remove unused now**、**Clear cache**。

## 隐私

使用 **Browser** 引擎时，Oh My Speakout 不发网络请求，也不发送任何笔记内容。

使用远程引擎时，尚未缓存的朗读文字会发送到对应服务（或你配置的 base URL），生成的音频写入库中。只有在开始朗读或点击 **Listen** 时才会发送；打开设置页时，提供音色列表的服务会被请求一次音色列表。各服务按其自身条款计费和处理数据。

## 已知限制

- 阅读视图中只有标记段落有高亮，且需要浏览器支持 CSS Custom Highlight API。
- HTML data 属性标记在 Live Preview 中没有按钮。
- 朗读过程中编辑笔记会停止播放。
- 系统语音的可用音色和暂停支持取决于平台；不支持暂停时，继续会从当前句开头重新朗读。

## 开发

```bash
npm install
npm run dev      # 监听并构建
npm run build    # 类型检查 + 生产构建
npm run lint
npm test         # vitest
```

源码在 `src/`。Obsidian 从插件根目录加载打包后的 `main.js`。

## 许可证

MIT，见 [LICENSE](LICENSE)。来自 Speak Out（BSD-3-Clause）和 Aloud TTS（MIT）的代码保留其原始声明，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
