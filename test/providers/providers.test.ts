import { requestUrl } from 'obsidian';
import type * as Obsidian from 'obsidian';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getProvider, normalizeProviderConfigs } from '../../src/providers/registry';
import { signPollyRequest } from '../../src/providers/polly';

vi.mock('obsidian', async (original) => ({ ...(await original<typeof Obsidian>()), requestUrl: vi.fn() }));
const request = vi.mocked(requestUrl);
const binary = { status: 200, headers: { 'content-type': 'audio/mpeg' }, arrayBuffer: new Uint8Array([1, 2, 3]).buffer, json: null, text: '' };
beforeEach(() => request.mockReset());
function invoke(id: string, overrides: Record<string, string> = {}, voice?: string, language = '') {
 const provider = getProvider(id); if (!provider) throw new Error('missing provider');
 const config = normalizeProviderConfigs({ [id]: overrides })[id] ?? {};
 return provider.synthesize({ text: 'Hello & <world>', voice: voice ?? provider.defaultVoice, language, config, getSecret: () => 'test-secret', signal: new AbortController().signal });
}
function lastRequest() { const value = request.mock.calls[0]?.[0]; if (!value || typeof value === 'string') throw new Error('missing request'); return value; }
function requestBody(): unknown { const body = lastRequest().body; if (typeof body !== 'string') throw new Error('expected JSON body'); return JSON.parse(body) as unknown; }

describe('provider request formats', () => {
 it('sends OpenAI-compatible model and optional key', async () => { request.mockResolvedValue(binary); await invoke('openai-compatible', { baseUrl: 'https://example.test/v1', model: 'custom' }, 'voice'); expect(lastRequest().url).toBe('https://example.test/v1/audio/speech'); expect(requestBody()).toMatchObject({ model: 'custom', voice: 'voice', input: 'Hello & <world>' }); });
 it('sends ElevenLabs model and parses mp3', async () => { request.mockResolvedValue(binary); const result = await invoke('elevenlabs'); expect(lastRequest().url).toContain('/v1/text-to-speech/'); expect(lastRequest().headers?.['xi-api-key']).toBe('test-secret'); expect(requestBody()).toMatchObject({ model_id: 'eleven_multilingual_v2' }); expect(result.data).toEqual(binary.arrayBuffer); });
 it('escapes Azure SSML and incorporates language into the cache key', async () => { request.mockResolvedValue(binary); await invoke('azure', { region: 'eastus' }, 'en-US-JennyNeural', 'fr-FR'); expect(lastRequest().url).toContain('eastus.tts.speech.microsoft.com'); expect(lastRequest().body).toContain("xml:lang='fr-FR'"); expect(lastRequest().body).toContain('Hello &amp; &lt;world&gt;'); const provider = getProvider('azure'); expect(provider?.cacheParts('x', 'en-US-JennyNeural', {}, 'fr-FR')).not.toEqual(provider?.cacheParts('x', 'en-US-JennyNeural', {}, 'en-US')); });
 it('signs and posts Polly speech (Aloud request test)', async () => { request.mockResolvedValue(binary); await invoke('polly'); expect(lastRequest().url).toBe('https://polly.us-east-1.amazonaws.com/v1/speech'); expect(requestBody()).toMatchObject({ Text: 'Hello & <world>', OutputFormat: 'mp3', VoiceId: 'Joanna', Engine: 'neural' }); expect(lastRequest().headers?.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=/); const signed = await signPollyRequest('us-east-1', 'AKID', 'secret', '{}', new Date('2020-01-02T03:04:05Z')); expect(signed['x-amz-date']).toBe('20200102T030405Z'); expect(signed.authorization).toContain('AKID/20200102/us-east-1/polly/aws4_request'); });
 it('decodes MiniMax hex and catches API-level failure', async () => { request.mockResolvedValue({ ...binary, json: { base_resp: { status_code: 0 }, data: { audio: '00ff12' } } }); const result = await invoke('minimax', { groupId: 'g' }); expect([...new Uint8Array(result.data)]).toEqual([0, 255, 18]); expect(lastRequest().url).toContain('GroupId=g'); request.mockResolvedValue({ ...binary, json: { base_resp: { status_code: 1, status_msg: 'bad key' } } }); await expect(invoke('minimax', { groupId: 'g' })).rejects.toThrow('bad key'); });
 it('posts Fish Audio reference and parses mp3', async () => { request.mockResolvedValue(binary); const result = await invoke('fish', {}, 'voice-id'); expect(lastRequest().url).toBe('https://api.fish.audio/v1/tts'); expect(requestBody()).toMatchObject({ reference_id: 'voice-id', format: 'mp3' }); expect(result.data).toEqual(binary.arrayBuffer); });
 it('decodes Hume generation audio', async () => { request.mockResolvedValue({ ...binary, json: { generations: [{ audio: 'AAEC' }] } }); const result = await invoke('hume', {}, 'hume-voice'); expect(lastRequest().headers?.['X-Hume-Api-Key']).toBe('test-secret'); expect(requestBody()).toMatchObject({ utterances: [{ voice: { id: 'hume-voice' } }] }); expect([...new Uint8Array(result.data)]).toEqual([0, 1, 2]); });
});
