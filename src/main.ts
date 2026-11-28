import { normalizePath, Plugin } from 'obsidian';
import { debugLog } from './logger';
import { registerSpeakOutPostProcessor } from './markdown';
import { normalizeSettings, type SpeakOutSettings } from './settings';
import { SpeakOutSettingTab } from './settings-tab';
import { SpeechService } from './speech';
import { OpenAISpeechCache } from './speech-engine/openai-cache';

export default class SpeakOutPlugin extends Plugin {
	settings!: SpeakOutSettings;
	private speechService!: SpeechService;

	async onload() {
		debugLog('Loading plugin.');
		await this.loadSettings();
		const pluginDir = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
		const audioCache = new OpenAISpeechCache(
			this.app.vault.adapter,
			normalizePath(`${pluginDir}/tts-cache`),
		);
		this.speechService = new SpeechService(this.settings, {
			openai: {
				cache: audioCache,
				getApiKey: () => (this.settings.openaiApiKeySecret
					? this.app.secretStorage.getSecret(this.settings.openaiApiKeySecret)
					: null),
				getConfig: () => ({
					baseUrl: this.settings.openaiBaseUrl,
					instructions: this.settings.openaiInstructions,
					model: this.settings.openaiModel,
					speed: this.settings.openaiSpeed,
				}),
			},
		});
		this.addSettingTab(
			new SpeakOutSettingTab(
				this.app,
				this,
				this.settings,
				this.speechService,
				audioCache,
				() => this.saveSettings(),
			),
		);
		registerSpeakOutPostProcessor(this, this.settings, this.speechService);
		debugLog('Plugin loaded.');
	}

	onunload() {
		debugLog('Unloading plugin.');
		this.speechService.dispose();
		debugLog('Plugin unloaded.');
	}

	private async loadSettings() {
		this.settings = normalizeSettings(await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}
