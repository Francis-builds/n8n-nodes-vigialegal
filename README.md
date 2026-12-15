# n8n-nodes-vigialegal

[n8n](https://n8n.io/) community nodes for the [Vigía Legal](https://www.vigialegal.mx/en) API, via API. Vigía Legal controls REPSE supplier compliance in Mexico: supplier records, the REPSE document file, and a payment check before you pay an invoice or issue a purchase order.

The package has two nodes:

- **Vigía Legal Trigger** starts a workflow when a supplier changes.
- **Vigía Legal** creates suppliers, reads their status, uploads and lists documents, and asks for a payment decision.

It has no runtime dependencies. Reference and keys: <https://www.vigialegal.mx/en/developers>.

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) · [Trigger: how polling works](#trigger-how-polling-works) · [Limits](#limits) · [Development](#development)

## Installation

Follow the [community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) and install `n8n-nodes-vigialegal`.

## Credentials

There are two credentials. Pick one in the **Authentication** field of each node.

### Option A: Vigía Legal OAuth2 API (no key)

Sign in with your Vigía Legal account. Create a **Vigía Legal OAuth2 API** credential, type the **Instance URL** (default `https://app.vigialegal.mx`; use your own URL for a company domain or a sandbox) and press **Connect**. Approve the access in Vigía Legal. The token renews itself; you can revoke the connection in Vigía Legal under Integrations → Your connections.

The credential is a public client (`client_id` `n8n`, PKCE, no secret). The access it requests is the union of the scopes in the table below.

- **n8n Cloud:** works out of the box (the redirect URL of n8n Cloud is already accepted by Vigía Legal).
- **Your own n8n (self-hosted):** Vigía Legal must accept your callback first. In Vigía Legal, under Settings → API and webhook, "n8n on your server", register `https://<your-n8n>/rest/oauth2-credential/callback` (for local tests: `http://localhost:5678/rest/oauth2-credential/callback`). Requires `settings:integraciones`.
- **Public RFC Lookup and Filing Calendar** use the free key of vigialegal.mx/mcp, which OAuth does not have: with OAuth2 they stop with a clear error. Choose the API Key credential for them.

### Option B: Vigía Legal API (API key)

Create a **Vigía Legal API** credential with:

| Field | Value |
| --- | --- |
| Instance URL | `https://app.vigialegal.mx`. Use your own URL if your company has its own domain or a sandbox. A trailing slash is ignored. |
| API Key | The key you copy when it is created. It is sent as `Authorization: Bearer <key>`. |

### Get a key

An administrator with two-step verification creates it in Vigía Legal under Settings → API keys, and confirms the issue with their code. The key is shown once; keep it in n8n credentials, never in a workflow or a repository. A key lasts up to 24 months and carries scopes. Edit them in the same screen:

| Scope | Needed for |
| --- | --- |
| `repse:leer` | Trigger, Supplier → Get Status / List, Document → List Types / List for Supplier |
| `proveedores:escribir` | Supplier → Create |
| `documentos:escribir` | Document → Upload |
| `pagos:decidir` | Payment Decision |

The REPSE and payment scopes belong to the owner of the installation: a key from another company receives `cliente_sin_acceso`.

### Free key (public RFC lookup)

A free key from <https://www.vigialegal.mx/mcp> works with the **Public RFC Lookup** and **Filing Calendar** operations, and it passes the credential test. Supplier, Document and Payment Decision operations need a key issued by the account administrator (above). Customer keys also work for the public operations if the account has credits. These two resources always call `https://www.vigialegal.mx/api/...`, whatever the Instance URL says. Docs: <https://www.vigialegal.mx/en/developers/public-lookup>.

### Test a key

Press **Test** in the credential. n8n calls `GET /api/v1/llave`; a green result means the URL and the key work. The response also lists the key's scopes and expiry. If the test fails, the message is the one Vigía Legal returned (for example `llave_vencida` or `ip_no_permitida`).

## Operations

| Resource | Operation | API call | Scope |
| --- | --- | --- | --- |
| Supplier | Create | `POST /api/v1/providers` (with `Idempotency-Key`) | `proveedores:escribir` |
| Supplier | Get Status | `GET /api/v1/providers/{rfc}/status` | `repse:leer` |
| Supplier | List | `GET /api/v1/providers` (filters; return all or a limit) | `repse:leer` |
| Document | Upload | `POST /api/v1/providers/{rfc}/documents` (multipart, with `Idempotency-Key`) | `documentos:escribir` |
| Document | List Types | `GET /api/v1/document-types` (one item per type) | `repse:leer` |
| Document | List for Supplier | `GET /api/v1/providers/{rfc}/documents` | `repse:leer` |
| Payment Decision | Check Invoice | `POST /api/v1/decisions/invoice` | `pagos:decidir` |
| Payment Decision | Check Purchase Order | `POST /api/v1/decisions/po` | `pagos:decidir` |
| Public RFC Lookup | Look Up | `POST https://www.vigialegal.mx/api/rfcs` | free key or credits |
| Filing Calendar | Get ICSOE/SISUB Window | `GET https://www.vigialegal.mx/api/fechas-icsoe-sisub` | none |

Notes:

- **Idempotency.** Create and Upload send an `Idempotency-Key` header. The node derives it from the request (a SHA-256 of the operation, the RFC and the body, plus the file content for uploads), so a retry of the same request repeats the key and does not write twice. Set your own in Options to override it.
- **Upload.** Pick the input field that holds the binary file and the Document Type Code (from List Types). Files up to 4 MB go in one call. A larger file stops with a clear error: use the two-step flow of the API (`POST /documents/subidas`, send the file, then `POST /documents` with the returned `archivo_url`), up to 25 MB, with the HTTP Request node. The API answers `202` with the document in `processing`; read it again later with List for Supplier.
- **Payment decisions.** The answer is `approved`, `hold` or `rejected`, with typed `reasons`. Route on `verdict`.
- **Public RFC Lookup → Look Up.** Enter up to 10 RFCs (12 or 13 characters), separated by commas or new lines; more than 10 stops before any call. It checks SAT 69-B, SAT art. 69 and the STPS REPSE registry, and costs 1 credit per RFC with at least one source consulted; invalid RFCs are free. It returns one item per RFC: `rfc`, `valid`, `personType`, `legalName`, `semaphore` (`rojo`, `ambar`, `verde`, `gris`), `lookup` (`completa`, `incompleta`, `ninguna`), `sources` (per source: state, color, detail, version, url), `notice` and `credits` (`charged`, `remaining`, `nextExpiry`). It helps control risk; it is not a tax opinion. To check your whole vendor list at once, use the free vendor list diagnostic: https://app.vigialegal.mx/en/diagnostico
- **Filing Calendar → Get ICSOE/SISUB Window.** No inputs. Returns one item with `quarter`, `year`, `filingYear`, `start`, `end`, `endNonBusinessDay` and `asOf`.
- **Errors.** A failed call shows the message and code Vigía Legal sent, plus the `request_id` to quote to support. With **Continue On Fail**, the message goes to the item as `error`.
- **Dates.** Filters send ISO 8601 with time zone, as the API requires.

## Trigger: how polling works

**Supplier changed** polls `GET /api/v1/providers` ordered by `actualizado_en` and emits one item per supplier row.

- A supplier's `actualizado_en` moves when its data or status changes, when its traffic light is recalculated, or when one of its documents changes.
- The trigger asks with `actualizado_desde` (inclusive), follows `siguiente_cursor` while `hay_mas` is true, and reads up to 200 rows per page.
- It keeps the highest `actualizado_en` it saw in the workflow static data. Because the filter is inclusive, the next poll returns the same row again: the trigger drops it. A row is identified by `rfc` plus `actualizado_en`, so a supplier that changes again is emitted again.
- **First activation does not flood.** The first poll of an active workflow sets the watermark to the clock of the host running n8n (now) and emits nothing; only later changes arrive. In test mode (**Fetch Test Event**) it returns the most recently changed supplier, so you can map fields. If that host clock is ahead of or behind the API, changes made inside the skew window around the first activation may be missed.
- One poll reads at most 25 pages (5,000 rows). If more changed, the rest arrives on the next poll.
- Optional filters: **Status** and **Traffic Light**.

What it does not see: a supplier's `estado` can change without moving `actualizado_en` (a document expiring before its expiry is recorded, a cut-off day, a change in what is required). The SAT lists and the STPS registry do not move it either. For those, read the supplier with Get Status, or use the `provider.status_changed` webhook of the API.

## Not covered in v1

These endpoints have no operation yet. Use the HTTP Request node with the same credential:

- `POST /api/v1/providers/lotes` (batch create).
- `GET /api/v1/documents/{id}` (read one document).
- `GET /api/v1/documents/{id}/archivo` (download a document file).
- The two-step upload through `/api/v1/providers/{rfc}/documents/subidas` (files from 4 MB to 25 MB).
- A trigger for documents (the trigger covers suppliers only).

## Limits

- Reads count against the general limit of 600 calls per minute per key. Polling does not use the stricter write limit (60 per minute per key and 1,000 per day per company) that applies to Create and Upload.
- A `429` response carries `retry-after`.

## Development

```bash
npm install
npm run lint     # the n8n verification rules
npm run build
npm test         # unit tests with mocked HTTP
```

Publishing is done by the GitHub Actions workflow on a version tag, with npm provenance (`npm run release`).

## Compatibility

Built with `@n8n/node-cli` and `n8nNodesApiVersion` 1.

## Resources

- [Vigía Legal for developers](https://www.vigialegal.mx/en/developers)
- [n8n community nodes](https://docs.n8n.io/integrations/#community-nodes)

## Version history

See [CHANGELOG.md](CHANGELOG.md).

## Manual steps pending for 0.2.0 (need the instance)

Code, tests, lint and build are done. These cannot be verified without cpa-sandbox (migration 0215 and the server PRs deployed). Nothing is published.

- [ ] `npm run dev` (local n8n), register `http://localhost:5678/rest/oauth2-credential/callback` in cpa-sandbox Settings, connect, run **Supplier > Get Status**, force the access token to expire and check the renewal.
- [ ] **`clientSecret` (spec R7):** note whether the n8n form blocks the empty hidden `clientSecret` (in `oAuth2Api` it is required). If it does, the server accepts and ignores a `client_secret` of `n8n`: set that value as the credential default.
- [ ] Repeat on an n8n Cloud workspace and **write down the real redirect URL** (spec R2); if it differs from the pattern the server accepts, fix it in `preregistrados.ts`.
- [ ] If the package goes through n8n Cloud verification, check that an own OAuth2 credential is allowed (not verified yet).
- [ ] Publish with npm OIDC only after the checks above (Fran).

