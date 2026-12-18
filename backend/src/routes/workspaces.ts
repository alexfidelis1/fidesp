import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withUserRls } from '../db.js';
import { requireAuth } from '../auth.js';

export async function workspaceRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  // Listar espaços de trabalho do usuário
  app.get('/api/workspaces', async (request) => {
    const userId = request.authUser!.userId;
    return withUserRls(userId, async (client) => {
      const res = await client.query(
        `SELECT w.id, w.nome, w.tipo, w.owner_id, w.invite_code, w.created_at,
                wm.id AS my_member_id, wm.role AS my_role, wm.display_name AS my_display_name
         FROM public.espacos w
         INNER JOIN public.espaco_membros wm
           ON wm.workspace_id = w.id AND wm.user_id = $1 AND wm.deleted_at IS NULL
         WHERE w.deleted_at IS NULL
         ORDER BY w.tipo ASC, w.created_at ASC`,
        [userId]
      );
      return { workspaces: res.rows };
    });
  });

  // Criar espaço pessoal ou compartilhado
  app.post('/api/workspaces', async (request, reply) => {
    const schema = z.object({
      nome: z.string().min(2, 'Informe o nome do espaço.').max(100),
      tipo: z.enum(['PESSOAL', 'COMPARTILHADO']).default('COMPARTILHADO'),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
    }

    const userId = request.authUser!.userId;
    const workspace = await withUserRls(userId, async (client) => {
      const res = await client.query(
        `INSERT INTO public.espacos (nome, tipo, owner_id)
         VALUES ($1, $2, $3)
         RETURNING id, nome, tipo, owner_id, invite_code, created_at`,
        [parsed.data.nome.trim(), parsed.data.tipo, userId]
      );
      return res.rows[0];
    });

    return reply.code(201).send({ workspace });
  });

  // Entrar em grupo compartilhado por código de convite
  app.post('/api/workspaces/join', async (request, reply) => {
    const schema = z.object({
      invite_code: z.string().min(4, 'Informe o código de convite.'),
      display_name: z.string().max(100).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message });
    }

    try {
      const workspaceId = await withUserRls(request.authUser!.userId, async (client) => {
        const res = await client.query(
          'SELECT public.fn_join_workspace_by_invite($1, $2) AS workspace_id',
          [parsed.data.invite_code.trim(), parsed.data.display_name || null]
        );
        return res.rows[0].workspace_id as string;
      });
      return { workspace_id: workspaceId, message: 'Você entrou no espaço compartilhado com sucesso!' };
    } catch (err: any) {
      return reply.code(400).send({ error: err.message || 'Não foi possível entrar no espaço.' });
    }
  });

  // Bootstrap completo de um workspace (membros, contas, categorias) para cache offline local
  app.get('/api/workspaces/:wsId/bootstrap', async (request, reply) => {
    const { wsId } = request.params as { wsId: string };
    const userId = request.authUser!.userId;

    return withUserRls(userId, async (client) => {
      const wsRes = await client.query(
        `SELECT w.*, wm.id AS my_member_id, wm.role AS my_role
         FROM public.espacos w
         INNER JOIN public.espaco_membros wm ON wm.workspace_id = w.id AND wm.user_id = $2 AND wm.deleted_at IS NULL
         WHERE w.id = $1 AND w.deleted_at IS NULL`,
        [wsId, userId]
      );
      if (wsRes.rowCount === 0) {
        return reply.code(404).send({ error: 'Espaço de trabalho não encontrado ou sem permissão.' });
      }

      const [members, accounts, categories] = await Promise.all([
        client.query(
          `SELECT id, workspace_id, user_id, display_name, role, is_active, created_at
           FROM public.espaco_membros
           WHERE workspace_id = $1 AND deleted_at IS NULL
           ORDER BY role ASC, display_name ASC`,
          [wsId]
        ),
        client.query(
          `SELECT a.*,
                  (a.saldo_inicial
                    + COALESCE((SELECT SUM(t.valor) FROM public.lancamentos t WHERE t.account_id = a.id AND t.deleted_at IS NULL AND t.status = 'PAGO' AND t.tipo = 'RECEITA'), 0)
                    - COALESCE((SELECT SUM(t.valor) FROM public.lancamentos t WHERE t.account_id = a.id AND t.deleted_at IS NULL AND t.status = 'PAGO' AND t.tipo IN ('DESPESA', 'TRANSFERENCIA')), 0)
                    + COALESCE((SELECT SUM(t.valor) FROM public.lancamentos t WHERE t.destination_account_id = a.id AND t.deleted_at IS NULL AND t.status = 'PAGO' AND t.tipo = 'TRANSFERENCIA'), 0)
                  )::numeric(12,2) AS saldo_atual
           FROM public.contas a
           WHERE a.workspace_id = $1 AND a.deleted_at IS NULL
           ORDER BY a.created_at ASC`,
          [wsId]
        ),
        client.query(
          `SELECT id, workspace_id, parent_id, nome, tipo, cor, icone
           FROM public.categorias
           WHERE workspace_id = $1 AND deleted_at IS NULL
           ORDER BY tipo ASC, nome ASC`,
          [wsId]
        ),
      ]);

      return {
        workspace: wsRes.rows[0],
        members: members.rows,
        accounts: accounts.rows,
        categories: categories.rows,
      };
    });
  });

  // Adicionar participante SEM conta (lançamento assistido)
  app.post('/api/workspaces/:wsId/members', async (request, reply) => {
    const { wsId } = request.params as { wsId: string };
    const schema = z.object({
      display_name: z.string().min(2, 'Informe o nome da pessoa.').max(100),
      role: z.enum(['ADMIN', 'MEMBRO', 'VISUALIZADOR']).default('MEMBRO'),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message });
    }

    try {
      const member = await withUserRls(request.authUser!.userId, async (client) => {
        const res = await client.query(
          `INSERT INTO public.espaco_membros (workspace_id, user_id, display_name, role)
           VALUES ($1, NULL, $2, $3)
           RETURNING *`,
          [wsId, parsed.data.display_name.trim(), parsed.data.role]
        );
        return res.rows[0];
      });
      return reply.code(201).send({ member });
    } catch (err: any) {
      return reply.code(403).send({ error: 'Apenas administradores podem adicionar participantes.' });
    }
  });

  // Alterar papel ou nome do membro
  app.patch('/api/workspaces/:wsId/members/:memberId', async (request, reply) => {
    const { wsId, memberId } = request.params as { wsId: string; memberId: string };
    const schema = z.object({
      display_name: z.string().min(2).max(100).optional(),
      role: z.enum(['ADMIN', 'MEMBRO', 'VISUALIZADOR']).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Dados inválidos.' });

    try {
      const member = await withUserRls(request.authUser!.userId, async (client) => {
        const res = await client.query(
          `UPDATE public.espaco_membros
           SET display_name = COALESCE($1, display_name),
               role = COALESCE($2, role)
           WHERE id = $3 AND workspace_id = $4 AND deleted_at IS NULL
           RETURNING *`,
          [parsed.data.display_name?.trim() || null, parsed.data.role || null, memberId, wsId]
        );
        return res.rows[0];
      });
      if (!member) return reply.code(404).send({ error: 'Membro não encontrado ou sem permissão.' });
      return { member };
    } catch {
      return reply.code(403).send({ error: 'Apenas administradores podem alterar membros.' });
    }
  });

  // Criar Conta / Carteira
  app.post('/api/workspaces/:wsId/accounts', async (request, reply) => {
    const { wsId } = request.params as { wsId: string };
    const schema = z.object({
      nome: z.string().min(2, 'Informe o nome da conta.').max(80),
      tipo: z.enum(['DINHEIRO', 'CONTA_CORRENTE', 'POUPANCA', 'CARTAO_CREDITO', 'CARTEIRA_DIGITAL', 'INVESTIMENTO']).default('CONTA_CORRENTE'),
      saldo_inicial: z.number().default(0),
      cor: z.string().default('#10B981'),
      icone: z.string().default('wallet'),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message });

    try {
      const account = await withUserRls(request.authUser!.userId, async (client) => {
        const res = await client.query(
          `INSERT INTO public.contas (workspace_id, nome, tipo, saldo_inicial, cor, icone)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING *`,
          [wsId, parsed.data.nome.trim(), parsed.data.tipo, parsed.data.saldo_inicial, parsed.data.cor, parsed.data.icone]
        );
        return res.rows[0];
      });
      return reply.code(201).send({ account });
    } catch {
      return reply.code(403).send({ error: 'Apenas administradores podem criar contas.' });
    }
  });

  // Criar Categoria / Subcategoria
  app.post('/api/workspaces/:wsId/categories', async (request, reply) => {
    const { wsId } = request.params as { wsId: string };
    const schema = z.object({
      nome: z.string().min(2, 'Informe o nome da categoria.').max(80),
      tipo: z.enum(['RECEITA', 'DESPESA']),
      parent_id: z.string().uuid().nullable().optional(),
      cor: z.string().default('#6366F1'),
      icone: z.string().default('tag'),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message });

    try {
      const category = await withUserRls(request.authUser!.userId, async (client) => {
        const res = await client.query(
          `INSERT INTO public.categorias (workspace_id, parent_id, nome, tipo, cor, icone)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING *`,
          [wsId, parsed.data.parent_id || null, parsed.data.nome.trim(), parsed.data.tipo, parsed.data.cor, parsed.data.icone]
        );
        return res.rows[0];
      });
      return reply.code(201).send({ category });
    } catch {
      return reply.code(403).send({ error: 'Apenas administradores podem criar categorias.' });
    }
  });
}
