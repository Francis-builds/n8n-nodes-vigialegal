import type { ICredentialType, INodeProperties } from 'n8n-workflow';

/** Scopes the node operations use (same union as the Zapier app). */
export const VIGIA_OAUTH_SCOPES = 'documentos:escribir pagos:decidir proveedores:escribir repse:leer';

/** Instance URL without trailing slashes, as an n8n expression prefix. */
const BASE = '{{$self["url"].replace(/\\/+$/, "")}}';

export class VigiaLegalOAuth2Api implements ICredentialType {
	name = 'vigiaLegalOAuth2Api';

	extends = ['oAuth2Api'];

	displayName = 'Vigía Legal OAuth2 API';

	icon = { light: 'file:vigialegal.svg', dark: 'file:vigialegal.dark.svg' } as const;

	documentationUrl = 'https://www.vigialegal.mx/en/developers';

	properties: INodeProperties[] = [
		{
			displayName: 'Instance URL',
			name: 'url',
			type: 'string',
			default: 'https://app.vigialegal.mx',
			placeholder: 'https://app.vigialegal.mx',
			description:
				'Base URL of your Vigía Legal installation. Keep the default unless your company uses its own domain or a sandbox. A trailing slash is ignored. You sign in with your Vigía Legal account: no API key.',
			required: true,
		},
		{
			displayName: 'Grant Type',
			name: 'grantType',
			type: 'hidden',
			default: 'pkce',
		},
		{
			displayName: 'Authorization URL',
			name: 'authUrl',
			type: 'hidden',
			default: `=${BASE}/api/oauth/autorizar`,
			required: true,
		},
		{
			displayName: 'Access Token URL',
			name: 'accessTokenUrl',
			type: 'hidden',
			default: `=${BASE}/api/oauth/token`,
			required: true,
		},
		{
			displayName: 'Client ID',
			name: 'clientId',
			type: 'hidden',
			default: 'n8n',
		},
		{
			displayName: 'Client Secret',
			name: 'clientSecret',
			type: 'hidden',
			typeOptions: { password: true },
			default: '',
		},
		{
			displayName: 'Scope',
			name: 'scope',
			type: 'hidden',
			default: VIGIA_OAUTH_SCOPES,
		},
		{
			displayName: 'Auth URI Query Parameters',
			name: 'authQueryParameters',
			type: 'hidden',
			default: '',
		},
		{
			displayName: 'Authentication',
			name: 'authentication',
			type: 'hidden',
			default: 'body',
		},
	];
}
