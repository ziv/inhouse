import type { HardwareSummary } from '../../shared/types'
import type { CatalogModel } from './catalog'

const GIB = 2 ** 30

/** Video memory kept free for the context window when a model runs on a dedicated card. */
const GPU_HEADROOM_BYTES = 2 * GIB

/** Without graphics acceleration, anything above the 8 GB class is too slow for bulk mail. */
const CPU_ONLY_MEMORY_CAP_GB = 8

export interface Recommendation {
  /** One model per family, in catalog order. The first is the suggested default. */
  models: { model: CatalogModel; fit: 'good' | 'tight' }[]
  note: string | null
}

/**
 * Picks, for each model family, the largest model this computer runs
 * comfortably. Pure function: everything it needs is passed in.
 */
export function recommendModels(
  hardware: HardwareSummary,
  catalog: readonly CatalogModel[]
): Recommendation {
  const memoryGb = roundMemoryGb(hardware)
  const accelerated = accelerationTest(hardware, memoryGb)
  const fits = fitTest(hardware)

  const families = [...new Set(catalog.map((model) => model.family))]
  const models = families.flatMap((family) => {
    const best = catalog
      .filter((model) => model.family === family && fits(model))
      .sort((a, b) => b.sizeBytes - a.sizeBytes)[0]
    return best ? [{ model: best, fit: 'good' as const }] : []
  })

  if (models.length === 0) {
    const smallest = [...catalog].sort((a, b) => a.sizeBytes - b.sizeBytes)[0]
    if (!smallest) return { models: [], note: null }
    return {
      models: [{ model: smallest, fit: 'tight' }],
      note: `This computer has ${memoryGb} GB of memory, less than the ${smallest.recommendedMemoryGb} GB suggested for the smallest model. It should still work, but slowly.`
    }
  }

  const onProcessor = !models.some(({ model }) => accelerated(model))
  return {
    models,
    note: onProcessor
      ? 'These models will run on the processor, not the graphics card, so smaller ones are suggested to keep things fast.'
      : null
  }
}

/** Memory is sold in round sizes but reported slightly under them. */
function roundMemoryGb(hardware: HardwareSummary): number {
  return Math.round(hardware.memoryBytes / GIB)
}

/** Whether a model runs comfortably on this computer, for any model in the list. */
export function fitTest(hardware: HardwareSummary): (model: CatalogModel) => boolean {
  const memoryGb = roundMemoryGb(hardware)
  const accelerated = accelerationTest(hardware, memoryGb)
  // Any computer can fall back to the processor for the smallest models.
  return (model) =>
    accelerated(model) || model.recommendedMemoryGb <= Math.min(memoryGb, CPU_ONLY_MEMORY_CAP_GB)
}

/** Whether a model can run with graphics acceleration on this computer. */
function accelerationTest(
  hardware: HardwareSummary,
  memoryGb: number
): (model: CatalogModel) => boolean {
  // Apple Silicon: the GPU uses system memory, so that is the whole budget.
  if (hardware.unifiedMemory) {
    return (model) => model.recommendedMemoryGb <= memoryGb
  }
  // Dedicated card: the whole model has to fit in video memory to run on it.
  const videoMemory = hardware.gpuMemoryBytes
  if (videoMemory) {
    return (model) => model.sizeBytes + GPU_HEADROOM_BYTES <= videoMemory && memoryGb >= 8
  }
  return () => false
}
