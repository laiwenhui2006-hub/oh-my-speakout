/**
 * The plugin's single object guard for untyped boundaries (`data.json`,
 * HTTP JSON, cache index files). Fields stay `unknown`; check each one used.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
