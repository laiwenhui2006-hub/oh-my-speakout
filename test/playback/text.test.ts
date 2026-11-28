import { describe, expect, it } from 'vitest';
import { splitSentences } from '../../src/playback/segment';
import { toSpeechText } from '../../src/playback/markdown-text';

describe('text offsets', () => {
	it('hard splits long unbroken text and tolerates an invalid locale', () => {
		const text = '  abcdefghij  ';
		const parts = splitSentences(text, 'not_a_locale', 3);
		expect(parts.map((part) => part.text)).toEqual(['abc', 'def', 'ghi', 'j']);
		for (const part of parts) expect(text.slice(part.from, part.to)).toBe(part.text);
	});
	it('preserves source coordinates through nested markers', () => {
		const source = '> - Read [**this**](speak:fr) and [[a|alias]] with `code`.';
		const result = toSpeechText(source);
		expect(result.text.trim()).toBe('Read this and alias with code.');
		for (let index = 0; index < result.text.length; index++) expect(result.text[index]).toBe(source[result.offsets[index] ?? -1]);
	});
	it('does not remove a later horizontal rule as frontmatter', () => {
		const result = toSpeechText('Intro\n---\nvisible\n---\nEnd');
		expect(result.text).toContain('visible');
	});
});
