import { registration } from './registration'
import type { SetupApi, SetupParameters, Organization, RegistrationConsent } from '../../domain/admin/setup'
import { ClientError } from '../../domain/errors'
import type { Verification } from '../../domain/profile'
import { rows, string, type Json } from '../json'
import { publicSettings } from '../public-settings'
import { proof } from '../security'
import type { Transport } from '../transport'

const changed = () => new ClientError('denied', 'organization.stale')

function parameters(data: Json, email: string): SetupParameters {
  const values = new Map(rows(data.settings).map(row => [string(row._id), row]))
  const field = (id: string) => string(values.get(id)?.value)
  function choices(id: string) {
    const seen = new Set<string>()
    const result = []
    for (const option of rows(values.get(id)?.values)) {
      const value = string(option.key)
      if (!value || value === '-' || seen.has(value)) continue
      seen.add(value)
      result.push({ value, label: string(option.i18nLabel) })
    }
    if (!result.length) throw new ClientError('invalid')
    return result
  }
  return {
    organization: { name: field('Organization_Name'), email, country: field('Country'), industry: field('Industry'), size: field('Size') },
    registered: data.serverAlreadyRegistered === true, countries: choices('Country'), industries: choices('Industry'), sizes: choices('Size'),
  }
}

export class Setup implements SetupApi {
  constructor(private readonly api: Transport) {}

  private async pending() {
    const state = await publicSettings(this.api, ['Show_Setup_Wizard'])
    if (!state.some(row => row._id === 'Show_Setup_Wizard' && row.value === 'in_progress')) throw changed()
    return this.api.get('setupWizard.parameters')
  }

  async read() {
    const data = await this.pending()
    const email = await this.api.get('settings/Organization_Email')
    return parameters(data, string(email.value))
  }

  async save(data: Organization, verification?: Verification) {
    const info = parameters(await this.pending(), data.email)
    if (!data.name.trim() || !data.email.trim() || !info.countries.some(row => row.value === data.country) ||
      !info.industries.some(row => row.value === data.industry) || !info.sizes.some(row => row.value === data.size)) throw changed()
    await this.api.post('settings', { settings: [
      { _id: 'Organization_Name', value: data.name.trim() }, { _id: 'Organization_Email', value: data.email.trim() },
      { _id: 'Country', value: data.country }, { _id: 'Industry', value: data.industry }, { _id: 'Size', value: data.size },
    ] }, await proof(verification))
  }

  async consent({ organization, approved, marketing }: RegistrationConsent, verification?: Verification) {
    if (approved !== true || typeof marketing !== 'boolean') throw new ClientError('denied')
    const expected = { ...organization, name: organization.name.trim(), email: organization.email.trim() }
    const ensureCurrent = async () => {
      const info = await this.read()
      if (info.registered || (Object.keys(expected) as (keyof Organization)[]).some(key =>
        !expected[key] || expected[key] === '-' || expected[key] !== info.organization[key])) throw changed()
    }
    await ensureCurrent()
    await this.api.post('settings', { settings: [
      { _id: 'Allow_Marketing_Emails', value: marketing },
      { _id: 'Cloud_Service_Agree_PrivacyTerms', value: true },
    ] }, await proof(verification))
    return registration(this.api, expected.email, ensureCurrent)
  }

  async finish(verification?: Verification) {
    const data = await this.pending()
    if (data.serverAlreadyRegistered !== true) throw changed()
    await this.api.post('settings', { settings: [{ _id: 'Show_Setup_Wizard', value: 'completed' }] }, await proof(verification))
  }
}
