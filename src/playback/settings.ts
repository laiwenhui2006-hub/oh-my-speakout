import { isRecord } from '../guards';

export interface PlaybackSettings {
	/** Highlight the sentence being spoken. */
	highlightSentence: boolean;
	/** Scroll the highlighted sentence into view. */
	autoScroll: boolean;
	/** Web Speech utterance rate (0.5–2). */
	browserRate: number;
}

export const DEFAULT_PLAYBACK_SETTINGS: PlaybackSettings = {
	highlightSentence: true,
	autoScroll: true,
	browserRate: 1,
};

export const MIN_BROWSER_RATE = 0.5;
export const MAX_BROWSER_RATE = 2;

export function normalizePlaybackSettings(value: unknown): PlaybackSettings {
	const raw = isRecord(value) ? value : {};
	const rate = raw.browserRate;

	return {
		highlightSentence: typeof raw.highlightSentence === 'boolean'
			? raw.highlightSentence
			: DEFAULT_PLAYBACK_SETTINGS.highlightSentence,
		autoScroll: typeof raw.autoScroll === 'boolean'
			? raw.autoScroll
			: DEFAULT_PLAYBACK_SETTINGS.autoScroll,
		browserRate: typeof rate === 'number' && rate >= MIN_BROWSER_RATE && rate <= MAX_BROWSER_RATE
			? rate
			: DEFAULT_PLAYBACK_SETTINGS.browserRate,
	};
}
