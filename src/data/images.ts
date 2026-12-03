import { newId } from '../lib/records.ts'
import type { ImageRef } from '../lib/types.ts'
import { storeImage } from './store.ts'

const MAX_EDGE = 2400
const KEEP_BYTES = 700 * 1024
const MAX_INPUT = 25 * 1024 * 1024
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }

/** 차트 캡처를 저장하기 좋은 크기로 줄인다. 작은 원본은 그대로 둔다. */
async function compress(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
  if (scale === 1 && file.size <= KEEP_BYTES) return file
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const jpeg = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.9))
  if (!jpeg || (scale === 1 && jpeg.size >= file.size)) return file
  return jpeg
}

export async function addImage(file: Blob): Promise<ImageRef> {
  if (!EXT[file.type]) throw new Error('PNG, JPG, WEBP, GIF 이미지만 첨부할 수 있어요.')
  if (file.size > MAX_INPUT) throw new Error('이미지가 25MB를 넘어요. 캡처 범위를 줄여 다시 시도해 주세요.')
  // GIF는 다시 그리면 움직임이 사라진다
  const out = file.type === 'image/gif' ? file : await compress(file)
  const path = `images/${newId()}.${EXT[out.type]}`
  await storeImage(path, await out.arrayBuffer(), out.type)
  return { path, caption: '' }
}

export const canCaptureScreen = () => !!navigator.mediaDevices?.getDisplayMedia

/** 화면·창을 골라 한 장 찍는다. 선택을 취소하면 null */
export async function captureScreen(): Promise<Blob | null> {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
  } catch (e) {
    // 선택 취소와 OS 권한 거부가 같은 이름으로 와서 메시지로 구분한다
    if (e instanceof DOMException && e.name === 'NotAllowedError' && !/system/i.test(e.message)) return null
    throw new Error('화면을 캡처하지 못했어요. macOS 설정에서 브라우저의 화면 기록 권한을 확인해 주세요.')
  }
  try {
    const video = document.createElement('video')
    video.muted = true
    video.srcObject = stream
    await video.play()
    // 선택 창이 사라진 뒤의 화면을 찍는다
    await new Promise((r) => setTimeout(r, 400))
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')!.drawImage(video, 0, 0)
    return await new Promise((res) => canvas.toBlob(res, 'image/png'))
  } finally {
    stream.getTracks().forEach((t) => t.stop())
  }
}
