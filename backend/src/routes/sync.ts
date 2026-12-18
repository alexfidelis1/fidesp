import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withUserRls } from '../db.js';
import { requireAuth } from '../auth.js';

const syncMutationSchema = z.object({
  mutation_id: z.string().uuid(),
  entity_type: z.enum(['transaction', 'transaction_delete', 'transaction_status', 'split_settle']),
  workspace_id: z.string().uuid(),
  client_updated_at: z.string(),
  payload: z.record(z.any()),
});

/**
 * Endpoints de Sincronização Offline-First:
 * - Quando o servidor está fora do ar, Web (IndexedDB) e Android (Room) gravam na fila local.
 * - Assim que o servidor volta a ficar de pé, drenam a fila via POST /api/sync/batch
 *   com idempotência garantida (sync_mutations) e resolução LWW (updated_at UTC).
 */
export async function syncRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.post('/api/sync/batch', async (request, reply) => {
    const schema = z.object({
      mutations: z.array(syncMutationSchema).max(200),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Lote de sincronização inválido.', details: parsed.error.issues });
    }

    const userId = request.authUser!.userId;
    const results: Array<{ mutation_id: string; status: 'applied' | 'duplicate' | 'error'; error?: string }> = [];

    for (const m of parsed.data.mutations) {
      try {
        const outcome = await withUserRls(userId, async (client) => {
          // 1. Garante idempotência absoluta: nunca duplica uma mutação já aplicada
          const exists = await client.query(
            'SELECT 1 FROM public.sincronizacao_fila WHERE mutation_id = $1',
            [m.mutation_id]
          );
          if (exists.rowCount && exists.rowCount > 0) {
            return 'duplicate' as const;
          }

          const p = m.payload;
          let entityId: string | null = p.id || null;

          if (m.entity_type === 'transaction') {
            const res = await client.query(
              `SELECT * FROM public.fn_sync_upsert_transaction(
                $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7::uuid,
                $8::public.transaction_type, $9::text, $10::numeric,
                $11::date, $12::date, $13::date, $14::public.billing_cycle,
                $15::public.transaction_status, $16::public.payment_method, $17::public.recurrence_type,
                $18::uuid, $19::integer, $20::integer, $21::text, $22::text,
                $23::timestamptz, $24::timestamptz
              )`,
              [
                p.id,
                m.workspace_id,
                p.account_id,
                p.destination_account_id || null,
                p.category_id || null,
                p.subcategory_id || null,
                p.paid_by_member_id,
                p.tipo,
                p.descricao,
                Number(p.valor),
                p.data_competencia,
                p.data_vencimento || p.data_competencia,
                p.data_pagamento || null,
                p.ciclo_pagamento || null,
                p.status || 'PENDENTE',
                p.forma_pagamento || 'PIX',
                p.recorrencia || 'UNICA',
                p.recurrence_group_id || null,
                p.installment_index ?? null,
                p.installment_total ?? null,
                p.attachment_url || null,
                p.notes || null,
                m.client_updated_at,
                p.deleted_at || null,
              ]
            );
            entityId = res.rows[0]?.id || p.id;

            // Sincroniza rateios anexados à transação offline, se houver
            if (Array.isArray(p.splits) && p.splits.length > 0) {
              await client.query('DELETE FROM public.lancamento_rateios WHERE transaction_id = $1', [entityId]);
              for (const s of p.splits) {
                await client.query(
                  `INSERT INTO public.lancamento_rateios (transaction_id, member_id, valor_parte, percentual, status_acerto)
                   VALUES ($1, $2, $3, $4, $5)
                   ON CONFLICT (transaction_id, member_id) DO UPDATE SET
                     valor_parte = EXCLUDED.valor_parte,
                     percentual = EXCLUDED.percentual`,
                  [entityId, s.member_id, Number(s.valor_parte), s.percentual ?? null, s.member_id === p.paid_by_member_id ? 'ACERTADO' : 'PENDENTE']
                );
              }
            }
          } else if (m.entity_type === 'transaction_delete') {
            await client.query(
              `UPDATE public.lancamentos
               SET deleted_at = GREATEST(COALESCE(deleted_at, $1::timestamptz), $1::timestamptz)
               WHERE id = $2::uuid AND workspace_id = $3::uuid AND updated_at <= $1::timestamptz`,
              [m.client_updated_at, p.id, m.workspace_id]
            );
          } else if (m.entity_type === 'transaction_status') {
            await client.query(
              `UPDATE public.lancamentos
               SET status = $1::public.transaction_status,
                   data_pagamento = CASE WHEN $1 = 'PAGO' THEN CURRENT_DATE ELSE NULL END
               WHERE id = $2::uuid AND workspace_id = $3::uuid`,
              [p.status, p.id, m.workspace_id]
            );
          } else if (m.entity_type === 'split_settle') {
            await client.query(
              `SELECT public.fn_settle_member_debts($1, $2, $3, $4::date, $5::public.billing_cycle)`,
              [m.workspace_id, p.devedor_id, p.credor_id, p.mes ? `${p.mes}-01` : null, p.ciclo || null]
            );
          }

          await client.query(
            `INSERT INTO public.sincronizacao_fila (mutation_id, user_id, workspace_id, entity_type, entity_id)
             VALUES ($1, $2, $3, $4, $5)`,
            [m.mutation_id, userId, m.workspace_id, m.entity_type, entityId]
          );

          return 'applied' as const;
        });

        results.push({ mutation_id: m.mutation_id, status: outcome });
      } catch (err: any) {
        results.push({
          mutation_id: m.mutation_id,
          status: 'error',
          error: err.message || 'Falha ao sincronizar item.',
        });
      }
    }

    return { results, serverTime: new Date().toISOString() };
  });

  // Delta Sync para dispositivos Android / Web (inclui tombstones de soft-delete)
  app.get('/api/sync/delta', async (request, reply) => {
    const { workspace_id, since } = request.query as { workspace_id?: string; since?: string };
    if (!workspace_id) {
      return reply.code(400).send({ error: 'Informe workspace_id.' });
    }
    const sinceTs = since || '1970-01-01T00:00:00.000Z';

    return withUserRls(request.authUser!.userId, async (client) => {
      const txs = await client.query(
        `SELECT * FROM public.lancamentos
         WHERE workspace_id = $1 AND updated_at > $2::timestamptz
         ORDER BY updated_at ASC
         LIMIT 1000`,
        [workspace_id, sinceTs]
      );
      return {
        transactions: txs.rows,
        serverTime: new Date().toISOString(),
      };
    });
  });
}
