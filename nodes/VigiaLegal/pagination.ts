import type { IDataObject } from 'n8n-workflow';
import type { VigiaContext } from './transport';
import { vigiaRequest } from './transport';

export const MAX_PAGE_SIZE = 200;

export interface Page<T> {
	items: T[];
	nextCursor: string | null;
	hasMore: boolean;
}

/** Reads one page of a cursor-paginated list (`siguiente_cursor` / `hay_mas`). */
export async function fetchPage<T>(
	ctx: VigiaContext,
	path: string,
	itemsKey: string,
	qs: IDataObject,
): Promise<Page<T>> {
	const body = (await vigiaRequest(ctx, { method: 'GET', path, qs })) as IDataObject;
	return {
		items: (body[itemsKey] as T[] | undefined) ?? [],
		nextCursor: (body.siguiente_cursor as string | null | undefined) ?? null,
		hasMore: body.hay_mas === true,
	};
}

/** Follows the cursor until the API reports no more rows, or `limit` rows are collected. */
export async function fetchAll<T>(
	ctx: VigiaContext,
	path: string,
	itemsKey: string,
	qs: IDataObject,
	limit?: number,
): Promise<T[]> {
	const collected: T[] = [];
	let cursor: string | null = null;
	for (;;) {
		const remaining = limit === undefined ? MAX_PAGE_SIZE : limit - collected.length;
		if (remaining <= 0) break;
		const pageQs: IDataObject = { ...qs, limite: Math.min(MAX_PAGE_SIZE, remaining) };
		if (cursor) pageQs.cursor = cursor;
		const page: Page<T> = await fetchPage<T>(ctx, path, itemsKey, pageQs);
		collected.push(...page.items);
		if (!page.hasMore || !page.nextCursor) break;
		cursor = page.nextCursor;
	}
	return limit === undefined ? collected : collected.slice(0, limit);
}
