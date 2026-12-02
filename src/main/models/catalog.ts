/**
 * The closed list of models the app can download. Nothing outside this list is
 * ever fetched. Every entry pins an exact repository revision and the SHA-256
 * of the file, so a download is rejected if it differs from what was reviewed.
 *
 * Sizes and checksums come from the Hugging Face API
 * (`/api/models/<repo>?blobs=true`), read on 2026-12-02.
 */
export interface CatalogModel {
  id: string
  family: 'qwen' | 'gemma'
  name: string
  maker: string
  parameters: string
  /** Hugging Face repository holding the GGUF build. */
  repo: string
  /** Commit the file is pinned to. */
  revision: string
  file: string
  sizeBytes: number
  sha256: string
  license: string
  licenseUrl: string
  /**
   * System memory, in GB, at which the model runs comfortably alongside other
   * apps. Roughly three times the file size, rounded to a common memory size.
   */
  recommendedMemoryGb: number
  summary: string
}

const APACHE_2 = {
  license: 'Apache 2.0',
  licenseUrl: 'https://www.apache.org/licenses/LICENSE-2.0'
}

// Families are listed in order of preference; within a family, smallest first.
export const CATALOG: readonly CatalogModel[] = [
  {
    id: 'qwen3.5-4b',
    family: 'qwen',
    name: 'Qwen 3.5 4B',
    maker: 'Alibaba',
    parameters: '4B',
    repo: 'ggml-org/Qwen3.5-4B-GGUF',
    revision: '8d43d974efc48399cb58957ad49c8b26bf5a109c',
    file: 'Qwen3.5-4B-Q4_K_M.gguf',
    sizeBytes: 3_032_091_584,
    sha256: '217002fa8008ef4fc6d548353a3aebef055a96e6ff8e0e2c0953ef8254a89c14',
    ...APACHE_2,
    recommendedMemoryGb: 8,
    summary: 'Compact and quick. The smallest download in the list.'
  },
  {
    id: 'qwen3.5-9b',
    family: 'qwen',
    name: 'Qwen 3.5 9B',
    maker: 'Alibaba',
    parameters: '9B',
    // Neither Alibaba nor ggml-org publishes a GGUF build of the 9B model.
    repo: 'unsloth/Qwen3.5-9B-GGUF',
    revision: '3885219b6810b007914f3a7950a8d1b469d598a5',
    file: 'Qwen3.5-9B-Q4_K_M.gguf',
    sizeBytes: 5_680_522_464,
    sha256: '03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8',
    ...APACHE_2,
    recommendedMemoryGb: 16,
    summary: 'The larger Qwen. More capable than the 4B, and slower.'
  },
  {
    id: 'gemma-4-e2b',
    family: 'gemma',
    name: 'Gemma 4 E2B',
    maker: 'Google',
    parameters: 'E2B',
    repo: 'google/gemma-4-E2B-it-qat-q4_0-gguf',
    revision: '675cff42a74c774d6cb76f76d8eacb49b48c9b93',
    file: 'gemma-4-E2B_q4_0-it.gguf',
    sizeBytes: 3_349_516_256,
    sha256: 'fa401b55b07ee70a54c6dae3903c783a6e65064312529ea57175cb5f8dec6634',
    ...APACHE_2,
    recommendedMemoryGb: 8,
    summary: "Google's smallest Gemma, built for laptops and phones."
  },
  {
    id: 'gemma-4-e4b',
    family: 'gemma',
    name: 'Gemma 4 E4B',
    maker: 'Google',
    parameters: 'E4B',
    repo: 'google/gemma-4-E4B-it-qat-q4_0-gguf',
    revision: '4b4a2c1d584be7264f87aac328a1bc739ce81b6c',
    file: 'gemma-4-E4B_q4_0-it.gguf',
    sizeBytes: 5_154_941_280,
    sha256: '676c35070db6dbe52f93e9c864ee0fba4eddea94b9c875d9cb10daff453fbaee',
    ...APACHE_2,
    recommendedMemoryGb: 16,
    summary: "Google's mid-size Gemma, published by Google in a build made for 4-bit use."
  },
  {
    id: 'gemma-4-12b',
    family: 'gemma',
    name: 'Gemma 4 12B',
    maker: 'Google',
    parameters: '12B',
    repo: 'google/gemma-4-12B-it-qat-q4_0-gguf',
    revision: '29d097773436b69ff9feafd636ab4cf873786537',
    file: 'gemma-4-12b-it-qat-q4_0.gguf',
    sizeBytes: 6_975_879_296,
    sha256: '93567e57a8fe10b23569b9d9ec38cd005deedf71e29477c421a4b83f418a538b',
    ...APACHE_2,
    recommendedMemoryGb: 24,
    summary: 'The largest model in the list. Needs a well-equipped computer.'
  }
]

export function findCatalogModel(id: string): CatalogModel | undefined {
  return CATALOG.find((model) => model.id === id)
}

export function downloadUrl(model: CatalogModel): string {
  return `https://huggingface.co/${model.repo}/resolve/${model.revision}/${encodeURIComponent(model.file)}`
}

export function sourceUrl(model: CatalogModel): string {
  return `https://huggingface.co/${model.repo}/tree/${model.revision}`
}
