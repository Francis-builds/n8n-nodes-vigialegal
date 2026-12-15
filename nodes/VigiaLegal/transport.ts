import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	IPollFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

export const CREDENTIAL_NAME = 'vigiaLegalApi';
export const PKCE_CREDENTIAL_NAME = 'vigiaLegalOAuth2Api';

export type AuthenticationMode = 'apiKey' | 'oAuth2';

export type VigiaContext = IExecuteFunctions | IPollFunctions;

export interface VigiaRequest {
	method: IHttpRequestMethods;
	path: string;
	qs?: IDataObject;
	body?: IDataObject | FormData;
	headers?: Record<string, string>;
}

interface FullResponse {
	statusCode: number;
	body: unknown;
	headers?: Record<string, string | string[] | undefined>;
}

/**
 * Which credential the node uses. Poll functions read `getNodeParameter(name, fallback)`;
 * execute functions read `getNodeParameter(name, itemIndex, fallback)`.
 */
export function authenticationMode(ctx: VigiaContext): AuthenticationMode {
	const value =
		'getInputData' in ctx
			? ctx.getNodeParameter('authentication', 0, 'apiKey')
			: ctx.getNodeParameter('authentication', 'apiKey');
	return value === 'oAuth2' ? 'oAuth2' : 'apiKey';
}

export function credentialNameFor(mode: AuthenticationMode): string {
	return mode === 'oAuth2' ? PKCE_CREDENTIAL_NAME : CREDENTIAL_NAME;
}

/** Instance URL without trailing slashes. */
export function normalizeBaseUrl(url: string): string {
	return url.replace(/\/+$/, '');
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Pulls the readable message out of a Vigía Legal error body. Newer routes send
 * `{ error: { code, message, param }, request_id }`; older ones send
 * `{ error: "text", code, message, param, request_id }`.
 */
export function describeApiError(status: number, body: unknown): {
	message: string;
	description: string;
	code?: string;
} {
	let message = `Vigía Legal API responded with status ${status}`;
	let code: string | undefined;
	let param: string | undefined;
	let requestId: string | undefined;

	if (isObject(body)) {
		const error = body.error;
		if (isObject(error)) {
			if (typeof error.message === 'string') message = error.message;
			if (typeof error.code === 'string') code = error.code;
			if (typeof error.param === 'string') param = error.param;
		} else {
			if (typeof error === 'string') message = error;
			if (typeof body.message === 'string') message = body.message;
			if (typeof body.code === 'string') code = body.code;
			if (typeof body.param === 'string') param = body.param;
		}
		if (typeof body.request_id === 'string') requestId = body.request_id;
	} else if (typeof body === 'string' && body.trim() !== '') {
		message = body.trim().slice(0, 300);
	}

	const parts: string[] = [];
	if (code) parts.push(`Code: ${code}`);
	if (param) parts.push(`Parameter: ${param}`);
	if (requestId) parts.push(`Request ID: ${requestId} (quote it when you contact support)`);

	return { message, description: parts.join(' · '), code };
}

/**
 * Calls the Vigía Legal API with the node credentials. Any 4xx/5xx becomes a
 * NodeApiError that carries the API's own message and code.
 */
export async function vigiaRequest(ctx: VigiaContext, request: VigiaRequest): Promise<unknown> {
	// The base URL comes from the chosen credential; n8n renews an OAuth2 token on a 401.
	const credentialName = credentialNameFor(authenticationMode(ctx));
	const credentials = await ctx.getCredentials(credentialName);
	const baseUrl = normalizeBaseUrl(String(credentials.url ?? ''));

	const options: IHttpRequestOptions = {
		method: request.method,
		url: `${baseUrl}${request.path}`,
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	};
	if (request.qs && Object.keys(request.qs).length > 0) options.qs = request.qs;
	if (request.body !== undefined) options.body = request.body;
	if (request.headers) options.headers = request.headers;

	const response = (await ctx.helpers.httpRequestWithAuthentication.call(
		ctx,
		credentialName,
		options,
	)) as FullResponse;

	if (response.statusCode >= 400) {
		const { message, description } = describeApiError(response.statusCode, response.body);
		throw new NodeApiError(
			ctx.getNode(),
			(isObject(response.body) ? response.body : { body: response.body }) as JsonObject,
			{ message, description, httpCode: String(response.statusCode) },
		);
	}
	return response.body;
}
