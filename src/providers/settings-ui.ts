import { SecretComponent, Setting, type DropdownComponent, type TextComponent } from 'obsidian';
import { formatLanguageLabel } from '../languages';
import { isBrowserSpeechAvailable, listBrowserVoices } from '../playback/browser-voices';
import { BROWSER_ENGINE_ID } from '../settings';
import type { SettingsContext } from '../settings-tab';
import { getProvider, getProviders } from './registry';
import type { ProviderConfig, ProviderField, SpeechProvider, VoiceOption } from './types';

const CUSTOM = '__custom__';
const voiceLists = new Map<string, Promise<VoiceOption[]>>();

export function renderEngineSettings(containerEl: HTMLElement, ctx: SettingsContext): void {
	renderEngineDropdown(containerEl, ctx);
	const id = ctx.settings.speechEngineId;
	const provider = getProvider(id);
	const config = ctx.settings.providerConfigs[id] ?? {};
	renderVoiceSetting(containerEl, ctx, provider, config);
	renderVoicePreview(containerEl, ctx);
	if (!provider) {
		return;
	}
	new Setting(containerEl).setName(provider.label).setDesc(provider.description);
	for (const field of provider.fields) {
		renderField(containerEl, ctx, config, field);
	}
}

function renderEngineDropdown(containerEl: HTMLElement, ctx: SettingsContext): void {
	new Setting(containerEl)
		.setName('Speech engine')
		.setDesc('Remote engines send marked text to the selected service.')
		.addDropdown((dropdown) => {
			if (isBrowserSpeechAvailable()) {
				dropdown.addOption(BROWSER_ENGINE_ID, 'Browser');
			}
			for (const provider of getProviders()) {
				dropdown.addOption(provider.id, provider.label);
			}
			dropdown.setValue(ctx.settings.speechEngineId).onChange(async (value) => {
				ctx.settings.speechEngineId = value;
				await ctx.save();
				ctx.refresh();
			});
		});
}

/** Coalesce voice discovery by provider and settings, storing secret names but never secret values. */
function getProviderVoices(
	provider: SpeechProvider,
	config: ProviderConfig,
	ctx: SettingsContext,
): Promise<VoiceOption[]> {
	const fields = provider.fields.map((field) => [field.key, config[field.key] ?? field.default]);
	const key = JSON.stringify([provider.id, fields]);
	const existing = voiceLists.get(key);
	if (existing) {
		return existing;
	}
	const resolve = (fieldKey: string) => {
		const name = config[fieldKey];
		return typeof name === 'string' && name ? ctx.app.secretStorage.getSecret(name) : null;
	};
	const request = provider.listVoices(config, resolve);
	voiceLists.set(key, request);
	void request.catch(() => {
		if (voiceLists.get(key) === request) {
			voiceLists.delete(key);
		}
	});
	return request;
}

