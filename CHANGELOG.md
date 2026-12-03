# Changelog

## 2.4.0

Adds types only. No method signature changes and no runtime changes: the unified API methods still return `any`.

- Typed unified models, generated from Truto's OpenAPI spec: one interface per unified model resource (for example `CrmContacts`) and per write method body (for example `CrmContactsCreate`), plus the lookup types `UnifiedModels`, `UnifiedRecord`, `UnifiedRequestBody`, `UnifiedMethod`, `UnifiedModelName` and `UnifiedResourceName`. Use them to annotate unified API results and request bodies.
- `yarn generate:unified-types` regenerates the types from the spec.
