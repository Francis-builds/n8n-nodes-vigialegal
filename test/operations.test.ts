import { describe, expect, it } from 'vitest';
import type { IExecuteFunctions } from 'n8n-workflow';
import { VigiaLegalApi } from '../credentials/VigiaLegalApi.credentials';
import { DIRECT_UPLOAD_LIMIT_BYTES, canonicalJson, deriveIdempotencyKey, runOperation } from '../nodes/VigiaLegal/operations';
import { fakeContext, ok } from './helpers';

const make = (resource: string, operation: string, params: object, responses = [ok({})], extra: object = {}) =>
	fakeContext({ params: { resource, operation, ...params }, responses, ...extra });
const go = (ctx: ReturnType<typeof fakeContext>) => runOperation(ctx as unknown as IExecuteFunctions, 0);

const SUPPLIERS = { proveedores: [], siguiente_cursor: null, hay_mas: false };

describe('authentication choice', () => {
	it('oAuth2 calls httpRequestWithAuthentication with vigiaLegalOAuth2Api and reads the URL from it', async () => {
		const ctx = make('supplier', 'list', { returnAll: false, limit: 1 }, [ok(SUPPLIERS)], { authentication: 'oAuth2', url: 'https://sandbox.example.mx/' });
		await go(ctx);
		expect(ctx.calls[0].credential).toBe('vigiaLegalOAuth2Api');
		expect(String(ctx.calls[0].options.url)).toMatch(/^https:\/\/sandbox\.example\.mx\/api\/v1\/providers/);
		expect(ctx.getCredentials).toHaveBeenCalledWith('vigiaLegalOAuth2Api');
	});

	it('apiKey (and no choice at all) keeps using vigiaLegalApi', async () => {
		for (const extra of [{ authentication: 'apiKey' as const }, {}]) {
			const ctx = make('supplier', 'list', { returnAll: false, limit: 1 }, [ok(SUPPLIERS)], extra);
			await go(ctx);
			expect(ctx.calls[0].credential).toBe('vigiaLegalApi');
			expect(ctx.getCredentials).toHaveBeenCalledWith('vigiaLegalApi');
		}
	});
});

const KEY = /^n8n-[0-9a-f]{64}$/;

describe('credential', () => {
	it('defaults the URL, hides the key, sends Bearer and tests GET /api/v1/llave', () => {
		const c = new VigiaLegalApi();
		expect(c.properties.find((p) => p.name === 'url')?.default).toBe('https://app.vigialegal.mx');
		expect(c.properties.find((p) => p.name === 'apiKey')?.typeOptions).toEqual({ password: true });
		expect(c.authenticate.properties.headers).toEqual({ Authorization: '=Bearer {{$credentials.apiKey}}' });
		expect(c.test.request).toMatchObject({ url: '/api/v1/llave', method: 'GET' });
		const expr = String(c.test.request.baseURL);
		expect(expr).toContain('replace(/\\/+$/');
	});
});

