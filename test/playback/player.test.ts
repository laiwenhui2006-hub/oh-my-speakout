import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App, Editor } from 'obsidian';
import { Notice } from '../obsidian-mock';
import type { SpeakOutSettings } from '../../src/settings';
import { SpeakOutPlayer } from '../../src/playback/player';
import type { SegmentAudio, SegmentSynthesizer } from '../../src/playback/types';

class Utterance {
	lang = ''; rate = 1; voice: SpeechSynthesisVoice | null = null;
	onend: (() => void) | null = null;
	onerror: ((event: { error: string }) => void) | null = null;
	constructor(public text: string) {}
}

const spoken: Utterance[] = [];
const speech = { speak: vi.fn((utterance: Utterance) => spoken.push(utterance)), cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), getVoices: vi.fn(() => []) };
const settings: SpeakOutSettings = {
	enableDataAttributeMarkers: true, enableLinkMarkers: true, speechEngineId: 'browser', providerConfigs: {},
	defaultLanguage: 'en-US', voiceIds: { browser: '' }, cache: { maxIdleDays: 20 },
	playback: { highlightSentence: true, autoScroll: false, browserRate: 1.2 },
};

beforeEach(() => {
	spoken.length = 0; Notice.messages.length = 0;
	vi.clearAllMocks();
	vi.stubGlobal('window', { speechSynthesis: speech });
	vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
});
afterEach(() => vi.unstubAllGlobals());

async function waitForCount(count: number) {
	await vi.waitFor(() => expect(spoken.length).toBe(count));
}

