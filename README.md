# Oh My Speakout

English | [简体中文](README.zh-CN.md)

Oh My Speakout reads notes aloud in Obsidian. Speak a whole note, a selection or marked passages, pause, stop and skip between sentences, and follow along as the sentence being spoken is highlighted.

By default it uses the system text-to-speech voices exposed by Obsidian and makes no network requests. You can also choose a remote speech service: OpenAI, Gemini, ElevenLabs, Azure, AWS Polly, MiniMax, Fish Audio, Hume, or any OpenAI-compatible endpoint. Generated audio is cached in the vault and removed after it has gone unplayed for a set number of days. Maintenance notes are in [MAINTENANCE.md](MAINTENANCE.md).

## Origin

Oh My Speakout is a standalone plugin (ID `oh-my-speakout`) developed from [Speak Out](https://github.com/landyking/speak-out-plugin-for-obsidian) by Landy (version 1.0.3, BSD-3-Clause). The marker syntax comes from Speak Out; playback, highlighting, the editor commands and the speech services were rewritten or added here. Request handling for the Gemini, ElevenLabs, Azure, AWS Polly, MiniMax, Fish Audio and Hume services is adapted from [Aloud TTS](https://github.com/adrianlyjak/obsidian-aloud-tts) (MIT). It is not affiliated with or endorsed by either project.

## Speaking notes and selections

Use these commands from the command palette, a hotkey or the mobile toolbar:

| Command | Effect |
|---|---|
| **Speak note** | Speaks the active note from the start. Markdown syntax, frontmatter, code blocks, images, comments and HTML tags are skipped; link text and wikilink aliases are spoken. |
| **Speak selection** | Speaks the selected text in the editor or in reading view. |
| **Pause or resume speech** | Pauses or resumes. |
| **Stop speech** | Stops playback. |
| **Next sentence**, **Previous sentence** | Skip to the next sentence or restart from the previous one. |

**Mark selection for speech**, **Speak selection** and **Speak note** are also available from the editor context menu. On desktop, a status bar control with previous, pause, stop and next buttons appears while speech is playing.

Text is split into sentences. In the editor (source mode and Live Preview), the sentence being spoken is highlighted and scrolled into view. Editing the note while it is being spoken stops playback. In reading view, the highlight is shown for marked passages; whole-note and selection playback in reading view are spoken without a highlight.

Starting a new request stops the previous one.

## Marking speakable text

Markers add a speaker button beside a passage. Both marker styles are enabled by default and either can be turned off in settings, as long as one stays enabled.

To create a link marker, select text in the editor and choose **Mark selection for speech** from the context menu or the command palette; the selection becomes `[selected text](speak:)`. Markers cannot be nested: the item is not offered, and the command shows a notice, when the selection is empty, spans lines, contains `[` or `]`, or overlaps a marker, another link or wikilink, an HTML marker, or code.

### Markdown link markers

```markdown
[This sentence can be spoken.](speak:)
[This sentence can also be spoken.](speak-out:)
[Bonjour tout le monde.](speak:fr-FR)
```

Add a language after `speak:` or `speak-out:` to speak the text in that language. Link markers work in reading view and in Live Preview: a speaker button follows the link, and selecting the link speaks it instead of opening it.

### HTML data attributes

```html
<span data-speak-out>This sentence can be spoken from reading view.</span>
<mark data-speak>This highlighted sentence can also be spoken.</mark>
<span data-speak-out lang="fr-FR">Bonjour tout le monde.</span>
```

HTML markers get a speaker button in reading view only. A `lang` attribute sets the language; without it, Oh My Speakout uses the **Default language** setting.

Selecting the button of the passage that is playing stops it.

### Speaking one sentence of a marker

A marker can hold several sentences, such as `[First sentence. Second sentence. Third sentence.](speak:)`. Sentences end at `.`, `!`, `?`, `。`, `！` or `？`; commas do not split them.

- In reading view, select a sentence inside the marked text to speak only that sentence. Selecting the speaker button speaks the whole passage.
- In reading view and Live Preview, right-click (long-press on mobile) the speaker button to choose **Play all** or a single sentence.

## Speech engines

Choose the engine under **Settings → Oh My Speakout → Speech engine**.

| Engine | Needs | Notes |
|---|---|---|
| Browser | Nothing | System voices; no network requests. Voice list depends on the operating system. |
| OpenAI | API key | Models `gpt-4o-mini-tts`, `gpt-4o-mini-tts-2025-12-15`, `tts-1`, `tts-1-hd` or a custom name; voice instructions and speed. OpenAI plans to shut these speech models down on 2027-01-06. |
| OpenAI-compatible | Base URL, model; API key optional | Any service that implements `POST /audio/speech`. Voices are typed as free text. |
| Gemini | API key | Gemini TTS models; optional style instructions. |
| ElevenLabs | API key | Voice list is loaded from your account. |
| Azure | API key, region | Neural voices for the region; the marker or default language is sent with the request. |
| AWS Polly | Access key ID, secret access key, region | Neural, standard, generative and long-form engines. |
| MiniMax | API key, group ID | System voices. |
| Fish Audio | API key, voice ID | Voices (reference models) are typed or loaded from your account. |
| Hume | API key | Voice library or custom voices; optional voice description. |

API keys are stored in Obsidian secret storage (Obsidian 1.11.4+). Settings save only the secret name; create a secret with the same name on every device.

Use **Listen** to preview the selected voice and **Refresh** to reload the voice list.

If a remote engine fails (missing key, text too long, HTTP or network error, unplayable audio), Oh My Speakout shows one notice and speaks the rest with the system voice.

## Audio cache

Audio generated by remote engines is saved in `<plugin folder>/tts-cache/`, named by a SHA-256 hash of the text and every setting that changes the audio (never the API key). Audio is generated one sentence at a time and identified by the words being spoken, with line breaks, repeated spaces and Unicode forms normalized, so the same sentence in different notes, markers or selections plays the same file. Cached audio plays without a request or an API key, so audio generated on one device is reused on others when the vault is synced. Audio generated by version 1.1 for a whole marked passage is still played.

Each device records when it last played each cached file in its own file under `tts-cache/access/`, so syncing never produces conflicting edits. Audio that no device has played for **Remove audio unused for (days)** (default 20; 0 keeps audio forever) is deleted shortly after startup and every six hours. **Remove unused now** runs the cleanup immediately and **Clear cache** deletes all cached audio.

## Settings

- **Markdown link markers**, **HTML data attribute markers**: Enable each marker style.
- **Speech engine**, **Voice**, **Listen**, **Refresh**: Choose and preview the engine and voice.
- Engine settings: API keys, base URL, model and other options for the selected remote engine.
- **Default language**: Language for text without a marker language, or **System default**.
- **Highlight current sentence**, **Scroll to current sentence**: Follow-along highlight.
- **System voice rate**: Speed of the system voice.
- **Remove audio unused for (days)**, cache usage, **Remove unused now**, **Clear cache**.

## Privacy

With the **Browser** engine, Oh My Speakout makes no network requests and sends no note content.

With a remote engine, the text being spoken is sent to that service (or to the base URL you configured) when it is not already cached, and the generated audio is written to the vault. This happens only when you start speech or select **Listen**; voice lists are loaded from services that provide them when the settings tab is open. Each service bills and handles the data under its own terms.

## Limitations

- Highlighting in reading view covers marked passages only, and needs the CSS Custom Highlight API.
- HTML data attribute markers have no button in Live Preview.
- Editing a note while it is being spoken stops playback.
- Voice availability and pause support for the system voice depend on the platform; where pausing is not supported, resuming restarts the current sentence.

## Development

```bash
npm install
npm run dev      # watch build
npm run build    # type check + production build
npm run lint
npm test         # vitest
```

Source code lives in `src/`. Obsidian loads the bundled `main.js` from the plugin root.

## License

MIT, see [LICENSE](LICENSE). Code derived from Speak Out (BSD-3-Clause) and Aloud TTS (MIT) keeps its original notices in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