describe('supplier', () => {
	it('create: POST with an auto Idempotency-Key and only filled fields', async () => {
		const ctx = make('supplier', 'create', {
			rfc: ' aaa010101aaa ',
			razonSocial: 'Demo SA',
			contactoNombre: 'Ana',
			contactoCorreo: 'ana@demo.mx',
			additionalFields: { codigo_erp: 'P-1', numero_repse: '', vigencia_repse: '2027-01-31T00:00:00.000-06:00' },
		}, [ok({ rfc: 'AAA010101AAA' }, 201)]);
		const out = await go(ctx);
		const { options } = ctx.calls[0];
		expect(options.method).toBe('POST');
		expect(options.url).toBe('https://app.vigialegal.mx/api/v1/providers');
		expect(options.body).toEqual({
			rfc: 'AAA010101AAA',
			razon_social: 'Demo SA',
			contacto_nombre: 'Ana',
			contacto_correo: 'ana@demo.mx',
			codigo_erp: 'P-1',
			vigencia_repse: '2027-01-31',
		});
		expect((options.headers as Record<string, string>)['Idempotency-Key']).toMatch(KEY);
		expect(out[0].json).toEqual({ rfc: 'AAA010101AAA' });
	});

	it('create: an Idempotency Key set by the user wins', async () => {
		const ctx = make('supplier', 'create', {
			rfc: 'AAA010101AAA', razonSocial: 'x', contactoNombre: 'x', contactoCorreo: 'x@x.mx',
			options: { idempotencyKey: 'mi-clave-1' },
		});
		await go(ctx);
		expect((ctx.calls[0].options.headers as Record<string, string>)['Idempotency-Key']).toBe('mi-clave-1');
	});

	it('create: a 409 shows the Vigía code and message', async () => {
		const ctx = make('supplier', 'create', {
			rfc: 'AAA010101AAA', razonSocial: 'x', contactoNombre: 'x', contactoCorreo: 'x@x.mx',
		}, [{ statusCode: 409, body: { error: { code: 'proveedor_existe', message: 'Ya hay un proveedor con ese RFC.', param: 'rfc' }, request_id: 'req_9' } }]);
		await expect(go(ctx)).rejects.toMatchObject({
			message: 'Ya hay un proveedor con ese RFC.',
			httpCode: '409',
			description: expect.stringMatching(/proveedor_existe.*rfc.*req_9/),
		});
	});

	it('getStatus: GET /providers/{rfc}/status', async () => {
		const ctx = make('supplier', 'getStatus', { rfc: 'aaa010101aaa', options: { cfdi_uuid: 'u-1' } }, [ok({ compliance_status: 'green' })]);
		const out = await go(ctx);
		expect(ctx.calls[0].options.method).toBe('GET');
		expect(ctx.calls[0].options.url).toBe('https://app.vigialegal.mx/api/v1/providers/AAA010101AAA/status');
		expect(ctx.calls[0].options.qs).toEqual({ cfdi_uuid: 'u-1' });
		expect(out[0].json).toEqual({ compliance_status: 'green' });
	});

	it('list: filters, ISO date with zone, and a limit that is cut client-side', async () => {
		const rows = [1, 2, 3].map((n) => ({ rfc: `R${n}` }));
		const ctx = make('supplier', 'list', {
			returnAll: false, limit: 2,
			filters: { estado: 'active', semaforo: 'red', actualizado_desde: '2026-12-01T00:00:00Z' },
		}, [ok({ proveedores: rows, siguiente_cursor: null, hay_mas: false })]);
		const out = await go(ctx);
		expect(ctx.calls[0].options.qs).toEqual({
			estado: 'active', semaforo: 'red', actualizado_desde: '2026-12-01T00:00:00.000Z', limite: 2,
		});
		expect(out).toHaveLength(2);
	});

	it('list: return all follows the cursor', async () => {
		const ctx = make('supplier', 'list', { returnAll: true, filters: {} }, [
			ok({ proveedores: [{ rfc: 'A' }], siguiente_cursor: 'c1', hay_mas: true }),
			ok({ proveedores: [{ rfc: 'B' }], siguiente_cursor: null, hay_mas: false }),
		]);
		const out = await go(ctx);
		expect(out.map((o) => o.json.rfc)).toEqual(['A', 'B']);
		expect(ctx.calls[0].options.qs).toEqual({ limite: 200 });
		expect(ctx.calls[1].options.qs).toEqual({ limite: 200, cursor: 'c1' });
	});
});

