import { requestUrl, type RequestUrlParam } from 'obsidian';
import type * as Obsidian from 'obsidian';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { azure } from '../../src/providers/azure';
import { elevenlabs } from '../../src/providers/elevenlabs';

vi.mock('obsidian', async (original) => ({
	...(await original<typeof Obsidian>()),
	requestUrl: vi.fn(),
}));

const request = vi.mocked(requestUrl);
const binary = {
	status: 200,
	headers: { 'content-type': 'audio/mpeg' },
	arrayBuffer: new Uint8Array([1, 2, 3]).buffer,
	json: null,
	text: '',
};
const getSecret = (key: string) => key === 'apiKeySecret' ? 'test-key' : null;

function requestAt(index: number): RequestUrlParam {
	const value = request.mock.calls[index]?.[0];
	if (!value || typeof value === 'string') {
		throw new Error('Expected a request object');
	}
	return value;
}

beforeEach(() => request.mockReset());

describe('ElevenLabs provider', () => {
	it('sends text and model using the encoded voice ID and returns MP3', async () => {
		request.mockResolvedValue(binary);
		const audio = await elevenlabs.synthesize({
			text: 'Hello & goodbye',
			voice: 'voice/id',
			language: 'fr-FR',
			config: { model: 'eleven_flash_v2.5', stability: 0.25, similarity: 0.8 },
			getSecret,
			signal: new AbortController().signal,
		});
		const call = requestAt(0);
		expect(call.url).toBe('https://api.elevenlabs.io/v1/text-to-speech/voice%2Fid?output_format=mp3_44100_128');
		expect(call.method).toBe('POST');
		expect(call.headers).toMatchObject({ 'xi-api-key': 'test-key', 'Content-Type': 'application/json' });
		if (typeof call.body !== 'string') {
			throw new Error('Expected a JSON body');
		}
		expect(JSON.parse(call.body)).toEqual({
			text: 'Hello & goodbye',
			model_id: 'eleven_flash_v2.5',
			voice_settings: { stability: 0.25, similarity_boost: 0.8 },
		});
		expect(audio).toEqual({ data: binary.arrayBuffer, ext: 'mp3', mimeType: 'audio/mpeg' });
		expect(elevenlabs.cacheParts('Hello', 'voice', { model: 'm', apiKeySecret: 'private' }, 'fr-FR'))
			.toEqual(['v2', 'elevenlabs', 'm', 0.5, 0.75, 'voice', 'Hello']);
		expect(elevenlabs.cacheParts('Hello', 'voice', { model: 'm', stability: 0.25, similarity: 0.8 }, 'fr-FR'))
			.toEqual(['v2', 'elevenlabs', 'm', 0.25, 0.8, 'voice', 'Hello']);
	});

	it('offers upstream models, custom models and default voice settings', async () => {
		const modelField = elevenlabs.fields.find((field) => field.key === 'model');
		expect(modelField?.allowCustom).toBe(true);
		expect(modelField?.options?.map((option) => option.value)).toEqual([
			'eleven_multilingual_v2',
			'eleven_flash_v2.5',
			'eleven_turbo_v2.5',
			'eleven_v3',
		]);
		expect(elevenlabs.fields.find((field) => field.key === 'stability')?.default).toBe(0.5);
		expect(elevenlabs.fields.find((field) => field.key === 'similarity')?.default).toBe(0.75);
		request.mockResolvedValue(binary);
		await elevenlabs.synthesize({
			text: 'Hello',
			voice: 'voice',
			language: '',
			config: { model: 'custom-model' },
			getSecret,
			signal: new AbortController().signal,
		});
		const body = requestAt(0).body;
		if (typeof body !== 'string') {
			throw new Error('Expected a JSON body');
		}
		expect(JSON.parse(body)).toMatchObject({
			model_id: 'custom-model',
			voice_settings: { stability: 0.5, similarity_boost: 0.75 },
		});
	});

	it('maps and paginates fetched voices defensively', async () => {
		request.mockResolvedValueOnce({
			...binary,
			json: {
				voices: [
					{ voice_id: 'v1', name: 'Alice', description: 'Warm', labels: { language: 'en-US' } },
					{ voice_id: 'v2', name: null, category: 'cloned', labels: null },
					{ voice_id: '', name: 'Missing ID' },
					null,
				],
				has_more: true,
				next_page_token: 'next/+',
			},
		}).mockResolvedValueOnce({
			...binary,
			json: {
				voices: [{ voice_id: 'v3', name: 'Bob' }],
				has_more: false,
			},
		});
		expect(await elevenlabs.listVoices({}, getSecret)).toEqual([
			{ id: 'v1', name: 'Alice', lang: 'en-US', description: 'Warm' },
			{ id: 'v2', name: 'v2', lang: 'ElevenLabs', description: 'cloned' },
			{ id: 'v3', name: 'Bob', lang: 'ElevenLabs', description: '' },
		]);
		expect(requestAt(0)).toMatchObject({
			url: 'https://api.elevenlabs.io/v2/voices',
			method: 'GET',
			headers: { 'xi-api-key': 'test-key' },
		});
		expect(requestAt(1).url).toBe('https://api.elevenlabs.io/v2/voices?next_page_token=next%2F%2B');
	});

	it('uses static voices without credentials and rejects malformed responses', async () => {
		expect(await elevenlabs.listVoices({}, () => null)).toEqual([{ id: elevenlabs.defaultVoice, name: elevenlabs.defaultVoice, lang: 'ElevenLabs', description: '' }]);
		expect(request).not.toHaveBeenCalled();
		request.mockResolvedValue({ ...binary, json: { voices: null } });
		await expect(elevenlabs.listVoices({}, getSecret)).rejects.toThrow('Invalid ElevenLabs voices response');
	});

	it('rejects a missing voice and propagates HTTP errors', async () => {
		const input = {
			text: 'x',
			voice: '',
			language: '',
			config: {},
			getSecret,
			signal: new AbortController().signal,
		};
		await expect(elevenlabs.synthesize(input)).rejects.toThrow('Voice is required');
		expect(request).not.toHaveBeenCalled();
		request.mockResolvedValue({ ...binary, status: 401, json: { message: 'invalid key' } });
		await expect(elevenlabs.listVoices({}, getSecret)).rejects.toThrow('HTTP 401: invalid key');
	});
});

