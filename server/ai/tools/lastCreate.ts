import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { dirname, join } from 'path'

const file = join(homedir(), '.voxdev', 'last-create.json')

export function rememberCreate(target: string): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ path: target }))
}

export function recallCreate(): string | null {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8')) as { path?: string }
    if (data.path && existsSync(data.path)) return data.path
  } catch {
    return null
  }
  return null
}
