import { describe, expect, it } from 'vitest';
import type { IExecuteFunctions } from 'n8n-workflow';
import { runOperation } from '../nodes/VigiaLegal/operations';
import { fakeContext, ok } from './helpers';

const make = (operation: string, resource: string, params: object, responses = [ok({})]) =>
	fakeContext({ params: { resource, operation, ...params }, responses });
const go = (ctx: ReturnType<typeof fakeContext>) => runOperation(ctx as unknown as IExecuteFunctions, 0);


const source = { fuente: 'sat_69b', estado: 'consultado', color: 'verde', detalle: 'ok', version: 'v1', url: 'https://sat.gob.mx' };
const row = (rfc: string) => ({
	rfc, rfcValido: true, tipoPersona: 'moral', razonSocial: `Demo ${rfc}`, semaforo: 'verde',
	consulta: 'completa', fuentes: [source], aviso: 'No es una opinión fiscal.',
});

describe('rfcLookup', () => {
	it('maps results to one item per RFC and posts to the fixed URL with the Bearer key', async () => {
		const ctx = make('lookUp', 'rfcLookup', { rfcs: ' aaa010101aaa,\nBBB020202BBB ' }, [
			ok({ resultados: [row('AAA010101AAA'), row('BBB020202BBB')], creditos: { cobrados: 2, restantes: 8, proximoVencimiento: null } }),
		]);
		const out = await go(ctx);
		const { options } = ctx.calls[0];
		expect(options.url).toBe('https://www.vigialegal.mx/api/rfcs');
		expect(options.method).toBe('POST');
		expect(options.headers).toMatchObject({ Authorization: 'Bearer k', 'Content-Type': 'application/json' });
		expect(options.body).toEqual({ rfcs: ['AAA010101AAA', 'BBB020202BBB'] });
		expect(out).toHaveLength(2);
		expect(out[0].json).toMatchObject({
			rfc: 'AAA010101AAA', valid: true, personType: 'moral', legalName: 'Demo AAA010101AAA',
			semaphore: 'verde', lookup: 'completa', notice: 'No es una opinión fiscal.',
			credits: { charged: 2, remaining: 8, nextExpiry: null },
		});
		expect(out[1].json.sources).toEqual([source]);
	});

	it('401 becomes an auth error pointing to the free key', async () => {
		const ctx = make('lookUp', 'rfcLookup', { rfcs: 'AAA010101AAA' }, [
			ok({ error: 'unauthorized', message: 'Invalid key' }, 401),
		]);
		await expect(go(ctx)).rejects.toMatchObject({
			message: expect.stringContaining('invalid'),
			description: expect.stringContaining('https://www.vigialegal.mx/mcp'),
		});
	});

	it.each([
		[400, 'invalid_body', 'Body must contain rfcs'],
		[402, 'sin_creditos', 'No credits left'],
		[403, 'sin_permiso', 'Not allowed'],
		[429, 'tope_llave', 'Rate limit reached'],
		[502, 'falla', 'Upstream failure'],
		[503, 'limitador_no_disponible', 'Limiter unavailable'],
	])('%i maps to an API error with the server message', async (status, code, message) => {
		const ctx = make('lookUp', 'rfcLookup', { rfcs: 'AAA010101AAA' }, [ok({ error: code, message }, status)]);
		await expect(go(ctx)).rejects.toMatchObject({
			message: `Vigía Legal: ${message}`,
			description: `Code: ${code}`,
			httpCode: String(status),
		});
	});

	it('rejects more than 10 RFCs without calling HTTP', async () => {
		const rfcs = Array.from({ length: 11 }, (_, n) => `AAA0101${String(n).padStart(2, '0')}AAA`).join(',');
		const ctx = make('lookUp', 'rfcLookup', { rfcs }, []);
		await expect(go(ctx)).rejects.toThrow(/at most 10/);
		expect(ctx.calls).toHaveLength(0);
	});

	it('rejects malformed RFCs without calling HTTP', async () => {
		const ctx = make('lookUp', 'rfcLookup', { rfcs: 'ABC' }, []);
		await expect(go(ctx)).rejects.toThrow(/Invalid RFC length/);
		expect(ctx.calls).toHaveLength(0);
	});

	it('a 200 without resultados is an error', async () => {
		const ctx = make('lookUp', 'rfcLookup', { rfcs: 'AAA010101AAA' }, [ok({ foo: 1 })]);
		await expect(go(ctx)).rejects.toThrow(/update the node/);
	});
});

describe('filingCalendar', () => {
	it('GETs the public endpoint with no auth and returns one item', async () => {
		const ctx = make('getWindow', 'filingCalendar', {}, [
			ok({ cuatrimestre: 3, anio: 2026, anioPresentacion: 2027, inicio: '2027-01-01', fin: '2027-01-31', finInhabil: 'domingo', recorridoAl: null }),
		]);
		const out = await go(ctx);
		const { options, credential } = ctx.calls[0];
		expect(options.url).toBe('https://www.vigialegal.mx/api/fechas-icsoe-sisub');
		expect(options.method).toBe('GET');
		expect(credential).toBe('');
		expect(JSON.stringify(options.headers ?? {})).not.toMatch(/authorization/i);
		expect(out).toHaveLength(1);
		expect(out[0].json).toEqual({
			quarter: 3, year: 2026, filingYear: 2027, start: '2027-01-01', end: '2027-01-31',
			endNonBusinessDay: 'domingo', asOf: null,
		});
	});

	it('an API error is mapped', async () => {
		const ctx = make('getWindow', 'filingCalendar', {}, [ok({ error: 'falla', message: 'down' }, 502)]);
		await expect(go(ctx)).rejects.toThrow('Vigía Legal: down');
	});
});

describe('public operations with OAuth2', () => {
	const msg = /choose the Vigía Legal API credential/;

	it('Public RFC Lookup refuses OAuth2 without calling HTTP', async () => {
		const ctx = fakeContext({
			params: { resource: 'rfcLookup', operation: 'lookUp', rfcs: 'AAA010101AAA' },
			responses: [],
			authentication: 'oAuth2',
		});
		await expect(runOperation(ctx as unknown as IExecuteFunctions, 0)).rejects.toThrow(msg);
		expect(ctx.calls).toHaveLength(0);
	});

	it('Filing Calendar refuses OAuth2 without calling HTTP', async () => {
		const ctx = fakeContext({
			params: { resource: 'filingCalendar', operation: 'getWindow' },
			responses: [],
			authentication: 'oAuth2',
		});
		await expect(runOperation(ctx as unknown as IExecuteFunctions, 0)).rejects.toThrow(msg);
		expect(ctx.calls).toHaveLength(0);
	});
});
