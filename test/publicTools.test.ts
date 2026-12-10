/* eslint-disable @n8n/community-nodes/no-mcp-protocol-client -- the free RFC lookup is only exposed over the public MCP endpoint; no REST equivalent exists */
import { describe, expect, it } from 'vitest';
import type { IExecuteFunctions } from 'n8n-workflow';
import { runOperation } from '../nodes/VigiaLegal/operations';
import { fakeContext, ok } from './helpers';

const make = (operation: string, resource: string, params: object, responses = [ok({})]) =>
	fakeContext({ params: { resource, operation, ...params }, responses });
const go = (ctx: ReturnType<typeof fakeContext>) => runOperation(ctx as unknown as IExecuteFunctions, 0);

const rpc = (structuredContent: object) =>
	ok({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'x' }], structuredContent } });

const source = { fuente: 'sat_69b', estado: 'consultado', color: 'verde', detalle: 'ok', version: 'v1', url: 'https://sat.gob.mx' };
const row = (rfc: string) => ({
	rfc, rfcValido: true, tipoPersona: 'moral', razonSocial: `Demo ${rfc}`, semaforo: 'verde',
	consulta: 'completa', fuentes: [source], aviso: 'No es una opinión fiscal.',
});

describe('rfcLookup', () => {
	it('maps results to one item per RFC and posts the JSON-RPC body to the fixed URL', async () => {
		const ctx = make('lookUp', 'rfcLookup', { rfcs: ' aaa010101aaa,\nBBB020202BBB ' }, [
			rpc({ resultados: [row('AAA010101AAA'), row('BBB020202BBB')], creditos: { cobrados: 2, restantes: 8, proximoVencimiento: null } }),
		]);
		const out = await go(ctx);
		const { options } = ctx.calls[0];
		expect(options.url).toBe('https://www.vigialegal.mx/mcp');
		expect(options.method).toBe('POST');
		expect(options.headers).toMatchObject({
			Authorization: 'Bearer k',
			'Content-Type': 'application/json',
			Accept: 'application/json, text/event-stream',
		});
		expect(options.body).toEqual({
			jsonrpc: '2.0', id: 1, method: 'tools/call',
			params: { name: 'consultar_rfcs', arguments: { rfcs: ['AAA010101AAA', 'BBB020202BBB'] } },
		});
		expect(out).toHaveLength(2);
		expect(out[0].json).toMatchObject({
			rfc: 'AAA010101AAA', valid: true, personType: 'moral', legalName: 'Demo AAA010101AAA',
			semaphore: 'verde', lookup: 'completa', notice: 'No es una opinión fiscal.',
			credits: { charged: 2, remaining: 8, nextExpiry: null },
		});
		expect(out[1].json.sources).toEqual([source]);
	});

	it('isError becomes an error with the Spanish text', async () => {
		const ctx = make('lookUp', 'rfcLookup', { rfcs: 'AAA010101AAA' }, [
			ok({ jsonrpc: '2.0', id: 1, result: { isError: true, content: [{ type: 'text', text: 'Sin créditos' }] } }),
		]);
		await expect(go(ctx)).rejects.toThrow('Vigía Legal: Sin créditos');
	});

	it('a JSON-RPC error object throws its message', async () => {
		const ctx = make('lookUp', 'rfcLookup', { rfcs: 'AAA010101AAA' }, [
			ok({ jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'bad params' } }),
		]);
		await expect(go(ctx)).rejects.toThrow('Vigía Legal: bad params');
	});

	it('401 becomes an auth error pointing to the free key', async () => {
		const ctx = make('lookUp', 'rfcLookup', { rfcs: 'AAA010101AAA' }, [ok({ error: 'unauthorized' }, 401)]);
		await expect(go(ctx)).rejects.toMatchObject({
			message: expect.stringContaining('invalid'),
			description: expect.stringContaining('https://www.vigialegal.mx/mcp'),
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

	it('missing structuredContent is an error', async () => {
		const ctx = make('lookUp', 'rfcLookup', { rfcs: 'AAA010101AAA' }, [
			ok({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'texto' }] } }),
		]);
		await expect(go(ctx)).rejects.toThrow(/update the node/);
	});
});

describe('filingCalendar', () => {
	it('returns the window as one item', async () => {
		const ctx = make('getWindow', 'filingCalendar', {}, [
			rpc({ cuatrimestre: 3, anio: 2026, anioPresentacion: 2027, inicio: '2027-01-01', fin: '2027-01-31', recorridoAl: null }),
		]);
		const out = await go(ctx);
		expect(ctx.calls[0].options.url).toBe('https://www.vigialegal.mx/mcp');
		expect(ctx.calls[0].options.body).toMatchObject({ params: { name: 'fechas_icsoe_sisub', arguments: {} } });
		expect(out).toHaveLength(1);
		expect(out[0].json).toEqual({
			quarter: 3, year: 2026, filingYear: 2027, start: '2027-01-01', end: '2027-01-31', asOf: null,
		});
	});
});
