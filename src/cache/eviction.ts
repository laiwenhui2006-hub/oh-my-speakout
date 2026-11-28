import type { Plugin } from 'obsidian';
import type { CacheSettings } from './settings';
import type { AudioCache } from './types';

const DAY = 24 * 60 * 60 * 1000;
const SIX_HOURS = 6 * 60 * 60 * 1000;
const START_DELAY = 5000;

export function registerCacheEviction(plugin: Plugin, cache: AudioCache, getSettings: () => CacheSettings): void {
	let disposed = false;
	let startupTimer: number | undefined;
	plugin.register(() => {
		disposed = true;
		if (startupTimer !== undefined) window.clearTimeout(startupTimer);
	});

	const run = async () => {
		try {
			const days = getSettings().maxIdleDays;
			if (days !== 0) await cache.evictIdle(days * DAY);
		} catch (error: unknown) {
			console.error('[Oh My Speakout] Cache eviction failed', error);
		} finally {
			try {
				await cache.flush();
			} catch (error: unknown) {
				console.error('[Oh My Speakout] Cache flush failed', error);
			}
		}
	};

	plugin.app.workspace.onLayoutReady(() => {
		if (disposed) return;
		startupTimer = window.setTimeout(() => {
			startupTimer = undefined;
			if (!disposed) void run();
		}, START_DELAY);
		plugin.registerInterval(window.setInterval(() => { void run(); }, SIX_HOURS));
	});
}
