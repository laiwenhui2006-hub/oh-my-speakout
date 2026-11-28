import { MarkdownView, Notice, Platform, setIcon, type Editor, type Plugin } from 'obsidian';
import type { SpeakOutSettings } from '../settings';
import { registerEditorPlayback } from './editor';
import { planSpeakMarker } from './mark-selection';
import { toSpeechText } from './markdown-text';
import { registerReadingMarkers } from './markers';
import type { PlayerState, SpeakOutPlayer } from './player';

const STATE_LABELS: Record<PlayerState, string> = {
	idle: '',
	loading: 'Loading speech',
	playing: 'Speaking',
	paused: 'Speech paused',
};

function speakEditor(editor: Editor, player: SpeakOutPlayer, selection: boolean): void {
	const source = selection ? editor.getSelection() : editor.getValue();
	if (!source.trim()) { new Notice(selection ? 'Select text to speak.' : 'The note is empty.'); return; }
	const { text, offsets } = toSpeechText(source);
	const baseOffset = selection ? editor.posToOffset(editor.getCursor('from')) : 0;
	player.speak(text, '', { editor, baseOffset }, undefined, offsets);
}

function planEditorSelection(editor: Editor) {
	return planSpeakMarker(editor.getValue(), editor.posToOffset(editor.getCursor('from')), editor.posToOffset(editor.getCursor('to')));
}

function markEditorSelection(editor: Editor): void {
	const plan = planEditorSelection(editor);
	if (!plan.ok) { new Notice(plan.reason); return; }
	editor.replaceRange(plan.insert, editor.offsetToPos(plan.from), editor.offsetToPos(plan.to));
	editor.setCursor(editor.offsetToPos(plan.cursor));
}

export function registerSpeakOutUI(plugin: Plugin, settings: SpeakOutSettings, player: SpeakOutPlayer): void {
	registerEditorPlayback(plugin, settings, player);
	registerReadingMarkers(plugin, settings, player);
	plugin.addCommand({ id: 'speak-note', name: 'Speak note', callback: () => {
		const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view) { new Notice('Open a note to speak.'); return; }
		if (view.getMode() === 'source') speakEditor(view.editor, player, false);
		else {
			const { text, offsets } = toSpeechText(view.getViewData());
			player.speak(text, '', undefined, undefined, offsets);
		}
	} });
	plugin.addCommand({ id: 'speak-selection', name: 'Speak selection', callback: () => {
		const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
		if (view?.getMode() === 'source') speakEditor(view.editor, player, true);
		else {
			const text = view?.containerEl.ownerDocument.defaultView?.getSelection()?.toString() ?? '';
			if (text.trim()) player.speak(text);
			else new Notice('Select text to speak.');
		}
	} });
	plugin.addCommand({
		id: 'mark-selection',
		name: 'Mark selection for speech',
		editorCheckCallback: (checking, editor) => {
			if (!editor.getSelection()) return false;
			if (!checking) markEditorSelection(editor);
			return true;
		},
	});
	plugin.addCommand({ id: 'pause-resume', name: 'Pause or resume speech', callback: () => player.pauseResume() });
	plugin.addCommand({ id: 'stop', name: 'Stop speech', callback: () => player.stop() });
	plugin.addCommand({ id: 'next-sentence', name: 'Next sentence', callback: () => player.next() });
	plugin.addCommand({ id: 'previous-sentence', name: 'Previous sentence', callback: () => player.previous() });
	plugin.registerEvent(plugin.app.workspace.on('editor-menu', (menu, editor) => {
		if (editor.getSelection() && planEditorSelection(editor).ok) {
			menu.addItem((item) => item.setTitle('Mark selection for speech').setIcon('text-cursor-input').onClick(() => markEditorSelection(editor)));
		}
		menu.addItem((item) => item.setTitle('Speak selection').setIcon('volume-2').onClick(() => speakEditor(editor, player, true)));
		menu.addItem((item) => item.setTitle('Speak note').setIcon('volume-2').onClick(() => speakEditor(editor, player, false)));
	}));
	if (Platform.isDesktop) {
		const status = plugin.addStatusBarItem();
		status.addClass('speak-out-status');
		const label = status.createSpan();
		for (const [name, icon, action] of [
			['Previous sentence', 'skip-back', () => player.previous()],
			['Pause or resume', 'pause', () => player.pauseResume()],
			['Stop', 'square', () => player.stop()],
			['Next sentence', 'skip-forward', () => player.next()],
		] as const) {
			const button = status.createEl('button', { attr: { 'aria-label': name, title: name } });
			setIcon(button, icon);
			plugin.registerDomEvent(button, 'click', action);
		}
		const update = () => {
			label.setText(STATE_LABELS[player.state]);
			status.toggle(player.state !== 'idle');
		};
		plugin.register(player.onChange(update)); update();
	}
}