describe('player', () => {
	it('speaks, pauses, skips, and stops individual browser sentences', async () => {
		const player = new SpeakOutPlayer({} as App, settings, () => null);
		player.speak('First. Second. Third.');
		await waitForCount(1);
		expect(spoken[0]?.text).toBe('First.');
		expect(spoken[0]?.rate).toBe(1.2);
		player.pauseResume(); expect(player.state).toBe('paused'); expect(speech.pause).toHaveBeenCalled();
		player.pauseResume(); expect(speech.resume).toHaveBeenCalled();
		player.next(); await waitForCount(2); expect(spoken[1]?.text).toBe('Second.');
		player.previous(); await waitForCount(3); expect(spoken[2]?.text).toBe('First.');
		player.stop(); expect(player.state).toBe('idle'); expect(speech.cancel).toHaveBeenCalled();
		player.dispose();
	});
	it('speaks only the selected browser sentence and confines navigation to it', async () => {
		const player = new SpeakOutPlayer({} as App, settings, () => null);
		const text = 'First. Second. Third.';
		player.speak(text, 'en', undefined, {}, undefined, { from: 7, to: 14 });
		await waitForCount(1);
		expect(spoken[0]?.text).toBe('Second.');
		player.next(); await waitForCount(2);
		expect(spoken[1]?.text).toBe('Second.');
		player.previous(); await waitForCount(3);
		expect(spoken[2]?.text).toBe('Second.');
		player.dispose();
	});
	it('switches ranges on the same marker and toggles the same range off', async () => {
		const player = new SpeakOutPlayer({} as App, settings, () => null);
		const marker = {};
		const text = 'First. Second.';
		player.speak(text, 'en', undefined, marker, undefined, { from: 0, to: 6 });
		await waitForCount(1);
		player.speak(text, 'en', undefined, marker, undefined, { from: 7, to: 14 });
		await waitForCount(2);
		expect(spoken.map((utterance) => utterance.text)).toEqual(['First.', 'Second.']);
		player.speak(text, 'en', undefined, marker, undefined, { from: 7, to: 14 });
		expect(player.state).toBe('idle');
		player.dispose();
	});
	it('loads all chunks of only the selected sentence and skips the whole-marker cache', async () => {
		const created: FakeAudio[] = [];
		class FakeAudio {
			onended: (() => void) | null = null;
			onerror: (() => void) | null = null;
			constructor(public src: string) { created.push(this); }
			play() { return Promise.resolve(); }
			pause() {}
			removeAttribute() {}
		}
		vi.stubGlobal('Audio', FakeAudio);
		const lookupCached = vi.fn(async () => null);
		const load = vi.fn(async (text: string) => ({ url: text, release: vi.fn() }));
		const synth: SegmentSynthesizer = { engineId: 'fake', label: 'Fake', maxChars: 6, lookupCached, load };
		const player = new SpeakOutPlayer({} as App, settings, () => synth);
		const text = 'First. A long sentence. Third.';
		player.speak(text, 'en', undefined, {}, undefined, { from: 7, to: 23 });
		await vi.waitFor(() => expect(created).toHaveLength(1));
		expect(load.mock.calls.map(([part]) => part)).toEqual(['A long', 'senten']);
		created[0]?.onended?.();
		await vi.waitFor(() => expect(created).toHaveLength(2));
		expect(load.mock.calls.map(([part]) => part)).toEqual(['A long', 'senten', 'ce.']);
		created[1]?.onended?.();
		await vi.waitFor(() => expect(created).toHaveLength(3));
		created[2]?.onended?.();
		await vi.waitFor(() => expect(player.state).toBe('idle'));
		expect(lookupCached).not.toHaveBeenCalled();
		player.dispose();
	});
	it('stops on an edit of the spoken editor but not a request started right after it', async () => {
		const editor = {} as Editor;
		const player = new SpeakOutPlayer({} as App, settings, () => null);
		player.speak('First. Second.', '', { editor });
		await waitForCount(1);
		player.editorChanged(editor);
		await Promise.resolve();
		expect(player.state).toBe('idle');

		player.speak('Again. More.', '', { editor });
		player.editorChanged(editor);
		player.speak('Fresh. Start.', '', { editor });
		await Promise.resolve();
		expect(player.state).not.toBe('idle');
		player.dispose();
	});
	it('falls back once when a provider load rejects', async () => {
		const synth: SegmentSynthesizer = { engineId: 'fake', label: 'Fake', maxChars: 10, lookupCached: async () => null, load: async () => { throw new Error('offline'); } };
		const player = new SpeakOutPlayer({} as App, settings, () => synth);
		player.speak('First. Second.');
		await waitForCount(1);
		expect(Notice.messages).toEqual(['Speech failed (offline). Using system voice.']);
		spoken[0]?.onend?.(); await waitForCount(2);
		expect(spoken[1]?.text).toBe('Second.');
		player.dispose();
	});
	it('releases a late legacy cache hit after stop', async () => {
		let resolve: (audio: SegmentAudio | null) => void = () => undefined;
		const lookup = new Promise<SegmentAudio | null>((done) => { resolve = done; });
		const release = vi.fn();
		const synth: SegmentSynthesizer = { engineId: 'fake', label: 'Fake', maxChars: 100, lookupCached: () => lookup, load: async () => ({ url: 'unused', release }) };
		const player = new SpeakOutPlayer({} as App, settings, () => synth);
		player.speak('Hello.', '', undefined, {});
		player.stop(); resolve({ url: 'cached', release });
		await vi.waitFor(() => expect(release).toHaveBeenCalledOnce());
		expect(player.state).toBe('idle');
	});
	it('releases current and prefetched audio on cancellation', async () => {
		const created: FakeAudio[] = [];
		class FakeAudio {
			onended: (() => void) | null = null;
			onerror: (() => void) | null = null;
			ontimeupdate: (() => void) | null = null;
			duration = 1; currentTime = 0;
			constructor(public src: string) { created.push(this); }
			play() { return Promise.resolve(); }
			pause() {}
			removeAttribute() {}
		}
		vi.stubGlobal('Audio', FakeAudio);
		const releases = [vi.fn(), vi.fn()];
		const loadedTexts: string[] = [];
		let calls = 0;
		const synth: SegmentSynthesizer = {
			engineId: 'fake', label: 'Fake', maxChars: 100, lookupCached: async () => null,
			load: async (text) => { loadedTexts.push(text); const index = calls++; return { url: `audio${index}`, release: releases[index] ?? vi.fn() }; },
		};
		const player = new SpeakOutPlayer({} as App, settings, () => synth);
		player.speak('First. Second.');
		await vi.waitFor(() => expect(created.length).toBe(1));
		expect(calls).toBe(2);
		expect(loadedTexts).toEqual(['First.', 'Second.']);
		player.stop();
		expect(releases[0]).toHaveBeenCalledOnce();
		expect(releases[1]).toHaveBeenCalledOnce();
		expect(player.state).toBe('idle');
	});
});
