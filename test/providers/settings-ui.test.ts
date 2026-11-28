import { requestUrl } from 'obsidian';
import type * as Obsidian from 'obsidian';
import { beforeEach, expect, it, vi } from 'vitest';
import { renderEngineSettings } from '../../src/providers/settings-ui';
import { normalizeSettings } from '../../src/settings';
import type { SettingsContext } from '../../src/settings-tab';

const ui = vi.hoisted(() => {
	class Component {
		inputEl = { toggle: vi.fn(), focus: vi.fn() };
		addOption() { return this; }
		setValue() { return this; }
		setPlaceholder() { return this; }
		setLimits() { return this; }
		setDynamicTooltip() { return this; }
		onChange() { return this; }
		setButtonText(text: string) { this.text = text; return this; }
		text = '';
		onClick(callback: () => void) {
			buttons.set(this.text, callback);
			return this;
		}
	}
	const buttons = new Map<string, () => void>();
	class Setting {
		setName() { return this; }
		setDesc() { return this; }
		addDropdown(fn: (component: Component) => void) { fn(new Component()); return this; }
		addText(fn: (component: Component) => void) { fn(new Component()); return this; }
		addTextArea(fn: (component: Component) => void) { fn(new Component()); return this; }
		addSlider(fn: (component: Component) => void) { fn(new Component()); return this; }
		addButton(fn: (component: Component) => void) { fn(new Component()); return this; }
		addComponent(fn: (element: object) => Component) { fn({}); return this; }
	}
	return { buttons, Setting, Component };
});

vi.mock('obsidian', async (original) => ({
	...(await original<typeof Obsidian>()),
	Setting: ui.Setting,
	SecretComponent: ui.Component,
	requestUrl: vi.fn(),
}));

vi.mock('../../src/playback/browser-voices', () => ({
	isBrowserSpeechAvailable: () => false,
	listBrowserVoices: async () => [],
}));

beforeEach(() => {
	vi.mocked(requestUrl).mockReset();
	ui.buttons.clear();
});

it('coalesces repeated provider voice lists and refetches after Refresh', async () => {
	vi.mocked(requestUrl).mockResolvedValue({
		status: 200,
		headers: {},
		arrayBuffer: new ArrayBuffer(0),
		json: { voices: [{ voice_id: 'voice', name: 'Voice' }], has_more: false },
		text: '',
	});
	const settings = normalizeSettings({
		speechEngineId: 'elevenlabs',
		providerConfigs: { elevenlabs: { apiKeySecret: 'my-secret' } },
	});
	const refresh = vi.fn();
	const ctx = {
		settings,
		app: { secretStorage: { getSecret: () => 'sensitive-value' } },
		save: async () => {},
		refresh,
		player: { preview: () => {} },
	} as unknown as SettingsContext;
	const container = {} as HTMLElement;
	renderEngineSettings(container, ctx);
	renderEngineSettings(container, ctx);
	await vi.waitFor(() => expect(requestUrl).toHaveBeenCalledTimes(1));
	const refreshButton = ui.buttons.get('Refresh');
	if (!refreshButton) {
		throw new Error('Missing refresh button');
	}
	refreshButton();
	expect(refresh).toHaveBeenCalledTimes(1);
	renderEngineSettings(container, ctx);
	await vi.waitFor(() => expect(requestUrl).toHaveBeenCalledTimes(2));
});
