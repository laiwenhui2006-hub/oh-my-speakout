import { requestUrl } from 'obsidian';
import type * as Obsidian from 'obsidian';
import { afterEach, expect, it, vi } from 'vitest';
import type { AudioCache } from '../../src/cache/types';
import { createSynthesizerFactory } from '../../src/providers/synthesizer';
import { normalizeSettings } from '../../src/settings';

vi.mock('obsidian', async (original) => ({
	...(await original<typeof Obsidian>()),
	requestUrl: vi.fn(),
}));

function cache(failWrite = false): AudioCache {
	return {
		get: async () => null,
		put: async () => {
			if (failWrite) {
				throw new Error('Disk full');
			}
		},
		getStats: async () => ({ files: 0, bytes: 0 }),
		clear: async () => 0,
		evictIdle: async () => 0,
		flush: async () => {},
	};
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.mocked(requestUrl).mockReset();
});

it('plays generated audio even when the vault cache write fails', async () => {
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.mocked(requestUrl).mockResolvedValue({
		status: 200,
		headers: { 'content-type': 'audio/mpeg' },
		arrayBuffer: new Uint8Array([1, 2]).buffer,
		json: null,
		text: '',
	});
	const settings = normalizeSettings({
		speechEngineId: 'openai',
		providerConfigs: { openai: { apiKeySecret: 'key' } },
	});
	const synth = createSynthesizerFactory({ cache: cache(true), getSecret: () => 'secret' })(settings);
	if (!synth) {
		throw new Error('Missing synthesizer');
	}
	const audio = await synth.load('Hello', '', new AbortController().signal);
	expect(audio.url).toBeTruthy();
	expect(warn).toHaveBeenCalled();
	audio.release();
});

it('rejects missing required non-secret fields before sending requests', async () => {
	const settings = normalizeSettings({ speechEngineId: 'openai-compatible' });
	const synth = createSynthesizerFactory({ cache: cache(), getSecret: () => null })(settings);
	if (!synth) {
		throw new Error('Missing synthesizer');
	}
	await expect(synth.load('Hello', '', new AbortController().signal)).rejects.toThrow(/base url is required/i);
	expect(requestUrl).not.toHaveBeenCalled();
});

it('rejects an already-aborted request without starting synthesis', async () => {
	const settings = normalizeSettings({ speechEngineId: 'openai' });
	const synth = createSynthesizerFactory({ cache: cache(), getSecret: () => 'secret' })(settings);
	if (!synth) {
		throw new Error('Missing synthesizer');
	}
	const controller = new AbortController();
	controller.abort();
	await expect(synth.load('Hello', '', controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
	expect(requestUrl).not.toHaveBeenCalled();
});
