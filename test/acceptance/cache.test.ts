import type { DataAdapter } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashCacheParts, type PlayableAudio } from '../../src/cache/types';
import { VaultAudioCache } from '../../src/cache/vault-cache';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 0, 1);
const FOLDER = '.obsidian/plugins/speakout-openai/tts-cache';

interface FakeFile {
	data: ArrayBuffer | string;
	mtime: number;
	ctime: number;
}

/** In-memory vault adapter shared by several "devices". */
class FakeAdapter {
	files = new Map<string, FakeFile>();
	folders = new Set<string>(['']);
	binaryWrites: string[] = [];

	private parent(path: string) {
		return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
	}

	private requireParent(path: string) {
		if (!this.folders.has(this.parent(path))) {
			throw new Error(`ENOENT parent of ${path}`);
		}
	}

	private writeFile(path: string, data: ArrayBuffer | string) {
		this.requireParent(path);
		const now = Date.now();
		const existing = this.files.get(path);
		this.files.set(path, { data, mtime: now, ctime: existing?.ctime ?? now });
	}

	async exists(path: string) {
		return this.files.has(path) || this.folders.has(path);
	}

	async stat(path: string) {
		const file = this.files.get(path);
		if (file) {
			const size = typeof file.data === 'string' ? file.data.length : file.data.byteLength;
			return { type: 'file' as const, ctime: file.ctime, mtime: file.mtime, size };
		}
		if (this.folders.has(path)) {
			return { type: 'folder' as const, ctime: 0, mtime: 0, size: 0 };
		}
		return null;
	}

	async list(path: string) {
		const files = [...this.files.keys()].filter((file) => this.parent(file) === path);
		const folders = [...this.folders].filter((folder) => folder !== path && folder !== '' && this.parent(folder) === path);
		return { files, folders };
	}

	async mkdir(path: string) {
		const parts = path.split('/');
		for (let i = 1; i <= parts.length; i++) {
			this.folders.add(parts.slice(0, i).join('/'));
		}
	}

	async read(path: string) {
		const file = this.files.get(path);
		if (!file || typeof file.data !== 'string') {
			throw new Error(`ENOENT ${path}`);
		}
		return file.data;
	}

	async readBinary(path: string) {
		const file = this.files.get(path);
		if (!file || typeof file.data === 'string') {
			throw new Error(`ENOENT ${path}`);
		}
		return file.data;
	}

	async write(path: string, data: string) {
		this.writeFile(path, data);
	}

	async writeBinary(path: string, data: ArrayBuffer) {
		this.binaryWrites.push(path);
		this.writeFile(path, data);
	}

	async append(path: string, data: string) {
		const existing = this.files.get(path);
		this.writeFile(path, `${typeof existing?.data === 'string' ? existing.data : ''}${data}`);
	}

	async process(path: string, fn: (data: string) => string) {
		const data = fn(await this.read(path));
		this.writeFile(path, data);
		return data;
	}

	async rename(from: string, to: string) {
		const file = this.files.get(from);
		if (!file) {
			throw new Error(`ENOENT ${from}`);
		}
		this.requireParent(to);
		this.files.delete(from);
		this.files.set(to, file);
	}

	async remove(path: string) {
		if (!this.files.delete(path)) {
			throw new Error(`ENOENT ${path}`);
		}
	}

	async trashLocal(path: string) {
		await this.remove(path);
	}

	async rmdir(path: string) {
		this.folders.delete(path);
	}

	getResourcePath(path: string) {
		return `app://local/${path}`;
	}

	audioFiles() {
		return [...this.files.keys()].filter((path) => /\.(mp3|wav)$/.test(path));
	}
}

// The cache only uses the file-system subset implemented above.
const asAdapter = (fake: FakeAdapter) => fake as unknown as DataAdapter;

function audio(ext: 'mp3' | 'wav' = 'mp3'): PlayableAudio {
	return { data: new Uint8Array([1, 2, 3, 4]).buffer, ext, mimeType: ext === 'mp3' ? 'audio/mpeg' : 'audio/wav' };
}

