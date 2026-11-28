import type { App, DataAdapter } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDeviceId, VaultAudioCache } from '../../src/cache/vault-cache';

const DAY = 86400000;
const FOLDER = 'plugin/tts-cache';
const AUDIO = { data: new Uint8Array([1]).buffer, ext: 'mp3' as const, mimeType: 'audio/mpeg' };

class MemoryAdapter {
	files = new Map<string, { data: string | ArrayBuffer; mtime: number }>();
	folders = new Set<string>();
	writes: string[] = [];
	async exists(path: string) { return this.files.has(path) || this.folders.has(path); }
	async mkdir(path: string) { this.folders.add(path); }
	async list(path: string) {
		return { files: [...this.files.keys()].filter((file) => file.slice(0, file.lastIndexOf('/')) === path), folders: [] };
	}
	async read(path: string) {
		const file = this.files.get(path);
		if (!file || typeof file.data !== 'string') throw new Error('Missing file');
		return file.data;
	}
	async write(path: string, data: string) {
		this.writes.push(path);
		this.files.set(path, { data, mtime: Date.now() });
	}
	async writeBinary(path: string, data: ArrayBuffer) { this.files.set(path, { data, mtime: Date.now() }); }
	async rename(from: string, to: string) {
		const file = this.files.get(from);
		if (!file) throw new Error('Missing file');
		this.files.delete(from);
		this.files.set(to, file);
	}
	async remove(path: string) { this.files.delete(path); }
	async stat(path: string) {
		const file = this.files.get(path);
		return file ? { type: 'file' as const, ctime: file.mtime, mtime: file.mtime, size: typeof file.data === 'string' ? file.data.length : file.data.byteLength } : null;
	}
	getResourcePath(path: string) { return `app://${path}`; }
	adapter() { return this as unknown as DataAdapter; }
}

describe('cache edge cases', () => {
	beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(100 * DAY); });
	afterEach(() => { vi.useRealTimers(); });

	it('merges an existing local record before flushing and handles missing access files', async () => {
		const adapter = new MemoryAdapter();
		await adapter.mkdir(FOLDER);
		await adapter.mkdir(`${FOLDER}/access`);
		await adapter.write(`${FOLDER}/access/a.json`, JSON.stringify({ version: 1, lastUsed: { earlier: 20 } }));
		const cache = new VaultAudioCache(adapter.adapter(), FOLDER, 'a');
		await cache.put('current', AUDIO);
		await cache.flush();
		expect(JSON.parse(await adapter.read(`${FOLDER}/access/a.json`))).toEqual({ version: 1, lastUsed: { earlier: 20, current: 100 * DAY } });
		const fresh = new VaultAudioCache(adapter.adapter(), FOLDER, 'b');
		expect(await fresh.evictIdle(DAY, 102 * DAY)).toBe(1);
	});

	it('preserves audio when another device record is corrupt and still cleans old temporary files', async () => {
		const adapter = new MemoryAdapter();
		const cache = new VaultAudioCache(adapter.adapter(), FOLDER, 'a');
		await cache.put('audio', AUDIO);
		await cache.flush();
		await adapter.write(`${FOLDER}/access/b.json`, '{invalid');
		await adapter.writeBinary(`${FOLDER}/old.mp3.tmp`, AUDIO.data);
		vi.setSystemTime(102 * DAY);
		await adapter.writeBinary(`${FOLDER}/new.wav.tmp`, AUDIO.data);
		expect(await cache.evictIdle(DAY)).toBe(0);
		expect(adapter.files.has(`${FOLDER}/audio.mp3`)).toBe(true);
		expect(adapter.files.has(`${FOLDER}/old.mp3.tmp`)).toBe(false);
		expect(adapter.files.has(`${FOLDER}/new.wav.tmp`)).toBe(true);
	});

	it('keeps eviction paused on a corrupt own file until it is rewritten from memory', async () => {
		const adapter = new MemoryAdapter();
		await adapter.mkdir(FOLDER);
		await adapter.mkdir(`${FOLDER}/access`);
		await adapter.write(`${FOLDER}/access/a.json`, '{invalid');
		await adapter.writeBinary(`${FOLDER}/audio.mp3`, AUDIO.data);
		const cache = new VaultAudioCache(adapter.adapter(), FOLDER, 'a');
		expect(await cache.get('audio')).not.toBeNull();
		expect(await cache.evictIdle(0, 200 * DAY)).toBe(0);
		await cache.flush();
		expect(JSON.parse(await adapter.read(`${FOLDER}/access/a.json`))).toEqual({ version: 1, lastUsed: { audio: 100 * DAY } });
		expect(await cache.evictIdle(DAY, 200 * DAY)).toBe(1);
	});

	it('flushes one batch within a minute and cancels timers on explicit flush', async () => {
		const adapter = new MemoryAdapter();
		const cache = new VaultAudioCache(adapter.adapter(), FOLDER, 'a');
		await cache.put('one', AUDIO);
		await cache.get('one');
		expect(adapter.writes).toHaveLength(0);
		await vi.advanceTimersByTimeAsync(60000);
		expect(adapter.writes).toHaveLength(1);
		await cache.get('one');
		await cache.flush();
		expect(adapter.writes).toHaveLength(2);
		await vi.advanceTimersByTimeAsync(60000);
		expect(adapter.writes).toHaveLength(2);
	});

	it('persists a stable per-device identifier without touching vault storage', () => {
		const data = new Map<string, unknown>();
		const app = { loadLocalStorage: (key: string) => data.get(key), saveLocalStorage: (key: string, value: unknown) => data.set(key, value) } as unknown as App;
		const first = getDeviceId(app);
		expect(first).toMatch(/^[a-f0-9-]+$/);
		expect(getDeviceId(app)).toBe(first);
		expect(data.size).toBe(1);
	});
});
