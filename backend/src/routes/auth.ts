import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, withUserRls } from '../db.js';
import { hashPassword, requireAuth, signToken, verifyPassword } from '../auth.js';

const loginSchema = z.object({
  login: z.string().min(1, 'Informe seu usuário ou e-mail.').transform((s) => s.trim().toLowerCase()),
  senha: z.string().min(1, 'Informe sua senha.'),
});

const registerInviteSchema = z.object({
  nome: z.string().min(2, 'Informe seu nome completo.').transform((s) => s.trim()),
  username: z
    .string()
    .min(3, 'Informe um usuário com pelo menos 3 letras.')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Use apenas letras, números, ponto, traço ou sublinhado no usuário.')
    .transform((s) => s.trim().toLowerCase()),
  email: z.string().email('E-mail inválido.').transform((s) => s.trim().toLowerCase()),
  telefone: z.string().optional().nullable(),
  senha: z.string().min(6, 'A senha deve ter no mínimo 6 caracteres.'),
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
      `SELECT u.id, u.username, u.email, u.telefone, u.password_hash, u.is_master_admin, u.is_active, u.aprovado,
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
    if (row.aprovado === false) {
      return reply.code(403).send({
        error: 'Seu cadastro foi enviado e aguarda o administrador ajustar seu perfil e liberar o acesso.',
      });
    }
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

  // Validar link público de convite
  app.get('/api/auth/invite/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    const res = await pool.query(
      `SELECT c.id, c.observacao, c.papel_sugerido, c.usos_maximos, c.usos_realizados, c.expira_em, c.ativo,
              e.name AS espaco_nome
       FROM public.convites_cadastro c
       LEFT JOIN public.espacos e ON e.id = c.espaco_id
       WHERE c.token = $1
       LIMIT 1`,
      [token]
    );
    if (res.rowCount === 0) {
      return reply.code(404).send({ error: 'Link de cadastro inválido ou não encontrado.' });
    }
    const inv = res.rows[0];
    if (!inv.ativo) {
      return reply.code(410).send({ error: 'Este link de cadastro foi desativado pelo administrador.' });
    }
    if (new Date(inv.expira_em).getTime() < Date.now()) {
      return reply.code(410).send({ error: 'Este link de cadastro expirou. Solicite um novo link.' });
    }
    if (inv.usos_realizados >= inv.usos_maximos) {
      return reply.code(410).send({ error: 'Este link de cadastro já atingiu o limite de usos.' });
    }
    return {
      invite: {
        observacao: inv.observacao,
        espaco_nome: inv.espaco_nome,
        expira_em: inv.expira_em,
      },
    };
  });

  // Auto-cadastro público via link (nasce aguardando aprovação do admin)
  app.post('/api/auth/register-invite/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    const parsed = registerInviteSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
    }
    const d = parsed.data;
    const hash = await hashPassword(d.senha);
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      const invRes = await client.query(
        `SELECT * FROM public.convites_cadastro WHERE token = $1 FOR UPDATE`,
        [token]
      );
      if (invRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return reply.code(404).send({ error: 'Link de cadastro inválido.' });
      }
      const inv = invRes.rows[0];
      if (!inv.ativo || new Date(inv.expira_em).getTime() < Date.now() || inv.usos_realizados >= inv.usos_maximos) {
        await client.query('ROLLBACK');
        return reply.code(410).send({ error: 'Este link de cadastro não está mais disponível.' });
      }

      const dup = await client.query(
        'SELECT id FROM public.usuarios WHERE lower(username) = $1 OR lower(email) = $2',
        [d.username, d.email]
      );
      if (dup.rowCount && dup.rowCount > 0) {
        await client.query('ROLLBACK');
        return reply.code(409).send({ error: 'Já existe um cadastro com este usuário ou e-mail.' });
      }

      const uRes = await client.query(
        `INSERT INTO public.usuarios (username, email, telefone, password_hash, is_master_admin, is_active, aprovado)
         VALUES ($1, $2, $3, $4, false, true, false)
         RETURNING id, username, email, telefone, created_at`,
        [d.username, d.email, d.telefone?.trim() || null, hash]
      );
      const newUser = uRes.rows[0];

      await client.query(
        `INSERT INTO public.perfis (id, nome, username, email, telefone, is_master_admin)
         VALUES ($1, $2, $3, $4, $5, false)`,
        [newUser.id, d.nome, d.username, d.email, d.telefone?.trim() || null]
      );

      // Vincula ao espaço do convite (ou ao primeiro espaço do criador) com o papel sugerido
      let targetSpaceId = inv.espaco_id;
      if (!targetSpaceId) {
        const sp = await client.query(
          `SELECT id FROM public.espacos WHERE owner_id = $1 ORDER BY created_at ASC LIMIT 1`,
          [inv.criado_por]
        );
        targetSpaceId = sp.rows[0]?.id || null;
      }
      if (targetSpaceId) {
        await client.query(
          `INSERT INTO public.espaco_membros (workspace_id, user_id, role)
           VALUES ($1, $2, $3)
           ON CONFLICT (workspace_id, user_id) DO NOTHING`,
          [targetSpaceId, newUser.id, inv.papel_sugerido || 'MEMBRO']
        );
      }

      await client.query(
        `UPDATE public.convites_cadastro SET usos_realizados = usos_realizados + 1 WHERE id = $1`,
        [inv.id]
      );

      await client.query('COMMIT');
      return reply.code(201).send({
        ok: true,
        message: 'Cadastro enviado com sucesso! Aguarde o administrador ajustar seu perfil e liberar o acesso.',
      });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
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
