// Adapted from Aloud TTS (MIT) https://github.com/adrianlyjak/obsidian-aloud-tts @0bd97a4 packages/open-tts/src/models/fish.ts
import { isRecord } from '../guards';
import type { SpeechProvider, VoiceOption } from './types';
import { model, mp3, secret, send, str } from './common';

function pauseText(input: string, pause: string): string {
	const tag = pause === 'short' ? '(break)' : pause === 'long' ? '(long-break)' : '';
	if (!tag) {
		return input;
	}
	return input
		.replace(/([.!?]["')\]]?)(\s+)/g, `$1 ${tag}$2`)
		.replace(/([.!?]["')\]]?)(\s*)$/u, `$1 ${tag}$2`);
}

export const fish: SpeechProvider = {
	id: 'fish',
	label: 'Fish Audio',
	description: 'Marked text is sent to Fish Audio for speech generation.',
	maxInputChars: 5000,
	defaultVoice: '',
	fields: [
		secret(),
		model('s1', ['s1', 's2-pro', 'speech-1.6']),
		{
			key: 'sentencePause',
			name: 'Sentence pause',
			desc: '',
			type: 'select',
			default: 'none',
			options: [
				{
					value: 'none',
					label: 'None',
				},
				{
					value: 'short',
					label: 'Short',
				},
				{
					value: 'long',
					label: 'Long',
				},
			],
		},
	],
	listVoices: async (_config, getSecret) => {
		const key = getSecret('apiKeySecret');
		if (!key) {
			return [];
		}
		const response = await send({
			url: 'https://api.fish.audio/model?page_size=50&page_number=1&sort_by=created_at&self=true',
			method: 'GET',
			headers: { Authorization: `Bearer ${key}` },
		});
		const body: unknown = response.json;
		if (!isRecord(body) || !Array.isArray(body.items)) {
			return [];
		}
		const result: VoiceOption[] = [];
		for (const item of body.items) {
			if (!isRecord(item) || typeof item._id !== 'string' || !item._id) {
				continue;
			}
			result.push({
				id: item._id,
				name: typeof item.title === 'string' && item.title ? item.title : 'Untitled voice',
				lang: typeof item.language === 'string' ? item.language : '',
				description: typeof item.description === 'string' ? item.description : '',
			});
		}
		return result;
	},
	cacheParts: (input, voice, config) => ['v2', 'fish', config.model, config.sentencePause ?? 'none', voice, input],
	synthesize: async (request) => {
		if (!request.voice) {
			throw new Error('Fish Audio requires a voice ID');
		}
		const pause = str(request.config, 'sentencePause');
		return mp3(await send({
			url: 'https://api.fish.audio/v1/tts',
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${request.getSecret('apiKeySecret') ?? ''}`,
				model: str(request.config, 'model'),
			},
			body: JSON.stringify({
				text: pauseText(request.text, pause),
				reference_id: request.voice,
				format: 'mp3',
				mp3_bitrate: 128,
				normalize: pause !== 'short' && pause !== 'long',
			}),
		}));
	},
};
