import { describe, expect, it } from 'vitest';
import { planSpeakMarker } from '../../src/playback/mark-selection';

describe('planSpeakMarker', () => {
	it('trims the selection, preserves surrounding whitespace and positions the cursor', () => {
		const doc = 'before  你好世界  after';
		const from = doc.indexOf('  你好');
		const to = doc.indexOf('after');
		const insert = '[你好世界](speak:)';
		expect(planSpeakMarker(doc, to, from)).toEqual({ ok: true, from: from + 2, to: to - 2, insert, cursor: from + 2 + insert.length });
	});

	it('rejects empty, whitespace-only, multiline and bracketed selections', () => {
		for (const text of ['', ' \t\n ', 'one\ntwo', 'one\rtwo', 'one[two', 'one]two']) {
			expect(planSpeakMarker(text, 0, text.length).ok, text).toBe(false);
		}
	});

	it.each([
		'[hello](speak:fr)', '[hello](speak-out:en)', '[hello](https://example.test/a(b))',
		'[hello](https://example.test/a(b(c)))',
		'![hello](image.png)', '[[hello|alias]]', '![[hello]]',
	])('rejects selection inside and across %s', (marker) => {
		const doc = `a ${marker} z`;
		const inside = doc.indexOf('hello');
		expect(planSpeakMarker(doc, inside, inside + 3).ok).toBe(false);
		expect(planSpeakMarker(doc, 0, inside + 3).ok).toBe(false);
		expect(planSpeakMarker(doc, 0, doc.length).ok).toBe(false);
		if (marker.includes('speak:')) {
			const target = doc.indexOf('speak:');
			expect(planSpeakMarker(doc, target, target + 5).ok).toBe(false);
		}
	});

	it.each(['[x](speak:)', '[x](url)', '![[x]]', '`x`', '<span data-speak>x</span>'])('allows touching %s without overlap', (marker) => {
		const doc = `a${marker}z`;
		expect(planSpeakMarker(doc, 0, 1).ok).toBe(true);
		expect(planSpeakMarker(doc, doc.length - 1, doc.length).ok).toBe(true);
	});

	it.each([
		'<span data-speak-out lang="fr">Bonjour</span>',
		'<div data-speak>\n<span>Bonjour</span>\n</div>',
		'<span data-speak><span>Bonjour</span> still</span>',
	])('rejects selections across marked HTML elements: %s', (html) => {
		const doc = `before ${html} after`;
		const word = doc.indexOf('Bonjour');
		expect(planSpeakMarker(doc, word, word + 3).ok).toBe(false);
		const tag = doc.indexOf('data-speak');
		expect(planSpeakMarker(doc, tag, tag + 4).ok).toBe(false);
		const close = doc.lastIndexOf('</');
		expect(planSpeakMarker(doc, close + 2, close + 4).ok).toBe(false);
	});

	it.each(['`code`', '``code ` inside``'])('rejects selections inside inline code %s', (code) => {
		const index = code.indexOf('code');
		expect(planSpeakMarker(code, index, index + 4).ok).toBe(false);
	});

	it.each(['```', '~~~'])('rejects content and delimiters in %s fences', (fence) => {
		const doc = `before\n${fence}ts\ncode here\n${fence}\nafter`;
		const code = doc.indexOf('code');
		expect(planSpeakMarker(doc, code, code + 4).ok).toBe(false);
		const opener = doc.indexOf(fence);
		expect(planSpeakMarker(doc, opener, opener + fence.length).ok).toBe(false);
		const after = doc.indexOf('after');
		expect(planSpeakMarker(doc, after, after + 5).ok).toBe(true);
	});

	it('rejects content in an unclosed fence', () => {
		const doc = '```\ncode here';
		expect(planSpeakMarker(doc, 4, 8).ok).toBe(false);
	});
});
