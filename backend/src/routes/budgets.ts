import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withUserRls } from '../db.js';
import { requireAuth } from '../auth.js';

export async function budgetRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/api/workspaces/:wsId/budgets', async (request) => {
    const { wsId } = request.params as { wsId: string };
    const { mes } = request.query as { mes?: string };
    const mesRef = mes && /^\d{4}-\d{2}$/.test(mes)
      ? `${mes}-01`
      : `${new Date().toISOString().slice(0, 7)}-01`;

    return withUserRls(request.authUser!.userId, async (client) => {
      const res = await client.query(
        `SELECT
           b.id, b.workspace_id, b.category_id, b.member_id, b.mes_referencia, b.ciclo_pagamento, b.valor_limite,
           c.nome AS category_nome, c.cor AS category_cor,
           wm.display_name AS member_nome,
           COALESCE((
             SELECT SUM(t.valor)
             FROM public.lancamentos t
             WHERE t.workspace_id = b.workspace_id
               AND t.deleted_at IS NULL
               AND t.tipo = 'DESPESA'
               AND t.category_id = b.category_id
               AND date_trunc('month', t.data_competencia)::date = b.mes_referencia
               AND (b.member_id IS NULL OR t.paid_by_member_id = b.member_id)
               AND (b.ciclo_pagamento IS NULL OR t.ciclo_pagamento = b.ciclo_pagamento)
           ), 0)::numeric(12,2) AS valor_gasto
         FROM public.orcamentos b
         INNER JOIN public.categorias c ON c.id = b.category_id
         LEFT JOIN public.espaco_membros wm ON wm.id = b.member_id
         WHERE b.workspace_id = $1
           AND b.deleted_at IS NULL
           AND b.mes_referencia = date_trunc('month', $2::date)::date
         ORDER BY c.nome ASC`,
        [wsId, mesRef]
      );

      const budgets = res.rows.map((r) => {
        const limite = Number(r.valor_limite);
        const gasto = Number(r.valor_gasto);
        const percentual = limite > 0 ? Number(((gasto / limite) * 100).toFixed(1)) : 0;
        const alerta = percentual >= 100 ? 'EXCEDIDO_100' : percentual >= 80 ? 'ALERTA_80' : 'OK';
        return { ...r, valor_limite: limite, valor_gasto: gasto, percentual, alerta };
      });

      return { budgets };
    });
  });

  app.post('/api/workspaces/:wsId/budgets', async (request, reply) => {
    const { wsId } = request.params as { wsId: string };
    const schema = z.object({
      category_id: z.string().uuid(),
      member_id: z.string().uuid().nullable().optional(),
      mes: z.string().regex(/^\d{4}-\d{2}$/),
      ciclo_pagamento: z.enum(['DIA_01', 'DIA_15']).nullable().optional(),
      valor_limite: z.number().positive('O limite deve ser maior que zero.'),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message });

    try {
      const budget = await withUserRls(request.authUser!.userId, async (client) => {
        const d = parsed.data;
        const res = await client.query(
          `INSERT INTO public.orcamentos (workspace_id, category_id, member_id, mes_referencia, ciclo_pagamento, valor_limite)
           VALUES ($1, $2, $3, $4::date, $5::public.billing_cycle, $6)
           RETURNING *`,
          [wsId, d.category_id, d.member_id || null, `${d.mes}-01`, d.ciclo_pagamento || null, d.valor_limite]
        );
        return res.rows[0];
      });
      return reply.code(201).send({ budget });
    } catch (err: any) {
      return reply.code(400).send({ error: 'Já existe um orçamento para esta combinação ou permissão insuficiente.' });
    }
  });

  app.delete('/api/workspaces/:wsId/budgets/:id', async (request, reply) => {
    const { wsId, id } = request.params as { wsId: string; id: string };
    await withUserRls(request.authUser!.userId, async (client) => {
      await client.query(
        "UPDATE public.orcamentos SET deleted_at = timezone('utc', now()) WHERE id = $1 AND workspace_id = $2",
        [id, wsId]
      );
    });
    return { deleted: true };
  });
}
