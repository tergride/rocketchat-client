import { ClientError } from '../errors'

export interface WorkspaceImage {
  name: string
  extensions: string[]
  width?: number
  height?: number
  url?: string
  original?: string
  updated: number
}

const types = new Map([
  ['png', ['image/png']], ['svg', ['image/svg+xml']], ['ico', ['image/x-icon', 'image/vnd.microsoft.icon']],
  ['jpg', ['image/jpeg']], ['jpeg', ['image/jpeg']],
])

export const imageExtension = (extension: string) => types.has(extension)
export const imageName = (name: string) => /^[a-zA-Z0-9_]{1,96}$/.test(name)

export function checkWorkspaceImage(asset: WorkspaceImage, file: File, maxFile: number) {
  const extension = /\.([a-z]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? ''
  const accepted = types.get(extension)
  if (!file.size || !accepted || !asset.extensions.includes(extension) || file.type && !accepted.includes(file.type))
    throw new ClientError('invalid')
  if (maxFile > 0 && file.size > maxFile) throw new ClientError('large')
  return file.type ? file : new File([file], file.name, { type: accepted[0] })
}

export function sameImage(a: WorkspaceImage, b: WorkspaceImage) {
  return a.name === b.name && a.url === b.url && a.updated === b.updated && a.original === b.original &&
    a.width === b.width && a.height === b.height && a.extensions.join() === b.extensions.join()
}
