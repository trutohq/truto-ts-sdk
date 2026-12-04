// Lookup types over the generated unified model types
// (src/generated/unifiedModels.ts). Types only.
import type { UnifiedModels } from './generated/unifiedModels.js'

/** A unified model's name, such as `'crm'`. */
export type UnifiedModelName = keyof UnifiedModels & string

/** A resource of unified model `M`, such as `'contacts'` for `'crm'`. */
export type UnifiedResourceName<M extends UnifiedModelName> =
  keyof UnifiedModels[M] & string

type Entry<
  M extends UnifiedModelName,
  R extends UnifiedResourceName<M>
> = UnifiedModels[M][R]

/**
 * The record type a unified resource returns from `list` and `get`:
 * `UnifiedRecord<'crm', 'contacts'>` is `CrmContacts`.
 */
export type UnifiedRecord<
  M extends UnifiedModelName,
  R extends UnifiedResourceName<M>
> = Entry<M, R> extends { record: infer T } ? T : never

/** The methods a unified resource has, such as `'list' | 'get' | 'create'`. */
export type UnifiedMethod<
  M extends UnifiedModelName,
  R extends UnifiedResourceName<M>
> = Entry<M, R> extends { methods: infer T } ? T : never

/**
 * The request body of a write method on a unified resource:
 * `UnifiedRequestBody<'crm', 'contacts', 'create'>` is `CrmContactsCreate`.
 * `never` when the spec describes no body for that method.
 */
export type UnifiedRequestBody<
  M extends UnifiedModelName,
  R extends UnifiedResourceName<M>,
  Method extends string
> = Entry<M, R> extends { bodies: infer B }
  ? Method extends keyof B
    ? B[Method]
    : never
  : never
