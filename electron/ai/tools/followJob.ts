import type { AiProvider } from '../askAI'

export type FollowJob = {
  actionId: string
  workspaceRoot: string
  question: string
  codingTurn: boolean
  autoMode: boolean
  provider: AiProvider
  model: string
  steps: number
}

const jobs = new Map<number, FollowJob>()
const MAX_FOLLOW_STEPS = 16

export function rememberFollowJob(windowId: number, job: FollowJob): void {
  jobs.set(windowId, job)
}

export function clearFollowJob(windowId: number): void {
  jobs.delete(windowId)
}

export function followJobForAction(windowId: number, actionId: string): FollowJob | null {
  const job = jobs.get(windowId)
  if (!job || job.actionId !== actionId) return null
  return job
}

export function advanceFollowJob(windowId: number, nextActionId: string | null): FollowJob | null {
  const job = jobs.get(windowId)
  if (!job) return null
  if (!nextActionId || job.steps + 1 >= MAX_FOLLOW_STEPS) {
    jobs.delete(windowId)
    return null
  }
  const next = { ...job, actionId: nextActionId, steps: job.steps + 1 }
  jobs.set(windowId, next)
  return next
}

export function followStepLimitReached(job: FollowJob): boolean {
  return job.steps + 1 >= MAX_FOLLOW_STEPS
}
