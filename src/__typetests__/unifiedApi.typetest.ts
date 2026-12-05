// Compile-time checks for the unified model types, run by `yarn test`
// (tsc --noEmit). Nothing here executes.
//
// The unified API methods themselves are untyped (`any`), as in 2.3.x. The
// generated types are used by annotation or `as`.
import type TrutoApi from '../index'
import type { Cursor } from '../index'
// The `@truto/truto-ts-sdk/unified` entry.
import type {
  CrmContacts,
  CrmContactsCreate,
  CrmContactsUpdate,
  UnifiedModels,
  UnifiedModelName,
  UnifiedResourceName,
  UnifiedRecord,
  UnifiedMethod,
  UnifiedRequestBody,
} from '../unified'

declare const truto: TrutoApi
declare const anyBody: Partial<any>
declare const model: string
declare const resource: string

type IsAny<T> = 0 extends 1 & T ? true : false
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <
  T
>() => T extends B ? 1 : 2
  ? true
  : false
const yes = <T extends true>() => {}

const opts = {
  unified_model: 'crm',
  resource: 'contacts',
  integrated_account_id: 'ia',
}

// ---- Existing callers: results are `any`, as before. ----

const untypedCursor = truto.unifiedApi.list(opts)
yes<Equal<typeof untypedCursor, Cursor<any>>>()
export async function untyped() {
  const one = await truto.unifiedApi.get('1', opts)
  yes<IsAny<typeof one>>()
  one.whatever.deeply.nested()
  for await (const item of truto.unifiedApi.list(opts)) {
    yes<IsAny<typeof item>>()
    item.not_a_field.toUpperCase()
  }
  const created = await truto.unifiedApi.create({ first_name: 'A' }, opts)
  yes<IsAny<typeof created>>()
  const updated = await truto.unifiedApi.update('1', { x: 1 }, opts)
  yes<IsAny<typeof updated>>()
  const custom = await truto.unifiedApi.customMethod('search', {}, opts)
  yes<IsAny<typeof custom>>()
  yes<IsAny<Awaited<ReturnType<typeof truto.unifiedApi.meta>>>>()
}

// Non-literal model and resource names keep compiling.
truto.unifiedApi.list({
  unified_model: model,
  resource,
  integrated_account_id: 'ia',
  limit: 10,
  any_query_param: { nested: true },
})
truto.unifiedApi.create(anyBody, opts)
truto.unifiedApi.update('1', anyBody, opts)
truto.unifiedApi.customMethod('search', anyBody, opts)
truto.unifiedApi.customMethod('search', undefined, opts)
truto.unifiedApi.create({ anything: [1, 2], at: { all: null } }, opts)
// @ts-expect-error a string is not a request body
truto.unifiedApi.create('nope', opts)

// Types derived from the methods stay `any`.
type GetResult = Awaited<ReturnType<TrutoApi['unifiedApi']['get']>>
yes<IsAny<GetResult>>()
type ListItem = ReturnType<TrutoApi['unifiedApi']['list']> extends Cursor<
  infer U
>
  ? U
  : never
yes<IsAny<ListItem>>()
export function useDerived(a: GetResult, b: ListItem) {
  return [a.any.property, b.any.property]
}

// Fakes and implementations of the methods keep compiling.
export const fake: Pick<TrutoApi['unifiedApi'], 'get' | 'create' | 'update'> =
  {
    get: async (id: string) => ({ id }),
    create: async () => ({ id: '1' }),
    update: async (id: string) => ({ id }),
  }
export class FakeUnifiedApi
  implements
    Pick<
      TrutoApi['unifiedApi'],
      'list' | 'get' | 'create' | 'update' | 'customMethod'
    >
{
  list(): Cursor<any> {
    return null as any
  }
  async get(id: string) {
    return { id }
  }
  async create(body: Partial<any>) {
    return body
  }
  async update(id: string, body: Partial<any>) {
    return { id, ...body }
  }
  async customMethod(method: string) {
    return { method }
  }
}

