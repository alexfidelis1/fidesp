import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, withUserRls } from '../db.js';
import { requireAuth, signToken, verifyPassword } from '../auth.js';

const loginSchema = z.object({
  login: z.string().min(1, 'Informe seu usuário ou e-mail.').transform((s) => s.trim().toLowerCase()),
  senha: z.string().min(1, 'Informe sua senha.'),
});

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/login', async (request, reply) => {
    const raw = (request.body || {}) as Record<string, any>;
    const parsed = loginSchema.safeParse({
      login: raw.login || raw.username || raw.email || '',
      senha: raw.senha || raw.password || '',
    });
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Credenciais inválidas.' });
    }
    const { login, senha } = parsed.data;

    const res = await pool.query(
      `SELECT u.id, u.username, u.email, u.telefone, u.password_hash, u.is_master_admin, u.is_active,
              p.nome, p.avatar_url
       FROM public.usuarios u
       INNER JOIN public.perfis p ON p.id = u.id
       WHERE lower(u.username) = $1 OR lower(u.email) = $1
       LIMIT 1`,
      [login]
    );

    if (res.rowCount === 0) {
      return reply.code(401).send({ error: 'Usuário ou senha incorretos.' });
    }

    const row = res.rows[0];
    if (!row.is_active) {
      return reply.code(403).send({ error: 'Seu acesso foi desativado pelo administrador.' });
    }

    const ok = await verifyPassword(senha, row.password_hash);
    if (!ok) {
      return reply.code(401).send({ error: 'Usuário ou senha incorretos.' });
    }

    const token = signToken({
      userId: row.id,
      username: row.username,
      email: row.email,
      nome: row.nome,
      isMasterAdmin: Boolean(row.is_master_admin),
    });

    return {
      token,
      user: {
        id: row.id,
        nome: row.nome,
        username: row.username,
        email: row.email,
        telefone: row.telefone,
        avatar_url: row.avatar_url,
        is_master_admin: Boolean(row.is_master_admin),
      },
    };
  });

  app.get('/api/auth/me', { preHandler: [requireAuth] }, async (request) => {
    const userId = request.authUser!.userId;
    return withUserRls(userId, async (client) => {
      const res = await client.query(
        'SELECT id, nome, username, email, telefone, avatar_url, is_master_admin, created_at FROM public.perfis WHERE id = $1',
        [userId]
      );
      return { user: res.rows[0] };
    });
  });
}
