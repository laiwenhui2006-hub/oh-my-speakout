import { App, Notice, SecretComponent, type Setting } from 'obsidian';
import { normalizeOpenAIBaseUrl, type SpeakOutSettings } from './settings';
import type { SpeakOutSettingDefinition } from './settings-tab';
import {
	OPENAI_DEFAULT_BASE_URL,
	OPENAI_DEFAULT_MODEL,
	OPENAI_MAX_SPEED,
	OPENAI_MIN_SPEED,
} from './speech-engine/openai';
import type { OpenAISpeechCache } from './speech-engine/openai-cache';

export interface OpenAISettingsContext {
	app: App;
	cache: OpenAISpeechCache;
	saveSettings: () => Promise<void>;
	settings: SpeakOutSettings;
}

/** Settings shown only while the OpenAI engine is selected. */
export function getOpenAISettingDefinitions(
	context: OpenAISettingsContext,
): SpeakOutSettingDefinition[] {
	const { app, cache, saveSettings, settings } = context;

	return [
		{
			name: 'OpenAI API key',
			desc: 'Select or create a secret in Obsidian secret storage. Secrets stay on this device and are not synced; create the same secret name on every device.',
			render: (setting: Setting) => {
				setting.addComponent((el) => new SecretComponent(app, el)
					.setValue(settings.openaiApiKeySecret)
					.onChange(async (value) => {
						settings.openaiApiKeySecret = value;
						await saveSettings();
					}));
			},
		},
		{
			name: 'OpenAI base URL',
			desc: `Any OpenAI-compatible endpoint. Marked text is sent to this server. Leave empty for ${OPENAI_DEFAULT_BASE_URL}.`,
			render: (setting: Setting) => {
				setting.addText((text) => text
					.setPlaceholder(OPENAI_DEFAULT_BASE_URL)
					.setValue(settings.openaiBaseUrl)
					.onChange(async (value) => {
						settings.openaiBaseUrl = normalizeOpenAIBaseUrl(value);
						await saveSettings();
					}));
			},
		},
		{
			name: 'OpenAI model',
			desc: `Speech model, for example ${OPENAI_DEFAULT_MODEL}, tts-1 or tts-1-hd.`,
			render: (setting: Setting) => {
				setting.addText((text) => text
					.setPlaceholder(OPENAI_DEFAULT_MODEL)
					.setValue(settings.openaiModel)
					.onChange(async (value) => {
						settings.openaiModel = value.trim() || OPENAI_DEFAULT_MODEL;
						await saveSettings();
					}));
			},
		},
		{
			name: 'OpenAI voice instructions',
			desc: 'Optional style instructions, such as tone or accent. Not supported by tts-1 models.',
			render: (setting: Setting) => {
				setting.addTextArea((text) => text
					.setValue(settings.openaiInstructions)
					.onChange(async (value) => {
						settings.openaiInstructions = value.trim();
						await saveSettings();
					}));
			},
		},
		{
			name: 'OpenAI speed',
			desc: 'Playback speed of generated audio.',
			render: (setting: Setting) => {
				setting.addSlider((slider) => slider
					.setLimits(OPENAI_MIN_SPEED, OPENAI_MAX_SPEED, 0.05)
					.setValue(settings.openaiSpeed)
					.setDynamicTooltip()
					.onChange(async (value) => {
						settings.openaiSpeed = value;
						await saveSettings();
					}));
			},
		},
		{
			name: 'Generated audio cache',
			desc: 'Audio is reused when the text, model, voice, instructions and speed match. The cache is stored in the plugin folder and syncs with the vault.',
			render: (setting: Setting) => {
				const describe = async () => {
					try {
						const { bytes, files } = await cache.getStats();
						setting.setDesc(`${files} files, ${formatBytes(bytes)}. Audio is reused when the text, model, voice, instructions and speed match. Stored in the plugin folder and synced with the vault.`);
					} catch (error) {
						console.error('[Speak Out] Failed to read audio cache.', error);
					}
				};
				void describe();
				setting.addButton((button) => button
					.setButtonText('Clear cache')
					.setWarning()
					.onClick(async () => {
						try {
							const removed = await cache.clear();
							new Notice(`Removed ${removed} cached audio files.`);
						} catch (error) {
							console.error('[Speak Out] Failed to clear audio cache.', error);
							new Notice('Failed to clear the audio cache.');
						}
						await describe();
					}));
			},
		},
	];
}

function formatBytes(bytes: number): string {
	if (bytes < 1024 * 1024) {
		return `${(bytes / 1024).toFixed(1)} KB`;
	}

	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
