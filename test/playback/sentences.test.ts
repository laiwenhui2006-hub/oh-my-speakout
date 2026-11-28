import { describe, expect, it } from 'vitest';
import { sentenceAt, sentenceRanges } from '../../src/playback/segment';

describe('sentence ranges', () => {
	it('retains UTF-16 offsets and does not split on commas', () => {
		const text = '  Hello, 🌍.  Next? Last!  ';
		const ranges = sentenceRanges(text, 'en-US');
		expect(ranges.map((range) => range.text)).toEqual(['Hello, 🌍.', 'Next?', 'Last!']);
		for (const range of ranges) expect(text.slice(range.from, range.to)).toBe(range.text);
		expect(ranges[0]?.from).toBe(2);
		expect(ranges[1]?.from).toBe(text.indexOf('Next'));
	});

	it('splits Chinese sentence punctuation, not commas', () => {
		const text = '你好，世界。今天？很好！';
		expect(sentenceRanges(text, 'zh-CN')).toEqual([
			{ text: '你好，世界。', from: 0, to: 6 },
			{ text: '今天？', from: 6, to: 9 },
			{ text: '很好！', from: 9, to: 12 },
		]);
	});

	it('selects the containing or following sentence and rejects out-of-range offsets', () => {
		const text = '  First.  Second!  ';
		const ranges = sentenceRanges(text, 'en');
		expect(sentenceAt(text, 'en', 0)).toEqual(ranges[0]);
		expect(sentenceAt(text, 'en', 4)).toEqual(ranges[0]);
		expect(sentenceAt(text, 'en', 8)).toEqual(ranges[1]);
		expect(sentenceAt(text, 'en', 11)).toEqual(ranges[1]);
		expect(sentenceAt(text, 'en', text.length - 1)).toBeNull();
		for (const offset of [-1, text.length, 1.5, NaN]) expect(sentenceAt(text, 'en', offset)).toBeNull();
		expect(sentenceAt('   ', 'en', 1)).toBeNull();
	});

	it('falls back for invalid locales', () => {
		expect(sentenceRanges('One. Two.', 'not_a_locale').map((range) => range.text)).toEqual(['One.', 'Two.']);
	});
});
