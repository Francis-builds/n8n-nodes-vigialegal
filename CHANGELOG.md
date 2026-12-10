# Changelog

## 0.1.1

- Published from GitHub Actions through npm trusted publishing (OIDC). No code changes.

## 0.1.0

- Credential Vigía Legal API (instance URL and API key, tested against `GET /api/v1/llave`).
- Vigía Legal Trigger: Supplier changed, by polling `GET /api/v1/providers`.
- Vigía Legal node: Supplier (create, get status, list), Document (upload, list types, list for supplier) and Payment Decision (check invoice, check purchase order).
- Public RFC Lookup (Look Up) and Filing Calendar (Get ICSOE/SISUB Window), usable with the free key from vigialegal.mx/mcp.
- Document > Upload takes the Document Type Code as a required field.
