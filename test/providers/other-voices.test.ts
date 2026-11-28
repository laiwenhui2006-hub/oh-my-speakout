import { requestUrl } from 'obsidian';
import type * as Obsidian from 'obsidian';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { minimax } from '../../src/providers/minimax';
import { fish } from '../../src/providers/fish';
import { hume } from '../../src/providers/hume';
import type { ProviderConfig, SpeechProvider } from '../../src/providers/types';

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
const secret = () => 'test-key';
const noSecret = () => null;
beforeEach(() => request.mockReset());

function lastRequest() {
	const value = request.mock.calls[0]?.[0];
	if (!value || typeof value === 'string') {
		throw new Error('missing request');
	}
	return value;
}
function body() {
	const value = lastRequest().body;
	if (typeof value !== 'string') {
		throw new Error('missing JSON body');
	}
	return JSON.parse(value) as unknown;
}
function synthesize(provider: SpeechProvider, config: ProviderConfig, voice = 'voice-id', text = 'Hello. Goodbye!') {
	return provider.synthesize({
		text,
		voice,
		config,
		language: '',
		getSecret: secret,
		signal: new AbortController().signal,
	});
}

describe('MiniMax', () => {
	it('offers the complete Aloud voice catalog without credentials', async () => {
		const list = await minimax.listVoices({}, noSecret);
		expect(list).toHaveLength(334);
		expect(list).toContainEqual({
			id: 'English_expressive_narrator',
			name: 'Expressive Narrator',
			lang: 'en',
			description: '',
		});
		expect(list).toContainEqual({
			id: 'Arrogant_Miss',
			name: 'Arrogant Miss',
			lang: 'zh',
			description: '',
		});
		expect(list).toContainEqual({
			id: 'hindi_female_1_v2',
			name: 'News Anchor',
			lang: 'hi',
			description: '',
		});
		expect(request).not.toHaveBeenCalled();
	});
	it('sends the Aloud request and decodes hexadecimal audio', async () => {
		request.mockResolvedValue({
			...binary,
			json: {
				base_resp: { status_code: 0 },
				data: { audio: '00fF12' },
			},
		});
		const audio = await synthesize(minimax, {
			baseUrl: 'https://api.minimaxi.com',
			groupId: 'a & b',
			model: 'speech-2.6-hd',
		});
		expect(lastRequest().url).toBe('https://api.minimaxi.com/v1/t2a_v2?GroupId=a%20%26%20b');
		expect(lastRequest().headers?.Authorization).toBe('Bearer test-key');
		expect(body()).toEqual({
			model: 'speech-2.6-hd',
			text: 'Hello. Goodbye!',
			stream: false,
			voice_setting: {
				voice_id: 'voice-id',
				speed: 1,
				vol: 1,
				pitch: 0,
			},
			audio_setting: {
				sample_rate: 32000,
				bitrate: 128000,
				format: 'mp3',
				channel: 1,
			},
			output_format: 'hex',
		});
		expect([...new Uint8Array(audio.data)]).toEqual([0, 255, 18]);
	});
	it('rejects API errors and invalid audio', async () => {
		request.mockResolvedValueOnce({
			...binary,
			json: {
				base_resp: {
					status_code: 1002,
					status_msg: 'bad key',
				},
			},
		});
		await expect(synthesize(minimax, {})).rejects.toThrow('bad key');
		request.mockResolvedValueOnce({
			...binary,
			status: 401,
			json: {
				base_resp: {
					status_code: 1002,
					status_msg: 'unauthorized',
				},
			},
		});
		await expect(synthesize(minimax, {})).rejects.toThrow('unauthorized');
		request.mockResolvedValueOnce({
			...binary,
			json: { data: { audio: 'xyz' } },
		});
		await expect(synthesize(minimax, {})).rejects.toThrow('valid audio');
	});
});