describe('Azure provider', () => {
	it('posts escaped SSML using the requested language and matching cache parts', async () => {
		request.mockResolvedValue(binary);
		const config = { region: 'eastus', apiKeySecret: 'private' };
		const audio = await azure.synthesize({
			text: `A & <B> "C" 'D'`,
			voice: `fr-FR-Voice'Name`,
			language: 'fr-FR',
			config,
			getSecret,
			signal: new AbortController().signal,
		});
		const call = requestAt(0);
		expect(call).toMatchObject({
			url: 'https://eastus.tts.speech.microsoft.com/cognitiveservices/v1',
			method: 'POST',
			headers: {
				'Ocp-Apim-Subscription-Key': 'test-key',
				'Content-Type': 'application/ssml+xml',
				'X-Microsoft-OutputFormat': 'audio-24khz-96kbitrate-mono-mp3',
			},
		});
		expect(call.body).toBe(`<speak version='1.0' xml:lang='fr-FR'><voice xml:lang='fr-FR' name='fr-FR-Voice&apos;Name'>A &amp; &lt;B&gt; &quot;C&quot; &apos;D&apos;</voice></speak>`);
		expect(audio).toEqual({ data: binary.arrayBuffer, ext: 'mp3', mimeType: 'audio/mpeg' });
		expect(azure.cacheParts('x', 'en-US-JennyNeural', config, 'fr-FR')).toEqual(['v2', 'azure', 'eastus', 'fr-FR', 'en-US-JennyNeural', 'x']);
		expect(azure.cacheParts('x', 'en-US-JennyNeural', config, '')).toEqual(azure.cacheParts('x', 'en-US-JennyNeural', config, 'en-US'));
	});

	it('maps regional voices and skips invalid entries', async () => {
		request.mockResolvedValue({
			...binary,
			json: [
				{ ShortName: 'en-US-JennyNeural', DisplayName: 'Jenny', Locale: 'en-US', Gender: 'Female' },
				{ ShortName: 'zh-CN-Test', DisplayName: null, Locale: 3, Gender: null },
				{ ShortName: '' },
				null,
			],
		});
		expect(await azure.listVoices({ region: 'eastus' }, getSecret)).toEqual([
			{ id: 'en-US-JennyNeural', name: 'Jenny', lang: 'en-US', description: 'Female' },
			{ id: 'zh-CN-Test', name: 'zh-CN-Test', lang: 'Azure', description: '' },
		]);
		expect(requestAt(0)).toMatchObject({
			url: 'https://eastus.tts.speech.microsoft.com/cognitiveservices/voices/list',
			method: 'GET',
			headers: { 'Ocp-Apim-Subscription-Key': 'test-key' },
		});
	});

	it('uses static voices without key or region, and rejects malformed responses', async () => {
		expect(await azure.listVoices({ region: 'eastus' }, () => null)).toHaveLength(4);
		expect(await azure.listVoices({ region: ' ' }, getSecret)).toHaveLength(4);
		expect(request).not.toHaveBeenCalled();
		request.mockResolvedValue({ ...binary, json: {} });
		await expect(azure.listVoices({ region: 'eastus' }, getSecret)).rejects.toThrow('Invalid Azure voices response');
	});

	it('rejects a missing voice and propagates HTTP errors', async () => {
		const input = {
			text: 'x',
			voice: '',
			language: '',
			config: { region: 'eastus' },
			getSecret,
			signal: new AbortController().signal,
		};
		await expect(azure.synthesize(input)).rejects.toThrow('Voice is required');
		expect(request).not.toHaveBeenCalled();
		request.mockResolvedValue({ ...binary, status: 403, json: { error: { message: 'forbidden' } } });
		await expect(azure.listVoices({ region: 'eastus' }, getSecret)).rejects.toThrow('HTTP 403: forbidden');
	});
});
