import { normalizePath, Plugin } from 'obsidian';
import { registerCacheEviction } from './cache/eviction';
import { getDeviceId, VaultAudioCache } from './cache/vault-cache';
import { debugLog } from './logger';
import { SpeakOutPlayer } from './playback/player';
import { registerSpeakOutUI } from './playback/register';
import { createSynthesizerFactory } from './providers/synthesizer';
import { normalizeSettings, type SpeakOutSettings } from './settings';
import { SpeakOutSettingTab } from './settings-tab';

export default class SpeakOutPlugin extends Plugin {
	settings!: SpeakOutSettings;
	private player: SpeakOutPlayer | null = null;
	private cache: VaultAudioCache | null = null;

	async onload() {
		debugLog('Loading plugin.');
		this.settings = normalizeSettings(await this.loadData());

		const pluginDir = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
		const cache = new VaultAudioCache(
			this.app.vault.adapter,
			normalizePath(`${pluginDir}/tts-cache`),
			getDeviceId(this.app),
		);
		this.cache = cache;
		registerCacheEviction(this, cache, () => this.settings.cache);

		const createSynthesizer = createSynthesizerFactory({
			cache,
			getSecret: (name) => (name ? this.app.secretStorage.getSecret(name) : null),
		});
		const player = new SpeakOutPlayer(this.app, this.settings, () => createSynthesizer(this.settings));
		this.player = player;
		registerSpeakOutUI(this, this.settings, player);

		this.addSettingTab(new SpeakOutSettingTab(this.app, this, {
			cache,
			player,
			save: () => this.saveData(this.settings),
			settings: this.settings,
		}));
		debugLog('Plugin loaded.');
	}

	onunload() {
		debugLog('Unloading plugin.');
		this.player?.dispose();
		void this.cache?.flush();
	}
}
