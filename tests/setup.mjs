// Lets Node run the TypeScript sources directly: Node strips the types by
// itself, and this adds the one thing it does not do, which is finding
// "./file" when the file is "./file.ts".
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL && !/\.[a-z]+$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL)
      if (existsSync(fileURLToPath(candidate))) return nextResolve(`${specifier}.ts`, context)
    }
    return nextResolve(specifier, context)
  }
})