function renderVoiceSetting(
	containerEl: HTMLElement,
	ctx: SettingsContext,
	provider: SpeechProvider | undefined,
	config: ProviderConfig,
): void {
	const id = ctx.settings.speechEngineId;
	const setting = new Setting(containerEl)
		.setName('Voice')
		.setDesc('Choose an engine voice or use its default.');
	let voiceDropdown: DropdownComponent | undefined;
	let customVoice: TextComponent | undefined;
	setting.addDropdown((dropdown) => {
		voiceDropdown = dropdown;
		dropdown.addOption('', 'Engine default');
	});
	setting.addText((input) => {
		customVoice = input;
		input.setPlaceholder('Custom voice ID').setValue(ctx.settings.voiceIds[id] ?? '');
		input.onChange(async (value) => {
			ctx.settings.voiceIds[id] = value.trim();
			await ctx.save();
		});
		input.inputEl.toggle(false);
	});
	const populate = (list: VoiceOption[]) => {
		if (!voiceDropdown || !customVoice) {
			return;
		}
		const saved = ctx.settings.voiceIds[id] ?? '';
		const custom = !!saved && !list.some((voice) => voice.id === saved);
		const ordered = [...list].sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
		for (const voice of ordered) {
			const language = voice.lang ? `${formatLanguageLabel(voice.lang)} — ` : '';
			voiceDropdown.addOption(voice.id, `${language}${voice.name}`);
		}
		if (provider) {
			voiceDropdown.addOption(CUSTOM, 'Custom');
		}
		voiceDropdown.setValue(custom ? CUSTOM : saved).onChange(async (value) => {
			if (value === CUSTOM) {
				customVoice?.inputEl.toggle(true);
				customVoice?.inputEl.focus();
				return;
			}
			customVoice?.inputEl.toggle(false);
			ctx.settings.voiceIds[id] = value;
			await ctx.save();
		});
		customVoice.inputEl.toggle(!!provider && (custom || list.length === 0));
	};
	const list = provider
		? getProviderVoices(provider, config, ctx)
		: id === BROWSER_ENGINE_ID ? listBrowserVoices() : Promise.resolve([]);
	void list.then(populate).catch((error: unknown) => {
		console.warn('Unable to list speech voices', error);
		populate([]);
	});
}

function renderVoicePreview(containerEl: HTMLElement, ctx: SettingsContext): void {
	new Setting(containerEl)
		.setName('Voice preview')
		.addButton((button) => button.setButtonText('Listen').onClick(() => {
			ctx.player.preview('This is a preview of the selected voice.');
		}))
		.addButton((button) => button.setButtonText('Refresh').onClick(() => {
			voiceLists.clear();
			ctx.refresh();
		}));
}

function renderSelectField(
	setting: Setting,
	field: ProviderField,
	value: string,
	save: (next: string | number) => Promise<void>,
): void {
	const custom = !field.options?.some((option) => option.value === value);
	let input: TextComponent | undefined;
	setting.addDropdown((dropdown) => {
		for (const option of field.options ?? []) {
			dropdown.addOption(option.value, option.label);
		}
		if (field.allowCustom) {
			dropdown.addOption(CUSTOM, 'Custom');
		}
		dropdown.setValue(custom && field.allowCustom ? CUSTOM : value).onChange(async (next) => {
			if (next === CUSTOM) {
				input?.inputEl.toggle(true);
				input?.inputEl.focus();
				return;
			}
			input?.inputEl.toggle(false);
			await save(next);
		});
	});
	if (field.allowCustom) {
		setting.addText((component) => {
			input = component;
			component.setPlaceholder('Custom value').setValue(custom ? value : '').onChange(save);
			component.inputEl.toggle(custom);
		});
	}
}

function renderField(containerEl: HTMLElement, ctx: SettingsContext, config: ProviderConfig, field: ProviderField): void {
	const setting = new Setting(containerEl).setName(field.name).setDesc(field.desc);
	const value = config[field.key] ?? field.default;
	const save = async (next: string | number) => {
		config[field.key] = next;
		await ctx.save();
	};
	if (field.type === 'secret') {
		setting.addComponent((el) => new SecretComponent(ctx.app, el).setValue(String(value)).onChange(save));
		return;
	}
	if (field.type === 'number') {
		setting.addSlider((slider) => slider
			.setLimits(field.min ?? 0, field.max ?? 10, field.step ?? 1)
			.setValue(Number(value))
			.setDynamicTooltip()
			.onChange(save));
		return;
	}
	if (field.type === 'textarea') {
		setting.addTextArea((input) => input.setValue(String(value)).onChange(save));
		return;
	}
	if (field.type === 'select') {
		renderSelectField(setting, field, String(value), save);
		return;
	}
	setting.addText((input) => input.setValue(String(value)).onChange(async (next) => {
		if (field.key === 'baseUrl') {
			next = next.trim().replace(/\/+$/, '') || String(field.default);
		}
		await save(next);
	}));
}
