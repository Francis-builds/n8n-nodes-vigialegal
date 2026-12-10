import type { IDataObject, IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { fetchAll } from './pagination';
import { vigiaRequest } from './transport';

/** Direct (multipart) upload limit of the API. */
export const DIRECT_UPLOAD_LIMIT_BYTES = 4 * 1024 * 1024;

type Ctx = IExecuteFunctions;
type Result = IDataObject | IDataObject[];

/** UUID v4 without Node built-ins (n8n Cloud forbids them in verified nodes). */
export function newIdempotencyKey(): string {
	return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
		const r = Math.floor(Math.random() * 16);
		return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
	});
}

function idempotencyHeader(ctx: Ctx, i: number): Record<string, string> {
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;
	const given = String(options.idempotencyKey ?? '').trim();
	return { 'Idempotency-Key': given || newIdempotencyKey() };
}

/** Keeps only the fields the user filled in. */
function compact(source: IDataObject): IDataObject {
	const out: IDataObject = {};
	for (const [key, value] of Object.entries(source)) {
		if (value === undefined || value === null || value === '') continue;
		out[key] = value;
	}
	return out;
}

/** n8n date pickers return `2026-09-30T00:00:00` or a full ISO string; the API needs a zone. */
export function toIsoWithZone(value: string): string {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return value;
	return date.toISOString();
}

function listQuery(filters: IDataObject): IDataObject {
	const qs = compact(filters);
	if (typeof qs.actualizado_desde === 'string') {
		qs.actualizado_desde = toIsoWithZone(qs.actualizado_desde);
	}
	return qs;
}

async function list(ctx: Ctx, i: number, path: string, key: string): Promise<IDataObject[]> {
	const returnAll = ctx.getNodeParameter('returnAll', i, false) as boolean;
	const limit = returnAll ? undefined : (ctx.getNodeParameter('limit', i, 50) as number);
	const filters = ctx.getNodeParameter('filters', i, {}) as IDataObject;
	return await fetchAll<IDataObject>(ctx, path, key, listQuery(filters), limit);
}

const rfcPath = (rfc: string) => encodeURIComponent(rfc.trim().toUpperCase());

// ------------------------------------------------------------------ supplier

async function supplierCreate(ctx: Ctx, i: number): Promise<Result> {
	const extra = ctx.getNodeParameter('additionalFields', i, {}) as IDataObject;
	if (typeof extra.vigencia_repse === 'string' && extra.vigencia_repse !== '') {
		extra.vigencia_repse = extra.vigencia_repse.slice(0, 10);
	}
	const body: IDataObject = {
		rfc: (ctx.getNodeParameter('rfc', i) as string).trim().toUpperCase(),
		razon_social: ctx.getNodeParameter('razonSocial', i) as string,
		contacto_nombre: ctx.getNodeParameter('contactoNombre', i) as string,
		contacto_correo: ctx.getNodeParameter('contactoCorreo', i) as string,
		...compact(extra),
	};
	return (await vigiaRequest(ctx, {
		method: 'POST',
		path: '/api/v1/providers',
		body,
		headers: idempotencyHeader(ctx, i),
	})) as IDataObject;
}

async function supplierGetStatus(ctx: Ctx, i: number): Promise<Result> {
	const rfc = ctx.getNodeParameter('rfc', i) as string;
	const options = ctx.getNodeParameter('options', i, {}) as IDataObject;
	return (await vigiaRequest(ctx, {
		method: 'GET',
		path: `/api/v1/providers/${rfcPath(rfc)}/status`,
		qs: compact({ cfdi_uuid: options.cfdi_uuid }),
	})) as IDataObject;
}

// ------------------------------------------------------------------ document

async function documentUpload(ctx: Ctx, i: number): Promise<Result> {
	const rfc = ctx.getNodeParameter('rfc', i) as string;
	const binaryPropertyName = ctx.getNodeParameter('binaryPropertyName', i) as string;
	const extra = ctx.getNodeParameter('additionalFields', i, {}) as IDataObject;

	const binary = ctx.helpers.assertBinaryData(i, binaryPropertyName);
	const buffer = await ctx.helpers.getBinaryDataBuffer(i, binaryPropertyName);
	if (buffer.length > DIRECT_UPLOAD_LIMIT_BYTES) {
		throw new NodeOperationError(
			ctx.getNode(),
			`The file is ${(buffer.length / 1024 / 1024).toFixed(1)} MB; direct upload accepts up to 4 MB`,
			{
				itemIndex: i,
				description:
					'Files from 4 MB to 25 MB use the two-step flow of the API: POST /api/v1/providers/{rfc}/documents/subidas to get a signed upload, send the file to it, then POST /api/v1/providers/{rfc}/documents with the returned archivo_url. See https://www.vigialegal.mx/en/developers. You can build it with the HTTP Request node.',
			},
		);
	}

	const form = new FormData();
	form.append(
		'archivo',
		new Blob([new Uint8Array(buffer)], { type: binary.mimeType || 'application/octet-stream' }),
		binary.fileName ?? 'documento',
	);
	const fields = compact(extra);
	for (const [key, value] of Object.entries(fields)) {
		if (key === 'reemplazar') {
			if (value === true) form.append('reemplazar', 'true');
			continue;
		}
		form.append(key, String(value));
	}

	return (await vigiaRequest(ctx, {
		method: 'POST',
		path: `/api/v1/providers/${rfcPath(rfc)}/documents`,
		body: form,
		headers: idempotencyHeader(ctx, i),
	})) as IDataObject;
}

