export type ComposedFile = File & { readonly description?: string }

export function previewableImage(file: File) {
  return /^image\/(?:png|jpe?g|gif|webp|bmp|avif)$/i.test(file.type)
}

const extension = (name: string) => name.lastIndexOf('.') > 0 ? name.slice(name.lastIndexOf('.')).toLowerCase() : ''

export function validFilename(name: string, previous: string) {
  return !!name.trim() && !/[<>:"/\\|?*\p{Cc}]/u.test(name) && !/[. ]$/.test(name) &&
    new TextEncoder().encode(name).length <= 255 && extension(name) === extension(previous)
}

export function editFile(source: File, name: string, description: string): ComposedFile {
  return Object.assign(new File([source], name.trim(), { type: source.type, lastModified: source.lastModified }), {
    description: description.trim() || undefined,
  })
}
