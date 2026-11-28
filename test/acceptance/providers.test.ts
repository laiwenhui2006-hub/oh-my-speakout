import { requestUrl } from 'obsidian';
import type * as Obsidian from 'obsidian';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashCacheParts, type AudioCache, type PlayableAudio } from '../../src/cache/types';
import { getProvider, getProviders, normalizeProviderConfigs } from '../../src/providers/registry';
import { createSynthesizerFactory } from '../../src/providers/synthesizer';
import { normalizeSettings } from '../../src/settings';

vi.mock('obsidian', async (importOriginal) => ({
	...(await importOriginal<typeof Obsidian>()),
	requestUrl: vi.fn(),
}));

const mockedRequest = vi.mocked(requestUrl);

const EXPECTED_PROVIDER_IDS = [
	'openai',
	'openai-compatible',
	'gemini',
	'elevenlabs',
	'azure',
	'polly',
	'minimax',
	'fish',
	'hume',
];

function audioResponse(bytes = [1, 2, 3]) {
	const arrayBuffer = new Uint8Array(bytes).buffer;
	return {
		status: 200,
		headers: { 'content-type': 'audio/mpeg' },
		arrayBuffer,
		json: null,
		text: '',
	};
}

function fakeCache(hit: Record<string, string> = {}) {
	const put = vi.fn(async (_key: string, _audio: PlayableAudio) => {});
	const cache: AudioCache = {
		get: vi.fn(async (key: string) => (key in hit ? { url: hit[key] ?? '' } : null)),
		put,
		getStats: vi.fn(async () => ({ files: 0, bytes: 0 })),
		clear: vi.fn(async () => 0),
		evictIdle: vi.fn(async () => 0),
		flush: vi.fn(async () => {}),
	};
	return { cache, put };
}

const getSecret = (name: string) => (name === 'oa-secret' ? 'sk-test' : null);

function openAISettings() {
	return normalizeSettings({
		speechEngineId: 'openai',
		providerConfigs: { openai: { apiKeySecret: 'oa-secret' } },
	});
}

beforeEach(() => {
	mockedRequest.mockReset();
});

describe('provider registry', () => {
	it('offers the eight providers plus an OpenAI-compatible endpoint', () => {
		expect(getProviders().map((provider) => provider.id).sort()).toEqual([...EXPECTED_PROVIDER_IDS].sort());
		for (const id of EXPECTED_PROVIDER_IDS) {
			const provider = getProvider(id);
			expect(provider?.id).toBe(id);
			expect(provider?.maxInputChars).toBeGreaterThan(0);
			expect(provider?.fields.length).toBeGreaterThan(0);
		}
		expect(getProvider('browser')).toBeUndefined();
	});

	it('normalizes configs to field defaults for every provider', () => {
		const configs = normalizeProviderConfigs({});
		for (const provider of getProviders()) {
			const config = configs[provider.id];
			expect(config).toBeDefined();
			for (const field of provider.fields) {
				expect(config?.[field.key]).toBe(field.default);
			}
		}
	});

	it('never puts secret values into cache parts', () => {
		for (const provider of getProviders()) {
			const config = { ...normalizeProviderConfigs({})[provider.id] };
			for (const field of provider.fields) {
				if (field.type === 'secret') {
					config[field.key] = 'SECRET-NAME-123';
				}
			}
			const parts = JSON.stringify(provider.cacheParts('Hello', provider.defaultVoice, config, 'en-US'));
			expect(parts).not.toContain('SECRET-NAME-123');
			expect(parts).toContain('Hello');
		}
	});
});

describe('settings migration from 1.1.x', () => {
	it('moves top-level openai fields and keeps the legacy cache key', async () => {
		const settings = normalizeSettings({
			speechEngineId: 'openai',
			voiceEngineId: 'openai',
			voiceId: 'nova',
			openaiApiKeySecret: 'oa-secret',
			openaiBaseUrl: 'https://proxy.example/v1/',
			openaiModel: 'tts-1-hd',
			openaiInstructions: 'calm',
			openaiSpeed: 1.25,
		});
		const config = settings.providerConfigs.openai ?? {};

		expect(settings.voiceIds.openai).toBe('nova');
		expect(config).toMatchObject({
			apiKeySecret: 'oa-secret',
			baseUrl: 'https://proxy.example/v1',
			model: 'tts-1-hd',
			instructions: 'calm',
			speed: 1.25,
		});

		const openai = getProvider('openai');
		const parts = openai?.cacheParts('Hello', 'nova', config, 'fr-FR') ?? [];
		expect(await hashCacheParts(parts)).toBe(
			await hashCacheParts(['v1', 'mp3', 'tts-1-hd', 'nova', 'calm', 1.25, 'Hello']),
		);
	});
});

