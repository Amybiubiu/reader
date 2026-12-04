import * as ImagePicker from 'expo-image-picker'
import { api, webUrl } from './api'

export type PickedPhoto = { uri: string; type: string; name: string; file?: File; width?: number; height?: number }

export async function pickPhoto(aspect?: [number, number]): Promise<PickedPhoto | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: !!aspect,
    aspect,
    quality: 0.88,
  })
  const photo = result.assets?.[0]
  if (!photo) return null
  return {
    uri: photo.uri,
    type: photo.mimeType || 'image/jpeg',
    name: photo.fileName || 'image.jpg',
    file: photo.file,
    width: photo.width,
    height: photo.height,
  }
}

export function appendPhoto(form: FormData, field: string, { file, uri, name, type }: PickedPhoto) {
  if (file) form.append(field, file, name)
  else form.append(field, { uri, name, type } as unknown as Blob)
}

export async function uploadPhoto(photo: PickedPhoto, signal?: AbortSignal) {
  const form = new FormData()
  appendPhoto(form, 'file', photo)
  const response = await api<string>('/upImg', { method: 'POST', body: form, responseType: 'text', signal })
  let raw = response.trim()
  if (raw.startsWith('"')) raw = JSON.parse(raw)
  if (!/^https?:\/\//i.test(raw) && !raw.startsWith('/')) throw new Error('服务器未返回图片地址')
  const url = webUrl(raw)
  if (!url) throw new Error('服务器未返回图片地址')
  return url
}
