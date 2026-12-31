import type { User } from '@prisma/client'

export type PublicUser = Omit<User, 'passwordHash'>

export function publicUser(user: User): PublicUser {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { passwordHash, ...rest } = user
  return rest
}
