import { isRecord } from './guards';
import {
	DEFAULT_CACHE_SETTINGS,
	normalizeCacheSettings,
	type CacheSettings,
} from './cache/settings';
import {
	DEFAULT_PLAYBACK_SETTINGS,
	normalizePlaybackSettings,
	type PlaybackSettings,
} from './playback/settings';
import { normalizeProviderConfigs } from './providers/registry';
import type { ProviderConfig } from './providers/types';

/** Engine id of the Web Speech engine; every other engine id is a provider id. */
export const BROWSER_ENGINE_ID = 'browser';

export interface SpeakOutSettings {
	enableDataAttributeMarkers: boolean;
	enableLinkMarkers: boolean;
	/** `browser` or a provider id from the provider registry. */
	speechEngineId: string;
	defaultLanguage: string;
	/** Selected voice per engine id; missing or empty means the engine default. */
	voiceIds: Record<string, string>;
	/** Per-provider settings keyed by provider id. */
	providerConfigs: Record<string, ProviderConfig>;
	playback: PlaybackSettings;
	cache: CacheSettings;
}

export const DEFAULT_SETTINGS: SpeakOutSettings = {
	enableDataAttributeMarkers: true,
	enableLinkMarkers: true,
	speechEngineId: BROWSER_ENGINE_ID,
	defaultLanguage: '',
	voiceIds: {},
	providerConfigs: normalizeProviderConfigs({}),
	playback: DEFAULT_PLAYBACK_SETTINGS,
	cache: DEFAULT_CACHE_SETTINGS,
};

type RawSettings = Record<string, unknown>;

export function normalizeSettings(data: unknown): SpeakOutSettings {
	const raw: RawSettings = isRecord(data) ? data : {};

	return {
		...normalizeMarkerSettings(raw),
		speechEngineId: getString(raw.speechEngineId) || BROWSER_ENGINE_ID,
		defaultLanguage: getString(raw.defaultLanguage).trim(),
		voiceIds: normalizeVoiceIds(raw),
		providerConfigs: normalizeProviderConfigs(migrateProviderConfigs(raw)),
		playback: normalizePlaybackSettings(raw.playback),
		cache: normalizeCacheSettings(raw.cache),
	};
}

/** 1.1.x stored one `voiceEngineId`/`voiceId` pair instead of a voice per engine. */
function normalizeVoiceIds(raw: RawSettings): Record<string, string> {
	const voiceIds: Record<string, string> = {};

	if (isRecord(raw.voiceIds)) {
		for (const [engineId, voiceId] of Object.entries(raw.voiceIds)) {
			if (typeof voiceId === 'string' && voiceId) {
				voiceIds[engineId] = voiceId;
			}
		}
	}

	const legacyEngineId = getString(raw.voiceEngineId);
	const legacyVoiceId = getString(raw.voiceId);
	if (legacyEngineId && legacyVoiceId && !(legacyEngineId in voiceIds)) {
		voiceIds[legacyEngineId] = legacyVoiceId;
	}

	return voiceIds;
}

/** 1.1.x stored OpenAI settings as top-level `openai*` fields. */
function migrateProviderConfigs(raw: RawSettings): unknown {
	const configs: Record<string, unknown> = isRecord(raw.providerConfigs) ? { ...raw.providerConfigs } : {};

	if (!('openai' in configs)) {
		const legacy: Record<string, unknown> = {};
		const fields: [string, unknown][] = [
			['apiKeySecret', raw.openaiApiKeySecret],
			['baseUrl', raw.openaiBaseUrl],
			['model', raw.openaiModel],
			['instructions', raw.openaiInstructions],
			['speed', raw.openaiSpeed],
		];
		for (const [key, value] of fields) {
			if (value !== undefined) {
				legacy[key] = value;
			}
		}
		if (Object.keys(legacy).length > 0) {
			configs.openai = legacy;
		}
	}

	return configs;
}

export function normalizeMarkerSettings(
	settings: RawSettings,
): Pick<SpeakOutSettings, 'enableDataAttributeMarkers' | 'enableLinkMarkers'> {
	const normalizedSettings = {
		enableDataAttributeMarkers: getBoolean(
			settings.enableDataAttributeMarkers,
			DEFAULT_SETTINGS.enableDataAttributeMarkers,
		),
		enableLinkMarkers: getBoolean(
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

function getBoolean(value: unknown, fallback: boolean): boolean {
	return typeof value === 'boolean' ? value : fallback;
}

function getString(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

