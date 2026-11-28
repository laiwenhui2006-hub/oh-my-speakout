export interface CacheSettings {
	/** Delete cached audio not played on any device for this many days; 0 keeps it forever. */
	maxIdleDays: number;
}

export const DEFAULT_CACHE_SETTINGS: CacheSettings = {
	maxIdleDays: 20,
};

export const MAX_CACHE_IDLE_DAYS = 3650;

export function normalizeCacheSettings(value: unknown): CacheSettings {
	const raw = typeof value === 'object' && value !== null
		? value as Partial<Record<keyof CacheSettings, unknown>>
		: {};
	const days = raw.maxIdleDays;

	return {
		maxIdleDays: typeof days === 'number' && Number.isInteger(days) && days >= 0 && days <= MAX_CACHE_IDLE_DAYS
			? days
			: DEFAULT_CACHE_SETTINGS.maxIdleDays,
	};
}
