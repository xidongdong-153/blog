import { z } from 'zod/v3'

export const MAX_AI_IMAGE_ALT_LENGTH = 240
export const aiImageMediaTypeSchema = z.enum(['image/png', 'image/jpeg', 'image/webp'])
export type AiImageMediaType = z.infer<typeof aiImageMediaTypeSchema>

export const AI_IMAGE_FILE_EXTENSIONS: ReadonlyMap<string, string> = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
])

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const jpegSignature = [0xff, 0xd8, 0xff]
const riffSignature = [0x52, 0x49, 0x46, 0x46]
const webpSignature = [0x57, 0x45, 0x42, 0x50]

export function detectImageMediaType(bytes: Uint8Array): AiImageMediaType | null {
  if (pngSignature.every((byte, index) => bytes[index] === byte)) return 'image/png'
  if (jpegSignature.every((byte, index) => bytes[index] === byte)) return 'image/jpeg'
  if (
    riffSignature.every((byte, index) => bytes[index] === byte) &&
    webpSignature.every((byte, index) => bytes[index + 8] === byte)
  ) {
    return 'image/webp'
  }
  return null
}
