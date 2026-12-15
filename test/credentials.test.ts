import { describe, expect, it } from 'vitest';
import { VigiaLegalOAuth2Api } from '../credentials/VigiaLegalOAuth2Api.credentials';

/**
 * Evaluates the one expression shape the credential uses (`$self["url"]` minus trailing
 * slashes) without eval; any other shape fails the test.
 */
function evaluate(expression: string, self: { url: string }): string {
	expect(expression.startsWith('=')).toBe(true);
	const TRIM = '{{$self["url"].replace(/\\/+$/, "")}}';
	expect(expression).toContain(TRIM);
	return expression.slice(1).replace(TRIM, self.url.replace(/\/+$/, ''));
}

const cred = new VigiaLegalOAuth2Api();
const prop = (name: string) => cred.properties.find((p) => p.name === name);

describe('VigiaLegalOAuth2Api credential', () => {
	it('extends oAuth2Api and shows only the Instance URL', () => {
		expect(cred.name).toBe('vigiaLegalOAuth2Api');
		expect(cred.extends).toEqual(['oAuth2Api']);
		const visible = cred.properties.filter((p) => p.type !== 'hidden').map((p) => p.name);
		expect(visible).toEqual(['url']);
		expect(prop('url')?.default).toBe('https://app.vigialegal.mx');
	});

	it('hides the exact PKCE settings', () => {
		expect(prop('grantType')?.default).toBe('pkce');
		expect(prop('clientId')?.default).toBe('n8n');
		expect(prop('clientSecret')?.default).toBe('');
		expect(prop('authQueryParameters')?.default).toBe('');
		expect(prop('authentication')?.default).toBe('body');
		expect(prop('scope')?.default).toBe(
			'documentos:escribir pagos:decidir proveedores:escribir repse:leer',
		);
		for (const name of ['grantType', 'authUrl', 'accessTokenUrl', 'clientId', 'clientSecret', 'scope', 'authQueryParameters', 'authentication']) {
			expect(prop(name)?.type).toBe('hidden');
		}
	});

	it.each(['https://app.vigialegal.mx/', 'https://app.vigialegal.mx', 'https://app.vigialegal.mx///'])(
		'derives the endpoints from %s without a double slash',
		(url) => {
			expect(evaluate(String(prop('authUrl')?.default), { url })).toBe(
				'https://app.vigialegal.mx/api/oauth/autorizar',
			);
			expect(evaluate(String(prop('accessTokenUrl')?.default), { url })).toBe(
				'https://app.vigialegal.mx/api/oauth/token',
			);
		},
	);
});
