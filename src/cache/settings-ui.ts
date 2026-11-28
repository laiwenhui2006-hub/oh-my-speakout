import { Notice, Setting } from 'obsidian';
import type { SettingsContext } from '../settings-tab';
import { MAX_CACHE_IDLE_DAYS, normalizeCacheSettings } from './settings';

const DAY = 24 * 60 * 60 * 1000;

export function renderCacheSettings(containerEl: HTMLElement, ctx: SettingsContext): void {
	new Setting(containerEl)
		.setName('Remove audio unused for (days)')
		.setDesc(`Use 0 to keep audio forever. Maximum: ${MAX_CACHE_IDLE_DAYS} days.`)
		.addText((text) => {
			text.inputEl.type = 'number';
			text.inputEl.min = '0';
			text.inputEl.max = String(MAX_CACHE_IDLE_DAYS);
			text.inputEl.step = '1';
			text.setValue(String(ctx.settings.cache.maxIdleDays));
			text.onChange(async (value) => {
				const days = value.trim() === '' ? NaN : Number(value);
				if (!Number.isInteger(days) || days < 0 || days > MAX_CACHE_IDLE_DAYS) {
					new Notice(`Enter a whole number from 0 to ${MAX_CACHE_IDLE_DAYS}.`);
					return;
				}
				ctx.settings.cache = normalizeCacheSettings({ maxIdleDays: days });
				await ctx.save();
			});
		});

	const stats = new Setting(containerEl)
		.setName('Cache usage')
		.setDesc('Audio is stored in the plugin folder, synced with the vault and shared by devices.');
	const updateStats = async () => {
		try {
			const { files, bytes } = await ctx.cache.getStats();
			stats.setName(`${files} files, ${(bytes / (1024 * 1024)).toFixed(2)} MB`);
		} catch (error: unknown) {
			console.error('[Oh My Speakout] Cache statistics failed', error);
			stats.setName('Cache usage unavailable');
		}
	};
	void updateStats();

	new Setting(containerEl)
		.setName('Manage cached audio')
		.addButton((button) => button.setButtonText('Remove unused now').onClick(async () => {
			try {
				const days = ctx.settings.cache.maxIdleDays;
				if (days === 0) {
					new Notice('Automatic removal is disabled; no unused audio was removed.');
					return;
				}
				const count = await ctx.cache.evictIdle(days * DAY);
				await ctx.cache.flush();
				new Notice(`Removed ${count} unused audio files.`);
				await updateStats();
			} catch (error: unknown) {
				console.error('[Oh My Speakout] Cache eviction failed', error);
				new Notice('Could not remove unused audio.');
			}
		}))
		.addButton((button) => button.setButtonText('Clear cache').setWarning().onClick(async () => {
			try {
				const count = await ctx.cache.clear();
				new Notice(`Removed ${count} cached audio files.`);
				await updateStats();
			} catch (error: unknown) {
				console.error('[Oh My Speakout] Cache clear failed', error);
				new Notice('Could not clear cached audio.');
			}
		}));
}
