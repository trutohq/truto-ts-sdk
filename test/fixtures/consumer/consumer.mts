import type TrutoApi from '@truto/truto-ts-sdk'
import type { Cursor } from '@truto/truto-ts-sdk'
import type { CrmContacts, UnifiedRecord } from '@truto/truto-ts-sdk/unified'

export async function typed(truto: TrutoApi) {
  const options = {
    unified_model: 'crm',
    resource: 'contacts',
    integrated_account_id: 'x',
  }
  const contacts: Cursor<CrmContacts> = truto.unifiedApi.list(options)
  const contact = (await truto.unifiedApi.get('1', options)) as UnifiedRecord<
    'crm',
    'contacts'
  >
  // @ts-expect-error `id` is required: the types resolved, not `any`
  const empty: CrmContacts = {}
  return [contacts, contact.id.toUpperCase(), empty]
}
