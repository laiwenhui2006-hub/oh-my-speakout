import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { editorInfoField, editorLivePreviewField, setIcon, type Editor, type Plugin } from 'obsidian';
import type { SpeakOutSettings } from '../settings';
import { editorViews, highlightField } from './highlight';
import { toSpeechText } from './markdown-text';
import type { SpeakOutPlayer } from './player';
import { showSentenceMenu } from './sentence-menu';

interface Marker { from: number; to: number; text: string; language: string; identity: object }

class SpeakerWidget extends WidgetType {
	private unsubscribe: (() => void) | null = null;
	constructor(private readonly marker: Marker, private readonly editor: Editor, private readonly player: SpeakOutPlayer) { super(); }
	eq(other: SpeakerWidget): boolean { return this.marker.from === other.marker.from && this.marker.text === other.marker.text && this.marker.language === other.marker.language; }
	toDOM(view: EditorView): HTMLElement {
		const button = view.dom.ownerDocument.createElement('button');
		button.type = 'button'; button.className = 'speak-out-button';
		button.setAttribute('aria-label', 'Speak this text');
		const update = () => {
			const active = this.player.isMarkerPlaying(this.marker.identity);
			button.setAttribute('aria-pressed', String(active));
			button.classList.toggle('is-loading', active && this.player.state === 'loading');
			setIcon(button, active ? 'square' : 'volume-2');
		};
		this.unsubscribe = this.player.onChange(update);
		button.addEventListener('click', (event) => {
			event.preventDefault(); event.stopPropagation();
			const { text, offsets } = toSpeechText(this.marker.text);
			this.player.speak(text, this.marker.language, { editor: this.editor, baseOffset: this.marker.from + 1 }, this.marker.identity, offsets);
		});
		button.addEventListener('contextmenu', (event) => {
			const { text, offsets } = toSpeechText(this.marker.text);
			showSentenceMenu(event, text, this.marker.language, (range) => {
				this.player.speak(text, this.marker.language, { editor: this.editor, baseOffset: this.marker.from + 1 }, this.marker.identity, offsets, range);
			});
		});
		update();
		return button;
	}
	ignoreEvent(): boolean { return false; }
	destroy(): void { this.unsubscribe?.(); this.unsubscribe = null; }
}

export function registerEditorPlayback(plugin: Plugin, settings: SpeakOutSettings, player: SpeakOutPlayer): void {
	const extension = ViewPlugin.fromClass(class {
		decorations: DecorationSet = Decoration.none;
		private readonly editor: Editor | null;
		private markers: Marker[] = [];
		constructor(private readonly view: EditorView) {
			this.editor = view.state.field(editorInfoField, false)?.editor ?? null;
			if (this.editor) editorViews.set(this.editor, view);
			this.rebuild();
		}
		update(update: ViewUpdate): void {
			if (update.docChanged && this.editor) player.editorChanged(this.editor);
			if (update.docChanged) this.rebuild();
		}
		destroy(): void {
			if (this.editor && editorViews.get(this.editor) === this.view) editorViews.delete(this.editor);
		}
		private rebuild(): void {
			if (!this.editor || !settings.enableLinkMarkers || !this.view.state.field(editorLivePreviewField, false)) {
				this.decorations = Decoration.none; this.markers = []; return;
			}
			const old = this.markers;
			this.markers = [];
			const document = this.view.state.doc.toString();
			for (const match of document.matchAll(/(?<!!)\[([^\]\n]+)\]\((?:speak|speak-out):([^\n)]*)\)/gu)) {
				const from = match.index;
				const text = match[1] ?? '';
				const language = (match[2] ?? '').trim();
				const existing = old.find((entry) => entry.from === from && entry.text === text && entry.language === language);
				this.markers.push({ from, to: from + match[0].length, text, language, identity: existing?.identity ?? {} });
			}
			this.decorations = Decoration.set(this.markers.map((marker) => Decoration.widget({ widget: new SpeakerWidget(marker, this.editor as Editor, player), side: 1 }).range(marker.to)));
		}
		click(event: MouseEvent): boolean {
			if (!settings.enableLinkMarkers || !(event.target instanceof Element)) return false;
			const anchor = event.target.closest('a');
			const href = anchor?.getAttribute('href') ?? anchor?.getAttribute('data-href') ?? '';
			if (!anchor || !/^(?:speak|speak-out):/u.test(href) || !this.editor) return false;
			const position = this.view.posAtDOM(anchor);
			const marker = this.markers.find((entry) => position >= entry.from && position <= entry.to);
			if (!marker) return false;
			event.preventDefault(); event.stopPropagation();
			const { text, offsets } = toSpeechText(marker.text);
			player.speak(text, marker.language, { editor: this.editor, baseOffset: marker.from + 1 }, marker.identity, offsets);
			return true;
		}
	}, { decorations: (value) => value.decorations, eventHandlers: { click(event) { return this.click(event); } } });
	plugin.registerEditorExtension([highlightField, extension]);
}