async function documentListTypes(ctx: Ctx): Promise<Result> {
	const body = (await vigiaRequest(ctx, {
		method: 'GET',
		path: '/api/v1/document-types',
	})) as IDataObject;
	return (body.tipos as IDataObject[] | undefined) ?? [];
}

async function documentListForSupplier(ctx: Ctx, i: number): Promise<Result> {
	const rfc = ctx.getNodeParameter('rfc', i) as string;
	return await list(ctx, i, `/api/v1/providers/${rfcPath(rfc)}/documents`, 'documentos');
}

// ----------------------------------------------------------- payment decision

async function paymentDecision(ctx: Ctx, i: number, kind: 'invoice' | 'po'): Promise<Result> {
	const extra = ctx.getNodeParameter('additionalFields', i, {}) as IDataObject;
	const body: IDataObject = {
		source: ctx.getNodeParameter('source', i) as string,
		externalId: ctx.getNodeParameter('externalId', i) as string,
		providerRfc: (ctx.getNodeParameter('providerRfc', i) as string).trim().toUpperCase(),
	};
	if (extra.amount !== undefined && extra.amount !== '') body.amount = extra.amount;
	if (extra.currency) body.currency = String(extra.currency).toUpperCase();
	if (extra.metadata) {
		const metadata = typeof extra.metadata === 'string' ? safeJson(ctx, extra.metadata, i) : extra.metadata;
		if (metadata) body.metadata = metadata as IDataObject;
	}
	if (kind === 'invoice') {
		if (extra.cfdiUuid) body.cfdiUuid = extra.cfdiUuid;
		if (typeof extra.recepciones === 'string' && extra.recepciones.trim() !== '') {
			body.recepciones = extra.recepciones
				.split(',')
				.map((r) => r.trim())
				.filter((r) => r !== '');
		}
	}
	return (await vigiaRequest(ctx, {
		method: 'POST',
		path: kind === 'invoice' ? '/api/v1/decisions/invoice' : '/api/v1/decisions/po',
		body,
	})) as IDataObject;
}

function safeJson(ctx: Ctx, text: string, i: number): IDataObject | undefined {
	if (text.trim() === '' || text.trim() === '{}') return undefined;
	try {
		return JSON.parse(text) as IDataObject;
	} catch {
		throw new NodeOperationError(ctx.getNode(), 'Metadata is not valid JSON', { itemIndex: i });
	}
}

// ------------------------------------------------------------------ dispatch

export async function runOperation(ctx: Ctx, i: number): Promise<INodeExecutionData[]> {
	const resource = ctx.getNodeParameter('resource', i) as string;
	const operation = ctx.getNodeParameter('operation', i) as string;
	let result: Result;

	switch (`${resource}.${operation}`) {
		case 'supplier.create':
			result = await supplierCreate(ctx, i);
			break;
		case 'supplier.getStatus':
			result = await supplierGetStatus(ctx, i);
			break;
		case 'supplier.list':
			result = await list(ctx, i, '/api/v1/providers', 'proveedores');
			break;
		case 'document.upload':
			result = await documentUpload(ctx, i);
			break;
		case 'document.listTypes':
			result = await documentListTypes(ctx);
			break;
		case 'document.listForSupplier':
			result = await documentListForSupplier(ctx, i);
			break;
		case 'paymentDecision.checkInvoice':
			result = await paymentDecision(ctx, i, 'invoice');
			break;
		case 'paymentDecision.checkPurchaseOrder':
			result = await paymentDecision(ctx, i, 'po');
			break;
		default:
			throw new NodeOperationError(ctx.getNode(), `Unknown operation: ${resource}.${operation}`, {
				itemIndex: i,
			});
	}

	const rows = Array.isArray(result) ? result : [result];
	return rows.map((json) => ({ json, pairedItem: { item: i } }));
}
