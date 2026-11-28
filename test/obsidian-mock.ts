/**
 * Minimal runtime stand-in for the `obsidian` module under Vitest (the real
 * package ships types only). Tests needing more behavior use `vi.mock`.
 */
export function normalizePath(path: string): string {
	return path.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
}

export class Notice {
	static messages: string[] = [];

	constructor(message: string | DocumentFragment) {
		Notice.messages.push(typeof message === 'string' ? message : message.textContent ?? '');
	}

	hide() {}
}

export class Component {
	load() {}
	unload() {}
	onload() {}
	onunload() {}
	addChild<T>(child: T): T {
		return child;
	}
	register(_cb: () => unknown) {}
	registerEvent(_ref: unknown) {}
	registerDomEvent(_el: unknown, _type: string, _cb: unknown) {}
	registerInterval(id: number): number {
		return id;
	}
}

export function requestUrl(): never {
	throw new Error('requestUrl is not mocked in this test');
}

export const Platform = {
	isMobile: false,
	isDesktop: true,
};
