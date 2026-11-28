/**
 * Shared contract between providers (which produce audio), the synthesizer
 * pipeline and the vault audio cache.
 */

/** Audio bytes in a container that an `HTMLAudioElement` can play directly. */
export interface PlayableAudio {
	data: ArrayBuffer;
	/** File extension without the dot; also the cache file extension. */
	ext: 'mp3' | 'wav';
	mimeType: string;
}

export interface CachedAudioRef {
	/** Playable URL (`DataAdapter.getResourcePath`); needs no release. */
	url: string;
}

export interface AudioCacheStats {
	files: number;
	bytes: number;
}

export interface AudioCache {
	/** Returns a playable URL on a hit and records the access for idle eviction. */
	get(key: string): Promise<CachedAudioRef | null>;
	/** Stores audio atomically (temp file + rename); no-op when the key exists. */
	put(key: string, audio: PlayableAudio): Promise<void>;
	getStats(): Promise<AudioCacheStats>;
	/** Deletes every cached audio file and leftover temp file; returns the audio count. */
	clear(): Promise<number>;
	/**
	 * Deletes entries not used on any device for longer than `maxIdleMs`
	 * (last use = newest of file mtime and every device's access record).
	 * Returns the number of deleted audio files.
	 */
	evictIdle(maxIdleMs: number, now?: number): Promise<number>;
	/** Persists pending access records (debounced writes; also called on unload). */
	flush(): Promise<void>;
}

/** SHA-256 hex of `JSON.stringify(parts)`; providers build `parts` (text included). */
export async function hashCacheParts(parts: readonly unknown[]): Promise<string> {
	const payload = new TextEncoder().encode(JSON.stringify(parts));
	const digest = await crypto.subtle.digest('SHA-256', payload);

	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
