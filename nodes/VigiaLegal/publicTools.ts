import type { IDataObject, IExecuteFunctions, JsonObject } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { CREDENTIAL_NAME, authenticationMode } from './transport';

/** Fixed public endpoints. Never derived from the credential's base URL. */
export const RFCS_URL = 'https://www.vigialegal.mx/api/rfcs';
export const CALENDAR_URL = 'https://www.vigialegal.mx/api/fechas-icsoe-sisub';
export const FREE_KEY_URL = 'https://www.vigialegal.mx/mcp';
export const MAX_RFCS = 10;

type Ctx = IExecuteFunctions;

/** These operations use the free key of vigialegal.mx/mcp, which OAuth does not have. */
export function requireApiKeyCredential(ctx: Ctx, i: number): void {
	if (authenticationMode(ctx) === 'oAuth2') {
		throw new NodeOperationError(
			ctx.getNode(),
			'This operation uses the free key from vigialegal.mx/mcp: choose the Vigía Legal API credential',
			{
				itemIndex: i,
				description: `In Authentication choose "API Key". Get a free key at ${FREE_KEY_URL}`,
			},
		);
	}
}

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

interface FullResponse {
	statusCode: number;
	body: unknown;
}

function apiError(ctx: Ctx, response: FullResponse): NodeApiError {
	const { statusCode, body } = response;
	const raw = (isObject(body) ? body : { body }) as JsonObject;
	if (statusCode === 401) {
		return new NodeApiError(ctx.getNode(), raw, {
			message: 'Vigía Legal: the API key is missing, invalid or revoked',
			description: `You can get a free key at ${FREE_KEY_URL}`,
			httpCode: '401',
		});
	}
	const text = isObject(body) && typeof body.message === 'string' ? body.message : '';
	const code = isObject(body) && typeof body.error === 'string' ? body.error : undefined;
	return new NodeApiError(ctx.getNode(), raw, {
		message: `Vigía Legal: ${text || `the request failed with status ${statusCode}`}`,
		description: code ? `Code: ${code}` : undefined,
		httpCode: String(statusCode),
	});
}

function checkBody(ctx: Ctx, response: FullResponse): IDataObject {
	if (response.statusCode >= 400) throw apiError(ctx, response);
	if (!isObject(response.body)) {
		throw new NodeOperationError(ctx.getNode(), 'Vigía Legal: unexpected response, update the node');
	}
	return response.body as IDataObject;
}

/** POST /api/rfcs with the credential's key. */
async function postRfcs(ctx: Ctx, rfcs: string[]): Promise<IDataObject> {
	const credentials = await ctx.getCredentials(CREDENTIAL_NAME);
	const apiKey = String(credentials.apiKey ?? '').trim();
	const response = (await ctx.helpers.httpRequestWithAuthentication.call(ctx, CREDENTIAL_NAME, {
		method: 'POST',
		url: RFCS_URL,
		headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
		body: { rfcs },
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	})) as FullResponse;
	return checkBody(ctx, response);
}

export async function rfcLookup(ctx: Ctx, i: number): Promise<IDataObject[]> {
	requireApiKeyCredential(ctx, i);
	const rfcs = parseRfcs(ctx.getNodeParameter('rfcs', i) as string);
	validateRfcs(ctx, i, rfcs);

	const data = await postRfcs(ctx, rfcs);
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

export async function filingCalendar(ctx: Ctx, i = 0): Promise<IDataObject> {
	requireApiKeyCredential(ctx, i);
	const response = (await ctx.helpers.httpRequest({
		method: 'GET',
		url: CALENDAR_URL,
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	})) as FullResponse;
	const data = checkBody(ctx, response);
	return {
		quarter: data.cuatrimestre ?? null,
		year: data.anio ?? null,
		filingYear: data.anioPresentacion ?? null,
		start: data.inicio ?? null,
		end: data.fin ?? null,
		endNonBusinessDay: data.finInhabil ?? null,
		asOf: data.recorridoAl ?? null,
	};
}
