import { hashCacheParts, type AudioCache, type PlayableAudio } from '../cache/types';
import type { SegmentAudio, SegmentSynthesizer } from '../playback/types';
import type { SpeakOutSettings } from '../settings';
import { getProvider } from './registry';
import type { ProviderConfig, SpeechProvider } from './types';

function abortError(): DOMException {
	return new DOMException('Speech request aborted', 'AbortError');
}

/**
 * Same visible words → same request and cache entry, wherever the text came
 * from (note, selection, Live Preview or reading-view marker).
 */
export function normalizeSpeechText(text: string): string {
	return text.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

function withAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
	if (signal.aborted) {
		return Promise.reject(abortError());
	}
	return new Promise((resolve, reject) => {
		const abort = () => {
			signal.removeEventListener('abort', abort);
			reject(abortError());
		};
		signal.addEventListener('abort', abort, { once: true });
		promise.then(
			(value) => {
				signal.removeEventListener('abort', abort);
				resolve(value);
			},
			(error: unknown) => {
				signal.removeEventListener('abort', abort);
				reject(error instanceof Error ? error : new Error(String(error)));
			},
		);
	});
}

function cachedAudio(url: string): SegmentAudio {
	return { url, release() {} };
}

function validate(
	provider: SpeechProvider,
	config: ProviderConfig,
	getSecret: (key: string) => string | null,
	text: string,
): void {
	if (text.length > provider.maxInputChars) {
		throw new Error(`Text exceeds ${provider.label}'s ${provider.maxInputChars} character limit.`);
	}
	for (const field of provider.fields) {
		if (!field.required) {
			continue;
		}
		if (field.type === 'secret' && !getSecret(field.key)?.trim()) {
			throw new Error(`${provider.label} API key is missing (${field.name}).`);
		}
		const value = config[field.key];
		if (field.type !== 'secret' && (typeof value !== 'string' || !value.trim())) {
			throw new Error(`${provider.label}: ${field.name} is required.`);
		}
	}
}

export function createSynthesizerFactory(
	deps: { cache: AudioCache; getSecret: (secretName: string) => string | null },
): (settings: SpeakOutSettings) => SegmentSynthesizer | null {
	// Share only the synthesis work: each caller owns its own playback URL and cancellation.
	const pending = new Map<string, Promise<SegmentAudio | PlayableAudio>>();
	return (settings) => {
		const provider = getProvider(settings.speechEngineId);
		if (!provider) {
			return null;
		}
		const config = { ...settings.providerConfigs[provider.id] };
		const voice = settings.voiceIds[provider.id] || provider.defaultVoice;
		const resolveSecret = (key: string) => {
			const name = config[key];
			return typeof name === 'string' && name ? deps.getSecret(name) : null;
		};
		const keyFor = (text: string, language: string) =>
			hashCacheParts(provider.cacheParts(text, voice, config, language));

		return {
			engineId: provider.id,
			label: provider.label,
			maxChars: provider.maxInputChars,
			lookupCached: async (text, language) => {
				const key = await keyFor(text, language);
				const hit = await deps.cache.get(key);
				return hit ? cachedAudio(hit.url) : null;
			},
			load: async (input, language, signal) => {
				if (signal.aborted) {
					throw abortError();
				}
				const text = normalizeSpeechText(input);
				const parts = provider.cacheParts(text, voice, config, language);
				const identity = JSON.stringify([provider.id, parts]);
				let work = pending.get(identity);
				if (!work) {
					work = (async (): Promise<SegmentAudio | PlayableAudio> => {
						const key = await hashCacheParts(parts);
						const hit = await deps.cache.get(key);
						if (hit) {
							return cachedAudio(hit.url);
						}
						validate(provider, config, resolveSecret, text);
						const audio = await provider.synthesize({
							text,
							language,
							voice,
							config,
							getSecret: resolveSecret,
							signal: new AbortController().signal,
						});
						try {
							await deps.cache.put(key, audio);
						} catch (error) {
							console.warn('Could not cache speech audio', error);
						}
						return audio;
					})();
					pending.set(identity, work);
					const active = work;
					const clear = () => {
						if (pending.get(identity) === active) {
							pending.delete(identity);
						}
					};
					void active.then(clear, clear);
				}
				const result = await withAbort(work, signal);
				if ('url' in result) {
					return result;
				}
				const url = URL.createObjectURL(new Blob([result.data], { type: result.mimeType }));
				return { url, release: () => URL.revokeObjectURL(url) };
			},
		};
	};
}
