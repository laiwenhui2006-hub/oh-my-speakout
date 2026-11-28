import {
	OPENAI_DEFAULT_BASE_URL,
	OPENAI_DEFAULT_MODEL,
	OPENAI_MAX_SPEED,
	OPENAI_MIN_SPEED,
} from './speech-engine/openai';

export interface SpeakOutSettings {
	enableDataAttributeMarkers: boolean;
	enableLinkMarkers: boolean;
	speechEngineId: string;
	defaultLanguage: string;
	voiceEngineId: string;
	voiceId: string;
	/** Name of the SecretStorage entry holding the API key (never the key itself). */
	openaiApiKeySecret: string;
	openaiBaseUrl: string;
	openaiInstructions: string;
	openaiModel: string;
	openaiSpeed: number;
}

export const DEFAULT_SETTINGS: SpeakOutSettings = {
	enableDataAttributeMarkers: true,
	enableLinkMarkers: true,
	speechEngineId: '',
	defaultLanguage: '',
	voiceEngineId: '',
	voiceId: '',
	openaiApiKeySecret: '',
	openaiBaseUrl: OPENAI_DEFAULT_BASE_URL,
	openaiInstructions: '',
	openaiModel: OPENAI_DEFAULT_MODEL,
	openaiSpeed: 1,
};

export function normalizeSettings(data: unknown): SpeakOutSettings {
	const persistedSettings = isSettingsRecord(data) ? data : {};

	return {
		...normalizeMarkerSettings(persistedSettings),
		speechEngineId: getStringSetting(persistedSettings.speechEngineId),
		defaultLanguage: getStringSetting(persistedSettings.defaultLanguage).trim(),
		voiceEngineId: getStringSetting(persistedSettings.voiceEngineId),
		voiceId: getStringSetting(persistedSettings.voiceId),
		openaiApiKeySecret: getStringSetting(persistedSettings.openaiApiKeySecret),
		openaiBaseUrl: normalizeOpenAIBaseUrl(getStringSetting(persistedSettings.openaiBaseUrl)),
		openaiInstructions: getStringSetting(persistedSettings.openaiInstructions).trim(),
		openaiModel: getStringSetting(persistedSettings.openaiModel).trim() || OPENAI_DEFAULT_MODEL,
		openaiSpeed: normalizeOpenAISpeed(persistedSettings.openaiSpeed),
	};
}

/** Empty input restores the default; a trailing slash is dropped before `/audio/speech`. */
export function normalizeOpenAIBaseUrl(value: string): string {
	return value.trim().replace(/\/+$/, '') || OPENAI_DEFAULT_BASE_URL;
}

export function normalizeOpenAISpeed(value: unknown): number {
	return typeof value === 'number' && value >= OPENAI_MIN_SPEED && value <= OPENAI_MAX_SPEED
		? value
		: DEFAULT_SETTINGS.openaiSpeed;
}

export function normalizeMarkerSettings(
	settings: Partial<Record<keyof SpeakOutSettings, unknown>>,
): Pick<SpeakOutSettings, 'enableDataAttributeMarkers' | 'enableLinkMarkers'> {
	const normalizedSettings = {
		enableDataAttributeMarkers: getBooleanSetting(
			settings.enableDataAttributeMarkers,
			DEFAULT_SETTINGS.enableDataAttributeMarkers,
		),
		enableLinkMarkers: getBooleanSetting(
			settings.enableLinkMarkers,
			DEFAULT_SETTINGS.enableLinkMarkers,
		),
	};

	if (
		!normalizedSettings.enableDataAttributeMarkers &&
		!normalizedSettings.enableLinkMarkers
	) {
		return {
			enableDataAttributeMarkers: true,
			enableLinkMarkers: false,
		};
	}

	return normalizedSettings;
}

export function getVoiceSelectionValue(settings: SpeakOutSettings): string {
	if (!settings.voiceEngineId || !settings.voiceId) {
		return '';
	}

	return JSON.stringify([settings.voiceEngineId, settings.voiceId]);
}

export function parseVoiceSelectionValue(
	value: string,
): Pick<SpeakOutSettings, 'voiceEngineId' | 'voiceId'> {
	if (!value) {
		return {
			voiceEngineId: '',
			voiceId: '',
		};
	}

	try {
		const parsedValue = JSON.parse(value) as unknown;
		if (
			Array.isArray(parsedValue) &&
			typeof parsedValue[0] === 'string' &&
			typeof parsedValue[1] === 'string'
		) {
			return {
				voiceEngineId: parsedValue[0],
				voiceId: parsedValue[1],
			};
		}
	} catch {
		// Fall through to reset invalid persisted UI values.
	}

	return {
		voiceEngineId: '',
		voiceId: '',
	};
}

export function getVoiceOptionValue(engineId: string, voiceId: string): string {
	return JSON.stringify([engineId, voiceId]);
}

function isSettingsRecord(
	data: unknown,
): data is Partial<Record<keyof SpeakOutSettings, unknown>> {
	return typeof data === 'object' && data !== null;
}

function getStringSetting(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

function getBooleanSetting(value: unknown, fallback: boolean): boolean {
	return typeof value === 'boolean' ? value : fallback;
}
