export type PaperRef = {
  provider: string
  version: string
  source: string
  title: string
  label: string
  page: number
  image: boolean
  note?: string
}
export type Resolved = { text: string; url?: string }
export type MaterialAdapter = {
  resolve: (ref: PaperRef, size: 'preview' | 'original') => Promise<Resolved>
  locate: (ref: PaperRef) => Promise<void>
  pin: (refs: PaperRef[], at: { session: string; turn: number }, text: string) => Promise<void>
}