describe('document', () => {
	it('upload: multipart POST with the file, fields and Idempotency-Key', async () => {
		const ctx = make('document', 'upload', {
			rfc: 'AAA010101AAA', binaryPropertyName: 'data', tipo: ' 03 ',
			additionalFields: { periodo: '2026-09', reemplazar: true, parte: 1, contrato: '' },
		}, [ok({ id: 'd1', estado: 'processing' }, 202)], { binary: { buffer: Buffer.from('%PDF-1.4'), fileName: 'a.pdf' } });
		const out = await go(ctx);
		const { options } = ctx.calls[0];
		expect(options.method).toBe('POST');
		expect(options.url).toBe('https://app.vigialegal.mx/api/v1/providers/AAA010101AAA/documents');
		const form = options.body as FormData;
		expect(form).toBeInstanceOf(FormData);
		expect((form.get('archivo') as File).name).toBe('a.pdf');
		expect(form.get('tipo')).toBe('03');
		expect(form.get('periodo')).toBe('2026-09');
		expect(form.get('reemplazar')).toBe('true');
		expect(form.get('parte')).toBe('1');
		expect(form.has('contrato')).toBe(false);
		expect((options.headers as Record<string, string>)['Idempotency-Key']).toMatch(KEY);
		expect(out[0].json).toEqual({ id: 'd1', estado: 'processing' });
	});

	it('upload: an empty type code fails before any request', async () => {
		const ctx = make('document', 'upload', { rfc: 'AAA010101AAA', binaryPropertyName: 'data', tipo: '  ', additionalFields: {} }, [], {
			binary: { buffer: Buffer.from('%PDF-1.4'), fileName: 'a.pdf' },
		});
		await expect(go(ctx)).rejects.toMatchObject({ message: 'Document Type Code is required' });
		expect(ctx.calls).toHaveLength(0);
	});

	it('upload: files over 4 MB fail before any request, pointing to the two-step flow', async () => {
		const ctx = make('document', 'upload', { rfc: 'AAA010101AAA', binaryPropertyName: 'data', tipo: '03', additionalFields: {} }, [], {
			binary: { buffer: Buffer.alloc(DIRECT_UPLOAD_LIMIT_BYTES + 1) },
		});
		await expect(go(ctx)).rejects.toMatchObject({
			message: expect.stringContaining('up to 4 MB'),
			description: expect.stringContaining('/documents/subidas'),
		});
		expect(ctx.calls).toHaveLength(0);
	});

	it('listTypes: GET /document-types, one item per type', async () => {
		const ctx = make('document', 'listTypes', {}, [ok({ tipos: [{ codigo: '01' }, { codigo: '02' }], periodo: {}, codigos_del_cliente: [] })]);
		const out = await go(ctx);
		expect(ctx.calls[0].options.url).toBe('https://app.vigialegal.mx/api/v1/document-types');
		expect(out.map((o) => o.json.codigo)).toEqual(['01', '02']);
	});

	it('listForSupplier: GET /providers/{rfc}/documents with filters', async () => {
		const ctx = make('document', 'listForSupplier', {
			rfc: 'AAA010101AAA', returnAll: false, limit: 10, filters: { estado: 'valid', tipo: '03' },
		}, [ok({ documentos: [{ id: 'd1' }], siguiente_cursor: null, hay_mas: false })]);
		const out = await go(ctx);
		expect(ctx.calls[0].options.url).toBe('https://app.vigialegal.mx/api/v1/providers/AAA010101AAA/documents');
		expect(ctx.calls[0].options.qs).toEqual({ estado: 'valid', tipo: '03', limite: 10 });
		expect(out).toHaveLength(1);
	});
});

