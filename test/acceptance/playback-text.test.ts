import { describe, expect, it } from 'vitest';
import { toSpeechText } from '../../src/playback/markdown-text';
import { splitSentences, type TextSegment } from '../../src/playback/segment';

function expectValidSegments(text: string, segments: TextSegment[]) {
	let previousEnd = 0;
	for (const segment of segments) {
		expect(segment.from).toBeGreaterThanOrEqual(previousEnd);
		expect(segment.to).toBeGreaterThan(segment.from);
		expect(text.slice(segment.from, segment.to)).toBe(segment.text);
		expect(segment.text.trim()).toBe(segment.text);
		previousEnd = segment.to;
	}
	const covered = segments.map((segment) => segment.text).join('').replace(/\s/g, '');
	expect(covered).toBe(text.replace(/\s/g, ''));
}

describe('splitSentences', () => {
	it('splits English sentences with offsets into the input', () => {
		const text = 'Hello world. How are you?  Fine!';
		const segments = splitSentences(text, 'en-US', 4096);

		expect(segments.map((segment) => segment.text)).toEqual(['Hello world.', 'How are you?', 'Fine!']);
		expectValidSegments(text, segments);
	});

	it('splits Chinese sentences on full-width punctuation', () => {
		const text = '你好。今天怎么样？很好！';
		const segments = splitSentences(text, 'zh-CN', 4096);

		expect(segments.map((segment) => segment.text)).toEqual(['你好。', '今天怎么样？', '很好！']);
		expectValidSegments(text, segments);
	});

	it('breaks sentences longer than maxChars', () => {
		const text = `${'word '.repeat(120)}end.`;
		const segments = splitSentences(text, '', 100);

		expect(segments.length).toBeGreaterThan(1);
		for (const segment of segments) {
			expect(segment.text.length).toBeLessThanOrEqual(100);
		}
		expectValidSegments(text, segments);
	});

	it('returns nothing for blank text', () => {
		expect(splitSentences('  \n\t ', '', 4096)).toEqual([]);
	});
});

describe('toSpeechText', () => {
	function expectMapped(source: string) {
		const result = toSpeechText(source);
		expect(result.offsets.length).toBe(result.text.length);
		for (let i = 0; i < result.text.length; i++) {
			const char = result.text[i] ?? '';
			if (/\S/.test(char)) {
				expect(source[result.offsets[i] ?? -1]).toBe(char);
			}
		}
		for (let i = 1; i < result.offsets.length; i++) {
			expect(result.offsets[i]).toBeGreaterThanOrEqual(result.offsets[i - 1] ?? -1);
		}
		return result.text.replace(/\s+/g, ' ').trim();
	}

	it('drops frontmatter, heading marks and emphasis', () => {
		expect(expectMapped('---\ntitle: x\n---\n# Heading\n\nSome **bold** and _italic_ text.')).toBe(
			'Heading Some bold and italic text.',
		);
	});

	it('speaks link text, wikilink aliases and speak markers', () => {
		expect(expectMapped('See [docs](https://x.y/z), [[Page|the page]], [[Other]] and [Bonjour](speak:fr-FR).')).toBe(
			'See docs, the page, Other and Bonjour.',
		);
	});

	it('skips code blocks, images, comments, footnote refs and HTML tags', () => {
		const source = [
			'Intro.[^1]',
			'',
			'```js',
			'const x = 1;',
			'```',
			'',
			'![[diagram.png]] ![alt](img.png) %%hidden%% <span data-speak-out>Tagged</span> `inline`.',
		].join('\n');

		expect(expectMapped(source)).toBe('Intro. Tagged inline.');
	});
});
