import type { PlayableAudio } from '../cache/types';

/** A voice offered by an engine (browser or remote provider). */
export interface VoiceOption {
	id: string;
	name: string;
	/** BCP 47 tag, or a free-form group label such as the provider name. */
	lang: string;
	description: string;
}

/** Persisted per-provider settings; secret fields hold SecretStorage names, never keys. */
export type ProviderConfig = Record<string, string | number>;

export interface ProviderFieldOption {
	value: string;
	label: string;
}

/** Declarative setting rendered by the generic provider settings UI. */
export interface ProviderField {
	key: string;
	name: string;
	desc: string;
	type: 'text' | 'secret' | 'textarea' | 'number' | 'select';
	default: string | number;
	/** `select` only. */
	options?: readonly ProviderFieldOption[];
	/** `select` only: also accept a typed value not in `options`. */
	allowCustom?: boolean;
	/** `number` only. */
	min?: number;
	max?: number;
	step?: number;
	/** Synthesis fails with a clear message when a required field is empty. */
	required?: boolean;
}

export interface SynthesisRequest {
	text: string;
	voice: string;
	/** Marker language or default language; may be empty. */
	language: string;
	config: ProviderConfig;
	/** Resolves a `secret` field (by field key) to its SecretStorage value. */
	getSecret: (fieldKey: string) => string | null;
	signal: AbortSignal;
}

export interface SpeechProvider {
	readonly id: string;
	readonly label: string;
	readonly description: string;
	/** Maximum characters per synthesis request. */
	readonly maxInputChars: number;
	readonly defaultVoice: string;
	readonly fields: readonly ProviderField[];
	/** Static or fetched voice list; may be empty when voices are free text. */
	listVoices(config: ProviderConfig, getSecret: (fieldKey: string) => string | null): Promise<VoiceOption[]>;
	/**
	 * Every input that changes the generated audio, text included; never secrets.
	 * Include `language` only when the provider sends it (OpenAI must not: legacy keys).
	 */
	cacheParts(text: string, voice: string, config: ProviderConfig, language: string): unknown[];
	synthesize(request: SynthesisRequest): Promise<PlayableAudio>;
}
