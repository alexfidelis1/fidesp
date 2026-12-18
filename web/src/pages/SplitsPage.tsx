import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Scale } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { apiFetch, ServerOfflineError } from '../lib/api';
import { syncEngine } from '../lib/syncEngine';
import { cycleShortLabel, formatBRL, formatDateBR } from '../lib/format';
import type { BillingCycle } from '../lib/types';

export const SplitsPage: React.FC = () => {
  const { activeWorkspace, selectedMonth, showToast } = useApp();
  const queryClient = useQueryClient();
  const [ciclo, setCiclo] = useState<'' | BillingCycle>('');
  const [filterMonthOnly, setFilterMonthOnly] = useState(true);

  const { data, isLoading } = useQuery({
    queryKey: ['splits', activeWorkspace?.id, filterMonthOnly ? selectedMonth : 'all', ciclo],
    enabled: Boolean(activeWorkspace?.id),
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filterMonthOnly) params.set('mes', selectedMonth);
      if (ciclo) params.set('ciclo', ciclo);
      return apiFetch<{
        balances: Array<{
          devedor_id: string;
          devedor_nome: string;
          credor_id: string;
          credor_nome: string;
          valor_liquido: number;
        }>;
        details: Array<{
          id: string;
          descricao: string;
          valor_total: number;
          valor_parte: number;
          percentual: number | null;
          status_acerto: 'PENDENTE' | 'ACERTADO';
          data_competencia: string;
          ciclo_pagamento: BillingCycle;
          pago_por_nome: string;
          participante_nome: string;
        }>;
      }>(`/api/workspaces/${activeWorkspace!.id}/splits/balances?${params.toString()}`);
    },
  });

  const handleSettle = async (devedorId: string, credorId: string, label: string) => {
    if (!activeWorkspace || !confirm(`Confirmar acerto/reembolso: ${label}?`)) return;
    const payload = {
      devedor_id: devedorId,
      credor_id: credorId,
      mes: filterMonthOnly ? selectedMonth : null,
      ciclo: ciclo || null,
    };
    try {
      await apiFetch(`/api/workspaces/${activeWorkspace.id}/splits/settle`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showToast('Acerto registrado com sucesso!');
      await queryClient.invalidateQueries();
    } catch (err: any) {
      if (err instanceof ServerOfflineError) {
        await syncEngine.queueOfflineAction('split_settle', activeWorkspace.id, payload, `Acerto: ${label}`);
        showToast('Servidor offline: acerto salvo localmente para sincronizar ao religar.');
      } else {
        showToast(err.message || 'Erro ao registrar acerto.');
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Scale className="w-5 h-5 text-emerald-600" />
            Rateio & Acerto de Contas ("Quem deve a quem")
          </h2>
          <p className="text-xs text-slate-500">
            Cálculo líquido automático entre participantes do grupo (incluindo pessoas sem conta).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs font-semibold bg-white border border-slate-200 px-3 py-2 rounded-xl cursor-pointer">
            <input
              type="checkbox"
              checked={filterMonthOnly}
              onChange={(e) => setFilterMonthOnly(e.target.checked)}
              className="accent-emerald-600"
            />
            Apenas mês atual
          </label>
          <select
            value={ciclo}
            onChange={(e) => setCiclo(e.target.value as '' | BillingCycle)}
            className="text-xs font-semibold bg-white border border-slate-200 px-3 py-2 rounded-xl"
          >
            <option value="">Todos os ciclos</option>
            <option value="DIA_01">Somente Dia 01</option>
            <option value="DIA_15">Somente Dia 15</option>
          </select>
        </div>
      </div>

      {/* Cards de Saldo Líquido */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {isLoading ? (
          <div className="col-span-2 p-6 text-center text-sm text-slate-400">Calculando saldos...</div>
        ) : !data || data.balances.length === 0 ? (
          <div className="col-span-2 bg-emerald-50 border border-emerald-200 rounded-2xl p-6 text-center">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
            <p className="font-bold text-emerald-900">Tudo acertado!</p>
            <p className="text-xs text-emerald-700 mt-0.5">
              Não há pendências de reembolso entre os membros neste filtro.
            </p>
          </div>
        ) : (
          data.balances.map((b) => (
            <div
              key={`${b.devedor_id}-${b.credor_id}`}
              className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between gap-4"
            >
              <div>
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <span className="text-rose-600">{b.devedor_nome}</span>
                  <ArrowRight className="w-4 h-4 text-slate-400" />
                  <span className="text-emerald-600">{b.credor_nome}</span>
                </div>
                <p className="text-2xl font-extrabold text-slate-900 mt-1">{formatBRL(b.valor_liquido)}</p>
              </div>
              {activeWorkspace?.my_role !== 'VISUALIZADOR' && (
                <button
                  onClick={() =>
                    handleSettle(
                      b.devedor_id,
                      b.credor_id,
                      `${b.devedor_nome} paga ${formatBRL(b.valor_liquido)} para ${b.credor_nome}`
                    )
                  }
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-sm shrink-0"
                >
                  Registrar Acerto
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* Detalhamento das Despesas Rateadas */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 font-bold text-sm text-slate-800">
          Histórico de Despesas Divididas
        </div>
        {!data || data.details.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            Crie uma despesa e marque a opção "Dividir / Ratear despesa entre membros" para acompanhar aqui.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 text-left">Ciclo / Data</th>
                  <th className="py-2.5 px-4 text-left">Despesa</th>
                  <th className="py-2.5 px-4 text-left">Pago por</th>
                  <th className="py-2.5 px-4 text-left">Participante</th>
                  <th className="py-2.5 px-4 text-right">Parte</th>
                  <th className="py-2.5 px-4 text-center">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.details.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2.5 px-4 text-xs">
                      <span
                        className={`px-2 py-0.5 rounded font-bold mr-1.5 ${
                          d.ciclo_pagamento === 'DIA_01'
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {cycleShortLabel(d.ciclo_pagamento)}
                      </span>
                      {formatDateBR(d.data_competencia)}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{d.descricao}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{d.pago_por_nome}</td>
                    <td className="py-2.5 px-4 text-xs font-semibold text-slate-800">{d.participante_nome}</td>
                    <td className="py-2.5 px-4 text-right font-bold text-slate-900">
                      {formatBRL(d.valor_parte)}
                    </td>
                    <td className="py-2.5 px-4 text-center">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                          d.status_acerto === 'ACERTADO'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {d.status_acerto === 'ACERTADO' ? 'Acertado' : 'Pendente'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
