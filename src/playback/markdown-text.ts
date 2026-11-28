export interface SpeechText {
	text: string;
	/** UTF-16 source index for each output code unit. */
	offsets: number[];
}

/** Remove Markdown syntax while retaining source positions for editor highlights. */
export function toSpeechText(markdown: string): SpeechText {
	const keep = new Uint8Array(markdown.length).fill(1);
	const hide = (start: number, end: number) => keep.fill(0, start, end);
	const removeMatches = (pattern: RegExp) => {
		for (const match of markdown.matchAll(pattern)) hide(match.index, match.index + match[0].length);
	};
	const front = /^(?:\uFEFF)?---[ \t]*\r?\n[\s\S]*?^---[ \t]*(?:\r?\n|$)/mu.exec(markdown);
	if (front?.index === 0) hide(0, front[0].length);
	removeMatches(/^[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]{0,3}\1[ \t]*(?:\r?\n|$)/gmu);
	removeMatches(/%%[\s\S]*?%%/gu);
	removeMatches(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^\n)]*\)/gu);
	removeMatches(/\[\^[^\]]+\]/gu);
	removeMatches(/<[^>\n]*>/gu);
	for (const match of markdown.matchAll(/\[\[([^\]\n]+)\]\]/gu)) {
		const body = match[1] ?? '';
		const alias = body.lastIndexOf('|');
		const start = match.index;
		hide(start, start + 2 + (alias >= 0 ? alias + 1 : 0));
		hide(start + match[0].length - 2, start + match[0].length);
	}
	for (const match of markdown.matchAll(/(?<!!)\[([^\]\n]*)\]\([^\n)]*\)/gu)) {
		const start = match.index;
		hide(start, start + 1);
		hide(start + 1 + (match[1] ?? '').length, start + match[0].length);
	}
	for (const match of markdown.matchAll(/^[ \t]*(?:(?:#{1,6}[ \t]+)|(?:>[ \t]?)|(?:[-+*][ \t]+)|(?:\d+[.)][ \t]+))+/gmu)) hide(match.index, match.index + match[0].length);
	for (const match of markdown.matchAll(/(`+)([^`\n]+)\1|\*{1,3}|_{1,3}|~~/gu)) {
		const start = match.index;
		if (match[2] !== undefined) {
			const size = (match[1] ?? '').length;
			hide(start, start + size);
			hide(start + match[0].length - size, start + match[0].length);
		} else hide(start, start + match[0].length);
	}
	let text = '';
	const offsets: number[] = [];
	for (let i = 0; i < markdown.length; i++) {
		if (keep[i]) {
			text += markdown[i];
			offsets.push(i);
		}
	}
	return { text, offsets };
}
