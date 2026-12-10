import type { IDataObject } from 'n8n-workflow';
import { fetchPage } from '../VigiaLegal/pagination';
import type { VigiaContext } from '../VigiaLegal/transport';

export interface SupplierRow extends IDataObject {
	rfc: string;
	razon_social: string;
	estado: string;
	semaforo: string | null;
	periodo_del_semaforo: string | null;
	calculado_en: string | null;
	actualizado_en: string;
}

/** What the trigger keeps in the workflow static data between polls. */
export interface PollState {
	/** Highest `actualizado_en` seen, as the API wrote it. */
	watermark?: string;
	/** Dedup keys (rfc + actualizado_en) already emitted at exactly the watermark instant. */
	seenAtWatermark?: string[];
}

export interface PollFilters {
	estado?: string;
	semaforo?: string;
}

/** A single poll never reads more than this many pages; the rest waits for the next poll. */
export const MAX_PAGES_PER_POLL = 25;
const PAGE_SIZE = 200;
const PROVIDERS_PATH = '/api/v1/providers';

/** Dedup key of an emitted item. */
export function dedupKey(row: Pick<SupplierRow, 'rfc' | 'actualizado_en'>): string {
	return `${row.rfc}|${row.actualizado_en}`;
}

function toMs(iso: string): number {
	return Date.parse(iso);
}

function buildQs(filters: PollFilters, since?: string, cursor?: string, limit = PAGE_SIZE) {
	const qs: IDataObject = { limite: limit };
	if (since) qs.actualizado_desde = since;
	if (cursor) qs.cursor = cursor;
	if (filters.estado) qs.estado = filters.estado;
	if (filters.semaforo) qs.semaforo = filters.semaforo;
	return qs;
}

/** Manual/test run: walk the list (ascending) and return only the most recently changed supplier. */
export async function latestSupplier(
	ctx: VigiaContext,
	filters: PollFilters,
): Promise<SupplierRow[]> {
	let latest: SupplierRow | undefined;
	let cursor: string | undefined;
	for (let pages = 0; pages < 1000; pages++) {
		const page = await fetchPage<SupplierRow>(
			ctx,
			PROVIDERS_PATH,
			'proveedores',
			buildQs(filters, undefined, cursor),
		);
		if (page.items.length > 0) latest = page.items[page.items.length - 1];
		if (!page.hasMore || !page.nextCursor) break;
		cursor = page.nextCursor;
	}
	return latest ? [latest] : [];
}

/**
 * Real poll. Reads every row changed at or after the watermark, drops the rows
 * already emitted at the watermark instant, and advances the watermark.
 * Mutates `state`. The first real poll only sets the watermark to `now`.
 */
export async function pollSuppliers(
	ctx: VigiaContext,
	state: PollState,
	filters: PollFilters,
	now: Date = new Date(),
): Promise<SupplierRow[]> {
	if (!state.watermark) {
		state.watermark = now.toISOString();
		state.seenAtWatermark = [];
		return [];
	}

	const since = state.watermark;
	const seen = new Set(state.seenAtWatermark ?? []);
	const fresh: SupplierRow[] = [];
	let cursor: string | undefined;

	for (let pages = 0; pages < MAX_PAGES_PER_POLL; pages++) {
		const page = await fetchPage<SupplierRow>(
			ctx,
			PROVIDERS_PATH,
			'proveedores',
			buildQs(filters, since, cursor),
		);
		for (const row of page.items) {
			if (seen.has(dedupKey(row))) continue;
			fresh.push(row);
		}
		if (!page.hasMore || !page.nextCursor) break;
		cursor = page.nextCursor;
	}

	if (fresh.length === 0) return [];

	// Rows arrive ascending by (actualizado_en, id); the last one holds the highest instant.
	const highest = fresh.reduce(
		(max, row) => (toMs(row.actualizado_en) > toMs(max) ? row.actualizado_en : max),
		since,
	);
	const atHighest = fresh
		.filter((row) => toMs(row.actualizado_en) === toMs(highest))
		.map(dedupKey);

	state.seenAtWatermark =
		toMs(highest) === toMs(since) ? [...new Set([...seen, ...atHighest])] : atHighest;
	state.watermark = highest;

	return fresh;
}
