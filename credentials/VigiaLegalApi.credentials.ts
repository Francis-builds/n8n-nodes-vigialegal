import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class VigiaLegalApi implements ICredentialType {
	name = 'vigiaLegalApi';

	displayName = 'Vigía Legal API';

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
				'Base URL of your Vigía Legal installation. Keep the default unless your company uses its own domain or a sandbox. A trailing slash is ignored.',
			required: true,
		},
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			description:
				'A free key from vigialegal.mx/mcp works for the Public RFC Lookup and Filing Calendar operations. Supplier, Document and Payment Decision operations need a key issued by the account administrator in Settings → API keys. The key is shown once when it is created.',
			required: true,
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.url.replace(/\\/+$/, "")}}',
			url: '/api/v1/llave',
			method: 'GET',
		},
	};
}
