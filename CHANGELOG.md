# Changelog

## 2.6.0

**A write is no longer sent again after an answer that leaves open whether it went through.** Until now, a create that got a 408, 502, 503 or 504 was sent up to 3 times, and each send could make the record again.

What changes for your code:

- Creates, updates, deletes and every other write are sent once after a 408, 502, 503 or 504, also with an `Idempotency-Key`. 409 is unchanged.
- After a 429 or 425 they are still repeated. This has a limit: a write that makes several requests to the app can get a 429 for a later request, after an earlier one already wrote. The API does not say so yet, so the SDK repeats the whole call. If that would do harm, set `noRetry: true` on the call. A write whose error answer has `truto_write_result: 'unclear'` in its body is not repeated, unless you set `safeToRetry: true`.
- A write is also sent once after a 5xx that you add with `retryStatusCodes`. To get the repeats back for a call that is safe to send twice, set the new option `safeToRetry: true`.
- A batch request and a custom API `POST` count as writes, also when they only read. Set `safeToRetry: true` on those.
- The error of a write that may have gone through says so: its `message` ends with "This write may have gone through, so the record may already exist. Check before you send it again.", and it has the new fields `truto_write_result: 'unclear'` and `truto_write_message`. This covers 408, every 5xx, a timeout and a broken connection. If you compare `message` with a fixed text, compare `statusText` or `statusCode` instead.
- Reads are now also repeated after a broken connection. They wait about 1 second, then 2, before each repeat. Until now they were repeated at once.
- `Retry-After` is followed on 425 (else `defaultRetryAfter`, 10 seconds) and on 408 and 5xx too, not only on 429. It can be a date, and 0 means at once. When it asks for more than 24 hours, or more than 60 seconds after a 408 or 5xx, the call is not repeated.
- There is no more wait after the last try, and `onRetry` and `onRateLimited` run only when the call will be sent again. `onRetry` gets no status code after a broken connection.
- A call whose body is a stream is sent once, and you get the error of its answer. Until now the SDK tried to send the used stream again, and you got a `TypeError`.
- A call that `fetch` refuses to send (a bad address, header or method, a `GET` with a body) still throws at once, with the error unchanged.
- An error answer whose body is not valid JSON now throws a `TrutoError` with its status and no `data`. Until now it threw a `SyntaxError`. An error body that never ends is given up after `timeout`.

New options:

- `noRetry` on the client (`new TrutoApi({ token, noRetry: true })`) sends every call once.
- `safeToRetry` on a call: `true` repeats it like a read, `false` treats it as a write.
- `batchRequest.create`, `customApi`, `mcp` and `datastore.test` take the same options as other calls, as their last argument.

With an `Idempotency-Key`: a repeat sent while the first request still runs can make a second record, so a key alone no longer makes a write repeat after an unclear answer. `safeToRetry: true` repeats it. Truto stores the first answer for 24 hours, errors too, so a later send with the same key can return the same error. After an unclear answer, look the record up, then send it with a new key. See "Idempotency-Key" in the README.

## 2.5.0

- MCP server calls on `integratedAccount`, matching the Python SDK: `createMcpServer`, `listMcpServers`, `getMcpServer`, `updateMcpServer` and `deleteMcpServer`, with the types `McpServer`, `McpServerConfig`, `McpServerPerIpLimit`, `McpServerCreatePayload`, `McpServerCreateResult` and `McpServerUpdatePayload`.
- `createMcpServer` is never retried, so an answer lost on the way back cannot create a second server with its own token.

## 2.4.0

Adds types only. No method signature changes and no runtime changes: the unified API methods still return `any`.

- Typed unified models at `@truto/truto-ts-sdk/unified`, generated from Truto's OpenAPI spec: one interface per unified model resource (for example `CrmContacts`) and per write method body (for example `CrmContactsCreate`), plus the lookup types `UnifiedModels`, `UnifiedRecord`, `UnifiedRequestBody`, `UnifiedMethod`, `UnifiedModelName` and `UnifiedResourceName`. Use them to annotate unified API results and request bodies. A separate entry, so the main package's types are unchanged in size.
- `yarn generate:unified-types` regenerates the types from the spec.
