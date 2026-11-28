import { describe, expect, it } from 'vitest';
import { planSpeakMarker } from '../../src/playback/mark-selection';

function plan(doc: string, selected: string, occurrence = 0) {
	let from = -1;
	for (let i = 0; i <= occurrence; i++) from = doc.indexOf(selected, from + 1);
	if (from < 0) throw new Error(`"${selected}" not in doc`);
	return planSpeakMarker(doc, from, from + selected.length);
}

describe('planSpeakMarker', () => {
	it('wraps plain text and places the cursor after the marker', () => {
		const doc = 'Say hello world now.';
		const edit = plan(doc, 'hello world');
		expect(edit).toEqual({ ok: true, from: 4, to: 15, insert: '[hello world](speak:)', cursor: 4 + '[hello world](speak:)'.length });
	});

	it('trims surrounding whitespace and accepts a reversed range', () => {
		const doc = 'A  你好世界  B';
		const from = doc.indexOf(' ', 1);
		const to = doc.lastIndexOf(' ') + 1;
		const edit = planSpeakMarker(doc, to, from);
		expect(edit).toMatchObject({ ok: true, from: doc.indexOf('你'), to: doc.indexOf('界') + 1, insert: '[你好世界](speak:)' });
	});

	it('rejects empty, multi-line and bracketed selections', () => {
		expect(planSpeakMarker('a   b', 1, 4).ok).toBe(false);
		expect(plan('one\ntwo', 'one\ntwo').ok).toBe(false);
		expect(plan('one\r\ntwo', 'one\r\ntwo').ok).toBe(false);
		expect(plan('a [b c', '[b c').ok).toBe(false);
		expect(plan('a b] c', 'b]').ok).toBe(false);
	});

	it('forbids nesting inside or around an existing speak marker', () => {
		const doc = 'Before [hello there](speak:fr-FR) after.';
		expect(plan(doc, 'hello').ok).toBe(false);
		expect(plan(doc, 'fr-FR').ok).toBe(false);
		expect(plan(doc, 'Before [hello').ok).toBe(false);
		expect(plan(doc, '(speak:fr-FR) after').ok).toBe(false);
		expect(plan('x [y](speak-out:) z', 'y').ok).toBe(false);
	});

	it('forbids selections containing a whole marker (bracket rule or overlap)', () => {
		const doc = 'Before [hello](speak:) after.';
		const from = 0;
		const to = doc.length;
		expect(planSpeakMarker(doc, from, to).ok).toBe(false);
	});

	it('allows selections that only touch a marker boundary', () => {
		const doc = 'Lead[hello](speak:)tail end';
		expect(plan(doc, 'Lead')).toMatchObject({ ok: true, insert: '[Lead](speak:)' });
		expect(plan(doc, 'tail')).toMatchObject({ ok: true, insert: '[tail](speak:)' });
	});

	it('forbids overlapping other links, images and wikilinks', () => {
		expect(plan('See [docs](https://x.y) here', 'docs').ok).toBe(false);
		expect(plan('See [docs](https://x.y) here', 'x.y').ok).toBe(false);
		expect(plan('Pic ![alt text](a.png) end', 'alt text').ok).toBe(false);
		expect(plan('Go [[Some note]] now', 'Some note').ok).toBe(false);
		expect(plan('Go ![[Some note]] now', 'Some').ok).toBe(false);
		expect(plan('See [docs](https://x.y) here', 'here')).toMatchObject({ ok: true });
	});

	it('forbids overlapping data-speak-out elements, including multi-line ones', () => {
		const doc = 'Hi <span data-speak-out lang="fr">Bonjour\nmonde</span> bye';
		expect(plan(doc, 'Bonjour').ok).toBe(false);
		expect(plan(doc, 'monde').ok).toBe(false);
		expect(plan('A <b data-speak>word</b> B', 'word').ok).toBe(false);
		expect(plan(doc, 'bye')).toMatchObject({ ok: true });
		expect(plan('A <b>word</b> B', 'word')).toMatchObject({ ok: true });
	});

	it('forbids inline code and fenced code blocks', () => {
		expect(plan('Run `npm test` now', 'npm test').ok).toBe(false);
		const fenced = 'Intro\n```js\nconst value = 1;\n```\nOutro text';
		expect(plan(fenced, 'const value').ok).toBe(false);
		expect(plan('Intro\n~~~\ninside text\n~~~\n', 'inside text').ok).toBe(false);
		expect(plan(fenced, 'Outro text')).toMatchObject({ ok: true });
	});

	it('gives a readable reason when rejecting', () => {
		const edit = plan('x [y](speak:) z', 'y');
		expect(edit.ok).toBe(false);
		if (!edit.ok) expect(edit.reason.length).toBeGreaterThan(5);
	});
});
