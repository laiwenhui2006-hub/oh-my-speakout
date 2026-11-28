// Adapted from Aloud TTS (MIT) https://github.com/adrianlyjak/obsidian-aloud-tts @0bd97a4 packages/open-tts/src/models/polly.ts
import { isRecord } from '../guards';
import { model, mp3, secret, send, str, text } from './common';
import type { SpeechProvider, VoiceOption } from './types';

const encoder = new TextEncoder();

function hex(data: ArrayBuffer): string {
	return Array.from(new Uint8Array(data), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256(data: string): Promise<string> {
	return hex(await crypto.subtle.digest('SHA-256', encoder.encode(data)));
}

async function hmac(key: BufferSource, data: string): Promise<ArrayBuffer> {
	const imported = await crypto.subtle.importKey(
		'raw',
		key,
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign'],
	);
	return crypto.subtle.sign('HMAC', imported, encoder.encode(data));
}

/**
 * SigV4 signs the canonical method, path, query, headers and payload hash.
 * The HMAC key is derived in sequence from the date, region and Polly service.
 */
async function signRequest(
	region: string,
	accessKey: string,
	secretKey: string,
	method: 'GET' | 'POST',
	path: string,
	query: string,
	body: string,
	now: Date,
): Promise<Record<string, string>> {
	const date = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
	const day = date.slice(0, 8);
	const host = `polly.${region}.amazonaws.com`;
	const payload = await sha256(body);
	const headers: Record<string, string> = {
		host,
		'x-amz-content-sha256': payload,
		'x-amz-date': date,
	};
	if (method === 'POST') {
		headers['content-type'] = 'application/json';
	}

	const names = Object.keys(headers).sort();
	const signedHeaders = names.join(';');
	const canonicalHeaders = names.map((name) => `${name}:${headers[name] ?? ''}\n`).join('');
	const canonical = `${method}\n${path}\n${query}\n${canonicalHeaders}\n${signedHeaders}\n${payload}`;
	const scope = `${day}/${region}/polly/aws4_request`;
	const signingText = `AWS4-HMAC-SHA256\n${date}\n${scope}\n${await sha256(canonical)}`;
	const dateKey = await hmac(encoder.encode(`AWS4${secretKey}`), day);
	const regionKey = await hmac(dateKey, region);
	const serviceKey = await hmac(regionKey, 'polly');
	const signingKey = await hmac(serviceKey, 'aws4_request');
	const signature = hex(await hmac(signingKey, signingText));
	headers.authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
	return headers;
}

export async function signPollyRequest(
	region: string,
	accessKey: string,
	secretKey: string,
	body: string,
	now = new Date(),
): Promise<Record<string, string>> {
	return signRequest(region, accessKey, secretKey, 'POST', '/v1/speech', '', body, now);
}

export const polly: SpeechProvider = {
	id: 'polly',
	label: 'AWS Polly',
	description: 'Marked text is sent to AWS Polly for speech generation.',
	maxInputChars: 3000,
	defaultVoice: 'Joanna',
	fields: [
		secret('accessKeyIdSecret', 'AWS access key ID'),
		secret('secretAccessKeySecret', 'AWS secret access key'),
		text('region', 'AWS region', 'us-east-1', true),
		model('neural', ['neural', 'standard', 'generative', 'long-form']),
	],
	async listVoices(config, getSecret) {
		const accessKey = getSecret('accessKeyIdSecret');
		const secretKey = getSecret('secretAccessKeySecret');
		const region = str(config, 'region');
		if (!accessKey || !secretKey || !region) {
			return [];
		}

		const result: VoiceOption[] = [];
		const seenTokens = new Set<string>();
		let token = '';
		do {
			const encodedToken = encodeURIComponent(token).replace(
				/[!'()*]/g,
				(char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
			);
			const query = token ? `NextToken=${encodedToken}` : '';
			const headers = await signRequest(
				region, accessKey, secretKey, 'GET', '/v1/voices', query, '', new Date(),
			);
			const response = await send({
				url: `https://polly.${region}.amazonaws.com/v1/voices${query ? `?${query}` : ''}`,
				method: 'GET',
				headers,
			});
			const body: unknown = response.json;
			if (!isRecord(body) || (body.Voices !== undefined && !Array.isArray(body.Voices))) {
				throw new Error('Invalid AWS Polly voice list response');
			}
			const items: unknown[] = Array.isArray(body.Voices) ? body.Voices : [];
			for (const item of items) {
				if (!isRecord(item) || typeof item.Id !== 'string' || !item.Id) {
					continue;
				}
				const engines = Array.isArray(item.SupportedEngines)
					? item.SupportedEngines.filter((engine): engine is string => typeof engine === 'string')
					: [];
				const languageName = typeof item.LanguageName === 'string' ? item.LanguageName : '';
				result.push({
					id: item.Id,
					name: typeof item.Name === 'string' && item.Name ? item.Name : item.Id,
					lang: typeof item.LanguageCode === 'string' ? item.LanguageCode : languageName,
					description: [languageName, engines.join(', ')].filter(Boolean).join(' — '),
				});
			}
			token = typeof body.NextToken === 'string' ? body.NextToken : '';
			if (token && seenTokens.has(token)) {
				throw new Error('AWS Polly returned a repeated voice list token');
			}
			if (token) {
				seenTokens.add(token);
			}
		} while (token);
		return result;
	},
	cacheParts: (input, voice, config) => [
		'v2', 'polly', str(config, 'region'), str(config, 'model'), voice, input,
	],
	async synthesize(request) {
		if (!request.voice) {
			throw new Error('Voice is required for AWS Polly');
		}
		const region = str(request.config, 'region');
		const body = JSON.stringify({
			Text: request.text,
			OutputFormat: 'mp3',
			VoiceId: request.voice,
			Engine: str(request.config, 'model'),
		});
		const headers = await signPollyRequest(
			region,
			request.getSecret('accessKeyIdSecret') ?? '',
			request.getSecret('secretAccessKeySecret') ?? '',
			body,
		);
		return mp3(await send({
			url: `https://polly.${region}.amazonaws.com/v1/speech`,
			method: 'POST',
			headers,
			body,
		}));
	},
};
