// Adapted from Aloud TTS (MIT) https://github.com/adrianlyjak/obsidian-aloud-tts @0bd97a4 packages/open-tts/src/models/elevenlabs.ts
import { isRecord } from '../guards';
import { model, mp3, secret, send, str, voices } from './common';
import type { ProviderConfig, SpeechProvider, VoiceOption } from './types';

const apiUrl = 'https://api.elevenlabs.io';
const defaultVoice = '21m00Tcm4TlvDq8ikWAM';

function voiceSettings(config: ProviderConfig): { stability: number; similarity_boost: number } {
	return {
		stability: typeof config.stability === 'number' ? config.stability : 0.5,
		similarity_boost: typeof config.similarity === 'number' ? config.similarity : 0.75,
	};
}

function mapVoice(value: unknown): VoiceOption | null {
	if (!isRecord(value) || typeof value.voice_id !== 'string' || !value.voice_id.trim()) {
		return null;
	}
	const labels = isRecord(value.labels) ? value.labels : {};
	return {
		id: value.voice_id,
		name: typeof value.name === 'string' && value.name.trim() ? value.name : value.voice_id,
		lang: typeof labels.language === 'string' && labels.language.trim() ? labels.language : 'ElevenLabs',
		description: typeof value.description === 'string' && value.description.trim()
			? value.description
			: typeof value.category === 'string' ? value.category : '',
	};
}

export const elevenlabs: SpeechProvider = {
	id: 'elevenlabs',
	label: 'ElevenLabs',
	description: 'Marked text is sent to ElevenLabs for speech generation.',
	maxInputChars: 5000,
	defaultVoice,
	fields: [
		secret(),
		model('eleven_multilingual_v2', [
			'eleven_multilingual_v2',
			'eleven_flash_v2.5',
			'eleven_turbo_v2.5',
			'eleven_v3',
		]),
		{
			key: 'stability',
			name: 'Stability',
			desc: '',
			type: 'number',
			default: 0.5,
			min: 0,
			max: 1,
			step: 0.01,
		},
		{
			key: 'similarity',
			name: 'Similarity',
			desc: '',
			type: 'number',
			default: 0.75,
			min: 0,
			max: 1,
			step: 0.01,
		},
	],
	async listVoices(_config, getSecret) {
		const key = getSecret('apiKeySecret');
		if (!key?.trim()) {
			return voices([defaultVoice], 'ElevenLabs');
		}

		const result: VoiceOption[] = [];
		const seenTokens = new Set<string>();
		let token = '';
		do {
			const url = `${apiUrl}/v2/voices${token ? `?next_page_token=${encodeURIComponent(token)}` : ''}`;
			const response = await send({
				url,
				method: 'GET',
				headers: {
					'xi-api-key': key,
				},
			});
			const data: unknown = response.json;
			if (!isRecord(data) || !Array.isArray(data.voices)) {
				throw new Error('Invalid ElevenLabs voices response');
			}
			for (const item of data.voices) {
				const voice = mapVoice(item);
				if (voice) {
					result.push(voice);
				}
			}
			if (data.has_more !== true) {
				break;
			}
			if (typeof data.next_page_token !== 'string' || !data.next_page_token || seenTokens.has(data.next_page_token)) {
				throw new Error('Invalid ElevenLabs voice pagination');
			}
			token = data.next_page_token;
			seenTokens.add(token);
		} while (token);
		return result;
	},
	cacheParts(input, voice, config) {
		const settings = voiceSettings(config);
		return ['v2', 'elevenlabs', config.model, settings.stability, settings.similarity_boost, voice, input];
	},
	async synthesize(request) {
		if (!request.voice) {
			throw new Error('Voice is required for ElevenLabs TTS');
		}
		const response = await send({
			url: `${apiUrl}/v1/text-to-speech/${encodeURIComponent(request.voice)}?output_format=mp3_44100_128`,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'xi-api-key': request.getSecret('apiKeySecret') ?? '',
			},
			body: JSON.stringify({
				text: request.text,
				model_id: str(request.config, 'model'),
				voice_settings: voiceSettings(request.config),
			}),
		});
		return mp3(response);
	},
};
