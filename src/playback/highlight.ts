import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import type { Editor } from 'obsidian';

const setHighlight = StateEffect.define<{ from: number; to: number } | null>();
export const highlightField = StateField.define<DecorationSet>({
	create: () => Decoration.none,
	update(value, transaction) {
		value = value.map(transaction.changes);
		for (const effect of transaction.effects) {
			if (effect.is(setHighlight)) {
				const range = effect.value;
				value = range && range.from < range.to
					? Decoration.set([Decoration.mark({ class: 'speak-out-current-sentence' }).range(range.from, range.to)])
					: Decoration.none;
			}
		}
		return value;
	},
	provide: (field) => EditorView.decorations.from(field),
});

/** The extension supplies the editor view without relying on Obsidian internals. */
export const editorViews = new Map<Editor, EditorView>();

export interface HighlightTarget {
	editor?: Editor;
	baseOffset?: number;
	element?: HTMLElement;
}

export function clearHighlight(target: HighlightTarget | undefined): void {
	const view = target?.editor ? editorViews.get(target.editor) : undefined;
	if (view) view.dispatch({ effects: setHighlight.of(null) });
	if (typeof CSS !== 'undefined' && 'highlights' in CSS) (CSS.highlights as HighlightRegistry & { delete(name: string): boolean }).delete('speak-out-current-sentence');
}

export function showHighlight(target: HighlightTarget | undefined, from: number, to: number, scroll: boolean): void {
	if (!target) return;
	if (target.editor) {
		const view = editorViews.get(target.editor);
		if (!view) return;
		const start = Math.max(0, Math.min(view.state.doc.length, (target.baseOffset ?? 0) + from));
		const end = Math.max(start, Math.min(view.state.doc.length, (target.baseOffset ?? 0) + to));
		view.dispatch({ effects: scroll ? [setHighlight.of({ from: start, to: end }), EditorView.scrollIntoView(start)] : [setHighlight.of({ from: start, to: end })] });
	} else if (target.element && typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined') {
		const root = target.element;
		const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		let node: Node | null;
		let offset = 0;
		const range = root.ownerDocument.createRange();
		let started = false;
		while ((node = walker.nextNode())) {
			const length = node.textContent?.length ?? 0;
			if (!started && from < offset + length) {
				range.setStart(node, Math.max(0, from - offset));
				started = true;
			}
			if (started && to <= offset + length) {
				range.setEnd(node, Math.max(0, to - offset));
				(CSS.highlights as HighlightRegistry & { set(name: string, highlight: Highlight): void }).set('speak-out-current-sentence', new Highlight(range));
				if (scroll) root.scrollIntoView({ block: 'nearest' });
				return;
			}
			offset += length;
		}
	}
}
