import { requestUrl } from 'obsidian';
import type * as Obsidian from 'obsidian';
import { expect, it, vi } from 'vitest';
import type { AudioCache, PlayableAudio } from '../../src/cache/types';
import { createSynthesizerFactory } from '../../src/providers/synthesizer';
import { normalizeSettings } from '../../src/settings';

vi.mock('obsidian', async (original) => ({ ...(await original<typeof Obsidian>()), requestUrl: vi.fn() }));

it('shares requests across synthesizers and caches even when one caller aborts', async () => {
 let finish: (audio: { status: number; headers: Record<string, string>; arrayBuffer: ArrayBuffer; json: null; text: string }) => void = () => { throw new Error('request not started'); };
 const response = new Promise<{ status: number; headers: Record<string, string>; arrayBuffer: ArrayBuffer; json: null; text: string }>((resolve) => { finish = resolve; });
 vi.mocked(requestUrl).mockImplementation(() => response as never);
 const put = vi.fn(async (_key: string, _audio: PlayableAudio) => {});
 const cache: AudioCache = { get: async () => null, put, getStats: async () => ({ files: 0, bytes: 0 }), clear: async () => 0, evictIdle: async () => 0, flush: async () => {} };
 const create = createSynthesizerFactory({ cache, getSecret: () => 'secret' });
 const settings = normalizeSettings({ speechEngineId: 'openai', providerConfigs: { openai: { apiKeySecret: 'name' } } });
 const first = create(settings); const second = create(settings); if (!first || !second) throw new Error('missing synthesizer');
 const abort = new AbortController(); const one = first.load('same', '', abort.signal); const two = second.load('same', '', new AbortController().signal);
 abort.abort(); await expect(one).rejects.toMatchObject({ name: 'AbortError' });
 finish({ status: 200, headers: { 'content-type': 'audio/mpeg' }, arrayBuffer: new Uint8Array([1]).buffer, json: null, text: '' });
 const played = await two; expect(put).toHaveBeenCalledTimes(1); expect(vi.mocked(requestUrl)).toHaveBeenCalledTimes(1); played.release();
});
