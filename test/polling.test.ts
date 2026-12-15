import { describe, expect, it } from 'vitest';
import type { IPollFunctions } from 'n8n-workflow';
import { VigiaLegalTrigger } from '../nodes/VigiaLegalTrigger/VigiaLegalTrigger.node';
import {
	MAX_PAGES_PER_POLL,
	dedupKey,
	latestSupplier,
	pollSuppliers,
	type PollState,
} from '../nodes/VigiaLegalTrigger/polling';
import { fakeContext, ok, page, supplier } from './helpers';

const asCtx = (c: ReturnType<typeof fakeContext>) => c as unknown as Parameters<typeof pollSuppliers>[0];

describe('pollSuppliers', () => {
	it('uses the OAuth2 credential when the trigger is set to OAuth2', async () => {
		const ctx = fakeContext({ poll: true, authentication: 'oAuth2', responses: [ok(page([]))] });
		await pollSuppliers(asCtx(ctx), { watermark: '2026-12-09T12:00:00.000Z', seenAtWatermark: [] }, {});
		expect(ctx.calls[0].credential).toBe('vigiaLegalOAuth2Api');
	});

	it('first real poll sets the watermark to now and emits nothing', async () => {
		const ctx = fakeContext({ poll: true });
		const state: PollState = {};
		const rows = await pollSuppliers(asCtx(ctx), state, {}, new Date('2026-12-09T12:00:00Z'));
		expect(rows).toEqual([]);
		expect(state.watermark).toBe('2026-12-09T12:00:00.000Z');
		expect(ctx.calls).toHaveLength(0);
	});

	it('asks from the watermark, inclusive, with limit 200 and the filters', async () => {
		const ctx = fakeContext({ poll: true, responses: [ok(page([]))] });
		await pollSuppliers(
			asCtx(ctx),
			{ watermark: '2026-12-09T12:00:00.000Z', seenAtWatermark: [] },
			{ estado: 'blocked', semaforo: 'red' },
		);
		const { options, credential } = ctx.calls[0];
		expect(credential).toBe('vigiaLegalApi');
		expect(options.method).toBe('GET');
		expect(options.url).toBe('https://app.vigialegal.mx/api/v1/providers');
		expect(options.qs).toEqual({
			limite: 200,
			actualizado_desde: '2026-12-09T12:00:00.000Z',
			estado: 'blocked',
			semaforo: 'red',
		});
	});

	it('follows the cursor and advances the watermark to the highest instant', async () => {
		const ctx = fakeContext({
			poll: true,
			responses: [
				ok(page([supplier('AAA010101AAA', '2026-12-09T12:00:01.000Z')], 'c1')),
				ok(page([supplier('BBB010101BBB', '2026-12-09T12:00:05.000Z')])),
			],
		});
		const state: PollState = { watermark: '2026-12-09T12:00:00.000Z', seenAtWatermark: [] };
		const rows = await pollSuppliers(asCtx(ctx), state, {});
		expect(rows.map((r) => r.rfc)).toEqual(['AAA010101AAA', 'BBB010101BBB']);
		expect(ctx.calls[1].options.qs).toMatchObject({ cursor: 'c1' });
		expect(state.watermark).toBe('2026-12-09T12:00:05.000Z');
		expect(state.seenAtWatermark).toEqual([
			dedupKey({ rfc: 'BBB010101BBB', actualizado_en: '2026-12-09T12:00:05.000Z' }),
		]);
	});

	it('drops the row repeated at the inclusive watermark and keeps new rows at the same instant', async () => {
		const at = '2026-12-09T12:00:05.000Z';
		const seen = dedupKey({ rfc: 'BBB010101BBB', actualizado_en: at });
		const ctx = fakeContext({
			poll: true,
			responses: [ok(page([supplier('BBB010101BBB', at), supplier('CCC010101CCC', at)]))],
		});
		const state: PollState = { watermark: at, seenAtWatermark: [seen] };
		const rows = await pollSuppliers(asCtx(ctx), state, {});
		expect(rows.map((r) => r.rfc)).toEqual(['CCC010101CCC']);
		expect(state.watermark).toBe(at);
		expect(state.seenAtWatermark).toHaveLength(2);
	});

	it('emits a supplier again when its actualizado_en moves', async () => {
		const ctx = fakeContext({
			poll: true,
			responses: [ok(page([supplier('BBB010101BBB', '2026-12-09T12:10:00.000Z')]))],
		});
		const state: PollState = {
			watermark: '2026-12-09T12:00:05.000Z',
			seenAtWatermark: ['BBB010101BBB|2026-12-09T12:00:05.000Z'],
		};
		const rows = await pollSuppliers(asCtx(ctx), state, {});
		expect(rows).toHaveLength(1);
		expect(state.watermark).toBe('2026-12-09T12:10:00.000Z');
	});

	it('leaves the state alone when nothing new arrives', async () => {
		const at = '2026-12-09T12:00:05.000Z';
		const key = dedupKey({ rfc: 'BBB010101BBB', actualizado_en: at });
		const ctx = fakeContext({ poll: true, responses: [ok(page([supplier('BBB010101BBB', at)]))] });
		const state: PollState = { watermark: at, seenAtWatermark: [key] };
		expect(await pollSuppliers(asCtx(ctx), state, {})).toEqual([]);
		expect(state).toEqual({ watermark: at, seenAtWatermark: [key] });
	});

	it('stops at the page cap and resumes from the watermark on the next poll', async () => {
		const responses = Array.from({ length: MAX_PAGES_PER_POLL }, (_, n) =>
			ok(page([supplier(`R${String(n).padStart(11, '0')}`, `2026-12-09T12:00:${String(n).padStart(2, '0')}.000Z`)], `c${n}`)),
		);
		const ctx = fakeContext({ poll: true, responses });
		const state: PollState = { watermark: '2026-12-09T12:00:00.000Z', seenAtWatermark: [] };
		const rows = await pollSuppliers(asCtx(ctx), state, {});
		expect(ctx.calls).toHaveLength(MAX_PAGES_PER_POLL);
		expect(rows).toHaveLength(MAX_PAGES_PER_POLL);
		expect(state.watermark).toBe(`2026-12-09T12:00:${MAX_PAGES_PER_POLL - 1}.000Z`);
	});

	it('surfaces the API error message and code', async () => {
		const ctx = fakeContext({
			poll: true,
			responses: [
				{
					statusCode: 401,
					body: { error: { code: 'llave_vencida', message: 'La llave venció.', param: null }, request_id: 'req_1' },
				},
			],
		});
		await expect(
			pollSuppliers(asCtx(ctx), { watermark: '2026-12-09T12:00:00.000Z' }, {}),
		).rejects.toMatchObject({ message: 'La llave venció.', description: expect.stringContaining('llave_vencida') });
	});
});

