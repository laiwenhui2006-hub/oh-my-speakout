import { normalizePath, type App, type DataAdapter } from 'obsidian';
import { isRecord } from '../guards';
import type { AudioCache, AudioCacheStats, CachedAudioRef, PlayableAudio } from './types';

// Key predates the rename; keeping it lets a migrated vault keep this device's access record.
const DEVICE_KEY = 'speakout-openai-cache-device-id';
const DAY = 24 * 60 * 60 * 1000;
const FLUSH_DELAY = 60 * 1000;
const AUDIO_FILE = /\/([^/]+)\.(mp3|wav)$/;
const TEMP_FILE = /\.(mp3|wav)\.tmp$/;

type AccessRecords = Map<string, number>;

/** Local storage is per device and is not synchronized with the vault. */
export function getDeviceId(app: App): string {
	const stored: unknown = app.loadLocalStorage(DEVICE_KEY);
	if (typeof stored === 'string' && /^[a-zA-Z0-9_-]+$/.test(stored)) return stored;
	const id = crypto.randomUUID();
	app.saveLocalStorage(DEVICE_KEY, id);
	return id;
}

function parseRecords(data: string): AccessRecords | null {
	try {
		const parsed: unknown = JSON.parse(data);
		if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.lastUsed)) return null;
		const records: AccessRecords = new Map();
		for (const [key, value] of Object.entries(parsed.lastUsed)) {
			if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
			records.set(key, value);
		}
		return records;
	} catch {
		return null;
	}
}

function mergeRecords(target: AccessRecords, source: AccessRecords): void {
	for (const [key, timestamp] of source) {
		target.set(key, Math.max(target.get(key) ?? 0, timestamp));
	}
}

export class VaultAudioCache implements AudioCache {
	private readonly accessFolder: string;
	private readonly accessPath: string;
	private readonly records: AccessRecords = new Map();
	private readonly removedKeys = new Set<string>();
	private loaded = false;
	private dirty = false;
	private ownCorrupt = false;
	private timer: ReturnType<typeof globalThis.setTimeout> | undefined;
	private pending: Promise<void> = Promise.resolve();

	constructor(private readonly adapter: DataAdapter, private readonly folder: string, deviceId: string) {
		if (!/^[a-zA-Z0-9_-]+$/.test(deviceId)) throw new Error('Invalid cache device ID');
		this.accessFolder = normalizePath(`${folder}/access`);
		this.accessPath = normalizePath(`${this.accessFolder}/${deviceId}.json`);
	}

	private run<T>(operation: () => Promise<T>): Promise<T> {
		const result = this.pending.then(operation);
		this.pending = result.then(() => undefined, () => undefined);
		return result;
	}

	private path(key: string, ext: 'mp3' | 'wav'): string {
		if (!/^[a-zA-Z0-9_-]+$/.test(key)) throw new Error('Invalid audio cache key');
		return normalizePath(`${this.folder}/${key}.${ext}`);
	}

	private async ensureFolder(path: string): Promise<void> {
		if (!(await this.adapter.exists(path))) await this.adapter.mkdir(path);
	}

	private async readRecords(path: string): Promise<AccessRecords | null> {
		try {
			return parseRecords(await this.adapter.read(path));
		} catch {
			return null;
		}
	}

	private async loadOwn(): Promise<void> {
		if (this.loaded) return;
		if (await this.adapter.exists(this.accessPath)) {
			const records = await this.readRecords(this.accessPath);
			if (records === null) {
				this.ownCorrupt = true;
				this.dirty = true;
			} else mergeRecords(this.records, records);
		}
		this.loaded = true;
	}

	private recordUse(key: string): void {
		this.records.set(key, Math.max(this.records.get(key) ?? 0, Date.now()));
		this.removedKeys.delete(key);
		this.dirty = true;
		if (this.timer === undefined) {
			this.timer = globalThis.setTimeout(() => {
				this.timer = undefined;
				void this.flush().catch((error: unknown) => console.error('[Oh My Speakout] Cache flush failed', error));
			}, FLUSH_DELAY);
		}
	}

