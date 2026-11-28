// Adapted from Aloud TTS (MIT) https://github.com/adrianlyjak/obsidian-aloud-tts @0bd97a4 packages/open-tts/src/models/openai-like.ts
// Adapted from Aloud TTS (MIT) https://github.com/adrianlyjak/obsidian-aloud-tts @0bd97a4 packages/open-tts/src/models/openai.ts
import { num, secret, speed, str, text } from './common';
import { synthesizeOpenAI } from './openai';
import type { SpeechProvider } from './types';

export const openaiCompatible: SpeechProvider = {
	id: 'openai-compatible',
	label: 'OpenAI-compatible',
	description: 'Marked text is sent to the configured endpoint for speech generation.',
	maxInputChars: 4096,
	defaultVoice: '',
	fields: [
		{ ...secret(), required: false },
		text('baseUrl', 'Base URL', '', true),
		text('model', 'Model', '', true),
		{
			key: 'responseFormat',
			name: 'Audio format',
			desc: 'PCM responses are wrapped in WAV for playback.',
			type: 'select',
			default: 'mp3',
			options: [
				{ value: 'mp3', label: 'MP3' },
				{ value: 'wav', label: 'WAV' },
				{ value: 'pcm', label: 'PCM' },
			],
		},
		speed,
	],
	listVoices: async () => [],
	cacheParts: (input, voice, config) => [
		'v2', 'openai-compatible', str(config, 'baseUrl'), str(config, 'model'),
		str(config, 'responseFormat'), num(config, 'speed'), voice, input,
	],
	synthesize: (request) => synthesizeOpenAI(request, true),
};
