export interface Recipient { id: string; username: string }
export interface CardAction {
  app: string
  block: string
  id: string
  label: string
  url?: string
  primary: boolean
  danger: boolean
  recipients?: Recipient[]
}

export interface CardGrid {
  rows: { text: string; action?: CardAction }[][]
  header?: number
  caption: string
  truncated: boolean
}

export interface MessageCard {
  grid?: CardGrid
  series?: { name: string; points: { label: string; value: number }[] }[]
  status?: 'in_progress' | 'pending' | 'complete' | 'error'
  tone?: 'warning' | 'error'
  truncated?: boolean
  kind: 'conference' | 'preview' | 'attachment' | 'block' | 'divider'
  title?: string
  url?: string
  body?: string
  translations?: Record<string, string>
  caption?: string
  fields?: { title: string; value: string; short: boolean }[]
  actions?: CardAction[]
}

export type CardSource = { id: string; rid: string; thread?: string; private?: boolean }

export interface CardApi {
  act(message: CardSource, action: CardAction, users: Recipient[]): Promise<void>
}
