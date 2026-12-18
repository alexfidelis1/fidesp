import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import path from 'path';
import fs from 'fs';
import { pipeline } from 'stream/promises';
import { withUserRls } from '../db.js';
import { requireAuth } from '../auth.js';

const splitItemSchema = z.object({
  member_id: z.string().uuid(),
  valor_parte: z.number().nonnegative(),
  percentual: z.number().min(0).max(100).nullable().optional(),
});

const txSchema = z.object({
  id: z.string().uuid().optional(),
  account_id: z.string().uuid(),
  destination_account_id: z.string().uuid().nullable().optional(),
  category_id: z.string().uuid().nullable().optional(),
  subcategory_id: z.string().uuid().nullable().optional(),
  paid_by_member_id: z.string().uuid(),
  tipo: z.enum(['RECEITA', 'DESPESA', 'TRANSFERENCIA']),
  descricao: z.string().min(1, 'Informe uma descrição.').max(200),
  valor: z.number().positive('O valor deve ser maior que zero.'),
  data_competencia: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.'),
  data_vencimento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  data_pagamento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  ciclo_pagamento: z.enum(['DIA_01', 'DIA_15']).nullable().optional(),
  status: z.enum(['PAGO', 'PENDENTE', 'ATRASADO']).default('PENDENTE'),
  forma_pagamento: z.enum(['PIX', 'CARTAO_CREDITO', 'CARTAO_DEBITO', 'BOLETO', 'DINHEIRO', 'TRANSFERENCIA', 'OUTRO']).default('PIX'),
  recorrencia: z.enum(['UNICA', 'SEMANAL', 'MENSAL', 'ANUAL', 'PARCELADA']).default('UNICA'),
  installment_total: z.number().int().min(1).max(120).nullable().optional(),
  repeticoes: z.number().int().min(2).max(60).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  splits: z.array(splitItemSchema).optional(),
});

