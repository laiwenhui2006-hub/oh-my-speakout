import { Notice, requestUrl, type RequestUrlResponse } from 'obsidian';
import { debugLog, getTextDebugInfo } from '../logger';
import {
	OPENAI_AUDIO_FORMAT,
	getOpenAISpeechCacheKey,
	type OpenAISpeechCache,
	type OpenAISpeechParams,
} from './openai-cache';
import {
	SpeechEngine,
	type SpeechEngineCallbacks,
	type SpeechEngineSpeakOptions,
	type SpeechVoiceOption,
} from './types';

export const OPENAI_ENGINE_ID = 'openai';
export const OPENAI_DEFAULT_BASE_URL = 'https://api.openai.com/v1';
export const OPENAI_DEFAULT_MODEL = 'gpt-4o-mini-tts';
/** `SpeechModel` values accepted by `POST /audio/speech` (OpenAI API reference, checked 2026-11-28). */
export const OPENAI_SPEECH_MODELS: readonly string[] = [
	'gpt-4o-mini-tts',
	'gpt-4o-mini-tts-2025-12-15',
	'tts-1',
	'tts-1-hd',
];
export const OPENAI_DEFAULT_VOICE = 'alloy';
/** Documented `input` limit of `POST /audio/speech`. */
export const OPENAI_MAX_INPUT_CHARS = 4096;
export const OPENAI_MIN_SPEED = 0.25;
export const OPENAI_MAX_SPEED = 4;

/** Built-in voices documented for `POST /audio/speech`. */
const OPENAI_VOICES = [
	'alloy', 'ash', 'ballad', 'cedar', 'coral', 'echo', 'fable',
	'marin', 'nova', 'onyx', 'sage', 'shimmer', 'verse',
];

export interface OpenAIEngineConfig {
	baseUrl: string;
	instructions: string;
	model: string;
	speed: number;
}

export interface OpenAIEngineDeps {
	cache: OpenAISpeechCache;
	getApiKey: () => string | null;
	getConfig: () => OpenAIEngineConfig;
}

/**
 * Speaks through an OpenAI-compatible `/audio/speech` endpoint. Audio is
 * cached per text and voice settings; a cached entry is played without any
 * request. Any failure falls back to the system (browser) engine.
 */
export class OpenAISpeechEngine extends SpeechEngine {
	readonly id: string = OPENAI_ENGINE_ID;
	readonly label: string = 'OpenAI';

	private audio: HTMLAudioElement | null = null;
	private objectUrl: string | null = null;
	private playbackId = 0;
	private readonly inflight = new Map<string, Promise<ArrayBuffer>>();

	constructor(
		private readonly deps: OpenAIEngineDeps,
		private readonly fallback: SpeechEngine,
	) {
		super();
	}

	dispose() {
		this.stop();
		this.fallback.dispose();
	}

	isAvailable(): boolean {
		return true;
	}

	listVoices(): Promise<SpeechVoiceOption[]> {
		return Promise.resolve(OPENAI_VOICES.map((voice) => ({
			description: '',
			engineId: this.id,
			engineLabel: this.label,
			id: voice,
			lang: 'OpenAI',
			name: voice,
		})));
	}

	speak(
		text: string,
		options: SpeechEngineSpeakOptions,
		callbacks: SpeechEngineCallbacks,
	) {
		this.stop();
		const playbackId = this.playbackId;

		this.speakAsync(text, options, callbacks, playbackId).catch((error: unknown) => {
			if (playbackId !== this.playbackId) {
				return;
			}

			this.releaseAudio();
			const reason = error instanceof Error ? error.message : String(error);
			debugLog('OpenAI speech failed; falling back to system voice.', { reason });
			new Notice(`OpenAI speech failed (${reason}). Using system voice.`);
			this.fallback.speak(
				text,
				{ language: options.language, voiceEngineId: '', voiceId: '' },
				callbacks,
			);
		});
	}

	stop() {
		this.playbackId++;
		this.releaseAudio();
		this.fallback.stop();
	}

	private async speakAsync(
		text: string,
		options: SpeechEngineSpeakOptions,
		callbacks: SpeechEngineCallbacks,
		playbackId: number,
	) {
		const config = this.deps.getConfig();
		const params: OpenAISpeechParams = {
			instructions: config.instructions,
			model: config.model,
			speed: config.speed,
			text,
			voice: options.voiceEngineId === this.id && options.voiceId
				? options.voiceId
				: OPENAI_DEFAULT_VOICE,
		};
		const key = await getOpenAISpeechCacheKey(params);
		const cachedPath = await this.deps.cache.getResourcePath(key);

		if (playbackId !== this.playbackId) {
			return;
		}

		if (cachedPath !== null) {
			debugLog('Playing cached OpenAI speech.', { key, ...getTextDebugInfo(text) });
			await this.play(cachedPath, null, callbacks, playbackId);
			return;
		}

		if (Array.from(text).length > OPENAI_MAX_INPUT_CHARS) {
			throw new Error(`text exceeds ${OPENAI_MAX_INPUT_CHARS} characters`);
		}

		const apiKey = this.deps.getApiKey();
		if (!apiKey) {
			throw new Error('API key is not configured');
		}

		const audio = await this.requestOnce(key, params, config.baseUrl, apiKey);
		if (playbackId !== this.playbackId) {
			return;
		}

		const objectUrl = URL.createObjectURL(new Blob([audio], { type: 'audio/mpeg' }));
		await this.play(objectUrl, objectUrl, callbacks, playbackId);
	}

