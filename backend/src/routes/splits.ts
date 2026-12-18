import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withUserRls } from '../db.js';
import { requireAuth } from '../auth.js';

export async function splitRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  // Cálculo automático de "Quem deve a quem" (com filtro opcional por mês e ciclo DIA_01/DIA_15)
  app.get('/api/workspaces/:wsId/splits/balances', async (request) => {
    const { wsId } = request.params as { wsId: string };
    const { mes, ciclo } = request.query as { mes?: string; ciclo?: string };
    const mesRef = mes && /^\d{4}-\d{2}$/.test(mes) ? `${mes}-01` : null;
    const cicloParam = ciclo === 'DIA_01' || ciclo === 'DIA_15' ? ciclo : null;

    return withUserRls(request.authUser!.userId, async (client) => {
      const balances = await client.query(
        `SELECT * FROM public.fn_get_who_owes_whom($1, $2::date, $3::public.billing_cycle)`,
        [wsId, mesRef, cicloParam]
      );

      const details = await client.query(
        `SELECT
           ts.id, ts.transaction_id, ts.member_id, ts.valor_parte, ts.percentual, ts.status_acerto, ts.settled_at,
           t.descricao, t.valor AS valor_total, t.data_competencia, t.ciclo_pagamento,
           payer.display_name AS pago_por_nome,
           debtor.display_name AS participante_nome
         FROM public.lancamento_rateios ts
         INNER JOIN public.lancamentos t ON t.id = ts.transaction_id
         INNER JOIN public.espaco_membros payer ON payer.id = t.paid_by_member_id
         INNER JOIN public.espaco_membros debtor ON debtor.id = ts.member_id
         WHERE t.workspace_id = $1
           AND t.deleted_at IS NULL
           AND ts.deleted_at IS NULL
           AND ts.member_id <> t.paid_by_member_id
           AND ($2::date IS NULL OR date_trunc('month', t.data_competencia)::date = date_trunc('month', $2::date)::date)
           AND ($3::public.billing_cycle IS NULL OR t.ciclo_pagamento = $3::public.billing_cycle)
         ORDER BY ts.status_acerto ASC, t.data_competencia DESC
         LIMIT 200`,
        [wsId, mesRef, cicloParam]
      );

      return {
        balances: balances.rows,
        details: details.rows,
      };
    });
  });

  // Registrar acerto / reembolso entre dois membros
  app.post('/api/workspaces/:wsId/splits/settle', async (request, reply) => {
    const { wsId } = request.params as { wsId: string };
    const schema = z.object({
      devedor_id: z.string().uuid(),
      credor_id: z.string().uuid(),
      mes: z.string().regex(/^\d{4}-\d{2}$/).nullable().optional(),
      ciclo: z.enum(['DIA_01', 'DIA_15']).nullable().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Dados inválidos para acerto.' });

    try {
      const count = await withUserRls(request.authUser!.userId, async (client) => {
        const res = await client.query(
          `SELECT public.fn_settle_member_debts($1, $2, $3, $4::date, $5::public.billing_cycle) AS updated`,
          [
            wsId,
            parsed.data.devedor_id,
            parsed.data.credor_id,
            parsed.data.mes ? `${parsed.data.mes}-01` : null,
            parsed.data.ciclo || null,
          ]
        );
        return Number(res.rows[0]?.updated || 0);
      });
      return { updated: count, message: 'Acerto registrado com sucesso!' };
    } catch (err: any) {
      return reply.code(403).send({ error: err.message || 'Erro ao registrar acerto.' });
    }
  });
}