describe('OpenAI request', () => {
	it('posts to {baseUrl}/audio/speech with bearer auth and returns mp3', async () => {
		mockedRequest.mockResolvedValue(audioResponse());
		const openai = getProvider('openai');
		const config = normalizeProviderConfigs({ openai: { apiKeySecret: 'oa-secret' } }).openai ?? {};

		const result = await openai?.synthesize({
			text: 'Hello',
			voice: 'alloy',
			language: '',
			config,
			getSecret: (key) => (key === 'apiKeySecret' ? 'sk-test' : null),
			signal: new AbortController().signal,
		});

		expect(result?.ext).toBe('mp3');
		expect(mockedRequest).toHaveBeenCalledTimes(1);
		const request = mockedRequest.mock.calls[0]?.[0];
		expect(typeof request === 'object' ? request.url : request).toBe('https://api.openai.com/v1/audio/speech');
		if (typeof request !== 'object') {
			throw new Error('expected a request object');
		}
		expect(request.method).toBe('POST');
		expect(request.headers?.Authorization).toBe('Bearer sk-test');
		expect(JSON.parse(typeof request.body === 'string' ? request.body : '')).toMatchObject({
			input: 'Hello',
			model: 'gpt-4o-mini-tts',
			voice: 'alloy',
		});
	});
});

describe('Gemini request', () => {
	it('wraps returned PCM in a playable WAV container', async () => {
		const pcm = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
		mockedRequest.mockResolvedValue({
			status: 200,
			headers: { 'content-type': 'application/json' },
			arrayBuffer: new ArrayBuffer(0),
			json: {
				candidates: [{
					content: {
						parts: [{
							inlineData: {
								mimeType: 'audio/L16;codec=pcm;rate=24000',
								data: btoa(String.fromCharCode(...pcm)),
							},
						}],
					},
				}],
			},
			text: '',
		});
		const gemini = getProvider('gemini');
		const config = normalizeProviderConfigs({}).gemini ?? {};

		const result = await gemini?.synthesize({
			text: 'Hello',
			voice: gemini.defaultVoice,
			language: '',
			config,
			getSecret: () => 'g-key',
			signal: new AbortController().signal,
		});

		expect(result?.ext).toBe('wav');
		const view = new DataView(result?.data ?? new ArrayBuffer(0));
		const ascii = (offset: number) => String.fromCharCode(...new Uint8Array(view.buffer, offset, 4));
		expect(ascii(0)).toBe('RIFF');
		expect(ascii(8)).toBe('WAVE');
		expect(view.getUint32(24, true)).toBe(24000);
		expect(view.byteLength).toBe(44 + pcm.length);
	});
});

describe('segment synthesizer', () => {
	it('returns null for the browser engine', () => {
		const { cache } = fakeCache();
		const create = createSynthesizerFactory({ cache, getSecret });
		expect(create(normalizeSettings({ speechEngineId: 'browser' }))).toBeNull();
	});

	it('plays cache hits without network and lookupCached never requests', async () => {
		const key = await hashCacheParts(['v1', 'mp3', 'gpt-4o-mini-tts', 'alloy', '', 1, 'Cached text']);
		const { cache } = fakeCache({ [key]: 'app://local/cached.mp3' });
		const synth = createSynthesizerFactory({ cache, getSecret })(openAISettings());

		expect(await synth?.lookupCached('Cached text', '')).toMatchObject({ url: 'app://local/cached.mp3' });
		expect(await synth?.lookupCached('Cached text', 'fr-FR')).toMatchObject({ url: 'app://local/cached.mp3' });
		expect(await synth?.lookupCached('Missing text', '')).toBeNull();
		const loaded = await synth?.load('Cached text', '', new AbortController().signal);
		expect(loaded?.url).toBe('app://local/cached.mp3');
		expect(mockedRequest).not.toHaveBeenCalled();
	});

	it('requests once for concurrent identical loads and writes the cache', async () => {
		mockedRequest.mockResolvedValue(audioResponse());
		const { cache, put } = fakeCache();
		const synth = createSynthesizerFactory({ cache, getSecret })(openAISettings());
		const signal = new AbortController().signal;

		const [first, second] = await Promise.all([
			synth?.load('Fresh text', '', signal),
			synth?.load('Fresh text', '', signal),
		]);

		expect(mockedRequest).toHaveBeenCalledTimes(1);
		expect(first?.url).toBeTruthy();
		expect(second?.url).toBeTruthy();
		expect(put).toHaveBeenCalledTimes(1);
		expect(put.mock.calls[0]?.[0]).toBe(
			await hashCacheParts(['v1', 'mp3', 'gpt-4o-mini-tts', 'alloy', '', 1, 'Fresh text']),
		);
		expect(put.mock.calls[0]?.[1].ext).toBe('mp3');
		first?.release();
		second?.release();
	});

	it('rejects with a readable message when the API key is missing', async () => {
		const { cache } = fakeCache();
		const synth = createSynthesizerFactory({ cache, getSecret: () => null })(openAISettings());

		await expect(synth?.load('No key', '', new AbortController().signal)).rejects.toThrow(/api key/i);
		expect(mockedRequest).not.toHaveBeenCalled();
	});
});
