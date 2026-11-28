import { MarkdownRenderChild, setIcon, type Plugin } from 'obsidian';
import type { SpeakOutSettings } from '../settings';
import type { SpeakOutPlayer } from './player';
import { sentenceAt } from './segment';
import { showSentenceMenu } from './sentence-menu';

const links = 'a[href^="speak:"], a[href^="speak-out:"], a[data-href^="speak:"], a[data-href^="speak-out:"]';

function textOffsetAtPoint(element: HTMLElement, x: number, y: number): number | null {
	const document = element.ownerDocument;
	const caret = document.caretRangeFromPoint?.(x, y);
	const position = caret ? null : document.caretPositionFromPoint?.(x, y);
	const node = caret?.startContainer ?? position?.offsetNode;
	const offset = caret?.startOffset ?? position?.offset;
	if (!node || offset === undefined || !element.contains(node)) return null;
	const point = document.createRange();
	point.setStart(node, offset);
	point.collapse(true);
	const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
	let index = 0;
	let current: Node | null;
	while ((current = walker.nextNode())) {
		if (current === node) return index + offset;
		if (point.comparePoint(current, 0) >= 0) break;
		index += current.textContent?.length ?? 0;
	}
	return index;
}

export function registerReadingMarkers(plugin: Plugin, settings: SpeakOutSettings, player: SpeakOutPlayer): void {
	plugin.registerMarkdownPostProcessor((root, context) => {
		const selector = [settings.enableLinkMarkers ? links : '', settings.enableDataAttributeMarkers ? '[data-speak-out], [data-speak]' : ''].filter(Boolean).join(', ');
		if (!selector) return;
		const elements = Array.from(root.querySelectorAll<HTMLElement>(selector));
		if (root.matches(selector)) elements.unshift(root);
		for (const element of elements) {
			if (element.nextElementSibling?.classList.contains('speak-out-button')) continue;
			const target = element.getAttribute('href') ?? element.getAttribute('data-href') ?? '';
			const match = /^(?:speak|speak-out):(.*)$/u.exec(target);
			if (match && !settings.enableLinkMarkers) continue;
			const language = match?.[1]?.trim() || element.getAttribute('lang')?.trim() || '';
			if (match) {
				for (const attr of ['href', 'data-href', 'target', 'rel', 'tabindex']) element.removeAttribute(attr);
				element.classList.remove('external-link', 'internal-link', 'is-unresolved');
			}
			element.classList.add('speak-out-content');
			const button = root.ownerDocument.createElement('button');
			button.type = 'button'; button.className = 'speak-out-button';
			button.setAttribute('aria-label', 'Speak this text');
			button.title = 'Speak this text';
			element.insertAdjacentElement('afterend', button);
			context.addChild(new MarkerButton(button, element, language, player));
		}
	});
}

class MarkerButton extends MarkdownRenderChild {
	constructor(private readonly button: HTMLButtonElement, private readonly element: HTMLElement, private readonly language: string, private readonly player: SpeakOutPlayer) {
		super(button);
	}
	onload(): void {
		const update = () => {
			const active = this.player.isMarkerPlaying(this.element);
			this.button.setAttribute('aria-pressed', String(active));
			this.button.classList.toggle('is-loading', active && this.player.state === 'loading');
			setIcon(this.button, active ? 'square' : 'volume-2');
		};
		this.register(this.player.onChange(update));
		this.registerDomEvent(this.button, 'click', (event) => {
			event.preventDefault(); event.stopPropagation();
			this.player.speak(this.element.textContent ?? '', this.language, { element: this.element }, this.element);
		});
		this.registerDomEvent(this.button, 'contextmenu', (event) => {
			const text = this.element.textContent ?? '';
			showSentenceMenu(event, text, this.language, (range) => {
				this.player.speak(text, this.language, { element: this.element }, this.element, undefined, range);
			});
		});
		this.registerDomEvent(this.element, 'click', (event) => {
			const selection = this.element.ownerDocument.defaultView?.getSelection();
			if (selection && !selection.isCollapsed) return;
			// Links inside an HTML marker keep their normal behavior.
			if (event.target instanceof Element && event.target.closest('a[href]')) return;
			event.preventDefault(); event.stopPropagation();
			const text = this.element.textContent ?? '';
			const offset = textOffsetAtPoint(this.element, event.clientX, event.clientY);
			const sentence = offset === null ? null : sentenceAt(text, this.language, offset);
			const range = sentence ? { from: sentence.from, to: sentence.to } : undefined;
			this.player.speak(text, this.language, { element: this.element }, this.element, undefined, range);
		});
		update();
	}
}
