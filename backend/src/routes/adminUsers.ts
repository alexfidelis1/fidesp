import crypto from 'crypto';
import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool } from '../db.js';
import { hashPassword, requireMasterAdmin } from '../auth.js';

function normalizePhone(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  return digits.startsWith('55') ? digits : `55${digits}`;
}

function buildNotificationLinks(
  email: string | null | undefined,
  phone: string | null | undefined,
  subject: string,
  message: string
) {
  const cleanPhone = normalizePhone(phone);
  const whatsappUrl = cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
    : null;
  const smsUrl = cleanPhone
    ? `sms:+${cleanPhone}?body=${encodeURIComponent(message)}`
    : null;
  const mailtoUrl = email
    ? `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`
    : null;
  return { whatsappUrl, smsUrl, mailtoUrl };
}

async function logAccessNotification(params: {
  targetUserId: string | null;
  targetName: string;
  targetEmail?: string | null;
  targetPhone?: string | null;
  actionType: 'CRIADO' | 'EDITADO' | 'REMOVIDO';
  message: string;
  createdBy: string;
}) {
  const channels: string[] = [];
  if (params.targetEmail) channels.push('EMAIL');
  if (params.targetPhone) channels.push('CELULAR');
  const channelStr = channels.length > 0 ? channels.join('+') : 'INTERNO';

  await pool.query(
    `INSERT INTO public.notificacoes_acesso
       (target_user_id, target_name, target_email, target_phone, action_type, channel, message, sent_status, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      params.targetUserId,
      params.targetName,
      params.targetEmail || null,
      params.targetPhone || null,
      params.actionType,
      channelStr,
      params.message,
      'PRONTO_ENVIO',
      params.createdBy,
    ]
  );
}

export async function adminUserRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireMasterAdmin);

  // Listar todos os acessos do sistema (incluindo pendentes de aprovação e papel no espaço)
  app.get('/api/admin/users', async () => {
    const res = await pool.query(
      `SELECT u.id, u.username, u.email, u.telefone, u.is_master_admin, u.is_active, u.aprovado, u.created_at,
              p.nome,
              (SELECT em.role FROM public.espaco_membros em WHERE em.user_id = u.id ORDER BY em.joined_at ASC LIMIT 1) AS papel_espaco,
              (SELECT em.workspace_id FROM public.espaco_membros em WHERE em.user_id = u.id ORDER BY em.joined_at ASC LIMIT 1) AS espaco_id
       FROM public.usuarios u
       INNER JOIN public.perfis p ON p.id = u.id
       ORDER BY u.aprovado ASC, u.is_master_admin DESC, u.created_at DESC`
    );
    return { users: res.rows };
  });

  // Listar convites de auto-cadastro gerados
  app.get('/api/admin/invites', async () => {
    const res = await pool.query(
      `SELECT c.*, e.name AS espaco_nome
       FROM public.convites_cadastro c
       LEFT JOIN public.espacos e ON e.id = c.espaco_id
       ORDER BY c.created_at DESC
       LIMIT 30`
    );
    return { invites: res.rows };
  });

  // Gerar novo link de cadastro para enviar ao usuário
  app.post('/api/admin/invites', async (request, reply) => {
    const schema = z.object({
      observacao: z.string().max(150).optional().nullable(),
      papel_sugerido: z.enum(['ADMIN', 'MEMBRO']).default('MEMBRO'),
      usos_maximos: z.coerce.number().int().min(1).max(100).default(1),
      dias_validade: z.coerce.number().int().min(1).max(90).default(7),
      espaco_id: z.string().uuid().optional().nullable(),
    });
    const parsed = schema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
    }
    const d = parsed.data;
    const token = crypto.randomBytes(16).toString('hex');
    const expiraEm = new Date(Date.now() + d.dias_validade * 24 * 60 * 60 * 1000).toISOString();

    const res = await pool.query(
      `INSERT INTO public.convites_cadastro (token, criado_por, espaco_id, papel_sugerido, observacao, usos_maximos, expira_em)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [token, request.authUser!.userId, d.espaco_id || null, d.papel_sugerido, d.observacao?.trim() || null, d.usos_maximos, expiraEm]
    );
    return reply.code(201).send({ invite: res.rows[0] });
  });

  // Desativar/revogar link de convite
  app.delete('/api/admin/invites/:id', async (request) => {
    const { id } = request.params as { id: string };
    await pool.query(`UPDATE public.convites_cadastro SET ativo = false WHERE id = $1`, [id]);
    return { ok: true };
  });

  // Ajustar perfil e liberar acesso de usuário cadastrado via link
  app.post('/api/admin/users/:id/approve', async (request, reply) => {
    const { id } = request.params as { id: string };
    const schema = z.object({
      papel: z.enum(['ADMIN', 'MEMBRO']).default('MEMBRO'),
      is_master_admin: z.boolean().optional().default(false),
      espaco_id: z.string().uuid().optional().nullable(),
    });
    const parsed = schema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Dados inválidos para liberação.' });
    }
    const d = parsed.data;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const uRes = await client.query(
        `UPDATE public.usuarios
         SET aprovado = true, is_active = true, is_master_admin = $2, updated_at = NOW()
         WHERE id = $1
         RETURNING id, username, email, telefone, is_master_admin, is_active, aprovado`,
        [id, d.is_master_admin]
      );
      if (uRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return reply.code(404).send({ error: 'Usuário não encontrado.' });
      }
      const u = uRes.rows[0];
      await client.query(`UPDATE public.perfis SET is_master_admin = $2 WHERE id = $1`, [id, d.is_master_admin]);

      const pRes = await client.query(`SELECT nome FROM public.perfis WHERE id = $1`, [id]);
      const nome = pRes.rows[0]?.nome || u.username;

      // Ajusta papel no espaço
      let targetSpaceId = d.espaco_id || null;
      if (!targetSpaceId) {
        const sp = await client.query(
          `SELECT workspace_id FROM public.espaco_membros WHERE user_id = $1 ORDER BY joined_at ASC LIMIT 1`,
          [id]
        );
        targetSpaceId = sp.rows[0]?.workspace_id || null;
      }
      if (!targetSpaceId) {
        const spOwner = await client.query(
          `SELECT id FROM public.espacos WHERE owner_id = $1 ORDER BY created_at ASC LIMIT 1`,
          [request.authUser!.userId]
        );
        targetSpaceId = spOwner.rows[0]?.id || null;
      }
      if (targetSpaceId) {
        await client.query(
          `INSERT INTO public.espaco_membros (workspace_id, user_id, role)
           VALUES ($1, $2, $3)
           ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
          [targetSpaceId, id, d.papel]
        );
      }

      await client.query('COMMIT');

      const msg = `Olá ${nome}! Seu acesso ao Fidesp foi LIBERADO com o perfil ${d.papel === 'ADMIN' ? 'Administrador' : 'Membro'}. Você já pode entrar usando seu usuário (${u.username}) e a senha que cadastrou.`;
      const links = buildNotificationLinks(u.email, u.telefone, 'Fidesp — Acesso liberado!', msg);
      await logAccessNotification({
        targetUserId: u.id,
        targetName: nome,
        targetEmail: u.email,
        targetPhone: u.telefone,
        actionType: 'EDITADO',
        message: msg,
        createdBy: request.authUser!.userId,
      });

      return { ok: true, user: { ...u, nome, papel_espaco: d.papel }, notification: { message: msg, ...links } };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  });

  // Histórico de avisos enviados
  app.get('/api/admin/notifications', async () => {
    const res = await pool.query(
      `SELECT * FROM public.notificacoes_acesso ORDER BY created_at DESC LIMIT 50`
    );
    return { notifications: res.rows };
  });

  // Incluir novo acesso ao sistema + aviso por e-mail / celular
  app.post('/api/admin/users', async (request, reply) => {
    const schema = z.object({
      nome: z.string().min(2, 'Informe o nome da pessoa.'),
      username: z.string().min(3, 'Informe um usuário (mín. 3 letras).').transform((s) => s.trim().toLowerCase()),
      email: z.string().email('E-mail inválido.').transform((s) => s.trim().toLowerCase()),
      telefone: z.string().optional().nullable(),
      senha: z.string().min(6, 'A senha deve ter no mínimo 6 caracteres.'),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
    }

    const d = parsed.data;
    const hash = await hashPassword(d.senha);
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      const dup = await client.query(
        'SELECT id FROM public.usuarios WHERE lower(username) = $1 OR lower(email) = $2',
        [d.username, d.email]
      );
      if (dup.rowCount && dup.rowCount > 0) {
        await client.query('ROLLBACK');
        return reply.code(409).send({ error: 'Já existe um usuário com este login ou e-mail.' });
      }

      const uRes = await client.query(
        `INSERT INTO public.usuarios (username, email, telefone, password_hash, is_master_admin, is_active)
         VALUES ($1, $2, $3, $4, false, true)
         RETURNING id, username, email, telefone, is_active, created_at`,
        [d.username, d.email, d.telefone?.trim() || null, hash]
      );
      const newUserId = uRes.rows[0].id as string;

      await client.query(
        `INSERT INTO public.perfis (id, nome, username, email, telefone, is_master_admin)
         VALUES ($1, $2, $3, $4, $5, false)`,
        [newUserId, d.nome.trim(), d.username, d.email, d.telefone?.trim() || null]
      );

      // Cria espaço pessoal padrão para o novo usuário
      await client.query(
        "INSERT INTO public.espacos (nome, tipo, owner_id) VALUES ('Meu Espaço Pessoal', 'PESSOAL', $1)",
        [newUserId]
      );

      // Também adiciona o novo usuário como MEMBRO no espaço principal do admin master
      const masterWs = await client.query(
        `SELECT id FROM public.espacos WHERE owner_id = $1 AND tipo = 'COMPARTILHADO' AND deleted_at IS NULL LIMIT 1`,
        [request.authUser!.userId]
      );
      if (masterWs.rowCount && masterWs.rowCount > 0) {
        await client.query(
          `INSERT INTO public.espaco_membros (workspace_id, user_id, display_name, role)
           VALUES ($1, $2, $3, 'MEMBRO')
           ON CONFLICT DO NOTHING`,
          [masterWs.rows[0].id, newUserId, d.nome.trim()]
        );
      }

      await client.query('COMMIT');

      const subject = 'Fidesp — Seu acesso foi criado!';
      const message =
        `Olá ${d.nome.trim()}! Seu acesso ao sistema Fidesp foi criado.\n` +
        `Usuário: ${d.username}\n` +
        `Senha inicial: ${d.senha}\n` +
        `Acesse no celular ou PC na rede local.`;

      await logAccessNotification({
        targetUserId: newUserId,
        targetName: d.nome.trim(),
        targetEmail: d.email,
        targetPhone: d.telefone,
        actionType: 'CRIADO',
        message,
        createdBy: request.authUser!.userId,
      });

      return reply.code(201).send({
        user: { ...uRes.rows[0], nome: d.nome.trim() },
        notification: {
          action: 'CRIADO',
          message,
          ...buildNotificationLinks(d.email, d.telefone, subject, message),
        },
      });
    } catch (err: any) {
      await client.query('ROLLBACK');
      return reply.code(500).send({ error: err.message || 'Erro ao criar acesso.' });
    } finally {
      client.release();
    }
  });

  // Editar acesso existente + aviso por e-mail / celular
  app.put('/api/admin/users/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const schema = z.object({
      nome: z.string().min(2).optional(),
      username: z.string().min(3).transform((s) => s.trim().toLowerCase()).optional(),
      email: z.string().email().transform((s) => s.trim().toLowerCase()).optional(),
      telefone: z.string().nullable().optional(),
      senha: z.string().min(6).optional().or(z.literal('')),
      is_active: z.boolean().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
    }

    const d = parsed.data;
    const newHash = d.senha && d.senha.length >= 6 ? await hashPassword(d.senha) : null;

    const uRes = await pool.query(
      `UPDATE public.usuarios
       SET username = COALESCE($1, username),
           email = COALESCE($2, email),
           telefone = COALESCE($3, telefone),
           password_hash = COALESCE($4, password_hash),
           is_active = COALESCE($5, is_active)
       WHERE id = $6
       RETURNING id, username, email, telefone, is_master_admin, is_active`,
      [d.username || null, d.email || null, d.telefone ?? null, newHash, d.is_active ?? null, id]
    );

    if (uRes.rowCount === 0) {
      return reply.code(404).send({ error: 'Usuário não encontrado.' });
    }

    const row = uRes.rows[0];
    const pRes = await pool.query(
      `UPDATE public.perfis
       SET nome = COALESCE($1, nome),
           username = $2,
           email = $3,
           telefone = $4
       WHERE id = $5
       RETURNING nome`,
      [d.nome?.trim() || null, row.username, row.email, row.telefone, id]
    );
    const nome = pRes.rows[0]?.nome || row.username;

    const subject = 'Fidesp — Seu acesso foi atualizado';
    const message =
      `Olá ${nome}! Seu acesso no sistema Fidesp foi atualizado pelo administrador.\n` +
      `Usuário: ${row.username}\n` +
      `Status: ${row.is_active ? 'Ativo' : 'Desativado'}` +
      (d.senha ? `\nNova senha: ${d.senha}` : '');

    await logAccessNotification({
      targetUserId: id,
      targetName: nome,
      targetEmail: row.email,
      targetPhone: row.telefone,
      actionType: 'EDITADO',
      message,
      createdBy: request.authUser!.userId,
    });

    return {
      user: { ...row, nome },
      notification: {
        action: 'EDITADO',
        message,
        ...buildNotificationLinks(row.email, row.telefone, subject, message),
      },
    };
  });

  // Excluir acesso do sistema + aviso por e-mail / celular
  app.delete('/api/admin/users/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (id === request.authUser!.userId) {
      return reply.code(400).send({ error: 'Você não pode excluir seu próprio usuário master (afsantos).' });
    }

    const existing = await pool.query(
      `SELECT u.id, u.username, u.email, u.telefone, p.nome
       FROM public.usuarios u
       INNER JOIN public.perfis p ON p.id = u.id
       WHERE u.id = $1`,
      [id]
    );
    if (existing.rowCount === 0) {
      return reply.code(404).send({ error: 'Usuário não encontrado.' });
    }
    const u = existing.rows[0];

    await pool.query('DELETE FROM public.usuarios WHERE id = $1', [id]);

    const subject = 'Fidesp — Seu acesso foi removido';
    const message = `Olá ${u.nome}! Informamos que seu acesso (${u.username}) ao sistema Fidesp foi removido pelo administrador.`;

    await logAccessNotification({
      targetUserId: null,
      targetName: u.nome,
      targetEmail: u.email,
      targetPhone: u.telefone,
      actionType: 'REMOVIDO',
      message,
      createdBy: request.authUser!.userId,
    });

    return {
      deleted: true,
      notification: {
        action: 'REMOVIDO',
        message,
        ...buildNotificationLinks(u.email, u.telefone, subject, message),
      },
    };
  });
}
