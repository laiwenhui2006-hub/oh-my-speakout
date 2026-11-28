import { normalizePath, type DataAdapter } from 'obsidian';

/** Audio format requested from the API and stored in the cache. */
export const OPENAI_AUDIO_FORMAT = 'mp3';
const OPENAI_AUDIO_EXTENSION = `.${OPENAI_AUDIO_FORMAT}`;
const CACHE_KEY_VERSION = 'v1';

/**
 * Every request field that changes the generated audio. The base URL and API
 * key are deliberately excluded so the cache survives proxy or key changes.
 */
export interface OpenAISpeechParams {
	instructions: string;
	model: string;
	speed: number;
	text: string;
	voice: string;
}

export interface OpenAISpeechCacheStats {
	bytes: number;
	files: number;
}

export async function getOpenAISpeechCacheKey(params: OpenAISpeechParams): Promise<string> {
	const payload = JSON.stringify([
		CACHE_KEY_VERSION,
		OPENAI_AUDIO_FORMAT,
		params.model,
		params.voice,
		params.instructions,
		params.speed,
		params.text,
	]);
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));

	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Stores generated speech as `<sha256>.mp3` files in a vault-relative folder,
 * so a synced vault reuses audio generated on another device.
 */
export class OpenAISpeechCache {
	constructor(
		private readonly adapter: DataAdapter,
		private readonly folder: string,
	) {}

	/** Returns a playable resource URL for a cached entry, or null on a miss. */
	async getResourcePath(key: string): Promise<string | null> {
		const path = this.getPath(key);

		if (!(await this.adapter.exists(path))) {
			return null;
		}

		return this.adapter.getResourcePath(path);
	}

	async put(key: string, audio: ArrayBuffer): Promise<void> {
		const path = this.getPath(key);

		if (await this.adapter.exists(path)) {
			return;
		}

		if (!(await this.adapter.exists(this.folder))) {
			await this.adapter.mkdir(this.folder);
		}

		// Write under a temporary name first so a reader never sees a partial file.
		const tempPath = `${path}.tmp`;
		await this.adapter.writeBinary(tempPath, audio);
		await this.adapter.rename(tempPath, path);
	}

	async getStats(): Promise<OpenAISpeechCacheStats> {
		const files = await this.listAudioFiles();
		let bytes = 0;

		for (const file of files) {
			bytes += (await this.adapter.stat(file))?.size ?? 0;
		}

		return { bytes, files: files.length };
	}

	/** Deletes cached audio and leftover temporary files; returns the audio count. */
	async clear(): Promise<number> {
		if (!(await this.adapter.exists(this.folder))) {
			return 0;
		}

		const { files } = await this.adapter.list(this.folder);
		let removed = 0;

		for (const file of files) {
			if (file.endsWith(OPENAI_AUDIO_EXTENSION)) {
				await this.adapter.remove(file);
				removed++;
			} else if (file.endsWith(`${OPENAI_AUDIO_EXTENSION}.tmp`)) {
				await this.adapter.remove(file);
			}
		}

		return removed;
	}

	private async listAudioFiles(): Promise<string[]> {
		if (!(await this.adapter.exists(this.folder))) {
			return [];
		}

		const { files } = await this.adapter.list(this.folder);
		return files.filter((file) => file.endsWith(OPENAI_AUDIO_EXTENSION));
	}

	private getPath(key: string): string {
		return normalizePath(`${this.folder}/${key}${OPENAI_AUDIO_EXTENSION}`);
	}
}
