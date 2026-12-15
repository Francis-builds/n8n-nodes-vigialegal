import type { IDataObject, IHttpRequestOptions } from 'n8n-workflow';
import { vi } from 'vitest';

export interface FakeResponse {
	statusCode: number;
	body: unknown;
}

export interface Recorded {
	options: IHttpRequestOptions;
	credential: string;
}

/**
 * Minimal stand-in for IExecuteFunctions / IPollFunctions. `responses` are returned
 * in order; every HTTP call is recorded in `calls`.
 */
export function fakeContext(opts: {
	responses?: FakeResponse[];
	params?: IDataObject;
	mode?: 'manual' | 'trigger';
	url?: string;
	poll?: boolean;
	authentication?: 'apiKey' | 'oAuth2';
	staticData?: IDataObject;
	binary?: { buffer: Buffer; fileName?: string; mimeType?: string };
}) {
	const calls: Recorded[] = [];
	const queue = [...(opts.responses ?? [])];
	const params = opts.params ?? {};

	const ctx = {
		calls,
		getCredentials: vi.fn(async () => ({
			url: opts.url ?? 'https://app.vigialegal.mx/',
			apiKey: 'k',
		})),
		getNode: () => ({ name: 'Vigía Legal', type: 'vigiaLegal', typeVersion: 1, id: 'n', position: [0, 0], parameters: {} }),
		getMode: () => opts.mode ?? 'trigger',
		...(opts.poll ? {} : { getInputData: () => [{ json: {} }] }),
		continueOnFail: () => false,
		getWorkflowStaticData: () => opts.staticData ?? {},
		getNodeParameter: (name: string, a?: unknown, b?: unknown) => {
			if (name === 'authentication') return opts.authentication ?? 'apiKey';
			const fallback = opts.poll ? a : b;
			return name in params ? params[name] : fallback;
		},
		helpers: {
			httpRequestWithAuthentication: vi.fn(async (credential: string, options: IHttpRequestOptions) => {
				calls.push({ credential, options });
				const next = queue.shift();
				if (!next) throw new Error(`Unexpected HTTP call: ${options.method} ${options.url}`);
				return { statusCode: next.statusCode, body: next.body, headers: {} };
			}),
			httpRequest: vi.fn(async (options: IHttpRequestOptions) => {
				calls.push({ credential: '', options });
				const next = queue.shift();
				if (!next) throw new Error(`Unexpected HTTP call: ${options.method} ${options.url}`);
				return { statusCode: next.statusCode, body: next.body, headers: {} };
			}),
			assertBinaryData: () => ({
				fileName: opts.binary?.fileName ?? 'doc.pdf',
				mimeType: opts.binary?.mimeType ?? 'application/pdf',
			}),
			getBinaryDataBuffer: async () => opts.binary?.buffer ?? Buffer.from('%PDF'),
			returnJsonArray: (rows: IDataObject[]) => rows.map((json) => ({ json })),
		},
	};
	return ctx;
}

export const ok = (body: unknown, statusCode = 200): FakeResponse => ({ statusCode, body });

export const supplier = (rfc: string, actualizado_en: string, extra: IDataObject = {}) => ({
	rfc,
	razon_social: `Demo ${rfc}`,
	estado: 'active',
	semaforo: 'green',
	periodo_del_semaforo: '2026-11',
	calculado_en: actualizado_en,
	actualizado_en,
	...extra,
});

export const page = (proveedores: unknown[], siguiente_cursor: string | null = null) => ({
	proveedores,
	siguiente_cursor,
	hay_mas: siguiente_cursor !== null,
});
