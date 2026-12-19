# Changelog

## 2.5.0

- MCP server calls on `integratedAccount`, matching the Python SDK: `createMcpServer`, `listMcpServers`, `getMcpServer`, `updateMcpServer` and `deleteMcpServer`, with the types `McpServer`, `McpServerConfig`, `McpServerPerIpLimit`, `McpServerCreatePayload`, `McpServerCreateResult` and `McpServerUpdatePayload`.
- `createMcpServer` is never retried, so an answer lost on the way back cannot create a second server with its own token.

## 2.4.0

Adds types only. No method signature changes and no runtime changes: the unified API methods still return `any`.

- Typed unified models at `@truto/truto-ts-sdk/unified`, generated from Truto's OpenAPI spec: one interface per unified model resource (for example `CrmContacts`) and per write method body (for example `CrmContactsCreate`), plus the lookup types `UnifiedModels`, `UnifiedRecord`, `UnifiedRequestBody`, `UnifiedMethod`, `UnifiedModelName` and `UnifiedResourceName`. Use them to annotate unified API results and request bodies. A separate entry, so the main package's types are unchanged in size.
- `yarn generate:unified-types` regenerates the types from the spec.
