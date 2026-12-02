import { execFile } from 'node:child_process'
import { statfs } from 'node:fs/promises'
import { arch, cpus, platform, totalmem } from 'node:os'
import { app } from 'electron'
import type { HardwareSummary } from '../../shared/types'

/** Best-effort look at the hardware. Anything that cannot be read is left null. */
export async function detectHardware(diskPath: string): Promise<HardwareSummary> {
  const processors = cpus()
  const cpuModel = processors[0]?.model.trim() ?? 'Unknown processor'
  const unifiedMemory = platform() === 'darwin' && arch() === 'arm64'

  const [nvidia, rendererName, freeDiskBytes] = await Promise.all([
    unifiedMemory ? null : queryNvidia(),
    unifiedMemory ? null : queryRendererName(),
    queryFreeDisk(diskPath)
  ])

  return {
    platform: platform(),
    arch: arch(),
    cpuModel,
    cpuCores: processors.length,
    memoryBytes: totalmem(),
    unifiedMemory,
    // On Apple Silicon the GPU is part of the chip the processor name describes.
    gpuName: unifiedMemory ? cpuModel : (nvidia?.name ?? rendererName),
    gpuMemoryBytes: nvidia?.memoryBytes ?? null,
    freeDiskBytes
  }
}

async function queryFreeDisk(path: string): Promise<number | null> {
  try {
    const stats = await statfs(path)
    return stats.bavail * stats.bsize
  } catch {
    return null
  }
}

/**
 * NVIDIA ships a command-line tool that reports video memory. There is no
 * comparable standard tool for other vendors, so their memory stays unknown.
 */
function queryNvidia(): Promise<{ name: string; memoryBytes: number } | null> {
  return new Promise((resolve) => {
    execFile(
      'nvidia-smi',
      ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
      { timeout: 3000, windowsHide: true },
      (error, stdout) => {
        if (error) {
          resolve(null)
          return
        }
        // One line per card, for example "NVIDIA GeForce RTX 4070, 12282" (MiB).
        const cards = stdout
          .split('\n')
          .map((line) => {
            const [name, mebibytes] = line.split(',').map((part) => part.trim())
            const memory = Number(mebibytes)
            return name && Number.isFinite(memory) && memory > 0
              ? { name, memoryBytes: memory * 2 ** 20 }
              : null
          })
          .filter((card) => card !== null)
          .sort((a, b) => b.memoryBytes - a.memoryBytes)
        resolve(cards[0] ?? null)
      }
    )
  })
}

/** The graphics card name as Chromium reports it, for display only. */
async function queryRendererName(): Promise<string | null> {
  try {
    const info = (await Promise.race([
      app.getGPUInfo('complete'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000))
    ])) as { auxAttributes?: { glRenderer?: unknown } }
    const renderer = info.auxAttributes?.glRenderer
    if (typeof renderer !== 'string') return null
    // "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)"
    const inner = /^ANGLE \((.*)\)$/.exec(renderer)?.[1]
    const name = (inner ? (inner.split(',')[1] ?? inner) : renderer)
      .replace(/\s+(Direct3D|OpenGL|Vulkan|Metal).*$/i, '')
      .replace(/^ANGLE Metal Renderer:\s*/i, '')
      .trim()
    return name || null
  } catch {
    return null
  }
}