	/** Shares one request (and one charge) between repeated clicks on the same text. */
	private requestOnce(
		key: string,
		params: OpenAISpeechParams,
		baseUrl: string,
		apiKey: string,
	): Promise<ArrayBuffer> {
		const pending = this.inflight.get(key);
		if (pending) {
			return pending;
		}

		const request = (async () => {
			try {
				const audio = await requestSpeech(params, baseUrl, apiKey);
				try {
					await this.deps.cache.put(key, audio);
					debugLog('Cached OpenAI speech.', { key, bytes: audio.byteLength });
				} catch (error) {
					// Playback does not depend on the cache write.
					console.warn('[Speak Out] Failed to cache OpenAI speech.', error);
				}
				return audio;
			} finally {
				this.inflight.delete(key);
			}
		})();
		this.inflight.set(key, request);
		return request;
	}

	private async play(
		src: string,
		objectUrl: string | null,
		callbacks: SpeechEngineCallbacks,
		playbackId: number,
	) {
		const audio = new Audio(src);
		this.audio = audio;
		this.objectUrl = objectUrl;

		let started = false;
		audio.onended = () => {
			if (this.audio === audio) {
				this.releaseAudio();
			}
			callbacks.onEnd();
		};
		audio.onerror = () => {
			// Errors before playback starts reject `play()` and trigger the fallback.
			if (started && this.audio === audio) {
				this.releaseAudio();
				callbacks.onError();
			}
		};

		await audio.play();
		started = true;
		debugLog('OpenAI speech playback started.', { playbackId });
	}

	private releaseAudio() {
		const audio = this.audio;
		this.audio = null;

		if (audio !== null) {
			audio.onended = null;
			audio.onerror = null;
			audio.pause();
			audio.removeAttribute('src');
			audio.load();
		}

		if (this.objectUrl !== null) {
			URL.revokeObjectURL(this.objectUrl);
			this.objectUrl = null;
		}
	}
}

async function requestSpeech(
	params: OpenAISpeechParams,
	baseUrl: string,
	apiKey: string,
): Promise<ArrayBuffer> {
	const body: Record<string, unknown> = {
		input: params.text,
		model: params.model,
		response_format: OPENAI_AUDIO_FORMAT,
		voice: params.voice,
	};
	if (params.instructions) {
		body.instructions = params.instructions;
	}
	if (params.speed !== 1) {
		body.speed = params.speed;
	}

	debugLog('Requesting OpenAI speech.', {
		model: params.model,
		voice: params.voice,
		...getTextDebugInfo(params.text),
	});
	const response = await requestUrl({
		body: JSON.stringify(body),
		contentType: 'application/json',
		headers: { Authorization: `Bearer ${apiKey}` },
		method: 'POST',
		throw: false,
		url: `${baseUrl}/audio/speech`,
	});

	if (response.status >= 400) {
		throw new Error(`HTTP ${response.status}: ${getErrorMessage(response)}`);
	}

	const contentType = getHeader(response, 'content-type');
	if (contentType && !/^(audio\/|application\/octet-stream)/i.test(contentType)) {
		throw new Error(`unexpected response type ${contentType}`);
	}

	const audio = response.arrayBuffer;
	if (audio.byteLength === 0) {
		throw new Error('empty audio response');
	}

	return audio;
}

function getErrorMessage(response: RequestUrlResponse): string {
	try {
		const payload: unknown = response.json;
		if (typeof payload === 'object' && payload !== null && 'error' in payload) {
			const { error } = payload;
			if (typeof error === 'object' && error !== null && 'message' in error) {
				const { message } = error;
				if (typeof message === 'string' && message) {
					return message;
				}
			}
		}
	} catch {
		// Non-JSON error body; fall through to the raw text.
	}

	return response.text.slice(0, 200) || 'request failed';
}

function getHeader(response: RequestUrlResponse, name: string): string | null {
	for (const [key, value] of Object.entries(response.headers)) {
		if (key.toLowerCase() === name) {
			return value;
		}
	}

	return null;
}