describe('VaultAudioCache', () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(T0);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('stores audio under the plugin folder and returns a resource URL on hit', async () => {
		const fake = new FakeAdapter();
		const cache = new VaultAudioCache(asAdapter(fake), FOLDER, 'device-a');
		const key = await hashCacheParts(['v1', 'mp3', 'gpt-4o-mini-tts', 'alloy', '', 1, 'Hello']);

		expect(await cache.get(key)).toBeNull();
		await cache.put(key, audio());

		expect(fake.files.has(`${FOLDER}/${key}.mp3`)).toBe(true);
		expect(await cache.get(key)).toEqual({ url: `app://local/${FOLDER}/${key}.mp3` });
	});

	it('finds wav entries and reports stats', async () => {
		const fake = new FakeAdapter();
		const cache = new VaultAudioCache(asAdapter(fake), FOLDER, 'device-a');
		await cache.put('a'.repeat(64), audio('wav'));
		await cache.put('b'.repeat(64), audio('mp3'));

		expect(await cache.get('a'.repeat(64))).toEqual({ url: `app://local/${FOLDER}/${'a'.repeat(64)}.wav` });
		expect(await cache.getStats()).toEqual({ files: 2, bytes: 8 });
	});

	it('keeps the legacy 1.1.x cache layout readable', async () => {
		const fake = new FakeAdapter();
		await fake.mkdir(FOLDER);
		const key = await hashCacheParts(['v1', 'mp3', 'gpt-4o-mini-tts', 'alloy', '', 1, 'Legacy']);
		await fake.writeBinary(`${FOLDER}/${key}.mp3`, new Uint8Array([9]).buffer);
		const cache = new VaultAudioCache(asAdapter(fake), FOLDER, 'device-a');

		expect(await cache.get(key)).toEqual({ url: `app://local/${FOLDER}/${key}.mp3` });
	});

	it('does not rewrite audio files when they are played', async () => {
		const fake = new FakeAdapter();
		const cache = new VaultAudioCache(asAdapter(fake), FOLDER, 'device-a');
		const key = 'c'.repeat(64);
		await cache.put(key, audio());
		const writesAfterPut = fake.binaryWrites.filter((path) => path.startsWith(`${FOLDER}/${key}`)).length;

		vi.setSystemTime(T0 + DAY);
		await cache.get(key);
		await cache.flush();

		expect(fake.binaryWrites.filter((path) => path.startsWith(`${FOLDER}/${key}`)).length).toBe(writesAfterPut);
		expect(fake.files.get(`${FOLDER}/${key}.mp3`)?.mtime).toBe(T0);
	});

	it('evicts only audio idle on every device for longer than the limit', async () => {
		const fake = new FakeAdapter();
		const deviceA = new VaultAudioCache(asAdapter(fake), FOLDER, 'device-a');
		const deviceB = new VaultAudioCache(asAdapter(fake), FOLDER, 'device-b');
		const playedOnB = 'd'.repeat(64);
		const playedOnA = 'e'.repeat(64);
		const neverPlayed = 'f'.repeat(64);

		await deviceA.put(playedOnB, audio());
		await deviceA.put(playedOnA, audio());
		await deviceA.put(neverPlayed, audio());

		vi.setSystemTime(T0 + 15 * DAY);
		expect(await deviceB.get(playedOnB)).not.toBeNull();
		await deviceB.flush();

		vi.setSystemTime(T0 + 18 * DAY);
		expect(await deviceA.get(playedOnA)).not.toBeNull();
		// Device A has not flushed: its own pending access must still count.

		const now = T0 + 25 * DAY;
		vi.setSystemTime(now);
		const fresh = new VaultAudioCache(asAdapter(fake), FOLDER, 'device-c');
		expect(await deviceA.evictIdle(20 * DAY, now)).toBe(1);
		expect(fake.audioFiles().sort()).toEqual([`${FOLDER}/${playedOnB}.mp3`, `${FOLDER}/${playedOnA}.mp3`].sort());

		await deviceA.flush();
		const later = T0 + 37 * DAY;
		vi.setSystemTime(later);
		expect(await fresh.evictIdle(20 * DAY, later)).toBe(1);
		expect(fake.audioFiles()).toEqual([`${FOLDER}/${playedOnA}.mp3`]);

		const muchLater = T0 + 39 * DAY;
		vi.setSystemTime(muchLater);
		expect(await fresh.evictIdle(20 * DAY, muchLater)).toBe(1);
		expect(fake.audioFiles()).toEqual([]);
	});

	it('writes access records per device so synced devices never edit the same file', async () => {
		const fake = new FakeAdapter();
		const deviceA = new VaultAudioCache(asAdapter(fake), FOLDER, 'device-a');
		const deviceB = new VaultAudioCache(asAdapter(fake), FOLDER, 'device-b');
		const key = '1'.repeat(64);
		await deviceA.put(key, audio());

		await deviceA.get(key);
		await deviceA.flush();
		const afterA = new Set(fake.files.keys());
		await deviceB.get(key);
		await deviceB.flush();
		const writtenByB = [...fake.files.keys()].filter((path) => !afterA.has(path));
		const nonAudioA = [...afterA].filter((path) => !/\.(mp3|wav)$/.test(path));

		expect(writtenByB.length).toBeGreaterThan(0);
		for (const path of writtenByB) {
			expect(nonAudioA).not.toContain(path);
		}
	});

	it('clear removes audio and leftover temp files', async () => {
		const fake = new FakeAdapter();
		const cache = new VaultAudioCache(asAdapter(fake), FOLDER, 'device-a');
		await cache.put('2'.repeat(64), audio());
		await fake.writeBinary(`${FOLDER}/${'3'.repeat(64)}.mp3.tmp`, new Uint8Array([1]).buffer);

		expect(await cache.clear()).toBe(1);
		expect([...fake.files.keys()].filter((path) => /\.(mp3|wav)(\.tmp)?$/.test(path))).toEqual([]);
	});
});