export async function transactionRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  // Listar lançamentos com filtros combinados (incluindo ciclo DIA_01 / DIA_15)
  app.get('/api/workspaces/:wsId/transactions', async (request) => {
    const { wsId } = request.params as { wsId: string };
    const q = request.query as Record<string, string | undefined>;
    const userId = request.authUser!.userId;

    return withUserRls(userId, async (client) => {
      const conditions = ['t.workspace_id = $1', 't.deleted_at IS NULL'];
      const params: unknown[] = [wsId];
      let idx = 2;

      if (q.mes && /^\d{4}-\d{2}$/.test(q.mes)) {
        conditions.push(`to_char(t.data_competencia, 'YYYY-MM') = $${idx++}`);
        params.push(q.mes);
      }
      if (q.ciclo === 'DIA_01' || q.ciclo === 'DIA_15') {
        conditions.push(`t.ciclo_pagamento = $${idx++}::public.billing_cycle`);
        params.push(q.ciclo);
      }
      if (q.tipo === 'RECEITA' || q.tipo === 'DESPESA' || q.tipo === 'TRANSFERENCIA') {
        conditions.push(`t.tipo = $${idx++}::public.transaction_type`);
        params.push(q.tipo);
      }
      if (q.memberId) {
        conditions.push(`(t.paid_by_member_id = $${idx} OR EXISTS (SELECT 1 FROM public.lancamento_rateios ts WHERE ts.transaction_id = t.id AND ts.member_id = $${idx} AND ts.deleted_at IS NULL))`);
        params.push(q.memberId);
        idx++;
      }
      if (q.accountId) {
        conditions.push(`(t.account_id = $${idx} OR t.destination_account_id = $${idx})`);
        params.push(q.accountId);
        idx++;
      }
      if (q.categoryId) {
        conditions.push(`t.category_id = $${idx++}`);
        params.push(q.categoryId);
      }
      if (q.status === 'PAGO' || q.status === 'PENDENTE' || q.status === 'ATRASADO') {
        if (q.status === 'ATRASADO') {
          conditions.push(`(t.status = 'ATRASADO' OR (t.status = 'PENDENTE' AND COALESCE(t.data_vencimento, t.data_competencia) < CURRENT_DATE))`);
        } else {
          conditions.push(`t.status = $${idx++}::public.transaction_status`);
          params.push(q.status);
        }
      }
      if (q.q && q.q.trim().length > 0) {
        conditions.push(`(t.descricao ILIKE $${idx} OR COALESCE(t.notes, '') ILIKE $${idx})`);
        params.push(`%${q.q.trim()}%`);
        idx++;
      }

      const sql = `
        SELECT
          t.*,
          CASE
            WHEN t.status = 'PENDENTE' AND COALESCE(t.data_vencimento, t.data_competencia) < CURRENT_DATE
              THEN 'ATRASADO'
            ELSE t.status::text
          END AS status_efetivo,
          a.nome AS account_nome,
          a.cor AS account_cor,
          c.nome AS category_nome,
          c.cor AS category_cor,
          wm.display_name AS paid_by_nome,
          COALESCE(
            (SELECT json_agg(json_build_object(
              'id', ts.id,
              'member_id', ts.member_id,
              'member_nome', m.display_name,
              'valor_parte', ts.valor_parte,
              'percentual', ts.percentual,
              'status_acerto', ts.status_acerto
            ))
            FROM public.lancamento_rateios ts
            INNER JOIN public.espaco_membros m ON m.id = ts.member_id
            WHERE ts.transaction_id = t.id AND ts.deleted_at IS NULL),
            '[]'::json
          ) AS splits
        FROM public.lancamentos t
        LEFT JOIN public.contas a ON a.id = t.account_id
        LEFT JOIN public.categorias c ON c.id = t.category_id
        LEFT JOIN public.espaco_membros wm ON wm.id = t.paid_by_member_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY t.ciclo_pagamento ASC, COALESCE(t.data_vencimento, t.data_competencia) ASC, t.created_at DESC
        LIMIT 500
      `;

      const res = await client.query(sql, params);
      return { transactions: res.rows };
    });
  });

  // Dashboard / KPIs + Separação DIA_01 vs DIA_15 + Gráficos
  app.get('/api/workspaces/:wsId/transactions/summary', async (request) => {
    const { wsId } = request.params as { wsId: string };
    const { mes, memberId } = request.query as { mes?: string; memberId?: string };
    const mesRef = mes && /^\d{4}-\d{2}$/.test(mes)
      ? `${mes}-01`
      : `${new Date().toISOString().slice(0, 7)}-01`;

    return withUserRls(request.authUser!.userId, async (client) => {
      const memberFilter = memberId ? 'AND t.paid_by_member_id = $3' : '';
      const baseParams = memberId ? [wsId, mesRef, memberId] : [wsId, mesRef];

      // 1. Saldo acumulado real das contas
      const saldoContas = await client.query(
        `SELECT
           COALESCE(SUM(a.saldo_inicial), 0)
           + COALESCE((SELECT SUM(CASE WHEN t.tipo = 'RECEITA' THEN t.valor WHEN t.tipo = 'DESPESA' THEN -t.valor ELSE 0 END)
                       FROM public.lancamentos t
                       WHERE t.workspace_id = $1 AND t.deleted_at IS NULL AND t.status = 'PAGO'), 0) AS saldo_atual
         FROM public.contas a
         WHERE a.workspace_id = $1 AND a.deleted_at IS NULL`,
        [wsId]
      );

      // 2. Resumo separado por Ciclo DIA_01 e DIA_15
      const cycles = await client.query(
        `SELECT * FROM public.fn_get_cycle_summary($1, $2::date)`,
        [wsId, mesRef]
      );

      // 3. KPIs do mês (considerando filtro opcional de pessoa)
      const kpis = await client.query(
        `SELECT
           COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS receitas_mes,
           COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' AND t.status = 'PAGO' THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS receitas_pagas,
           COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS despesas_mes,
           COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.status = 'PAGO' THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS despesas_pagas,
           COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.ciclo_pagamento = 'DIA_01' THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS despesas_dia_01,
           COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.ciclo_pagamento = 'DIA_15' THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS despesas_dia_15,
           COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.status = 'PENDENTE' AND COALESCE(t.data_vencimento, t.data_competencia) < CURRENT_DATE THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS despesas_atrasadas
         FROM public.lancamentos t
         WHERE t.workspace_id = $1
           AND t.deleted_at IS NULL
           AND date_trunc('month', t.data_competencia)::date = date_trunc('month', $2::date)::date
           ${memberFilter}`,
        baseParams
      );

      // 4. Evolução mensal (últimos 6 meses)
      const evolution = await client.query(
        `WITH meses AS (
           SELECT generate_series(
             date_trunc('month', $2::date) - interval '5 months',
             date_trunc('month', $2::date),
             interval '1 month'
           )::date AS mes
         )
         SELECT
           to_char(m.mes, 'MM/YYYY') AS label,
           to_char(m.mes, 'YYYY-MM') AS ym,
           COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS receitas,
           COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS despesas,
           COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.ciclo_pagamento = 'DIA_01' THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS despesas_dia_01,
           COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.ciclo_pagamento = 'DIA_15' THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS despesas_dia_15
         FROM meses m
         LEFT JOIN public.lancamentos t
           ON t.workspace_id = $1
           AND t.deleted_at IS NULL
           AND date_trunc('month', t.data_competencia)::date = m.mes
           ${memberFilter}
         GROUP BY m.mes
         ORDER BY m.mes ASC`,
        baseParams
      );

      // 5. Despesas por categoria no mês
      const byCategory = await client.query(
        `SELECT
           COALESCE(c.nome, 'Sem categoria') AS nome,
           COALESCE(c.cor, '#64748B') AS cor,
           SUM(t.valor)::numeric(12,2) AS total,
           SUM(CASE WHEN t.ciclo_pagamento = 'DIA_01' THEN t.valor ELSE 0 END)::numeric(12,2) AS total_dia_01,
           SUM(CASE WHEN t.ciclo_pagamento = 'DIA_15' THEN t.valor ELSE 0 END)::numeric(12,2) AS total_dia_15
         FROM public.lancamentos t
         LEFT JOIN public.categorias c ON c.id = t.category_id
         WHERE t.workspace_id = $1
           AND t.deleted_at IS NULL
           AND t.tipo = 'DESPESA'
           AND date_trunc('month', t.data_competencia)::date = date_trunc('month', $2::date)::date
           ${memberFilter}
         GROUP BY c.nome, c.cor
         ORDER BY total DESC`,
        baseParams
      );

      // 6. Ranking de gastos e saldo por pessoa no mês
      const byMember = await client.query(
        `SELECT
           wm.id AS member_id,
           wm.display_name AS nome,
           COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS receitas,
           COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS despesas,
           COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.ciclo_pagamento = 'DIA_01' THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS despesas_dia_01,
           COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' AND t.ciclo_pagamento = 'DIA_15' THEN t.valor ELSE 0 END), 0)::numeric(12,2) AS despesas_dia_15,
           (COALESCE(SUM(CASE WHEN t.tipo = 'RECEITA' THEN t.valor ELSE 0 END), 0) -
            COALESCE(SUM(CASE WHEN t.tipo = 'DESPESA' THEN t.valor ELSE 0 END), 0))::numeric(12,2) AS saldo
         FROM public.espaco_membros wm
         LEFT JOIN public.lancamentos t
           ON t.paid_by_member_id = wm.id
           AND t.workspace_id = $1
           AND t.deleted_at IS NULL
           AND date_trunc('month', t.data_competencia)::date = date_trunc('month', $2::date)::date
         WHERE wm.workspace_id = $1 AND wm.deleted_at IS NULL
         GROUP BY wm.id, wm.display_name
         ORDER BY despesas DESC`,
        [wsId, mesRef]
      );

      const k = kpis.rows[0];
      const saldoAtual = Number(saldoContas.rows[0]?.saldo_atual || 0);
      const saldoPrevisto = saldoAtual + (Number(k.receitas_mes) - Number(k.receitas_pagas)) - (Number(k.despesas_mes) - Number(k.despesas_pagas));

      return {
        mes: mesRef.slice(0, 7),
        kpis: {
          saldo_atual: saldoAtual,
          saldo_previsto: Number(saldoPrevisto.toFixed(2)),
          receitas_mes: Number(k.receitas_mes),
          despesas_mes: Number(k.despesas_mes),
          despesas_dia_01: Number(k.despesas_dia_01),
          despesas_dia_15: Number(k.despesas_dia_15),
          despesas_atrasadas: Number(k.despesas_atrasadas),
        },
        cycles: cycles.rows,
        evolution: evolution.rows,
        byCategory: byCategory.rows,
        byMember: byMember.rows,
      };
    });
  });

  // Criar lançamento (único, parcelado ou com rateio)
  app.post('/api/workspaces/:wsId/transactions', async (request, reply) => {
    const { wsId } = request.params as { wsId: string };
    const parsed = txSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
    }
    const d = parsed.data;

    try {
      const result = await withUserRls(request.authUser!.userId, async (client) => {
        // Caso parcelado (> 1 parcela)
        if (d.recorrencia === 'PARCELADA' && d.installment_total && d.installment_total > 1) {
          const ciclo = d.ciclo_pagamento || (Number((d.data_vencimento || d.data_competencia).slice(8, 10)) < 15 ? 'DIA_01' : 'DIA_15');
          const res = await client.query(
            `SELECT * FROM public.fn_create_installment_transactions(
              $1, $2, $3, $4, $5::public.transaction_type, $6, $7, $8::date,
              $9::public.billing_cycle, $10, $11::public.payment_method, $12
            )`,
            [
              wsId, d.account_id, d.category_id || null, d.paid_by_member_id,
              d.tipo, d.descricao.trim(), d.valor, d.data_vencimento || d.data_competencia,
              ciclo, d.installment_total, d.forma_pagamento, d.notes || null,
            ]
          );

          // Aplica rateio proporcional em cada parcela caso informado
          if (d.splits && d.splits.length > 0) {
            for (const row of res.rows) {
              const ratio = Number(row.valor) / d.valor;
              for (const s of d.splits) {
                const parteParcela = Number((s.valor_parte * ratio).toFixed(2));
                await client.query(
                  `INSERT INTO public.lancamento_rateios (transaction_id, member_id, valor_parte, percentual, status_acerto)
                   VALUES ($1, $2, $3, $4, $5)`,
                  [row.id, s.member_id, parteParcela, s.percentual ?? null, s.member_id === d.paid_by_member_id ? 'ACERTADO' : 'PENDENTE']
                );
              }
            }
          }
          return { transactions: res.rows, transaction: res.rows[0] };
        }

        // Caso conta recorrente (MENSAL, SEMANAL ou ANUAL com >= 2 repetições)
        if (
          (d.recorrencia === 'MENSAL' || d.recorrencia === 'SEMANAL' || d.recorrencia === 'ANUAL') &&
          d.repeticoes &&
          d.repeticoes >= 2
        ) {
          const ciclo = d.ciclo_pagamento || (Number((d.data_vencimento || d.data_competencia).slice(8, 10)) < 15 ? 'DIA_01' : 'DIA_15');
          const res = await client.query(
            `SELECT * FROM public.fn_create_recurring_transactions(
              $1, $2, $3, $4, $5::public.transaction_type, $6, $7, $8::date,
              $9::public.billing_cycle, $10::public.recurrence_type, $11,
              $12::public.transaction_status, $13::public.payment_method, $14
            )`,
            [
              wsId, d.account_id, d.category_id || null, d.paid_by_member_id,
              d.tipo, d.descricao.trim(), d.valor, d.data_vencimento || d.data_competencia,
              ciclo, d.recorrencia, d.repeticoes, d.status, d.forma_pagamento, d.notes || null,
            ]
          );

          if (d.splits && d.splits.length > 0) {
            for (const row of res.rows) {
              for (const s of d.splits) {
                await client.query(
                  `INSERT INTO public.lancamento_rateios (transaction_id, member_id, valor_parte, percentual, status_acerto)
                   VALUES ($1, $2, $3, $4, $5)`,
                  [row.id, s.member_id, s.valor_parte, s.percentual ?? null, s.member_id === d.paid_by_member_id ? 'ACERTADO' : 'PENDENTE']
                );
              }
            }
          }
          return { transactions: res.rows, transaction: res.rows[0] };
        }

        // Lançamento simples
        const insertRes = await client.query(
          `INSERT INTO public.lancamentos (
             id, workspace_id, account_id, destination_account_id, category_id, subcategory_id,
             paid_by_member_id, created_by_user_id, tipo, descricao, valor,
             data_competencia, data_vencimento, data_pagamento, ciclo_pagamento,
             status, forma_pagamento, recorrencia, notes
           ) VALUES (
             COALESCE($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6,
             $7, $8, $9::public.transaction_type, $10, $11,
             $12::date, $13::date, $14::date, $15::public.billing_cycle,
             $16::public.transaction_status, $17::public.payment_method, $18::public.recurrence_type, $19
           ) RETURNING *`,
          [
            d.id || null, wsId, d.account_id, d.destination_account_id || null,
            d.category_id || null, d.subcategory_id || null, d.paid_by_member_id,
            request.authUser!.userId, d.tipo, d.descricao.trim(), d.valor,
            d.data_competencia, d.data_vencimento || d.data_competencia,
            d.data_pagamento || null, d.ciclo_pagamento || null,
            d.status, d.forma_pagamento, d.recorrencia, d.notes || null,
          ]
        );
        const tx = insertRes.rows[0];

        if (d.splits && d.splits.length > 0) {
          for (const s of d.splits) {
            await client.query(
              `INSERT INTO public.lancamento_rateios (transaction_id, member_id, valor_parte, percentual, status_acerto)
               VALUES ($1, $2, $3, $4, $5)`,
              [tx.id, s.member_id, s.valor_parte, s.percentual ?? null, s.member_id === d.paid_by_member_id ? 'ACERTADO' : 'PENDENTE']
            );
          }
        }

        return { transaction: tx };
      });

      return reply.code(201).send(result);
    } catch (err: any) {
      request.log.error(err);
      return reply.code(400).send({ error: err.message || 'Erro ao salvar lançamento.' });
    }
  });

  // Editar lançamento
  app.put('/api/workspaces/:wsId/transactions/:id', async (request, reply) => {
    const { wsId, id } = request.params as { wsId: string; id: string };
    const parsed = txSchema.partial().safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
    }
    const d = parsed.data;

    try {
      const tx = await withUserRls(request.authUser!.userId, async (client) => {
        const res = await client.query(
          `UPDATE public.lancamentos
           SET account_id = COALESCE($1, account_id),
               category_id = COALESCE($2, category_id),
               paid_by_member_id = COALESCE($3, paid_by_member_id),
               tipo = COALESCE($4::public.transaction_type, tipo),
               descricao = COALESCE($5, descricao),
               valor = COALESCE($6, valor),
               data_competencia = COALESCE($7::date, data_competencia),
               data_vencimento = COALESCE($8::date, data_vencimento),
               data_pagamento = CASE WHEN $9::text = 'PAGO' THEN COALESCE($10::date, data_pagamento, CURRENT_DATE) ELSE $10::date END,
               ciclo_pagamento = COALESCE($11::public.billing_cycle, ciclo_pagamento),
               status = COALESCE($9::public.transaction_status, status),
               forma_pagamento = COALESCE($12::public.payment_method, forma_pagamento),
               notes = COALESCE($13, notes)
           WHERE id = $14 AND workspace_id = $15 AND deleted_at IS NULL
           RETURNING *`,
          [
            d.account_id || null, d.category_id || null, d.paid_by_member_id || null,
            d.tipo || null, d.descricao?.trim() || null, d.valor ?? null,
            d.data_competencia || null, d.data_vencimento || null,
            d.status || null, d.data_pagamento || null,
            d.ciclo_pagamento || null, d.forma_pagamento || null,
            d.notes ?? null, id, wsId,
          ]
        );
        if (res.rowCount === 0) return null;

        if (d.splits) {
          await client.query('DELETE FROM public.lancamento_rateios WHERE transaction_id = $1', [id]);
          for (const s of d.splits) {
            await client.query(
              `INSERT INTO public.lancamento_rateios (transaction_id, member_id, valor_parte, percentual, status_acerto)
               VALUES ($1, $2, $3, $4, $5)`,
              [id, s.member_id, s.valor_parte, s.percentual ?? null, s.member_id === res.rows[0].paid_by_member_id ? 'ACERTADO' : 'PENDENTE']
            );
          }
        }
        return res.rows[0];
      });
      if (!tx) return reply.code(404).send({ error: 'Lançamento não encontrado ou sem permissão.' });
      return { transaction: tx };
    } catch (err: any) {
      return reply.code(400).send({ error: err.message || 'Erro ao atualizar lançamento.' });
    }
  });

  // Alternar status rapidamente (PAGO / PENDENTE)
  app.patch('/api/workspaces/:wsId/transactions/:id/status', async (request, reply) => {
    const { wsId, id } = request.params as { wsId: string; id: string };
    const body = z.object({ status: z.enum(['PAGO', 'PENDENTE', 'ATRASADO']) }).safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'Status inválido.' });

    const tx = await withUserRls(request.authUser!.userId, async (client) => {
      const res = await client.query(
        `UPDATE public.lancamentos
         SET status = $1::public.transaction_status,
             data_pagamento = CASE WHEN $1 = 'PAGO' THEN CURRENT_DATE ELSE NULL END
         WHERE id = $2 AND workspace_id = $3 AND deleted_at IS NULL
         RETURNING *`,
        [body.data.status, id, wsId]
      );
      return res.rows[0];
    });
    if (!tx) return reply.code(404).send({ error: 'Lançamento não encontrado ou sem permissão.' });
    return { transaction: tx };
  });

  // Soft delete (preserva tombstone para sincronização offline-first)
  app.delete('/api/workspaces/:wsId/transactions/:id', async (request, reply) => {
    const { wsId, id } = request.params as { wsId: string; id: string };
    const tx = await withUserRls(request.authUser!.userId, async (client) => {
      const res = await client.query(
        `UPDATE public.lancamentos
         SET deleted_at = timezone('utc', now())
         WHERE id = $1 AND workspace_id = $2 AND deleted_at IS NULL
         RETURNING id, deleted_at`,
        [id, wsId]
      );
      return res.rows[0];
    });
    if (!tx) return reply.code(404).send({ error: 'Lançamento não encontrado ou sem permissão.' });
    return { deleted: true, id: tx.id };
  });

  // Upload local de comprovante / foto de cupom
  app.post('/api/workspaces/:wsId/transactions/:id/attachment', async (request, reply) => {
    const { wsId, id } = request.params as { wsId: string; id: string };
    const data = await request.file();
    if (!data) return reply.code(400).send({ error: 'Nenhum arquivo enviado.' });

    const ext = path.extname(data.filename || '.jpg').toLowerCase() || '.jpg';
    const safeName = `${wsId}_${id}_${Date.now()}${ext.replace(/[^a-z0-9.]/g, '')}`;
    const uploadsDir = path.resolve(process.cwd(), 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });
    const fullPath = path.join(uploadsDir, safeName);
    await pipeline(data.file, fs.createWriteStream(fullPath));

    const attachmentUrl = `/uploads/${safeName}`;
    await withUserRls(request.authUser!.userId, async (client) => {
      await client.query(
        'UPDATE public.lancamentos SET attachment_url = $1 WHERE id = $2 AND workspace_id = $3',
        [attachmentUrl, id, wsId]
      );
    });

    return { attachment_url: attachmentUrl };
  });
}