// ---- Typing a result: annotation or `as`. ----

export async function typed() {
  const contacts: Cursor<CrmContacts> = truto.unifiedApi.list(opts)
  for await (const contact of contacts) {
    yes<Equal<typeof contact, CrmContacts>>()
    const id: string = contact.id
    // Fields an environment adds come back as `unknown`.
    yes<Equal<typeof contact.some_environment_field, unknown>>()
    return id
  }
  const contact = (await truto.unifiedApi.get('1', opts)) as UnifiedRecord<
    'crm',
    'contacts'
  >
  yes<Equal<typeof contact, CrmContacts>>()
  // @ts-expect-error `id` is a string
  const wrong: number = contact.id
  // @ts-expect-error an environment field is `unknown` until narrowed
  contact.some_environment_field.toUpperCase()
  const page = await (truto.unifiedApi.list(opts) as Cursor<CrmContacts>).next()
  yes<Equal<typeof page.items, CrmContacts[]>>()
  return wrong
}

export async function typedWrites() {
  const body: CrmContactsCreate = { first_name: 'Ada', custom_field: 1 }
  const created: CrmContacts = await truto.unifiedApi.create(body, opts)
  const patch: UnifiedRequestBody<'crm', 'contacts', 'update'> = {}
  await truto.unifiedApi.update('1', patch, opts)
  // @ts-expect-error first_name is a string
  const badBody: CrmContactsCreate = { first_name: 1 }
  // Other keys are allowed, as an environment can add fields, so a
  // misspelled key is not caught: it is typed `unknown`.
  const misspelled: CrmContactsCreate = { frist_name: 'Ada' }
  yes<Equal<typeof misspelled.frist_name, unknown>>()
  // @ts-expect-error remote_data is an object
  const badPatch: CrmContactsUpdate = { remote_data: 1 }
  return [created, badBody, badPatch, misspelled]
}

// ---- Lookup types. ----

yes<Equal<UnifiedRecord<'crm', 'contacts'>, CrmContacts>>()
yes<Equal<UnifiedRequestBody<'crm', 'contacts', 'create'>, CrmContactsCreate>>()
yes<Equal<UnifiedRequestBody<'crm', 'contacts', 'update'>, CrmContactsUpdate>>()
yes<Equal<UnifiedRequestBody<'crm', 'contacts', 'list'>, never>>()
yes<Equal<UnifiedModels['crm']['contacts']['record'], CrmContacts>>()
export const crm: UnifiedModelName = 'crm'
export const contacts: UnifiedResourceName<'crm'> = 'contacts'
export const listMethod: UnifiedMethod<'crm', 'contacts'> = 'list'
// @ts-expect-error not a unified model
export const notModel: UnifiedModelName = 'not-a-model'
// @ts-expect-error not a crm resource
export const notResource: UnifiedResourceName<'crm'> = 'not-a-resource'
// @ts-expect-error not a crm resource
export type NotResource = UnifiedRecord<'crm', 'not-a-resource'>

// ---- The README example. ----

export async function readmeExample() {
  const options = {
    unified_model: 'crm',
    resource: 'contacts',
    integrated_account_id: '766cc1ee-6637-4aa1-a73e-a0c89ccc867c',
  }
  const contacts: Cursor<CrmContacts> = truto.unifiedApi.list(options)
  for await (const contact of contacts) {
    yes<Equal<typeof contact.first_name, string | null | undefined>>()
    console.log(contact.id, contact.first_name)
  }
  const contact = (await truto.unifiedApi.get(
    '1',
    options
  )) as UnifiedRecord<'crm', 'contacts'>
  const body: CrmContactsCreate = { first_name: 'Ada' }
  const created: CrmContacts = await truto.unifiedApi.create(body, options)
  return [contact, created]
}
