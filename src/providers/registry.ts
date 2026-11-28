import { isRecord } from '../guards';
import { azure } from './azure';
import { elevenlabs } from './elevenlabs';
import { fish } from './fish';
import { gemini } from './gemini';
import { hume } from './hume';
import { minimax } from './minimax';
import { openai } from './openai';
import { openaiCompatible } from './openai-compatible';
import { polly } from './polly';
import type { ProviderConfig, SpeechProvider } from './types';

const allProviders: readonly SpeechProvider[] = [
	openai,
	openaiCompatible,
	gemini,
	elevenlabs,
	azure,
	polly,
	minimax,
	fish,
	hume,
];

export function getProviders(): readonly SpeechProvider[] {
	return allProviders;
}

export function getProvider(id: string): SpeechProvider | undefined {
	return allProviders.find((provider) => provider.id === id);
}

export function normalizeProviderConfigs(raw: unknown): Record<string, ProviderConfig> {
	const source = isRecord(raw) ? raw : {};
	const result: Record<string, ProviderConfig> = {};
	for (const provider of allProviders) {
		const candidate = source[provider.id];
		const input = isRecord(candidate) ? candidate : {};
		const config: ProviderConfig = {};
		for (const field of provider.fields) {
			const value = input[field.key];
			if (field.type === 'number') {
				const parsed = typeof value === 'number'
					? value
					: typeof value === 'string' && value.trim() ? Number(value) : NaN;
				const inRange = Number.isFinite(parsed)
					&& (field.min === undefined || parsed >= field.min)
					&& (field.max === undefined || parsed <= field.max);
				config[field.key] = inRange ? parsed : field.default;
			} else if (
				typeof value === 'string'
				&& (field.type !== 'select' || field.allowCustom || field.options?.some((option) => option.value === value))
			) {
				config[field.key] = field.key === 'baseUrl' && (provider.id === 'openai' || provider.id === 'openai-compatible')
					? value.trim().replace(/\/+$/, '') || field.default
					: value;
			} else {
				config[field.key] = field.default;
			}
		}
		result[provider.id] = config;
	}
	return result;
}
