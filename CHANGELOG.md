# Changelog

## Unreleased

- Public RFC Lookup (Look Up) and Filing Calendar (Get ICSOE/SISUB Window), usable with the free key from vigialegal.mx/mcp.
- Document > Upload: Document Type Code is now a required field (it was optional under Additional Fields), so a file name the API cannot read no longer fails the upload.

## 0.1.0

- Credential Vigía Legal API (instance URL and API key, tested against `GET /api/v1/llave`).
- Vigía Legal Trigger: Supplier changed, by polling `GET /api/v1/providers`.
- Vigía Legal node: Supplier (create, get status, list), Document (upload, list types, list for supplier) and Payment Decision (check invoice, check purchase order).