describe('latestSupplier (manual mode)', () => {
	it('walks to the last page and returns only the newest row', async () => {
		const ctx = fakeContext({
			poll: true,
			responses: [
				ok(page([supplier('AAA010101AAA', '2026-12-01T00:00:00.000Z')], 'c1')),
				ok(page([supplier('BBB010101BBB', '2026-12-02T00:00:00.000Z'), supplier('CCC010101CCC', '2026-12-03T00:00:00.000Z')])),
			],
		});
		const rows = await latestSupplier(asCtx(ctx), {});
		expect(rows.map((r) => r.rfc)).toEqual(['CCC010101CCC']);
		expect(ctx.calls[0].options.qs).toEqual({ limite: 200 });
	});
});

describe('VigiaLegalTrigger.poll', () => {
	const run = (ctx: ReturnType<typeof fakeContext>) =>
		new VigiaLegalTrigger().poll.call(ctx as unknown as IPollFunctions);

	it('manual mode returns the latest item', async () => {
		const ctx = fakeContext({
			poll: true,
			mode: 'manual',
			params: { filters: {} },
			responses: [ok(page([supplier('AAA010101AAA', '2026-12-01T00:00:00.000Z')]))],
		});
		const out = await run(ctx);
		expect(out?.[0]).toHaveLength(1);
	});

	it('trigger mode stores the watermark in the node static data and returns null on first poll', async () => {
		const staticData: Record<string, unknown> = {};
		const ctx = fakeContext({ params: { filters: {} }, staticData: staticData as never });
		expect(await run(ctx)).toBeNull();
		expect(typeof staticData.watermark).toBe('string');
	});
});
