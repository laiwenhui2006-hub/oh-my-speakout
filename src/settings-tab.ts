import { App, Notice, Plugin, PluginSettingTab, Setting } from 'obsidian';
import type { AudioCache } from './cache/types';
import { renderCacheSettings } from './cache/settings-ui';
import { LANGUAGE_OPTIONS } from './languages';
import { renderPlaybackSettings } from './playback/settings-ui';
import type { PlaybackController } from './playback/types';
import { renderEngineSettings } from './providers/settings-ui';
import type { SpeakOutSettings } from './settings';

const MARKER_SETTING_NOTICE = 'At least one Oh My Speakout marker type must be enabled.';

/** Everything a settings section needs; sections render into `containerEl`. */
export interface SettingsContext {
	app: App;
	settings: SpeakOutSettings;
	save: () => Promise<void>;
	/** Re-renders the whole tab, e.g. after the engine changes. */
	refresh: () => void;
	cache: AudioCache;
	player: PlaybackController;
}

export class SpeakOutSettingTab extends PluginSettingTab {
	private readonly context: SettingsContext;

	constructor(
		app: App,
		plugin: Plugin,
		deps: Omit<SettingsContext, 'app' | 'refresh'>,
	) {
		super(app, plugin);
		this.context = { ...deps, app, refresh: () => this.display() };
	}

	display() {
		const { containerEl, context } = this;
		containerEl.empty();

		this.renderMarkerSettings(containerEl);

		new Setting(containerEl).setName('Speech').setHeading();
		renderEngineSettings(containerEl, context);
		this.renderDefaultLanguageSetting(containerEl);

		new Setting(containerEl).setName('Playback').setHeading();
		renderPlaybackSettings(containerEl, context);

		new Setting(containerEl).setName('Audio cache').setHeading();
		renderCacheSettings(containerEl, context);
	}

	private renderMarkerSettings(containerEl: HTMLElement) {
		const { settings, save, refresh } = this.context;

		new Setting(containerEl)
			.setName('Markdown link markers')
			.setDesc('Add speaker buttons to marker-only links like [text](speak:) or [text](speak:fr-FR). The link behavior is removed in reading view.')
			.addToggle((toggle) => toggle
				.setValue(settings.enableLinkMarkers)
				.onChange(async (value) => {
					if (!value && !settings.enableDataAttributeMarkers) {
						new Notice(MARKER_SETTING_NOTICE);
						refresh();
						return;
					}
					settings.enableLinkMarkers = value;
					await save();
				}));

		new Setting(containerEl)
			.setName('HTML data attribute markers')
			.setDesc('Add speaker buttons to HTML elements marked with data-speak-out or data-speak. This keeps the original tag you choose in your note.')
			.addToggle((toggle) => toggle
				.setValue(settings.enableDataAttributeMarkers)
				.onChange(async (value) => {
					if (!value && !settings.enableLinkMarkers) {
						new Notice(MARKER_SETTING_NOTICE);
						refresh();
						return;
					}
					settings.enableDataAttributeMarkers = value;
					await save();
				}));
	}

	private renderDefaultLanguageSetting(containerEl: HTMLElement) {
		const { settings, save } = this.context;

		new Setting(containerEl)
			.setName('Default language')
			.setDesc('Language used when marked content has no language and the voice is the engine default; also used by the system voice fallback.')
			.addDropdown((dropdown) => {
				for (const [value, label] of Object.entries(LANGUAGE_OPTIONS)) {
					dropdown.addOption(value, label);
				}
				if (!(settings.defaultLanguage in LANGUAGE_OPTIONS)) {
					dropdown.addOption(settings.defaultLanguage, `Custom (${settings.defaultLanguage})`);
				}
				dropdown
					.setValue(settings.defaultLanguage)
					.onChange(async (value) => {
						settings.defaultLanguage = value;
						await save();
					});
			});
	}
}
