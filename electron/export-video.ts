/**
 * Build FFmpeg CLI args for timeline video export.
 */

export interface ExportClipPayload {
  path: string
  startTime: number
  duration: number
  position: number
  assetType?: 'video' | 'audio' | 'image'
  trackId?: string
  transform?: {
    scale: number
    positionX: number
    positionY: number
    rotate: number
  }
  textContent?: string
}

export interface ExportVideoPayload {
  outputPath: string
  width: number
  height: number
  fps: number
  codec: 'H.264' | 'HEVC'
  format: 'mp4' | 'mov' | 'gif'
  videoBitrateKbps: number
  audioEnabled: boolean
  colorspace?: string
  clips: ExportClipPayload[]
  overlayClips?: ExportClipPayload[]
}

type Seg =
  | { kind: 'gap'; d: number }
  | { kind: 'clip'; inputIdx: number; ss: number; dur: number; assetType: 'video' | 'audio' | 'image' }

function buildSegments(clips: ExportClipPayload[]): { segs: Seg[]; inputPaths: string[] } {
  const sorted = [...clips].sort((a, b) => a.position - b.position)
  const pathToInput = new Map<string, number>()
  const inputPaths: string[] = []

  const getInput = (filePath: string) => {
    if (!pathToInput.has(filePath)) {
      pathToInput.set(filePath, inputPaths.length)
      inputPaths.push(filePath)
    }
    return pathToInput.get(filePath)!
  }

  const segs: Seg[] = []
  let cursor = 0
  for (const c of sorted) {
    if (c.position > cursor + 1e-4) {
      segs.push({ kind: 'gap', d: c.position - cursor })
    }
    segs.push({
      kind: 'clip',
      inputIdx: getInput(c.path),
      ss: c.startTime,
      dur: c.duration,
      assetType: c.assetType ?? 'video',
    })
    cursor = c.position + c.duration
  }

  return { segs, inputPaths }
}

function colorspaceFilterArgs(colorspace?: string): string[] {
  if (!colorspace || colorspace.includes('709') || colorspace === 'sRGB') {
    return ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
  }
  if (colorspace.includes('2020')) {
    return ['-colorspace', 'bt2020nc', '-color_primaries', 'bt2020', '-color_trc', 'smpte2084']
  }
  return []
}

function videoScalePad(w: number, h: number, fps: number): string {
  return `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,fps=${fps},format=yuv420p`
}

