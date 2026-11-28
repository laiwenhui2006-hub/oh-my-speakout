import { requestUrl, type RequestUrlParam, type RequestUrlResponse } from 'obsidian';
import { isRecord } from '../guards';
import type { PlayableAudio } from '../cache/types';
import type { ProviderConfig, ProviderField, VoiceOption } from './types';

export function secret(key = 'apiKeySecret', name = 'API key'): ProviderField {
	return {
		key,
		name,
		desc: 'Select a secret from Obsidian secret storage.',
		type: 'secret',
		default: '',
		required: true,
	};
}

export function text(key: string, name: string, value = '', required = false): ProviderField {
	return { key, name, desc: '', type: 'text', default: value, required };
}

export function model(value: string, options: string[]): ProviderField {
	return {
		key: 'model',
		name: 'Model',
		desc: '',
		type: 'select',
		default: value,
		options: options.map((item) => ({ value: item, label: item })),
		allowCustom: true,
	};
}

export const speed: ProviderField = {
	key: 'speed',
	name: 'Speed',
	desc: '',
	type: 'number',
	default: 1,
	min: 0.25,
	max: 4,
	step: 0.05,
};

export const instructions: ProviderField = {
	key: 'instructions',
	name: 'Instructions',
	desc: '',
	type: 'textarea',
	default: '',
};

export function str(config: ProviderConfig, key: string): string {
	const value = config[key];
	return typeof value === 'string' ? value : '';
}

export function num(config: ProviderConfig, key: string): number {
	const value = config[key];
	return typeof value === 'number' ? value : 1;
}

export function voices(ids: string[], lang = ''): VoiceOption[] {
	return ids.map((id) => ({ id, name: id, lang, description: '' }));
}

export async function send(params: RequestUrlParam): Promise<RequestUrlResponse> {
	const response = await requestUrl({ ...params, throw: false });
	if (response.status >= 300) {
		let message = '';
		try {
			const body: unknown = response.json;
			if (isRecord(body)) {
				if (isRecord(body.error) && typeof body.error.message === 'string') {
					message = body.error.message;
				} else if (typeof body.message === 'string') {
					message = body.message;
				} else if (isRecord(body.detail) && typeof body.detail.message === 'string') {
					message = body.detail.message;
				} else if (typeof body.detail === 'string') {
					message = body.detail;
				} else if (isRecord(body.fault) && typeof body.fault.faultstring === 'string') {
					message = body.fault.faultstring;
				}
			}
		} catch {
			// Servers may return plain text rather than JSON.
		}
		throw new Error(`HTTP ${response.status}: ${message || response.text.slice(0, 200) || 'request failed'}`);
	}
	return response;
}

export function mp3(response: RequestUrlResponse, validateType = false): PlayableAudio {
	const type = Object.entries(response.headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1];
	if (validateType && type && !/^(audio\/|application\/octet-stream)/i.test(type)) {
		throw new Error(`unexpected response type ${type}`);
	}
	if (!response.arrayBuffer.byteLength) {
		throw new Error('empty audio response');
	}
	return { data: response.arrayBuffer, ext: 'mp3', mimeType: 'audio/mpeg' };
}

export function base64(value: string): ArrayBuffer {
	const decoded = atob(value);
	const bytes = new Uint8Array(decoded.length);
	for (let i = 0; i < decoded.length; i++) {
		bytes[i] = decoded.charCodeAt(i);
	}
	return bytes.buffer;
}

/** Wrap mono 16-bit little-endian PCM in the standard 44-byte WAV header. */
export function wav(pcm: ArrayBuffer, sampleRate: number): ArrayBuffer {
	const output = new ArrayBuffer(44 + pcm.byteLength);
	const view = new DataView(output);
	const put = (offset: number, value: string) => {
		for (let i = 0; i < value.length; i++) {
			view.setUint8(offset + i, value.charCodeAt(i));
		}
	};
	put(0, 'RIFF');
	view.setUint32(4, 36 + pcm.byteLength, true);
	put(8, 'WAVE');
	put(12, 'fmt ');
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	put(36, 'data');
	view.setUint32(40, pcm.byteLength, true);
	new Uint8Array(output, 44).set(new Uint8Array(pcm));
	return output;
}
