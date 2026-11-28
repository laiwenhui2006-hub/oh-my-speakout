/** Languages offered for the default language setting, keyed by BCP 47 tag. */
export const LANGUAGE_OPTIONS: Readonly<Record<string, string>> = {
	'': 'System default',
	'en-US': 'English (US)',
	'en-GB': 'English (UK)',
	'zh-CN': 'Chinese (simplified)',
	'zh-TW': 'Chinese (traditional)',
	'zh-HK': 'Chinese (Hong Kong)',
	'ja-JP': 'Japanese',
	'ko-KR': 'Korean',
	'fr-FR': 'French',
	'de-DE': 'German',
	'es-ES': 'Spanish',
	'it-IT': 'Italian',
	'pt-BR': 'Portuguese (Brazil)',
	'ru-RU': 'Russian',
	'ar-SA': 'Arabic',
	'hi-IN': 'Hindi',
};

export function formatLanguageLabel(language: string): string {
	return LANGUAGE_OPTIONS[language] ?? language;
}
