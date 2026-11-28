import { Notice, type App, type Editor } from 'obsidian';
import type { SpeakOutSettings } from '../settings';
import { findBrowserVoice, isBrowserSpeechAvailable } from './browser-voices';
import { clearHighlight, showHighlight, type HighlightTarget } from './highlight';
import { splitSentences, type TextSegment } from './segment';
import type { PlaybackController, SegmentAudio, SegmentSynthesizer, SynthesizerSource } from './types';

export type PlayerState = 'idle' | 'loading' | 'playing' | 'paused';
interface Request {
	text: string;
	language: string;
	target?: HighlightTarget;
	offsets?: number[];
	marker?: object;
	range?: { from: number; to: number };
	segments: TextSegment[];
	index: number;
	synth: SegmentSynthesizer | null;
}
interface AudioChunk { start: number; end: number; text: string }

export class SpeakOutPlayer implements PlaybackController {
	private request: Request | null = null;
	private controller: AbortController | null = null;
	private audio: HTMLAudioElement | null = null;
	private resources = new Set<SegmentAudio>();
	private listeners = new Set<() => void>();
	private generation = 0;
	private resumeWaiters: (() => void)[] = [];
	private warned = false;
	private restartOnResume = false;
	state: PlayerState = 'idle';

	constructor(private readonly app: App, private readonly settings: SpeakOutSettings, private readonly getSynthesizer: SynthesizerSource) {
		void this.app;
	}

	onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	isMarkerPlaying(marker: object): boolean {
		return this.request?.marker === marker && this.state !== 'idle';
	}

	/** Stops playback of `editor` deferred past the CodeMirror update; a newer request started meanwhile keeps playing. */
	editorChanged(editor: Editor): void {
		const request = this.request;
		if (request?.target?.editor !== editor) return;
		queueMicrotask(() => {
			if (this.request === request) this.stop();
		});
	}

	preview(text: string): void {
		this.speak(text);
	}

	speak(text: string, language = '', target?: HighlightTarget, marker?: object, offsets?: number[], range?: { from: number; to: number }): void {
		const activeRange = this.request?.range;
		if (marker && this.isMarkerPlaying(marker) &&
			((!range && !activeRange) || (range && activeRange && range.from === activeRange.from && range.to === activeRange.to))) {
			this.stop();
			return;
		}
		this.stop();
		this.warned = false;
		let synth: SegmentSynthesizer | null;
		try {
			synth = this.getSynthesizer();
		} catch (error) {
			this.warn(error);
			synth = null;
		}
		const segments = splitSentences(text, language, synth?.maxChars ?? 4096)
			.filter((segment) => !range || (segment.from >= range.from && segment.to <= range.to));
		if (!segments.length) return;
		this.request = { text, language: language || this.settings.defaultLanguage, target, marker, offsets, range: range && { ...range }, segments, index: 0, synth };
		this.run(true);
	}

	pauseResume(): void {
		if (!this.request) return;
		if (this.state === 'paused') {
			this.state = 'playing';
			if (this.restartOnResume) {
				this.restartOnResume = false;
				this.run(false);
			} else {
				if (this.audio) void this.audio.play().catch((error: unknown) => this.fail(error));
				else if (isBrowserSpeechAvailable()) window.speechSynthesis.resume();
				for (const resume of this.resumeWaiters.splice(0)) resume();
			}
		} else {
			this.state = 'paused';
			if (this.audio) this.audio.pause();
			else if (isBrowserSpeechAvailable() && typeof window.speechSynthesis.pause === 'function') window.speechSynthesis.pause();
			else if (this.state === 'paused' && this.controller && !this.request.synth) {
				this.restartOnResume = true;
				this.cancelRun();
			}
		}
		this.emit();
	}

	next(): void { this.move(1); }
	previous(): void { this.move(-1); }

	stop(): void {
		this.cancelRun();
		clearHighlight(this.request?.target);
		this.request = null;
		this.restartOnResume = false;
		this.state = 'idle';
		this.emit();
	}

	dispose(): void {
		this.stop();
		this.listeners.clear();
	}

	private emit(): void {
		for (const listener of this.listeners) listener();
	}

	private cancelRun(): void {
		this.generation++;
		this.controller?.abort();
		this.controller = null;
		if (this.audio) {
			this.audio.pause();
			this.audio.removeAttribute('src');
			this.audio = null;
		}
		if (isBrowserSpeechAvailable()) {
			window.speechSynthesis.cancel();
			if (this.state === 'paused' && typeof window.speechSynthesis.resume === 'function') window.speechSynthesis.resume();
		}
		for (const resource of this.resources) resource.release();
		this.resources.clear();
		for (const resume of this.resumeWaiters.splice(0)) resume();
	}

	private move(delta: number): void {
		const request = this.request;
		if (!request) return;
		request.index = Math.max(0, Math.min(request.segments.length - 1, request.index + delta));
		this.run(false);
	}

	private run(legacy: boolean): void {
		this.cancelRun();
		const request = this.request;
		if (!request) return;
		const controller = new AbortController();
		this.controller = controller;
		const generation = this.generation;
		this.state = request.synth ? 'loading' : 'playing';
		this.emit();
		void this.play(request, controller.signal, generation, legacy).catch((error: unknown) => {
			if (!controller.signal.aborted) this.fail(error);
		});
	}

