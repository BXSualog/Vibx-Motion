import { defineStore } from 'pinia'
import { useStorage } from '@vueuse/core'

export type ExportResolution = '480P' | '720P' | '1080P' | '2K' | '4K'
export type ExportBitrate = 'Lower' | 'Recommended' | 'Higher' | 'Custom'
export type ExportCodec = 'H.264' | 'HEVC'
export type ExportFormat = 'mp4' | 'mov'
export type ExportFramerate = '24fps' | '25fps' | '30fps' | '50fps' | '60fps'
export type ExportColorSpace = 'Rec. 709 SDR' | 'Rec. 2020 PQ (HDR)' | 'Rec. 2020 HLG (HDR)' | 'sRGB'

export const RESOLUTION_TO_PX: Record<ExportResolution, { width: number; height: number }> = {
  '480P': { width: 854, height: 480 },
  '720P': { width: 1280, height: 720 },
  '1080P': { width: 1920, height: 1080 },
  '2K': { width: 2560, height: 1440 },
  '4K': { width: 3840, height: 2160 },
}

export const useExportStore = defineStore('export', () => {
  const lastExportPath = useStorage('vibx-last-export-path', '')
  const resolution = useStorage<ExportResolution>('vibx-export-resolution', '1080P')
  const bitrate = useStorage<ExportBitrate>('vibx-export-bitrate', 'Recommended')
  const bitrateCustomMbps = useStorage('vibx-export-bitrate-custom-mbps', 20)
  const codec = useStorage<ExportCodec>('vibx-export-codec', 'H.264')
  const format = useStorage<ExportFormat>('vibx-export-format', 'mp4')
  const framerate = useStorage<ExportFramerate>('vibx-export-framerate', '30fps')
  const colorspace = useStorage<ExportColorSpace>('vibx-export-colorspace', 'Rec. 709 SDR')

  return {
    lastExportPath,
    resolution,
    bitrate,
    bitrateCustomMbps,
    codec,
    format,
    framerate,
    colorspace,
  }
})