export function buildFfmpegArgs(payload: ExportVideoPayload): { args: string[]; durationSec: number } {
  if (payload.format === 'gif') return buildGifArgs(payload)

  const { width: w, height: h, fps, outputPath } = payload
  const { segs, inputPaths } = buildSegments(payload.clips)

  const durationSec = segs.reduce((acc, s) => acc + (s.kind === 'gap' ? s.d : s.dur), 0)
  if (durationSec <= 0 || segs.length === 0) {
    throw new Error('Nothing to export — add clips to the timeline.')
  }

  const fcParts: string[] = []
  const concatInputs: string[] = []

  segs.forEach((s, i) => {
    if (s.kind === 'gap') {
      fcParts.push(`color=c=black:s=${w}x${h}:r=${fps}:d=${s.d},format=yuv420p[gap${i}]`)
      concatInputs.push(`[gap${i}]`)
      if (payload.audioEnabled) {
        fcParts.push(`anullsrc=r=48000:cl=stereo:d=${s.d}[agap${i}]`)
        concatInputs.push(`[agap${i}]`)
      }
    } else if (s.assetType === 'image') {
      fcParts.push(
        `[${s.inputIdx}:v]loop=loop=-1:size=1:start=0,trim=duration=${s.dur},setpts=PTS-STARTPTS,${videoScalePad(w, h, fps)}[clip${i}]`
      )
      concatInputs.push(`[clip${i}]`)
      if (payload.audioEnabled) {
        fcParts.push(`anullsrc=r=48000:cl=stereo:d=${s.dur}[aclip${i}]`)
        concatInputs.push(`[aclip${i}]`)
      }
    } else {
      const trimEnd = s.ss + s.dur
      fcParts.push(
        `[${s.inputIdx}:v]trim=start=${s.ss}:end=${trimEnd},setpts=PTS-STARTPTS,${videoScalePad(w, h, fps)}[clip${i}]`
      )
      concatInputs.push(`[clip${i}]`)
      if (payload.audioEnabled) {
        fcParts.push(
          `[${s.inputIdx}:a]atrim=start=${s.ss}:end=${trimEnd},asetpts=PTS-STARTPTS,aresample=48000[aclip${i}]`
        )
        concatInputs.push(`[aclip${i}]`)
      }
    }
  })

  const n = segs.length
  if (payload.audioEnabled) {
    fcParts.push(`${concatInputs.join('')}concat=n=${n}:v=1:a=1[basev][basea]`)
  } else {
    fcParts.push(`${concatInputs.join('')}concat=n=${n}:v=1:a=0[basev]`)
  }

  let currentVideo = 'basev'
  const overlays = (payload.overlayClips ?? []).filter((c) => c.path)
  for (let oi = 0; oi < overlays.length; oi++) {
    const ov = overlays[oi]
    let inputIdx = inputPaths.indexOf(ov.path)
    if (inputIdx === -1) {
      inputIdx = inputPaths.length
      inputPaths.push(ov.path)
    }
    const label = `ov${oi}`
    const next = `comp${oi}`
    const enable = `enable='between(t\\,${ov.position}\\,${ov.position + ov.duration})'`
    if (ov.assetType === 'image') {
      fcParts.push(
        `[${inputIdx}:v]loop=loop=-1:size=1:start=0,trim=duration=${ov.duration},setpts=PTS-STARTPTS,scale=${w}:${h}:force_original_aspect_ratio=decrease,format=yuva420p[${label}]`
      )
    } else {
      const trimEnd = ov.startTime + ov.duration
      fcParts.push(
        `[${inputIdx}:v]trim=start=${ov.startTime}:end=${trimEnd},setpts=PTS-STARTPTS,scale=${w}:${h}:force_original_aspect_ratio=decrease,format=yuva420p[${label}]`
      )
    }
    fcParts.push(`[${currentVideo}][${label}]overlay=0:0:${enable}[${next}]`)
    currentVideo = next
  }

  const videoOut = currentVideo
  const vKbps = Math.max(200, Math.round(payload.videoBitrateKbps))
  const buf = vKbps * 2

  const encoderArgs =
    payload.codec === 'HEVC'
      ? ['-c:v', 'libx265', '-tag:v', 'hvc1', '-b:v', `${vKbps}k`, '-maxrate', `${vKbps}k`, '-bufsize', `${buf}k`]
      : ['-c:v', 'libx264', '-preset', 'medium', '-b:v', `${vKbps}k`, '-maxrate', `${vKbps}k`, '-bufsize', `${buf}k`]

  const args: string[] = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'info',
    ...inputPaths.flatMap((p) => ['-i', p]),
    '-filter_complex',
    fcParts.join(';'),
    '-map',
    `[${videoOut}]`,
  ]

  if (payload.audioEnabled) {
    args.push('-map', '[basea]', '-c:a', 'aac', '-b:a', '192k')
  } else {
    args.push('-an')
  }

  args.push(...encoderArgs, '-pix_fmt', 'yuv420p', ...colorspaceFilterArgs(payload.colorspace))

  if (payload.format === 'mp4') {
    args.push('-movflags', '+faststart', '-f', 'mp4')
  } else {
    args.push('-f', 'mov')
  }

  args.push(outputPath)
  return { args, durationSec }
}

