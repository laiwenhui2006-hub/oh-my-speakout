// Adapted from Aloud TTS (MIT) https://github.com/adrianlyjak/obsidian-aloud-tts @0bd97a4 packages/open-tts/src/models/hume.ts
import { isRecord } from '../guards';
import type { SpeechProvider, VoiceOption } from './types';
import { base64, instructions, model, secret, send, str } from './common';

export const hume: SpeechProvider = {
	id: 'hume',
	label: 'Hume',
	description: 'Marked text is sent to Hume for speech generation.',
	maxInputChars: 5000,
	defaultVoice: '',
	fields: [
		secret(),
		{
			...model('HUME_AI', ['HUME_AI', 'CUSTOM_VOICE']),
			key: 'sourceType',
			name: 'Voice source',
		},
		instructions,
	],
	listVoices: async (config, getSecret) => {
		const key = getSecret('apiKeySecret');
		if (!key) {
			return [];
		}
		const provider = str(config, 'sourceType').toUpperCase() || 'HUME_AI';
		const response = await send({
			url: `https://api.hume.ai/v0/tts/voices?provider=${encodeURIComponent(provider)}&page_size=100`,
			method: 'GET',
			headers: { 'X-Hume-Api-Key': key },
		});
		const body: unknown = response.json;
		if (!isRecord(body) || !Array.isArray(body.voices_page)) {
			return [];
		}
		const result: VoiceOption[] = [];
		for (const voice of body.voices_page) {
			if (!isRecord(voice) || typeof voice.id !== 'string' || !voice.id) {
				continue;
			}
			result.push({
				id: voice.id,
				name: typeof voice.name === 'string' && voice.name ? voice.name : voice.id,
				lang: typeof voice.locale === 'string'
					? voice.locale
					: typeof voice.language === 'string' ? voice.language : '',
				description: typeof voice.description === 'string' ? voice.description : '',
			});
		}
		return result;
	},
	cacheParts: (input, voice, config) => ['v2', 'hume', config.sourceType, config.instructions, voice, input],
	synthesize: async (request) => {
		const style = str(request.config, 'instructions');
		const response = await send({
			url: 'https://api.hume.ai/v0/tts',
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'X-Hume-Api-Key': request.getSecret('apiKeySecret') ?? '',
			},
			body: JSON.stringify({
				utterances: [{
					text: request.text,
					...(request.voice ? {
						voice: {
							id: request.voice,
							provider: str(request.config, 'sourceType').toUpperCase(),
						},
					} : {}),
					...(style ? { description: style } : {}),
					speed: 1,
				}],
				format: { type: 'mp3' },
				num_generations: 1,
				split_utterances: true,
			}),
		});
		const body: unknown = response.json;
		const generation: unknown = isRecord(body) && Array.isArray(body.generations)
			? body.generations[0]
			: null;
		if (!isRecord(generation) || typeof generation.audio !== 'string' || !generation.audio) {
			throw new Error('Hume response missing audio');
		}
		const data = base64(generation.audio);
		if (!data.byteLength) {
			throw new Error('Hume response missing audio');
		}
		return {
			data,
			ext: 'mp3',
			mimeType: 'audio/mpeg',
		};
	},
};
