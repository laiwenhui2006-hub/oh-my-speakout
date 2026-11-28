import { requestUrl } from 'obsidian';
import type * as Obsidian from 'obsidian';
import { expect, it, vi } from 'vitest';
import { hume } from '../../src/providers/hume';

vi.mock('obsidian', async (original) => ({
	...(await original<typeof Obsidian>()),
	requestUrl: vi.fn(),
}));

it('surfaces Hume fault details', async () => {
	vi.mocked(requestUrl).mockResolvedValue({
		status: 403,
		headers: {},
		arrayBuffer: new ArrayBuffer(0),
		json: { fault: { faultstring: 'invalid access token' } },
		text: '',
	});
	await expect(hume.listVoices({ sourceType: 'HUME_AI' }, () => 'key'))
		.rejects.toThrow('HTTP 403: invalid access token');
});