function buildGifArgs(payload: ExportVideoPayload): { args: string[]; durationSec: number } {
  const { width: w, height: h, fps, outputPath } = payload
  const { segs, inputPaths } = buildSegments(payload.clips)
  const durationSec = segs.reduce((acc, s) => acc + (s.kind === 'gap' ? s.d : s.dur), 0)
  if (durationSec <= 0) throw new Error('Nothing to export.')

  const fcParts: string[] = []
  const concatInputs: string[] = []
  segs.forEach((s, i) => {
    if (s.kind === 'gap') {
      fcParts.push(`color=c=black:s=${w}x${h}:r=${fps}:d=${s.d}[gap${i}]`)
      concatInputs.push(`[gap${i}]`)
    } else if (s.assetType === 'image') {
      fcParts.push(
        `[${s.inputIdx}:v]loop=loop=-1:size=1:start=0,trim=duration=${s.dur},setpts=PTS-STARTPTS,scale=${w}:${h}:force_original_aspect_ratio=decrease,fps=${fps}[clip${i}]`
      )
      concatInputs.push(`[clip${i}]`)
    } else {
      const trimEnd = s.ss + s.dur
      fcParts.push(
        `[${s.inputIdx}:v]trim=start=${s.ss}:end=${trimEnd},setpts=PTS-STARTPTS,scale=${w}:${h}:force_original_aspect_ratio=decrease,fps=${fps}[clip${i}]`
      )
      concatInputs.push(`[clip${i}]`)
    }
  })
  const n = segs.length
  fcParts.push(`${concatInputs.join('')}concat=n=${n}:v=1:a=0[palettein]`)
  fcParts.push(`[palettein]split[p1][p2];[p1]palettegen[p];[p2]paletteuse[d]`)

  const out = outputPath.endsWith('.gif') ? outputPath : `${outputPath.replace(/\.[^.]+$/, '')}.gif`
  const args = [
    '-y',
    ...inputPaths.flatMap((p) => ['-i', p]),
    '-filter_complex',
    fcParts.join(';'),
    '-map',
    '[d]',
    '-loop',
    '0',
    out,
  ]
  return { args, durationSec }
}

export function buildFfmpegArgsSingleClip(payload: ExportVideoPayload, clip: ExportClipPayload): { args: string[]; durationSec: number } {
  if (payload.format === 'gif') return buildGifArgs({ ...payload, clips: [clip] })

  const { width: w, height: h, fps, outputPath } = payload
  const vKbps = Math.max(200, Math.round(payload.videoBitrateKbps))
  const buf = vKbps * 2

  const encoderArgs =
    payload.codec === 'HEVC'
      ? ['-c:v', 'libx265', '-tag:v', 'hvc1', '-b:v', `${vKbps}k`, '-maxrate', `${vKbps}k`, '-bufsize', `${buf}k`]
      : ['-c:v', 'libx264', '-preset', 'medium', '-b:v', `${vKbps}k`, '-maxrate', `${vKbps}k`, '-bufsize', `${buf}k`]

  if (clip.assetType === 'image') {
    const vf = `loop=loop=-1:size=1:start=0,trim=duration=${clip.duration},setpts=PTS-STARTPTS,${videoScalePad(w, h, fps)}`
    const args = ['-y', '-hide_banner', '-loglevel', 'info', '-i', clip.path, '-vf', vf, '-t', String(clip.duration), '-an', ...encoderArgs, '-pix_fmt', 'yuv420p', ...colorspaceFilterArgs(payload.colorspace)]
    if (payload.format === 'mp4') args.push('-movflags', '+faststart', '-f', 'mp4')
    else args.push('-f', 'mov')
    args.push(outputPath)
    return { args, durationSec: clip.duration }
  }

  const vf = videoScalePad(w, h, fps)
  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'info', '-ss', String(clip.startTime), '-i', clip.path, '-t', String(clip.duration), '-vf', vf]

  if (payload.audioEnabled) {
    args.push('-c:a', 'aac', '-b:a', '192k')
  } else {
    args.push('-an')
  }

  args.push(...encoderArgs, '-pix_fmt', 'yuv420p', ...colorspaceFilterArgs(payload.colorspace))
  if (payload.format === 'mp4') args.push('-movflags', '+faststart', '-f', 'mp4')
  else args.push('-f', 'mov')
  args.push(outputPath)
  return { args, durationSec: clip.duration }
}

export function shouldUseSingleClipFastPath(clips: ExportClipPayload[]): boolean {
  if (clips.length !== 1) return false
  return clips[0].position < 1e-3
}
