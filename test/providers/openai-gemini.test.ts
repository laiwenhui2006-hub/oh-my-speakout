import { requestUrl, type RequestUrlParam } from 'obsidian';
import type * as Obsidian from 'obsidian';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { gemini } from '../../src/providers/gemini';
import { openai } from '../../src/providers/openai';
import { openaiCompatible } from '../../src/providers/openai-compatible';
import { normalizeProviderConfigs } from '../../src/providers/registry';
import type { SpeechProvider } from '../../src/providers/types';

vi.mock('obsidian', async (original) => ({
	...(await original<typeof Obsidian>()),
	requestUrl: vi.fn(),
}));

const request = vi.mocked(requestUrl);
const bytes = new Uint8Array([1, 2, 3, 4]).buffer;

function response(json: unknown = null, headers = { 'content-type': 'audio/mpeg' }) {
	return { status: 200, headers, arrayBuffer: bytes, json, text: '' };
}

function sent(): RequestUrlParam {
	const value = request.mock.calls[0]?.[0];
	if (!value || typeof value === 'string') {
		throw new Error('Missing request parameters');
	}
	return value;
}

function parsedBody(): unknown {
	const body = sent().body;
	if (typeof body !== 'string') {
		throw new Error('Expected a JSON body');
	}
	return JSON.parse(body) as unknown;
}

function synthesize(provider: SpeechProvider, overrides: Record<string, string | number> = {}) {
	const defaults = normalizeProviderConfigs({})[provider.id] ?? {};
	return provider.synthesize({
		text: 'Hello',
		voice: provider.defaultVoice || 'voice',
		language: 'fr-FR',
		config: { ...defaults, ...overrides },
		getSecret: () => 'test-key',
		signal: new AbortController().signal,
	});
}

beforeEach(() => request.mockReset());

describe('OpenAI and Gemini provider requests', () => {
	it('posts complete OpenAI payload and retains language-independent legacy cache keys', async () => {
		request.mockResolvedValue(response());
		const audio = await synthesize(openai, { instructions: 'Calm', speed: 1.25 });
		expect(sent().method).toBe('POST');
		expect(sent().url).toBe('https://api.openai.com/v1/audio/speech');
		expect(sent().headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer test-key' });
		expect(parsedBody()).toEqual({
			model: 'gpt-4o-mini-tts',
			voice: 'alloy',
			input: 'Hello',
			speed: 1.25,
			response_format: 'mp3',
			instructions: 'Calm',
		});
		expect(audio).toEqual({ data: bytes, ext: 'mp3', mimeType: 'audio/mpeg' });
		const config = normalizeProviderConfigs({}).openai ?? {};
		expect(openai.cacheParts('Hello', 'alloy', config, 'en-US')).toEqual(openai.cacheParts('Hello', 'alloy', config, 'fr-FR'));
	});

	it('supports compatible PCM output by wrapping it in WAV', async () => {
		request.mockResolvedValue(response());
		const audio = await synthesize(openaiCompatible, {
			baseUrl: 'https://example.test/v1', model: 'custom', responseFormat: 'pcm',
		});
		expect(sent().url).toBe('https://example.test/v1/audio/speech');
		expect(parsedBody()).toMatchObject({ model: 'custom', voice: 'voice', response_format: 'pcm' });
		expect(audio.ext).toBe('wav');
		expect(new DataView(audio.data).getUint32(24, true)).toBe(24000);
		expect(audio.data.byteLength).toBe(48);
	});

	it('surfaces the provider error message', async () => {
		request.mockResolvedValue({ ...response({ error: { message: 'bad credentials' } }), status: 401 });
		await expect(synthesize(openai)).rejects.toThrow('HTTP 401: bad credentials');
	});

	it('requests Gemini speech with instructions and wraps PCM', async () => {
		request.mockResolvedValue(response({
			candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: 'AQIDBA==' } }] } }],
		}, { 'content-type': 'application/json' }));
		const audio = await synthesize(gemini, { instructions: 'Calm' });
		expect(sent().url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent');
		expect(sent().method).toBe('POST');
		expect(sent().headers?.['x-goog-api-key']).toBe('test-key');
		expect(parsedBody()).toMatchObject({
			contents: [{ role: 'user', parts: [{ text: 'Read aloud only the final content that is prefixed with "Content: ". Do not read any other text. Do not read the "Content: " prefix.\n\nStyle the voice according to the following instructions:\n<instructions>\n    Calm\n</instructions>\n\nContent: Hello' }] }],
			generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } } },
		});
		expect(audio.ext).toBe('wav');
		expect([...new Uint8Array(audio.data, 44)]).toEqual([1, 2, 3, 4]);
	});

	it('exposes the complete Gemini prebuilt catalog and rejects missing audio', async () => {
		const voices = await gemini.listVoices({}, () => null);
		expect(voices).toHaveLength(30);
		expect(voices.map((voice) => voice.id)).toContain('Zubenelgenubi');
		request.mockResolvedValue(response({ candidates: [] }));
		await expect(synthesize(gemini)).rejects.toThrow('missing audio');
	});
});
