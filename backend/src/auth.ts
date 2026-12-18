import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { FastifyReply, FastifyRequest } from 'fastify';

const JWT_SECRET = process.env.JWT_SECRET || 'fidesp_fallback_secret';

export interface AuthPayload {
  userId: string;
  username?: string;
  email: string;
  nome: string;
  isMasterAdmin: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthPayload;
  }
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '30d' });
}

export function verifyToken(token: string): AuthPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as AuthPayload;
  } catch {
    return null;
  }
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
  const header = request.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return reply.code(401).send({ error: 'Token de autenticação ausente.' });
  }
  const token = header.slice(7);
  const payload = verifyToken(token);
  if (!payload) {
    return reply.code(401).send({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
  }
  request.authUser = payload;
}

export async function requireMasterAdmin(request: FastifyRequest, reply: FastifyReply) {
  await requireAuth(request, reply);
  if (reply.sent) return;
  if (!request.authUser?.isMasterAdmin) {
    return reply.code(403).send({ error: 'Acesso restrito ao administrador master (afsantos).' });
  }
}
