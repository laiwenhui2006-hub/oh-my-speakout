export interface TextSegment {
	text: string;
	from: number;
	to: number;
}

/** Whole sentences (no length limit) with UTF-16 offsets into `text`. */
export function sentenceRanges(text: string, language: string): TextSegment[] {
	let segmenter: Intl.Segmenter;
	try {
		segmenter = new Intl.Segmenter(language || undefined, { granularity: 'sentence' });
	} catch {
		segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
	}
	const result: TextSegment[] = [];
	for (const sentence of segmenter.segment(text)) {
		let from = sentence.index;
		let to = from + sentence.segment.length;
		while (from < to && /\s/u.test(text[from] ?? '')) from++;
		while (to > from && /\s/u.test(text[to - 1] ?? '')) to--;
		if (from < to) result.push({ text: text.slice(from, to), from, to });
	}
	return result;
}

/** Find the containing sentence, or the next sentence when in whitespace. */
export function sentenceAt(text: string, language: string, offset: number): TextSegment | null {
	if (!Number.isInteger(offset) || offset < 0 || offset >= text.length) return null;
	return sentenceRanges(text, language).find((sentence) => offset < sentence.to) ?? null;
}

/** Split sentences without losing the original UTF-16 offsets. */
export function splitSentences(text: string, language: string, maxChars: number): TextSegment[] {
	const result: TextSegment[] = [];
	const limit = Math.max(1, Math.floor(Number.isFinite(maxChars) ? maxChars : text.length || 1));
	let segmenter: Intl.Segmenter;
	try {
		segmenter = new Intl.Segmenter(language || undefined, { granularity: 'sentence' });
	} catch {
		segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
	}
	for (const sentence of segmenter.segment(text)) {
		let start = sentence.index;
		const end = start + sentence.segment.length;
		while (start < end) {
			while (start < end && /\s/u.test(text[start] ?? '')) start++;
			if (start >= end) break;
			let cut = Math.min(start + limit, end);
			if (cut < end && !/\s/u.test(text[cut] ?? '')) {
				let wordEnd = cut;
				while (wordEnd > start && !/\s/u.test(text[wordEnd - 1] ?? '')) wordEnd--;
				if (wordEnd > start) cut = wordEnd;
			}
			// Avoid breaking a surrogate pair when possible.
			if (cut < end && cut > start && /[\uD800-\uDBFF]/u.test(text[cut - 1] ?? '') && /[\uDC00-\uDFFF]/u.test(text[cut] ?? '') && cut - start > 1) cut--;
			let trimmedEnd = cut;
			while (trimmedEnd > start && /\s/u.test(text[trimmedEnd - 1] ?? '')) trimmedEnd--;
			if (trimmedEnd > start) result.push({ text: text.slice(start, trimmedEnd), from: start, to: trimmedEnd });
			start = cut;
		}
	}
	return result;
}