	private async play(request: Request, signal: AbortSignal, generation: number, legacy: boolean): Promise<void> {
		let cached: SegmentAudio | null = null;
		if (legacy && !request.range && request.marker && request.synth) {
			try { cached = await request.synth.lookupCached(request.text, request.language); } catch { /* A cache miss must not prevent speech. */ }
			if (signal.aborted) { cached?.release(); return; }
		}
		if (cached) {
			this.resources.add(cached);
			do { await this.waitWhilePaused(signal); } while (this.state === 'paused' && !signal.aborted);
			if (signal.aborted) { this.release(cached); return; }
			this.highlight(request, 0, request.text.length);
			await this.playAudio(cached, request, { start: 0, end: request.segments.length, text: request.text }, signal, true);
			this.release(cached);
			if (!signal.aborted) this.stop();
			return;
		}
		let pending: { chunk: AudioChunk; promise: Promise<SegmentAudio> } | null = null;
		while (request.index < request.segments.length && !signal.aborted) {
			do { await this.waitWhilePaused(signal); } while (this.state === 'paused' && !signal.aborted);
			if (signal.aborted) return;
			if (!request.synth) {
				const segment = request.segments[request.index];
				if (!segment) break;
				this.highlight(request, segment.from, segment.to);
				this.state = 'playing'; this.emit();
				await this.speakBrowser(segment.text, request.language, signal);
				if (!signal.aborted) request.index++;
				continue;
			}
			const synth = request.synth;
			const chunk = pending?.chunk ?? this.chunk(request, request.index);
			try {
				const resource = await (pending?.promise ?? this.load(synth, chunk, request.language, signal));
				pending = null;
				if (signal.aborted) return;
				if (chunk.end < request.segments.length) {
					const next = this.chunk(request, chunk.end);
					const promise = this.load(synth, next, request.language, signal);
					// Attach a rejection handler immediately; the next iteration observes the original error.
					void promise.catch(() => undefined);
					pending = { chunk: next, promise };
				}
				do { await this.waitWhilePaused(signal); } while (this.state === 'paused' && !signal.aborted);
				if (!signal.aborted) await this.playAudio(resource, request, chunk, signal, false);
				this.release(resource);
				if (!signal.aborted) request.index = chunk.end;
			} catch (error) {
				if (signal.aborted) return;
				this.warn(error);
				request.synth = null;
				pending = null;
			}
		}
		if (!signal.aborted && generation === this.generation) this.stop();
	}

	private chunk(request: Request, start: number): AudioChunk {
		const segment = request.segments[start];
		return segment ? { start, end: start + 1, text: segment.text } : { start, end: start, text: '' };
	}

	private async load(synth: SegmentSynthesizer, chunk: AudioChunk, language: string, signal: AbortSignal): Promise<SegmentAudio> {
		const audio = await synth.load(chunk.text, language, signal);
		if (signal.aborted) audio.release();
		else this.resources.add(audio);
		return audio;
	}

	private release(audio: SegmentAudio): void {
		if (this.resources.delete(audio)) audio.release();
	}

	private highlight(request: Request, from: number, to: number): void {
		if (!this.settings.playback.highlightSentence) return;
		const start = request.offsets?.[from] ?? from;
		const end = request.offsets?.[to - 1] !== undefined ? (request.offsets[to - 1] ?? to - 1) + 1 : to;
		showHighlight(request.target, start, end, this.settings.playback.autoScroll);
	}

	private async waitWhilePaused(signal: AbortSignal): Promise<void> {
		if (this.state !== 'paused' || signal.aborted) return;
		await new Promise<void>((resolve) => this.resumeWaiters.push(resolve));
	}

	private playAudio(resource: SegmentAudio, request: Request, chunk: AudioChunk, signal: AbortSignal, whole: boolean): Promise<void> {
		return new Promise((resolve, reject) => {
			const audio = new Audio(resource.url);
			this.audio = audio;
			const finish = (error?: Error) => {
				signal.removeEventListener('abort', abort);
				audio.onended = null; audio.onerror = null;
				if (this.audio === audio) this.audio = null;
				if (error) reject(error); else resolve();
			};
			const abort = () => finish();
			signal.addEventListener('abort', abort, { once: true });
			audio.onended = () => finish();
			audio.onerror = () => finish(new Error('Audio playback failed'));
			if (!whole) {
				const segment = request.segments[chunk.start];
				if (segment) this.highlight(request, segment.from, segment.to);
			}
			this.state = 'playing'; this.emit();
			void audio.play().catch((error: unknown) => finish(error instanceof Error ? error : new Error(String(error))));
		});
	}

	private speakBrowser(text: string, language: string, signal: AbortSignal): Promise<void> {
		if (!isBrowserSpeechAvailable()) throw new Error('System speech is unavailable');
		return new Promise((resolve, reject) => {
			const utterance = new SpeechSynthesisUtterance(text);
			const voice = findBrowserVoice(this.settings.voiceIds.browser ?? '');
			if (voice) { utterance.voice = voice; utterance.lang = voice.lang; }
			else utterance.lang = language;
			utterance.rate = this.settings.playback.browserRate;
			const abort = () => finish();
			const finish = (error?: Error) => {
				signal.removeEventListener('abort', abort);
				utterance.onend = null; utterance.onerror = null;
				if (error) reject(error); else resolve();
			};
			signal.addEventListener('abort', abort, { once: true });
			utterance.onend = () => finish();
			utterance.onerror = (event) => finish(new Error(event.error));
			window.speechSynthesis.speak(utterance);
		});
	}

	private warn(error: unknown): void {
		if (this.warned) return;
		this.warned = true;
		new Notice(`Speech failed (${error instanceof Error ? error.message : String(error)}). Using system voice.`);
	}

	private fail(error: unknown): void {
		new Notice(`Unable to speak: ${error instanceof Error ? error.message : String(error)}`);
		this.stop();
	}
}
