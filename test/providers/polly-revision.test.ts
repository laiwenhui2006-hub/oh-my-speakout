import { requestUrl, type RequestUrlParam } from 'obsidian';
import type * as Obsidian from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { polly, signPollyRequest } from '../../src/providers/polly';

vi.mock('obsidian', async (original) => ({
	...(await original<typeof Obsidian>()),
	requestUrl: vi.fn(),
}));

const request = vi.mocked(requestUrl);
const config = { region: 'us-east-1', model: 'neural' };
const getSecret = (key: string) => key === 'accessKeyIdSecret' ? 'AKID' : key === 'secretAccessKeySecret' ? 'secret' : null;
const date = new Date('2020-01-02T03:04:05Z');

function response(json: unknown, bytes = new Uint8Array([1, 2, 3]).buffer) {
	return { status: 200, headers: {}, arrayBuffer: bytes, json, text: '' };
}

function sent(index: number): RequestUrlParam {
	const value = request.mock.calls[index]?.[0];
	if (!value || typeof value === 'string') throw new Error('expected request parameters');
	return value;
}

beforeEach(() => {
	request.mockReset();
	vi.useFakeTimers();
	vi.setSystemTime(date);
});

afterEach(() => vi.useRealTimers());

describe('AWS Polly', () => {
	it('matches an independently computed SigV4 POST test vector', async () => {
		const headers = await signPollyRequest('us-east-1', 'AKID', 'secret', '{}', date);
		expect(headers).toEqual({
			'content-type': 'application/json',
			host: 'polly.us-east-1.amazonaws.com',
			'x-amz-date': '20200102T030405Z',
			'x-amz-content-sha256': '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a',
			authorization: 'AWS4-HMAC-SHA256 Credential=AKID/20200102/us-east-1/polly/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=33da743924fb0a0b97ef0bc39ff6400217a05459d4fad346c46c9770f060840c',
		});
	});

	it('signs synthesis with the selected voice and engine and returns its audio', async () => {
		const bytes = new Uint8Array([5, 6, 7]).buffer;
		request.mockResolvedValue(response(null, bytes));
		const audio = await polly.synthesize({
			text: 'Hello & goodbye', voice: 'Amy', language: 'en-GB', config: { ...config, model: 'standard' },
			getSecret, signal: new AbortController().signal,
		});
		const params = sent(0);
		expect(params.url).toBe('https://polly.us-east-1.amazonaws.com/v1/speech');
		expect(params.method).toBe('POST');
		if (typeof params.body !== 'string') {
			throw new Error('Expected a JSON body');
		}
		expect(JSON.parse(params.body)).toEqual({ Text: 'Hello & goodbye', OutputFormat: 'mp3', VoiceId: 'Amy', Engine: 'standard' });
		expect(params.headers).toEqual(await signPollyRequest('us-east-1', 'AKID', 'secret', params.body, date));
		expect(audio).toEqual({ data: bytes, ext: 'mp3', mimeType: 'audio/mpeg' });
	});

	it('requires a synthesis voice before making a request', async () => {
		await expect(polly.synthesize({ text: 'Hello', voice: '', language: '', config, getSecret, signal: new AbortController().signal }))
			.rejects.toThrow('Voice is required');
		expect(request).not.toHaveBeenCalled();
	});

	it('fetches and signs every voice page, encoding the token for both the URL and signature', async () => {
		request.mockResolvedValueOnce(response({
			Voices: [{ Id: 'Joanna', Name: 'Joanna', LanguageCode: 'en-US', LanguageName: 'US English', SupportedEngines: ['standard', 'neural'] }],
			NextToken: 'a+b/= !',
		}));
		request.mockResolvedValueOnce(response({ Voices: [{ Id: 'Amy', Name: 'Amy', LanguageCode: 'en-GB', LanguageName: 'British English' }] }));
		const voices = await polly.listVoices(config, getSecret);
		expect(voices).toEqual([
			{ id: 'Joanna', name: 'Joanna', lang: 'en-US', description: 'US English — standard, neural' },
			{ id: 'Amy', name: 'Amy', lang: 'en-GB', description: 'British English' },
		]);
		expect(request).toHaveBeenCalledTimes(2);
		expect(sent(0).url).toBe('https://polly.us-east-1.amazonaws.com/v1/voices');
		expect(sent(0).method).toBe('GET');
		expect(sent(0).headers?.authorization).toBe('AWS4-HMAC-SHA256 Credential=AKID/20200102/us-east-1/polly/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=01cc2010221e4de6925f23a0c73b7c6d34e7956ab9830f891b7db5ff2bc74f2e');
		expect(sent(1).url).toBe('https://polly.us-east-1.amazonaws.com/v1/voices?NextToken=a%2Bb%2F%3D%20%21');
		expect(sent(1).headers?.authorization).toBe('AWS4-HMAC-SHA256 Credential=AKID/20200102/us-east-1/polly/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=0e996f30fc3ad32678a7bac1fdc607d076255754df2729e51601cb3638407716');
	});

	it('does not fetch voices without both credentials and a region', async () => {
		expect(await polly.listVoices(config, () => null)).toEqual([]);
		expect(await polly.listVoices(config, (key) => key === 'accessKeyIdSecret' ? 'AKID' : null)).toEqual([]);
		expect(await polly.listVoices({}, getSecret)).toEqual([]);
		expect(request).not.toHaveBeenCalled();
	});

	it('rejects malformed responses and repeated pagination tokens', async () => {
		request.mockResolvedValueOnce(response({ Voices: 'invalid' }));
		await expect(polly.listVoices(config, getSecret)).rejects.toThrow('Invalid AWS Polly voice list response');
		request.mockResolvedValueOnce(response({ Voices: [], NextToken: 'same' }));
		request.mockResolvedValueOnce(response({ Voices: [], NextToken: 'same' }));
		await expect(polly.listVoices(config, getSecret)).rejects.toThrow('repeated voice list token');
	});
});
