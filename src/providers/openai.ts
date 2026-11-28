// Adapted from Aloud TTS (MIT) https://github.com/adrianlyjak/obsidian-aloud-tts @0bd97a4 packages/open-tts/src/models/openai.ts
import type { PlayableAudio } from '../cache/types';
import { instructions, model, mp3, num, secret, send, speed, str, text, voices, wav } from './common';
import type { SpeechProvider, SynthesisRequest } from './types';

const OPENAI_VOICES = [
	'alloy', 'ash', 'ballad', 'cedar', 'coral', 'echo', 'fable',
	'marin', 'nova', 'onyx', 'sage', 'shimmer', 'verse',
];

export async function synthesizeOpenAI(request: SynthesisRequest, compatible = false): Promise<PlayableAudio> {
	const format = compatible ? str(request.config, 'responseFormat') || 'mp3' : 'mp3';
	const body: Record<string, string | number> = {
		model: str(request.config, 'model'),
		voice: request.voice,
		input: request.text,
		speed: num(request.config, 'speed'),
		response_format: format,
	};
	const style = str(request.config, 'instructions');
	if (!compatible && style) {
		body.instructions = style;
	}
	const key = request.getSecret('apiKeySecret');
	const response = await send({
		url: `${str(request.config, 'baseUrl')}/audio/speech`,
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			...(key ? { Authorization: `Bearer ${key}` } : {}),
		},
		body: JSON.stringify(body),
	});
	if (format === 'mp3') {
		return mp3(response, true);
	}
	if (!response.arrayBuffer.byteLength) {
		throw new Error('empty audio response');
	}
	if (format === 'pcm') {
		return { data: wav(response.arrayBuffer, 24000), ext: 'wav', mimeType: 'audio/wav' };
	}
	if (format === 'wav') {
		return { data: response.arrayBuffer, ext: 'wav', mimeType: 'audio/wav' };
	}
	throw new Error(`Unsupported audio format: ${format}`);
}

export const openai: SpeechProvider = {
	id: 'openai',
	label: 'OpenAI',
	description: 'Marked text is sent to OpenAI for speech generation.',
	maxInputChars: 4096,
	defaultVoice: 'alloy',
	fields: [
		secret(),
		text('baseUrl', 'Base URL', 'https://api.openai.com/v1'),
		model('gpt-4o-mini-tts', ['gpt-4o-mini-tts', 'gpt-4o-mini-tts-2025-12-15', 'tts-1', 'tts-1-hd']),
		instructions,
		speed,
	],
	listVoices: async () => voices(OPENAI_VOICES, 'OpenAI'),
	cacheParts: (input, voice, config) => [
		'v1', 'mp3', str(config, 'model'), voice, str(config, 'instructions'), num(config, 'speed'), input,
	],
	synthesize: (request) => synthesizeOpenAI(request),
};
