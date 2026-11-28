import { Menu } from 'obsidian';
import { sentenceRanges } from './segment';

export function showSentenceMenu(event: MouseEvent, text: string, language: string, play: (range?: { from: number; to: number }) => void): void {
	event.preventDefault();
	event.stopPropagation();
	const menu = new Menu();
	menu.addItem((item) => item.setTitle('Play all').setIcon('volume-2').onClick(() => play()));
	for (const sentence of sentenceRanges(text, language)) {
		const label = Array.from(sentence.text);
		const title = label.length > 40 ? `${label.slice(0, 40).join('')}…` : sentence.text;
		menu.addItem((item) => item.setTitle(title).onClick(() => play({ from: sentence.from, to: sentence.to })));
	}
	menu.showAtMouseEvent(event);
}
