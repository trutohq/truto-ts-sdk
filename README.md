# truto-ts-sdk

`truto-ts-sdk` is a TypeScript/JavaScript library to interact with the Truto API, a powerful integration platform for connecting multiple SaaS applications. The SDK mirrors the Truto REST API, endpoints which are documented in the Truto Postman Collection.

[![Run in Postman](https://run.pstmn.io/button.svg)](https://app.getpostman.com/run-collection/25523816-b3550004-776b-4372-be86-562791b192ce?action=collection%2Ffork&collection-url=entityId%3D25523816-b3550004-776b-4372-be86-562791b192ce%26entityType%3Dcollection%26workspaceId%3D7cc4fe33-eb97-4dc7-98b5-2a7ff2e94e67)

## Requires

Node.js 20 or later (the library uses `fetch`). The CommonJS `require` form needs Node.js 20.19+ or 22.12+.

## Installation

Install the package via npm:
```bash
npm install @truto/truto-ts-sdk
```

or via yarn:

```bash
yarn add @truto/truto-ts-sdk
```

## Usage
Here's an example of how to use `@truto/truto-ts-sdk`:

### ESM Import
```javascript
import TrutoApi from '@truto/truto-ts-sdk'
```

### CommonJS Import
```javascript
const { default: TrutoApi } = require('@truto/truto-ts-sdk');
```
### Initializing the client
```javascript
const trutoApi = new TrutoApi({
  token: process.env.TRUTO_API_TOKEN,
})
```

### Calling the APIs
```javascript
// Fetch all installed integrations
const installedIntegrations = await trutoApi.environmentIntegration.list()
for await (const installedIntegration of installedIntegrations) {
  console.log(installedIntegration)
}

// Fetch integrated accounts for a tenant
const integratedAccounts = await trutoApi.integratedAccount.list({
  tenant_id: 'acme-1',
})
console.log(await integratedAccounts.toArray()) // To fetch all

// Install an integration to the environment the API token is associated with
await trutoApi.integration.install('32b122db-ad24-400f-8ee7-0be21edc12ef')

// Make a request to the unified API
const unifiedApiCursor = await trutoApi.unifiedApi.list({
  unified_model: 'accounting',
  resource: 'accounts',
  integrated_account_id: '766cc1ee-6637-4aa1-a73e-a0c89ccc867c',
  created_at: '2023-05-01T00:00:00.000Z', // query parameters
  // any other query parameters
})
for await (const unifiedApiResource of unifiedApiCursor) {
  console.log(unifiedApiResource)
}

const unifiedApiResource = await trutoApi.unifiedApi.get('1', {
  unified_model: 'accounting',
  resource: 'accounts',
  integrated_account_id: '766cc1ee-6637-4aa1-a73e-a0c89ccc867c',
})
console.log(unifiedApiResource)
```

### Typed unified models
The SDK ships TypeScript types for every unified model resource, generated from Truto's OpenAPI spec, at `@truto/truto-ts-sdk/unified`. They are a separate entry so the main package's types stay small. The unified API methods still return `any`, so existing code is unaffected; type a result by annotating it or with `as`.

```typescript
import TrutoApi, { Cursor } from '@truto/truto-ts-sdk'
import type { CrmContacts, CrmContactsCreate, UnifiedRecord } from '@truto/truto-ts-sdk/unified'

const options = {
  unified_model: 'crm',
  resource: 'contacts',
  integrated_account_id: '766cc1ee-6637-4aa1-a73e-a0c89ccc867c',
}

// Each item is a CrmContacts
const contacts: Cursor<CrmContacts> = trutoApi.unifiedApi.list(options)
for await (const contact of contacts) {
  console.log(contact.id, contact.first_name)
}

// The same type, looked up by model and resource name
const contact = (await trutoApi.unifiedApi.get('1', options)) as UnifiedRecord<'crm', 'contacts'>

// Known body fields autocomplete and are type-checked
const body: CrmContactsCreate = { first_name: 'Ada' }
const created: CrmContacts = await trutoApi.unifiedApi.create(body, options)
```

- Each resource has a record type named after its model and resource (`crm` `contacts` → `CrmContacts`), and each write method a body type (`CrmContactsCreate`, `CrmContactsUpdate`, and one per custom method).
- `UnifiedRecord<M, R>`, `UnifiedRequestBody<M, R, Method>`, `UnifiedMethod<M, R>` look them up by name. `UnifiedModels` is the whole map.
- Fields the spec marks required are required. Other fields are optional and may be `null`. A response can still leave out a required field when you exclude it with `truto_exclude_fields`, ask for `truto_response_format=raw`, or the integration's mapping has no value for it, so check those fields in that case.
- Listed enum values show in autocomplete, but any string is accepted: an integration can return a raw value when none fits.
- Known fields get autocomplete and type checks. Other keys are allowed and typed `unknown`, as an environment can add fields to a unified model, so a misspelled key is not caught.
- Request body fields are all optional, as what each integration needs varies.

The types are regenerated with `yarn generate:unified-types`, which reads `https://api.truto.one/schema/openapi.yml` (or a local copy passed as an argument).

### Available Tools
The SDK provides a way to discover available tools and their schemas for each integrated account. This is particularly useful when building LLM-powered applications that need to interact with the integrations:

```javascript
// Get the read tools (list and get) for an integrated account
const tools = await trutoApi.integratedAccount.tools('766cc1ee-6637-4aa1-a73e-a0c89ccc867c', ['read'])
console.log(tools) // Array of tools with their schemas and requirements

// Get all tools without filtering by method
const allTools = await trutoApi.integratedAccount.tools('766cc1ee-6637-4aa1-a73e-a0c89ccc867c')
console.log(allTools)
```

`methods` accepts a method name (`list`, `get`, `create`, `update`, `delete`, or a custom method name) or a group: `read` (list and get), `write` (create, update and delete), or `custom` (everything else). Pass several entries to combine them, for example `['list', 'create']`. `tags` works the same way.

Each tool in the response includes:
- `resource`: The resource name (e.g., 'tickets', 'accounts')
- `method`: The available method (e.g., 'list', 'get', 'create')
- `name`: A human-readable name for the tool
- `description`: A description of what the tool does
- `query_schema`: JSON schema for query parameters
- `body_schema`: JSON schema for request body (if applicable)
- `required`: Array of required parameter names

You can use these tools with your preferred LLM provider to:
- Generate function calls with proper parameter validation
- Create natural language interfaces to your integrations
- Build AI-powered automation workflows
- Implement dynamic integration capabilities

Truto already provides a toolset for the following LLM libraries
- Langchain.js - https://github.com/trutohq/truto-langchainjs-toolset

### MCP servers
Each integrated account can have MCP servers: addresses an MCP client (such as Claude or Cursor) connects to, to use the account's tools.

```javascript
const accountId = '766cc1ee-6637-4aa1-a73e-a0c89ccc867c'

// Create one. `token` and `url` are returned only here: keep them safe.
const server = await trutoApi.integratedAccount.createMcpServer(accountId, {
  name: 'Read only',
  config: { methods: ['read'], tool_exposure: 'discovery' },
  expires_at: '2027-01-01T00:00:00.000Z', // optional
})
console.log(server.url)

const { result } = await trutoApi.integratedAccount.listMcpServers(accountId)
const one = await trutoApi.integratedAccount.getMcpServer(accountId, server.id)

// Keys sent in `config` replace the same keys; other keys stay as they are.
await trutoApi.integratedAccount.updateMcpServer(accountId, server.id, {
  config: { per_ip_limit: { requests: 60, period: 60 } },
})

await trutoApi.integratedAccount.deleteMcpServer(accountId, server.id) // returns { id }
```

`config` takes `methods` and `tags` (as for `tools` above), `tools` (1 to 500 tool names), `tool_exposure` (`all` or `discovery`), `require_api_token_auth`, and `per_ip_limit` (`{ requests: 20 | 60 | 300, period: 60 }`, or `null` for no limit). The types are exported as `McpServer`, `McpServerConfig`, `McpServerCreatePayload`, `McpServerCreateResult` and `McpServerUpdatePayload`.

### Logs
`trutoApi.log.list()` reads logs for one `log_type` at a time: `unified_proxy_api`, `rapid_bridge` (sync job runs), `webhook` (outbound webhook deliveries), `mcp`, `sync_job_cron_trigger`, or `audit` (your team's audit log). `log_type_filter` takes keys specific to that log type, and TypeScript checks them for you:

```javascript
const logs = await trutoApi.log
  .list({
    log_type: 'mcp',
    created_at: { gt: '2026-10-01T00:00:00Z', lt: '2026-10-31T00:00:00Z' },
    log_type_filter: { mcp_server_id: 'f3c1...', tool_name: 'list_all_tickets' },
  })
  .toArray()
```

| `log_type` | `log_type_filter` keys |
| --- | --- |
| `unified_proxy_api` | `request_type` (`proxy` or `unified`), `integrated_account_id`, `environment_id`, `integration` |
| `rapid_bridge` | `integrated_account_id`, `sync_job_run_id`, `sync_job_id`, `sync_job_run_event`, `webhook_id`, `environment_id`, `integration` |
| `webhook` | `webhook_id`, `event`, `integrated_account_id`, `environment_id`, `integration` |
| `mcp` | `integrated_account_id`, `mcp_server_id`, `mcp_method`, `tool_name`, `resource`, `method`, `client_name`, `client_version`, `request_id`, `environment_id`, `integration` |
| `sync_job_cron_trigger` | `environment_id` |
| `audit` | `team_id` (required), `environment_id`, `audit_action`, `audit_action_kind` (`created`, `updated`, `deleted`, `failed`, `other`), `audit_actor_type`, `user_id`, `audit_target_type`, `audit_target_id`, `request_id`, `search` |

Each filter value can be a string or an array of strings to match any of them, except `team_id`, `audit_action_kind` and `search`, which take one value.

The audit log belongs to a team, not an environment: pass the team's ID as `team_id` (TypeScript requires it, since the API refuses a request without it). An admin of that team reads all of it; an API token issued for the team reads only its own environment's entries. Each entry carries the same fixed set of fields: `timestamp`, `log_type`, `team_id`, `environment_id`, the `audit_*` fields, `user_id`, `api_token_id`, and the request's `http_method`, `http_url`, `http_status_code`, `http_request_id`, `http_ip`, `http_useragent` and `http_country`.

```javascript
const deletions = await trutoApi.log
  .list({
    log_type: 'audit',
    created_at: { gt: '2026-11-01T00:00:00Z', lt: '2026-11-18T00:00:00Z' },
    log_type_filter: { team_id: '<team_id>', audit_action_kind: 'deleted' },
  })
  .toArray()
```

`created_at.gt` and `created_at.lt` can be at most one month apart (90 days for `audit`), and `lt` is required when you set `gt`.

### Errors
A failed request throws a `TrutoError` with `statusCode`, `statusText`, `response`, and `data` (the parsed response body, when there is one). A request that runs past its timeout throws a `TrutoTimeoutError`, which extends `TrutoError`. Both are exported from the package:

```javascript
import TrutoApi, { TrutoError, TrutoTimeoutError } from '@truto/truto-ts-sdk'

try {
  await trutoApi.integratedAccount.get('766cc1ee-6637-4aa1-a73e-a0c89ccc867c')
} catch (err) {
  if (err instanceof TrutoTimeoutError) {
    // retry later
  } else if (err instanceof TrutoError) {
    console.log(err.statusCode, err.data)
  }
}
```

#### A write that may have gone through
After a 408, a 5xx, a timeout or a broken connection, nobody can tell whether a create, update or delete reached the app. The error's `message` then ends with "This write may have gone through, so the record may already exist. Check before you send it again." The error also has two fields, which stay when you turn it into JSON for a log or an AI model (the type is `UnclearWriteError`):

- `truto_write_result`: `'unclear'`
- `truto_write_message`: the text above

Look the record up before you send the write again.

A call that you cancel with an `AbortSignal` throws your own abort reason, unchanged and without this text. A write that you cancel may have gone through too.

### Retry Options
What the SDK does after a failed call depends on the answer, and on whether the call reads or writes:

| Answer | Reads | Writes |
| --- | --- | --- |
| 429, 425 | Repeated after `Retry-After`, or after `defaultRetryAfter` seconds when there is none | The same, with the limit below |
| 409 | Repeated at once | Repeated at once |
| 408, 502, 503, 504, a broken connection | Repeated after `Retry-After`, or after about 1 second, then 2, 4 and so on up to 30 | **Not repeated**: the record may already exist |
| The SDK's own `timeout` | Not repeated | Not repeated |

**The limit of a repeat after a 429 or 425:** some writes make several requests to the app. Such a call can get a 429 for a later request, after an earlier one already wrote. The API does not say so yet, so the SDK repeats the whole call, and the first part can be written twice. If that would do harm, set `noRetry: true` on the call. An error answer that has `truto_write_result: 'unclear'` in its body is not repeated on a write, whatever its status, unless you set `safeToRetry: true`.

- A read is a `GET`, or a unified or Proxy API method named `list`, `get` or `download`. The MCP calls `initialize` and `listTools` are reads too. Every other call is a write, also a batch request or a custom API `POST` that only reads.
- `safeToRetry: true` makes a call repeat like a read. Use it for a `POST` that only searches, and for a batch request that only reads.
- `safeToRetry: false` makes a call count as a write. A `list`, `get` or `download` that an override points at an address that writes still counts as a read, because the SDK sees only its name. Set `safeToRetry: false` or `noRetry: true` on it.
- `noRetry: true` sends a call once, whatever the answer. Set it on the client to turn every repeat off: `new TrutoApi({ token, noRetry: true })`. A call with `noRetry: false` is then still repeated.
- A call whose body is a stream is sent once, whatever the answer, because a stream can be read only once.
- `Retry-After` can be seconds or a date. When it asks for more than 24 hours, or more than 60 seconds after a 408 or 5xx, the call is not repeated and you get the error at once.
- `webhook.test()` is never repeated: it sends a test event, and the API answers 502 when your endpoint refuses it, so a repeat would send the event again. `integratedAccount.createMcpServer()` is never repeated either.

#### Idempotency-Key
A write with an `Idempotency-Key` header is also sent once after an unclear answer. To repeat it, set `safeToRetry: true` with the key:

```javascript
await trutoApi.unifiedApi.create(body, params, {
  headers: { 'Idempotency-Key': crypto.randomUUID() },
  safeToRetry: true,
})
```

The key makes a second record less likely. It does not rule one out:

- Truto stores the first answer for 24 hours, errors too, and returns it for the same key. If only the connection broke, the repeat gets the stored result. If the first answer was a 502, the repeat gets that 502 again.
- A repeat sent while the first request still runs, or soon after it, may run again, because the first answer is not stored yet.

When the call fails with an unclear answer, look the record up first. If it is not there, send the call with a new key. Truto reads the header on creates, updates and custom methods of the unified API and the Proxy API, and on `batchRequest`. It ignores it on other calls (deletes, the custom API, webhooks).

#### All options

```javascript
// Example with retry options
const result = await trutoApi.unifiedApi.list({
  unified_model: 'accounting',
  resource: 'accounts',
  integrated_account_id: '766cc1ee-6637-4aa1-a73e-a0c89ccc867c',
}, {
  // True sends the request once, whatever the answer (defaults to false)
  noRetry: false,
  
  // True: a second send does no harm. False: treat the request as a write.
  safeToRetry: true,
  
  // More status codes to repeat, besides 408, 409, 425, 429, 502, 503 and 504.
  // A write is still not repeated after a 5xx, unless safeToRetry is true.
  retryStatusCodes: [500],
  
  // Seconds to wait after a 429 or 425 with no Retry-After (defaults to 10; 0 means immediately)
  defaultRetryAfter: 5,
  
  // How many times the request is sent at most, the first time included
  // (defaults to 3; 0 and 1 both send only once)
  maxRetries: 5,
  
  // Request timeout in seconds (defaults to 30)
  timeout: 60,
  
  // Called before each repeat. statusCode is undefined after a broken connection.
  onRetry: (retryCount, statusCode) => {
    console.log(`Retry attempt ${retryCount} due to status code ${statusCode}`);
  },
  
  // Called before the wait when a 429 will be repeated
  onRateLimited: (retryAfter, retryCount) => {
    console.log(`Rate limited, waiting ${retryAfter} seconds before retry ${retryCount + 1}`);
  }
});
```

### Request Queue
For handling high-volume API requests with rate limiting, the SDK provides a request queue mechanism. This allows you to control the rate of requests and handle concurrent operations efficiently:

```javascript
import TrutoApi, { RequestQueue } from '@truto/truto-ts-sdk'

const truto = new TrutoApi({
  token: process.env.TRUTO_API_TOKEN,
  baseUrl: process.env.TRUTO_API_BASE_URL,
})

// Create a request queue with custom concurrency and interval
const queue = new RequestQueue(truto, {
  concurrency: 5,  // Number of concurrent requests
  interval: 1000,   // Time interval in milliseconds between requests
})

// Use the queue to make API calls
const response = await queue.proxyApi
  .list({
    integrated_account_id: '820b732c-bd4d-4b98-b33e-fda752a368ff',
    resource: 'tickets',
    limit: 10,
  })
  .toArray()

console.log(response)
```

The request queue helps manage API rate limits by:
- Controlling the number of concurrent requests
- Spacing out requests over time
- Automatically handling rate limit responses
- Providing a clean interface for making queued API calls

### File Uploads
The SDK supports file uploads using FormData. You can also use the `truto_body_passthrough` option to send the FormData directly to the underlying integration's API:

```javascript
// Example of uploading a file with FormData
const formData = new FormData();
formData.append('file', fileObject); // fileObject is a File or Blob
formData.append('name', 'example.pdf');
formData.append('description', 'Document upload');

// Upload with standard FormData handling
await trutoApi.unifiedApi.create(formData, {
  unified_model: 'file-storage',
  resource: 'drive-items',
  integrated_account_id: '766cc1ee-6637-4aa1-a73e-a0c89ccc867c',
});

// Upload with body passthrough (sends FormData directly to integration)
await trutoApi.unifiedApi.create(formData, {
  unified_model: 'file-storage',
  resource: 'drive-items',
  integrated_account_id: '766cc1ee-6637-4aa1-a73e-a0c89ccc867c',
  truto_body_passthrough: true, // FormData will be sent as-is to the integration
});
```

The `truto_body_passthrough` option is useful when you need to:
- Maintain specific FormData field names required by the integration
- Upload files to integrations that expect raw FormData
- Preserve the exact structure of your FormData request

## Contributing
We welcome contributions to improve `truto-ts-sdk`. Please submit issues or pull requests on the GitHub repository.

`yarn run check` type-checks the source (including `src/__typetests__`), and `yarn test` builds the package and runs `test/` against the build with Node's test runner.

## License
MIT