	async get(key: string): Promise<CachedAudioRef | null> {
		return this.run(async () => {
			for (const ext of ['mp3', 'wav'] as const) {
				const path = this.path(key, ext);
				if (await this.adapter.exists(path)) {
					await this.loadOwn();
					this.recordUse(key);
					return { url: this.adapter.getResourcePath(path) };
				}
			}
			return null;
		});
	}

	async put(key: string, audio: PlayableAudio): Promise<void> {
		return this.run(async () => {
			await this.loadOwn();
			for (const ext of ['mp3', 'wav'] as const) {
				if (await this.adapter.exists(this.path(key, ext))) {
					this.recordUse(key);
					return;
				}
			}
			await this.ensureFolder(this.folder);
			const path = this.path(key, audio.ext);
			await this.adapter.writeBinary(`${path}.tmp`, audio.data);
			await this.adapter.rename(`${path}.tmp`, path);
			this.recordUse(key);
		});
	}

	private async files(): Promise<string[]> {
		return await this.adapter.exists(this.folder) ? (await this.adapter.list(this.folder)).files : [];
	}

	async getStats(): Promise<AudioCacheStats> {
		return this.run(async () => {
			const files = (await this.files()).filter((path) => AUDIO_FILE.test(path));
			let bytes = 0;
			for (const path of files) bytes += (await this.adapter.stat(path))?.size ?? 0;
			return { files: files.length, bytes };
		});
	}

	async clear(): Promise<number> {
		return this.run(async () => {
			await this.loadOwn();
			if (this.ownCorrupt) {
				await this.adapter.remove(this.accessPath);
				this.ownCorrupt = false;
			}
			let count = 0;
			for (const path of await this.files()) {
				if (AUDIO_FILE.test(path)) {
					await this.adapter.remove(path);
					count++;
				} else if (TEMP_FILE.test(path)) await this.adapter.remove(path);
			}
			for (const key of this.records.keys()) this.removedKeys.add(key);
			this.records.clear();
			this.dirty = true;
			await this.flushNow();
			return count;
		});
	}

	async evictIdle(maxIdleMs: number, now = Date.now()): Promise<number> {
		return this.run(async () => {
			const files = await this.files();
			const lastUsed: AccessRecords = new Map();
			let safeToEvict = true;
			if (await this.adapter.exists(this.accessFolder)) {
				for (const path of (await this.adapter.list(this.accessFolder)).files.filter((file) => file.endsWith('.json'))) {
					const records = await this.readRecords(path);
					if (records === null) safeToEvict = false;
					else mergeRecords(lastUsed, records);
				}
			}
			await this.loadOwn();
			if (this.ownCorrupt) safeToEvict = false;
			mergeRecords(lastUsed, this.records);
			let count = 0;
			for (const path of files) {
				const stat = await this.adapter.stat(path);
				if (!stat) continue;
				if (TEMP_FILE.test(path)) {
					if (now - stat.mtime > DAY) await this.adapter.remove(path);
					continue;
				}
				const match = AUDIO_FILE.exec(path);
				const key = match?.[1];
				if (safeToEvict && key && now - Math.max(stat.mtime, lastUsed.get(key) ?? 0) > maxIdleMs) {
					await this.adapter.remove(path);
					this.records.delete(key);
					this.removedKeys.add(key);
					this.dirty = true;
					count++;
				}
			}
			return count;
		});
	}

	private async flushNow(): Promise<void> {
		if (this.timer !== undefined) {
			globalThis.clearTimeout(this.timer);
			this.timer = undefined;
		}
		if (!this.dirty) return;
		await this.loadOwn();
		// A corrupt own record is rewritten from memory; eviction stays paused until then.
		if (!this.ownCorrupt && await this.adapter.exists(this.accessPath)) {
			const disk = await this.readRecords(this.accessPath);
			if (disk === null) throw new Error('Unable to read cache access records');
			for (const key of this.removedKeys) disk.delete(key);
			mergeRecords(this.records, disk);
		}
		await this.ensureFolder(this.folder);
		await this.ensureFolder(this.accessFolder);
		await this.adapter.write(this.accessPath, JSON.stringify({ version: 1, lastUsed: Object.fromEntries(this.records) }));
		this.removedKeys.clear();
		this.dirty = false;
		this.ownCorrupt = false;
	}

	async flush(): Promise<void> {
		return this.run(() => this.flushNow());
	}
}