describe('Fish Audio', () => {
	it('lists personal models and maps voice metadata', async () => {
		request.mockResolvedValue({
			...binary,
			json: {
				items: [
					{
						_id: 'abc',
						title: 'Narrator',
						language: 'en-US',
						description: 'Warm',
					},
					{ _id: 'def' },
					{ title: 'Missing id' },
				],
			},
		});
		expect(await fish.listVoices({}, secret)).toEqual([
			{
				id: 'abc',
				name: 'Narrator',
				lang: 'en-US',
				description: 'Warm',
			},
			{
				id: 'def',
				name: 'Untitled voice',
				lang: '',
				description: '',
			},
		]);
		expect(lastRequest().url).toBe('https://api.fish.audio/model?page_size=50&page_number=1&sort_by=created_at&self=true');
		expect(lastRequest().method).toBe('GET');
		expect(lastRequest().headers?.Authorization).toBe('Bearer test-key');
	});
	it('does not request voices without a key and handles malformed lists', async () => {
		expect(await fish.listVoices({}, noSecret)).toEqual([]);
		expect(request).not.toHaveBeenCalled();
		request.mockResolvedValue({ ...binary, json: { items: null } });
		expect(await fish.listVoices({}, secret)).toEqual([]);
	});
	it('sends model, reference and optional sentence pauses', async () => {
		request.mockResolvedValue(binary);
		const audio = await synthesize(fish, { model: 's2-pro', sentencePause: 'long' });
		expect(lastRequest().headers?.model).toBe('s2-pro');
		expect(body()).toEqual({
			text: 'Hello. (long-break) Goodbye! (long-break)',
			reference_id: 'voice-id',
			format: 'mp3',
			mp3_bitrate: 128,
			normalize: false,
		});
		expect(audio.data).toEqual(binary.arrayBuffer);
		expect(fish.cacheParts('x', 'v', { model: 's1', sentencePause: 'short' }, ''))
			.not.toEqual(fish.cacheParts('x', 'v', { model: 's1', sentencePause: 'none' }, ''));
	});
	it('rejects a missing voice without a network request', async () => {
		await expect(synthesize(fish, {}, '')).rejects.toThrow('voice ID');
		expect(request).not.toHaveBeenCalled();
	});
});

describe('Hume', () => {
	it('fetches the selected voice source and maps locale and description', async () => {
		request.mockResolvedValue({
			...binary,
			json: {
				voices_page: [
					{
						id: 'v1',
						name: 'Alice',
						locale: 'en-US',
						description: 'Clear',
					},
					{
						id: 'v2',
						language: 'fr-FR',
					},
					{},
				],
			},
		});
		expect(await hume.listVoices({ sourceType: 'custom_voice' }, secret)).toEqual([
			{
				id: 'v1',
				name: 'Alice',
				lang: 'en-US',
				description: 'Clear',
			},
			{
				id: 'v2',
				name: 'v2',
				lang: 'fr-FR',
				description: '',
			},
		]);
		expect(lastRequest().url).toBe('https://api.hume.ai/v0/tts/voices?provider=CUSTOM_VOICE&page_size=100');
		expect(lastRequest().method).toBe('GET');
		expect(lastRequest().headers?.['X-Hume-Api-Key']).toBe('test-key');
	});
	it('skips requests without credentials and handles missing pages', async () => {
		expect(await hume.listVoices({}, noSecret)).toEqual([]);
		expect(request).not.toHaveBeenCalled();
		request.mockResolvedValue({ ...binary, json: {} });
		expect(await hume.listVoices({}, secret)).toEqual([]);
	});
	it('sends utterance options and decodes the first generation', async () => {
		request.mockResolvedValue({
			...binary,
			json: {
				generations: [{ audio: 'AAEC' }, { audio: 'Aw==' }],
			},
		});
		const audio = await synthesize(hume, {
			sourceType: 'custom_voice',
			instructions: 'Speak warmly',
		});
		expect(lastRequest().url).toBe('https://api.hume.ai/v0/tts');
		expect(body()).toEqual({
			utterances: [{
				text: 'Hello. Goodbye!',
				voice: {
					id: 'voice-id',
					provider: 'CUSTOM_VOICE',
				},
				description: 'Speak warmly',
				speed: 1,
			}],
			format: { type: 'mp3' },
			num_generations: 1,
			split_utterances: true,
		});
		expect([...new Uint8Array(audio.data)]).toEqual([0, 1, 2]);
	});
	it('rejects a missing generation', async () => {
		request.mockResolvedValue({ ...binary, json: { generations: [] } });
		await expect(synthesize(hume, {}, '')).rejects.toThrow('missing audio');
	});
});
