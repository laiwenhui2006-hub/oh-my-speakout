// Adapted from Aloud TTS (MIT) https://github.com/adrianlyjak/obsidian-aloud-tts @0bd97a4 packages/open-tts/src/models/gemini.ts
// Adapted from Aloud TTS (MIT) https://github.com/adrianlyjak/obsidian-aloud-tts @0bd97a4 packages/ui/src/components/settings/providers/provider-gemini.tsx
import { isRecord } from '../guards';
import { base64, instructions, model, secret, send, str, wav } from './common';
import type { SpeechProvider, VoiceOption } from './types';

const GEMINI_VOICES: readonly [string, string][] = [
	['Zephyr', 'Bright'],
	['Puck', 'Upbeat'],
	['Charon', 'Informative'],
	['Kore', 'Firm'],
	['Fenrir', 'Excitable'],
	['Leda', 'Youthful'],
	['Orus', 'Firm'],
	['Aoede', 'Breezy'],
	['Callirrhoe', 'Easy-going'],
	['Autonoe', 'Bright'],
	['Enceladus', 'Breathy'],
	['Iapetus', 'Clear'],
	['Umbriel', 'Easy-going'],
	['Algieba', 'Smooth'],
	['Despina', 'Smooth'],
	['Erinome', 'Clear'],
	['Algenib', 'Gravelly'],
	['Rasalgethi', 'Informative'],
	['Laomedeia', 'Upbeat'],
	['Achernar', 'Soft'],
	['Alnilam', 'Firm'],
	['Schedar', 'Even'],
	['Gacrux', 'Mature'],
	['Pulcherrima', 'Forward'],
	['Achird', 'Friendly'],
	['Zubenelgenubi', 'Casual'],
	['Vindemiatrix', 'Gentle'],
	['Sadachbia', 'Lively'],
	['Sadaltager', 'Knowledgeable'],
	['Sulafat', 'Warm'],
];

function geminiVoices(): VoiceOption[] {
	return GEMINI_VOICES.map(([id, description]) => ({ id, name: id, lang: 'Gemini', description }));
}

export const gemini: SpeechProvider = {
	id: 'gemini',
	label: 'Gemini',
	description: 'Marked text is sent to Google Gemini for speech generation.',
	maxInputChars: 4000,
	defaultVoice: 'Kore',
	fields: [
		secret(),
		model('gemini-2.5-flash-preview-tts', ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts']),
		instructions,
	],
	listVoices: async () => geminiVoices(),
	cacheParts: (input, voice, config) => [
		'v2', 'gemini', str(config, 'model'), str(config, 'instructions'), voice, input,
	],
	async synthesize(request) {
		const style = str(request.config, 'instructions');
		let prompt = 'Read aloud only the final content that is prefixed with "Content: ". Do not read any other text. Do not read the "Content: " prefix.';
		if (style) {
			prompt += `\n\nStyle the voice according to the following instructions:\n<instructions>\n    ${style}\n</instructions>`;
		}
		prompt += `\n\nContent: ${request.text}`;
		const response = await send({
			url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(str(request.config, 'model'))}:generateContent`,
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-goog-api-key': request.getSecret('apiKeySecret') ?? '',
			},
			body: JSON.stringify({
				contents: [{ role: 'user', parts: [{ text: prompt }] }],
				generationConfig: {
					responseModalities: ['AUDIO'],
					speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: request.voice } } },
				},
			}),
		});
		const body: unknown = response.json;
		const candidate: unknown = isRecord(body) && Array.isArray(body.candidates) ? body.candidates[0] : null;
		const content: unknown = isRecord(candidate) ? candidate.content : null;
		const part: unknown = isRecord(content) && Array.isArray(content.parts) ? content.parts[0] : null;
		const audio: unknown = isRecord(part) ? part.inlineData : null;
		if (!isRecord(audio) || typeof audio.data !== 'string' || !audio.data) {
			throw new Error('Gemini response missing audio');
		}
		const rateMatch = typeof audio.mimeType === 'string' ? /rate=(\d+)/i.exec(audio.mimeType) : null;
		const rate = rateMatch?.[1] ? Number(rateMatch[1]) : 24000;
		return { data: wav(base64(audio.data), rate), ext: 'wav', mimeType: 'audio/wav' };
	},
};
