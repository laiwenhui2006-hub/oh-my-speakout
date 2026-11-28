// Adapted from Aloud TTS (MIT) https://github.com/adrianlyjak/obsidian-aloud-tts @0bd97a4 packages/open-tts/src/models/azure.ts
import { isRecord } from '../guards';
import { mp3, secret, send, str, text, voices } from './common';
import type { SpeechProvider, VoiceOption } from './types';

const defaultVoices = [
	'en-US-JennyNeural',
	'en-US-GuyNeural',
	'en-GB-SoniaNeural',
	'zh-CN-XiaoxiaoNeural',
];

function localeFor(voice: string, language: string): string {
	return language || voice.split('-').slice(0, 2).join('-') || 'en-US';
}

function escapeXml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

function mapVoice(value: unknown): VoiceOption | null {
	if (!isRecord(value) || typeof value.ShortName !== 'string' || !value.ShortName.trim()) {
		return null;
	}
	return {
		id: value.ShortName,
		name: typeof value.DisplayName === 'string' && value.DisplayName.trim() ? value.DisplayName : value.ShortName,
		lang: typeof value.Locale === 'string' && value.Locale.trim() ? value.Locale : 'Azure',
		description: typeof value.Gender === 'string' ? value.Gender : '',
	};
}

export const azure: SpeechProvider = {
	id: 'azure',
	label: 'Azure',
	description: 'Marked text is sent to Microsoft Azure for speech generation.',
	maxInputChars: 5000,
	defaultVoice: 'en-US-JennyNeural',
	fields: [
		secret(),
		text('region', 'Region', '', true),
	],
	async listVoices(config, getSecret) {
		const key = getSecret('apiKeySecret');
		const region = str(config, 'region');
		if (!key?.trim() || !region.trim()) {
			return voices(defaultVoices, 'Azure');
		}
		const response = await send({
			url: `https://${region}.tts.speech.microsoft.com/cognitiveservices/voices/list`,
			method: 'GET',
			headers: {
				'Ocp-Apim-Subscription-Key': key,
			},
		});
		const data: unknown = response.json;
		if (!Array.isArray(data)) {
			throw new Error('Invalid Azure voices response');
		}
		const result: VoiceOption[] = [];
		for (const item of data) {
			const voice = mapVoice(item);
			if (voice) {
				result.push(voice);
			}
		}
		return result;
	},
	cacheParts(input, voice, config, language) {
		return ['v2', 'azure', str(config, 'region'), localeFor(voice, language), voice, input];
	},
	async synthesize(request) {
		if (!request.voice) {
			throw new Error('Voice is required for Azure TTS');
		}
		const locale = escapeXml(localeFor(request.voice, request.language));
		const ssml = `<speak version='1.0' xml:lang='${locale}'><voice xml:lang='${locale}' name='${escapeXml(request.voice)}'>${escapeXml(request.text)}</voice></speak>`;
		const response = await send({
			url: `https://${str(request.config, 'region')}.tts.speech.microsoft.com/cognitiveservices/v1`,
			method: 'POST',
			headers: {
				'Ocp-Apim-Subscription-Key': request.getSecret('apiKeySecret') ?? '',
				'Content-Type': 'application/ssml+xml',
				'X-Microsoft-OutputFormat': 'audio-24khz-96kbitrate-mono-mp3',
			},
			body: ssml,
		});
		return mp3(response);
	},
};
