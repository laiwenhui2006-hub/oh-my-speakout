/** Audio for one playback segment. */
export interface SegmentAudio {
	url: string;
	/** Revokes object URLs; no-op for cached resource paths. */
	release(): void;
}

/**
 * Remote speech pipeline for the selected provider: cache lookup, provider
 * request, cache write. Created by the provider module; consumed by the player.
 */
export interface SegmentSynthesizer {
	readonly engineId: string;
	readonly label: string;
	/** Maximum characters per `load()`; the player splits longer sentences to fit. */
	readonly maxChars: number;
	/** Cache-only lookup; never makes a network request. */
	lookupCached(text: string, language: string): Promise<SegmentAudio | null>;
	/**
	 * Cache hit, or provider request plus cache write. Rejects with an `Error`
	 * whose message is user-presentable. Identical concurrent loads share one request.
	 */
	load(text: string, language: string, signal: AbortSignal): Promise<SegmentAudio>;
}

/** Returns null when the selected engine is the browser (Web Speech) engine. */
export type SynthesizerSource = () => SegmentSynthesizer | null;

/** The part of the player that plugin wiring and the settings tab use. */
export interface PlaybackController {
	/** Speaks a short sample with the current engine and voice. */
	preview(text: string): void;
	stop(): void;
	dispose(): void;
}
