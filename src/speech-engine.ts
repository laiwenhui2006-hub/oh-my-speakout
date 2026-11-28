import {
	BROWSER_ENGINE_ID,
	BrowserSpeechEngine,
	isBrowserSpeechAvailable,
} from './speech-engine/browser';
import {
	OPENAI_ENGINE_ID,
	OpenAISpeechEngine,
	type OpenAIEngineDeps,
} from './speech-engine/openai';
import {
	SpeechEngine,
	type SpeechEngineOption,
} from './speech-engine/types';
export { SpeechEngine } from './speech-engine/types';
export type {
	SpeechEngineCallbacks,
	SpeechEngineOption,
	SpeechEngineSpeakOptions,
	SpeechVoiceOption,
} from './speech-engine/types';

/** Runtime services needed by engines that cannot work from settings alone. */
export interface SpeechEngineDeps {
	openai: OpenAIEngineDeps;
}

export function createSpeechEngine(engineId: string, deps: SpeechEngineDeps): SpeechEngine {
	switch (resolveSpeechEngineId(engineId)) {
		case OPENAI_ENGINE_ID:
			// The system voice stays available as the fallback for OpenAI failures.
			return new OpenAISpeechEngine(deps.openai, new BrowserSpeechEngine());
		case BROWSER_ENGINE_ID:
		default:
			return new BrowserSpeechEngine();
	}
}

export function resolveSpeechEngineId(engineId: string): string {
	const engineOptions = getSupportedSpeechEngineOptions();
	const selectedEngine = engineOptions.find((option) => option.id === engineId);

	return selectedEngine?.id ?? engineOptions[0]?.id ?? BROWSER_ENGINE_ID;
}

export function getSupportedSpeechEngineOptions(): SpeechEngineOption[] {
	const engineOptions: SpeechEngineOption[] = [];

	if (isBrowserSpeechAvailable()) {
		engineOptions.push({
			id: BROWSER_ENGINE_ID,
			label: 'Browser',
			description: 'Uses the Web Speech API available in Obsidian.',
		});
	}

	engineOptions.push({
		id: OPENAI_ENGINE_ID,
		label: 'OpenAI',
		description: 'Sends marked text to an OpenAI-compatible speech API and caches the audio.',
	});

	return engineOptions;
}
