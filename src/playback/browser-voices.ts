import type { VoiceOption } from '../providers/types';

const VOICES_WAIT_MS = 750;

export function isBrowserSpeechAvailable(): boolean {
	return 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function getBrowserVoiceId(voice: SpeechSynthesisVoice): string {
	return voice.voiceURI || `${voice.name}|${voice.lang}`;
}

/** Finds an installed voice by the id stored in settings; null when missing on this device. */
export function findBrowserVoice(voiceId: string): SpeechSynthesisVoice | null {
	if (!voiceId || !isBrowserSpeechAvailable()) {
		return null;
	}

	return window.speechSynthesis.getVoices().find((voice) => getBrowserVoiceId(voice) === voiceId) ?? null;
}

/** Lists installed voices, waiting briefly for the asynchronous first `voiceschanged`. */
export async function listBrowserVoices(): Promise<VoiceOption[]> {
	if (!isBrowserSpeechAvailable()) {
		return [];
	}

	const voices = await waitForVoices();
	return voices.map((voice) => ({
		description: [voice.localService ? 'local' : '', voice.default ? 'default' : '']
			.filter(Boolean)
			.join(', '),
		id: getBrowserVoiceId(voice),
		lang: voice.lang,
		name: voice.name,
	}));
}

function waitForVoices(): Promise<SpeechSynthesisVoice[]> {
	const synth = window.speechSynthesis;
	const voices = synth.getVoices();
	if (voices.length > 0) {
		return Promise.resolve(voices);
	}

	return new Promise((resolve) => {
		const finish = () => {
			window.clearTimeout(timeoutId);
			synth.removeEventListener('voiceschanged', finish);
			resolve(synth.getVoices());
		};
		const timeoutId = window.setTimeout(finish, VOICES_WAIT_MS);
		synth.addEventListener('voiceschanged', finish);
	});
}