describe('payment decision', () => {
	const base = { source: 'sap', externalId: 'INV-1', providerRfc: 'aaa010101aaa' };
	const verdict = { verdict: 'hold', reasons: ['x'], summary: null, decisionId: 'd', decidedAt: 't', expiresAt: null, cached: false };

	it('checkInvoice: POST /decisions/invoice with cfdi and receipts', async () => {
		const ctx = make('paymentDecision', 'checkInvoice', {
			...base,
			additionalFields: { amount: 1500.5, currency: 'mxn', cfdiUuid: 'u-1', recepciones: 'R1, R2 ,', metadata: '{"area":"ap"}' },
		}, [ok(verdict)]);
		const out = await go(ctx);
		expect(ctx.calls[0].options.method).toBe('POST');
		expect(ctx.calls[0].options.url).toBe('https://app.vigialegal.mx/api/v1/decisions/invoice');
		expect(ctx.calls[0].options.body).toEqual({
			source: 'sap', externalId: 'INV-1', providerRfc: 'AAA010101AAA',
			amount: 1500.5, currency: 'MXN', cfdiUuid: 'u-1', recepciones: ['R1', 'R2'], metadata: { area: 'ap' },
		});
		expect(out[0].json.verdict).toBe('hold');
	});

	it('checkPurchaseOrder: POST /decisions/po without invoice-only fields', async () => {
		const ctx = make('paymentDecision', 'checkPurchaseOrder', {
			...base, additionalFields: { cfdiUuid: 'u-1', recepciones: 'R1', metadata: '{}' },
		}, [ok(verdict)]);
		await go(ctx);
		expect(ctx.calls[0].options.url).toBe('https://app.vigialegal.mx/api/v1/decisions/po');
		expect(ctx.calls[0].options.body).toEqual({ source: 'sap', externalId: 'INV-1', providerRfc: 'AAA010101AAA' });
	});

	it('rejects metadata that is not JSON before calling the API', async () => {
		const ctx = make('paymentDecision', 'checkInvoice', { ...base, additionalFields: { metadata: '{nope' } });
		await expect(go(ctx)).rejects.toThrow('Metadata is not valid JSON');
		expect(ctx.calls).toHaveLength(0);
	});
});

describe('helpers', () => {
	it('canonicalJson ignores key order at every level', () => {
		expect(canonicalJson({ b: 1, a: { d: 2, c: [1, { z: 1, y: 2 }] } })).toBe(
			canonicalJson({ a: { c: [1, { y: 2, z: 1 }], d: 2 }, b: 1 }),
		);
	});

	it('deriveIdempotencyKey is stable and changes with any input', () => {
		const base = deriveIdempotencyKey('op', 'AAA010101AAA', { a: 1, b: 2 });
		expect(deriveIdempotencyKey('op', 'AAA010101AAA', { b: 2, a: 1 })).toBe(base);
		expect(deriveIdempotencyKey('op2', 'AAA010101AAA', { a: 1, b: 2 })).not.toBe(base);
		expect(deriveIdempotencyKey('op', 'BBB010101BBB', { a: 1, b: 2 })).not.toBe(base);
		expect(deriveIdempotencyKey('op', 'AAA010101AAA', { a: 1, b: 3 })).not.toBe(base);
		const withFile = deriveIdempotencyKey('op', 'AAA010101AAA', {}, Buffer.from('x'));
		expect(deriveIdempotencyKey('op', 'AAA010101AAA', {}, Buffer.from('x'))).toBe(withFile);
		expect(deriveIdempotencyKey('op', 'AAA010101AAA', {}, Buffer.from('y'))).not.toBe(withFile);
	});

	it('a retried create and a retried upload repeat the same key; different content changes it', async () => {
		const keyOf = async (op: 'create' | 'upload', content = '%PDF-1.4') => {
			const ctx =
				op === 'create'
					? make('supplier', 'create', { rfc: 'AAA010101AAA', razonSocial: 'x', contactoNombre: 'x', contactoCorreo: 'x@x.mx' }, [ok({}, 201)])
					: make('document', 'upload', { rfc: 'AAA010101AAA', binaryPropertyName: 'data', tipo: '03', additionalFields: {} }, [ok({}, 202)], {
							binary: { buffer: Buffer.from(content), fileName: 'a.pdf' },
						});
			await go(ctx);
			return (ctx.calls[0].options.headers as Record<string, string>)['Idempotency-Key'];
		};
		expect(await keyOf('create')).toBe(await keyOf('create'));
		expect(await keyOf('upload')).toBe(await keyOf('upload'));
		expect(await keyOf('upload')).not.toBe(await keyOf('upload', '%PDF-1.7'));
	});
});
