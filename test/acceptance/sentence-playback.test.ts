import { requestUrl } from 'obsidian';
import type * as Obsidian from 'obsidian';
import type { App } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioCache, PlayableAudio } from '../../src/cache/types';
import { toSpeechText } from '../../src/playback/markdown-text';
import { SpeakOutPlayer } from '../../src/playback/player';
import { sentenceAt, sentenceRanges } from '../../src/playback/segment';
import type { SegmentSynthesizer } from '../../src/playback/types';
import { createSynthesizerFactory } from '../../src/providers/synthesizer';
import { normalizeSettings } from '../../src/settings';

vi.mock('obsidian', async (importOriginal) => ({
	...(await importOriginal<typeof Obsidian>()),
	requestUrl: vi.fn(),
}));

const mockedRequest = vi.mocked(requestUrl);

describe('sentence ranges', () => {
	it('splits on sentence punctuation, not commas, with source offsets', () => {
		const text = '第一句，还是第一句。第二句！Third one? Last.';
		const ranges = sentenceRanges(text, 'zh-CN');
		expect(ranges.map((range) => range.text)).toEqual(['第一句，还是第一句。', '第二句！', 'Third one?', 'Last.']);
		for (const range of ranges) expect(text.slice(range.from, range.to)).toBe(range.text);
	});

	it('finds the sentence at an offset', () => {
		const text = 'One here. Two there.';
		expect(sentenceAt(text, 'en', 2)?.text).toBe('One here.');
		expect(sentenceAt(text, 'en', text.indexOf('Two') + 1)?.text).toBe('Two there.');
		expect(sentenceAt(text, 'en', text.indexOf(' Two'))?.text).toBe('Two there.');
		expect(sentenceAt(text, 'en', text.length + 5)).toBeNull();
	});
});

class FakeAudio {
	static created: FakeAudio[] = [];
	onended: (() => void) | null = null;
	onerror: (() => void) | null = null;
	ontimeupdate: (() => void) | null = null;
	duration = 1;
	currentTime = 0;
	constructor(public src: string) {
		FakeAudio.created.push(this);
	}
	play() {
		return Promise.resolve();
	}
	pause() {}
	removeAttribute() {}
}

const settings = normalizeSettings({ speechEngineId: 'openai', defaultLanguage: 'en-US' });

function fakeSynth() {
	const loaded: string[] = [];
	const lookups: string[] = [];
	const synth: SegmentSynthesizer = {
		engineId: 'fake',
		label: 'Fake',
		maxChars: 100,
		lookupCached: async (text) => {
			lookups.push(text);
			return null;
		},
		load: async (text) => {
			loaded.push(text);
			return { url: `audio:${text}`, release: () => {} };
		},
	};
	return { synth, loaded, lookups };
}

describe('player range playback', () => {
	beforeEach(() => {
		FakeAudio.created = [];
		vi.stubGlobal('Audio', FakeAudio);
		vi.stubGlobal('window', { speechSynthesis: { cancel: vi.fn(), speak: vi.fn(), pause: vi.fn(), resume: vi.fn(), getVoices: () => [] } });
	});
	afterEach(() => vi.unstubAllGlobals());

	it('plays only the chosen sentence and skips the whole-marker lookup', async () => {
		const { synth, loaded, lookups } = fakeSynth();
		const player = new SpeakOutPlayer({} as App, settings, () => synth);
		const text = 'One. Two. Three.';
		const two = sentenceAt(text, 'en', text.indexOf('Two'));
		if (!two) throw new Error('no sentence');
		player.speak(text, 'en', undefined, {}, undefined, { from: two.from, to: two.to });
		await vi.waitFor(() => expect(FakeAudio.created.length).toBe(1));
		expect(loaded).toEqual(['Two.']);
		expect(lookups).toEqual([]);
		FakeAudio.created[0]?.onended?.();
		await vi.waitFor(() => expect(player.state).toBe('idle'));
		expect(loaded).toEqual(['Two.']);
		player.dispose();
	});

	it('switches sentences on the same marker and stops on a repeated choice', async () => {
		const { synth, loaded } = fakeSynth();
		const player = new SpeakOutPlayer({} as App, settings, () => synth);
		const marker = {};
		const text = 'Alpha. Beta.';
		const alpha = { from: 0, to: 6 };
		const beta = { from: 7, to: 12 };
		player.speak(text, 'en', undefined, marker, undefined, alpha);
		await vi.waitFor(() => expect(loaded).toEqual(['Alpha.']));
		player.speak(text, 'en', undefined, marker, undefined, beta);
		await vi.waitFor(() => expect(loaded).toEqual(['Alpha.', 'Beta.']));
		expect(player.state).not.toBe('idle');
		player.speak(text, 'en', undefined, marker, undefined, beta);
		expect(player.state).toBe('idle');
		player.dispose();
	});
});

describe('content identity', () => {
	beforeEach(() => mockedRequest.mockReset());

	it('Live Preview marker text matches the rendered text', () => {
		expect(toSpeechText('**hello** _world_').text).toBe('hello world');
	});

	it('the same words share one request and one cache entry regardless of whitespace or Unicode form', async () => {
		mockedRequest.mockResolvedValue({
			status: 200,
			headers: { 'content-type': 'audio/mpeg' },
			arrayBuffer: new Uint8Array([1, 2, 3]).buffer,
			json: null,
			text: '',
		});
		const store = new Map<string, PlayableAudio>();
		const cache: AudioCache = {
			get: async (key) => (store.has(key) ? { url: `app://cache/${key}` } : null),
			put: async (key, audio) => {
				store.set(key, audio);
			},
			getStats: async () => ({ files: store.size, bytes: 0 }),
			clear: async () => 0,
			evictIdle: async () => 0,
			flush: async () => {},
		};
		const synth = createSynthesizerFactory({ cache, getSecret: () => 'sk-test' })(
			normalizeSettings({ speechEngineId: 'openai', providerConfigs: { openai: { apiKeySecret: 'oa' } } }),
		);
		const signal = new AbortController().signal;
		await synth?.load('Café helloworld.', '', signal);
		await synth?.load('  Cafe\u0301   helloworld.\n', '', signal);
		await synth?.load('Café\nhelloworld.', 'fr-FR', signal);
		expect(mockedRequest).toHaveBeenCalledTimes(1);
		expect(store.size).toBe(1);
	});
});
