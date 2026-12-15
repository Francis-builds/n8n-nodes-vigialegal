# Changelog

## 0.2.0

- New credential Vigía Legal OAuth2 API (OAuth2 with PKCE against the instance, public client `n8n`, no key). The API key credential stays.
- The Vigía Legal node and the trigger get an **Authentication** field (API Key or OAuth2).
- Public RFC Lookup and Filing Calendar need the API key credential: with OAuth2 they stop with a clear error.

## 0.1.1

- Published from GitHub Actions through npm trusted publishing (OIDC). No code changes.

## 0.1.0

- Credential Vigía Legal API (instance URL and API key, tested against `GET /api/v1/llave`).
- Vigía Legal Trigger: Supplier changed, by polling `GET /api/v1/providers`.
- Vigía Legal node: Supplier (create, get status, list), Document (upload, list types, list for supplier) and Payment Decision (check invoice, check purchase order).
- Public RFC Lookup (Look Up) and Filing Calendar (Get ICSOE/SISUB Window), usable with the free key from vigialegal.mx/mcp.
- Document > Upload takes the Document Type Code as a required field.
