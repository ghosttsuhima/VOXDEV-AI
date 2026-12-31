import jwt, { type SignOptions } from 'jsonwebtoken'
import { env } from '../config/env'

export type AccessTokenClaims = {
  sub: string
  role: 'USER' | 'SUPER_ADMIN'
}

export function signAccessToken(claims: AccessTokenClaims): string {
  return jwt.sign({ role: claims.role }, env.JWT_SECRET, {
    subject: claims.sub,
    issuer: env.JWT_ISSUER,
    algorithm: 'HS256',
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn']
  })
}

export function verifyAccessToken(token: string): AccessTokenClaims {
  const payload = jwt.verify(token, env.JWT_SECRET, {
    issuer: env.JWT_ISSUER,
    algorithms: ['HS256']
  })
  if (typeof payload === 'string' || !payload.sub) {
    throw new Error('Malformed token')
  }
  return { sub: payload.sub, role: payload.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'USER' }
}
