import { Setting } from 'obsidian';
import type { SettingsContext } from '../settings-tab';
import { MAX_BROWSER_RATE, MIN_BROWSER_RATE } from './settings';

export function renderPlaybackSettings(containerEl: HTMLElement, ctx: SettingsContext): void {
	new Setting(containerEl).setName('Highlight current sentence').addToggle((toggle) => {
		toggle.setValue(ctx.settings.playback.highlightSentence).onChange(async (value) => {
			ctx.settings.playback.highlightSentence = value;
			await ctx.save();
		});
	});
	new Setting(containerEl).setName('Scroll to current sentence').addToggle((toggle) => {
		toggle.setValue(ctx.settings.playback.autoScroll).onChange(async (value) => {
			ctx.settings.playback.autoScroll = value;
			await ctx.save();
		});
	});
	new Setting(containerEl).setName('System voice rate').addSlider((slider) => {
		slider.setLimits(MIN_BROWSER_RATE, MAX_BROWSER_RATE, 0.1).setValue(ctx.settings.playback.browserRate).setDynamicTooltip().onChange(async (value) => {
			ctx.settings.playback.browserRate = value;
			await ctx.save();
		});
	});
}
