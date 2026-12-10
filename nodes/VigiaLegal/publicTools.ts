/* eslint-disable @n8n/community-nodes/no-mcp-protocol-client -- the free RFC lookup is only exposed over the public MCP endpoint; no REST equivalent exists */
import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { CREDENTIAL_NAME } from './transport';

/** Fixed endpoint of the public MCP service. Never derived from the credential's base URL. */
export const MCP_URL = 'https://www.vigialegal.mx/mcp';
export const FREE_KEY_URL = 'https://www.vigialegal.mx/mcp';
export const MAX_RFCS = 10;

type Ctx = IExecuteFunctions;

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Splits on commas, semicolons and whitespace; trims, uppercases, drops empties and duplicates. */
export function parseRfcs(input: string): string[] {
	const seen = new Set<string>();
	for (const part of input.split(/[\s,;]+/)) {
		const rfc = part.trim().toUpperCase();
		if (rfc) seen.add(rfc);
	}
	return [...seen];
}

export function validateRfcs(ctx: Ctx, i: number, rfcs: string[]): void {
	if (rfcs.length === 0) {
		throw new NodeOperationError(ctx.getNode(), 'Enter at least one RFC', { itemIndex: i });
	}
	if (rfcs.length > MAX_RFCS) {
		throw new NodeOperationError(
			ctx.getNode(),
			`Too many RFCs: ${rfcs.length}. The lookup accepts at most ${MAX_RFCS} per call`,
			{ itemIndex: i, description: 'Split the list into batches of 10 or fewer.' },
		);
	}
	const bad = rfcs.filter((rfc) => rfc.length < 12 || rfc.length > 13);
	if (bad.length > 0) {
		throw new NodeOperationError(
			ctx.getNode(),
			`Invalid RFC length (must be 12 or 13 characters): ${bad.join(', ')}`,
			{ itemIndex: i },
		);
	}
}

/** Calls one tool of the public MCP service and returns its structuredContent. */
export async function callPublicTool(
	ctx: Ctx,
	name: string,
	args: IDataObject,
): Promise<IDataObject> {
	const credentials = await ctx.getCredentials(CREDENTIAL_NAME);
	const apiKey = String(credentials.apiKey ?? '').trim();

	const response = (await ctx.helpers.httpRequestWithAuthentication.call(ctx, CREDENTIAL_NAME, {
		method: 'POST',
		url: MCP_URL,
		headers: {
			'Content-Type': 'application/json',
			Accept: 'application/json, text/event-stream',
			Authorization: `Bearer ${apiKey}`,
		},
		body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	})) as { statusCode: number; body: unknown };

	const { statusCode, body } = response;

	if (statusCode === 401) {
		throw new NodeApiError(
			ctx.getNode(),
			(isObject(body) ? body : { body }) as never,
			{
				message: 'Vigía Legal: the API key is missing, invalid or revoked',
				description: `You can get a free key at ${FREE_KEY_URL}`,
				httpCode: '401',
			},
		);
	}
	if (statusCode >= 400) {
		const text = isObject(body) && typeof body.message === 'string' ? body.message : '';
		throw new NodeApiError(
			ctx.getNode(),
			(isObject(body) ? body : { body }) as never,
			{
				message: `Vigía Legal responded with status ${statusCode}${text ? `: ${text}` : ''}`,
				httpCode: String(statusCode),
			},
		);
	}
	if (!isObject(body)) {
		throw new NodeOperationError(ctx.getNode(), 'Vigía Legal: unexpected response, update the node');
	}

	if (isObject(body.error)) {
		const message = typeof body.error.message === 'string' ? body.error.message : 'unknown error';
		throw new NodeOperationError(ctx.getNode(), `Vigía Legal: ${message}`);
	}

	const result = body.result;
	if (!isObject(result)) {
		throw new NodeOperationError(ctx.getNode(), 'Vigía Legal: unexpected response, update the node');
	}

	if (result.isError === true) {
		const content = Array.isArray(result.content) ? result.content : [];
		const text = content
			.map((c) => (isObject(c) && typeof c.text === 'string' ? c.text : ''))
			.filter(Boolean)
			.join(' ');
		throw new NodeOperationError(ctx.getNode(), `Vigía Legal: ${text || 'the request failed'}`);
	}

	if (!isObject(result.structuredContent)) {
		throw new NodeOperationError(
			ctx.getNode(),
			'Vigía Legal: unexpected response (no structured content), update the node',
		);
	}
	return result.structuredContent as IDataObject;
}

export async function rfcLookup(ctx: Ctx, i: number): Promise<IDataObject[]> {
	const rfcs = parseRfcs(ctx.getNodeParameter('rfcs', i) as string);
	validateRfcs(ctx, i, rfcs);

	const data = await callPublicTool(ctx, 'consultar_rfcs', { rfcs });
	const results = data.resultados;
	if (!Array.isArray(results)) {
		throw new NodeOperationError(
			ctx.getNode(),
			'Vigía Legal: unexpected response (no results), update the node',
		);
	}
	const credits = isObject(data.creditos) ? data.creditos : {};

	return results.map((raw) => {
		const r = (isObject(raw) ? raw : {}) as IDataObject;
		return {
			rfc: r.rfc ?? null,
			valid: r.rfcValido ?? null,
			personType: r.tipoPersona ?? null,
			legalName: r.razonSocial ?? null,
			semaphore: r.semaforo ?? null,
			lookup: r.consulta ?? null,
			sources: Array.isArray(r.fuentes) ? r.fuentes : [],
			notice: r.aviso ?? null,
			credits: {
				charged: credits.cobrados ?? null,
				remaining: credits.restantes ?? null,
				nextExpiry: credits.proximoVencimiento ?? null,
			},
		} as IDataObject;
	});
}

export async function filingCalendar(ctx: Ctx): Promise<IDataObject> {
	const data = await callPublicTool(ctx, 'fechas_icsoe_sisub', {});
	return {
		quarter: data.cuatrimestre ?? null,
		year: data.anio ?? null,
		filingYear: data.anioPresentacion ?? null,
		start: data.inicio ?? null,
		end: data.fin ?? null,
		asOf: data.recorridoAl ?? null,
	};
}
