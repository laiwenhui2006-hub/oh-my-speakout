export type SpeakMarkerEdit =
	| { ok: true; from: number; to: number; insert: string; cursor: number }
	| { ok: false; reason: string };

interface Range { from: number; to: number }


function forbiddenRanges(doc: string): Range[] {
	const ranges: Range[] = [];
	let fence: { from: number; character: string; length: number } | undefined;
	for (const line of doc.matchAll(/[^\r\n]*(?:\r\n|\r|\n|$)/gu)) {
		if (!line[0]) continue;
		const match = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)/u.exec(line[0]);
		if (!match) continue;
		const delimiter = match[1] ?? '';
		if (!fence) fence = { from: line.index, character: delimiter[0] ?? '', length: delimiter.length };
		else if (delimiter[0] === fence.character && delimiter.length >= fence.length && !(match[2] ?? '').trim()) {
			ranges.push({ from: fence.from, to: line.index + line[0].length });
			fence = undefined;
		}
	}
	if (fence) ranges.push({ from: fence.from, to: doc.length });

	// Backtick runs close only on another run of the same length, on the same line.
	for (const line of doc.matchAll(/[^\r\n]+/gu)) {
		const runs = [...line[0].matchAll(/`+/gu)];
		for (let i = 0; i < runs.length; i++) {
			const opening = runs[i];
			if (!opening) continue;
			const closingIndex = runs.findIndex((run, index) => index > i && run[0].length === opening[0].length);
			if (closingIndex < 0) continue;
			const closing = runs[closingIndex];
			if (!closing) continue;
			ranges.push({ from: line.index + opening.index, to: line.index + closing.index + closing[0].length });
			i = closingIndex;
		}
	}

	for (let start = 0; start < doc.length; start++) {
		const bracket = doc[start] === '!' && doc[start + 1] === '[' ? start + 1 : start;
		if (doc[bracket] !== '[') continue;
		if (doc[bracket + 1] === '[') {
			const end = doc.indexOf(']]', bracket + 2);
			if (end >= 0 && !/[\r\n]/u.test(doc.slice(bracket, end))) {
				ranges.push({ from: start, to: end + 2 });
				start = end + 1;
			}
			continue;
		}
		let cursor = bracket + 1;
		let depth = 1;
		for (; cursor < doc.length && depth > 0; cursor++) {
			const character = doc[cursor];
			if (character === '\n' || character === '\r') break;
			if (character === '\\') { cursor++; continue; }
			if (character === '[') depth++;
			if (character === ']') depth--;
		}
		if (depth !== 0 || doc[cursor] !== '(') continue;
		cursor++;
		depth = 1;
		for (; cursor < doc.length && depth > 0; cursor++) {
			const character = doc[cursor];
			if (character === '\n' || character === '\r') break;
			if (character === '\\') { cursor++; continue; }
			if (character === '(') depth++;
			if (character === ')') depth--;
		}
		if (depth === 0) {
			ranges.push({ from: start, to: cursor });
			start = cursor - 1;
		}
	}

	const tags: { name: string; from: number; marked: boolean }[] = [];
	for (const match of doc.matchAll(/<\/?([a-z][\w:-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>/giu)) {
		const tag = match[0];
		const name = (match[1] ?? '').toLowerCase();
		if (tag.startsWith('</')) {
			let index = tags.length - 1;
			while (index >= 0 && tags[index]?.name !== name) index--;
			if (index < 0) continue;
			const opening = tags[index];
			if (opening?.marked) ranges.push({ from: opening.from, to: match.index + tag.length });
			tags.splice(index, 1);
		} else {
			const attributes = tag.slice(1 + name.length);
			const marked = [...attributes.matchAll(/(?:^|\s)([^\s=/>]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gu)]
				.some((attribute) => /^(?:data-speak|data-speak-out)$/iu.test(attribute[1] ?? ''));
			if (/\/\s*>$/u.test(tag)) {
				if (marked) ranges.push({ from: match.index, to: match.index + tag.length });
			} else tags.push({ name, from: match.index, marked });
		}
	}
	for (const tag of tags) if (tag.marked) ranges.push({ from: tag.from, to: doc.length });
	return ranges;
}

/** Plans wrapping doc[from, to) as a `[text](speak:)` marker; offsets are string indices into `doc`. */
export function planSpeakMarker(doc: string, from: number, to: number): SpeakMarkerEdit {
	if (from > to) [from, to] = [to, from];
	const selection = doc.slice(from, to);
	const trimmed = selection.trim();
	if (!trimmed) return { ok: false, reason: 'Select text to mark for speech.' };
	from += selection.length - selection.trimStart().length;
	to = from + trimmed.length;
	if (/[\r\n]/u.test(trimmed)) return { ok: false, reason: 'Select text on one line.' };
	if (trimmed.includes('[') || trimmed.includes(']')) return { ok: false, reason: 'Select text without brackets.' };
	if (forbiddenRanges(doc).some((range) => from < range.to && to > range.from)) {
		return { ok: false, reason: 'Select text outside links, markers, and code.' };
	}
	const insert = `[${trimmed}](speak:)`;
	return { ok: true, from, to, insert, cursor: from + insert.length };
}
