import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Target, AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { apiFetch } from '../lib/api';
import { cycleShortLabel, formatBRL } from '../lib/format';
import type { BillingCycle, BudgetItem } from '../lib/types';

export const BudgetsPage: React.FC = () => {
  const { activeWorkspace, selectedMonth, categories, members, showToast } = useApp();
  const queryClient = useQueryClient();

  const expenseCategories = categories.filter((c) => c.tipo === 'DESPESA');
  const [categoryId, setCategoryId] = useState('');
  const [memberId, setMemberId] = useState('');
  const [ciclo, setCiclo] = useState<'' | BillingCycle>('');
  const [limiteStr, setLimiteStr] = useState('');

  const { data: budgets = [] } = useQuery<BudgetItem[]>({
    queryKey: ['budgets', activeWorkspace?.id, selectedMonth],
    enabled: Boolean(activeWorkspace?.id),
    queryFn: async () => {
      const res = await apiFetch<{ budgets: BudgetItem[] }>(
        `/api/workspaces/${activeWorkspace!.id}/budgets?mes=${selectedMonth}`
      );
      return res.budgets;
    },
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace) return;
    const catId = categoryId || expenseCategories[0]?.id;
    const valorLimite = Number(limiteStr.replace(/\./g, '').replace(',', '.'));
    if (!catId || !valorLimite || valorLimite <= 0) {
      showToast('Informe categoria e valor limite válido.');
      return;
    }
    try {
      await apiFetch(`/api/workspaces/${activeWorkspace.id}/budgets`, {
        method: 'POST',
        body: JSON.stringify({
          category_id: catId,
          member_id: memberId || null,
          mes: selectedMonth,
          ciclo_pagamento: ciclo || null,
          valor_limite: valorLimite,
        }),
      });
      setLimiteStr('');
      showToast('Meta de orçamento criada!');
      await queryClient.invalidateQueries({ queryKey: ['budgets'] });
    } catch (err: any) {
      showToast(err.message || 'Erro ao criar orçamento.');
    }
  };

  const handleDelete = async (id: string) => {
    if (!activeWorkspace) return;
    await apiFetch(`/api/workspaces/${activeWorkspace.id}/budgets/${id}`, { method: 'DELETE' });
    await queryClient.invalidateQueries({ queryKey: ['budgets'] });
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
          <Target className="w-5 h-5 text-emerald-600" />
          Orçamentos e Metas de Gasto
        </h2>
        <p className="text-xs text-slate-500">
          Defina tetos mensais ou separados para o Dia 01 / Dia 15 com alertas automáticos em 80% e 100%.
        </p>
      </div>

      {activeWorkspace?.my_role === 'ADMIN' && (
        <form
          onSubmit={handleCreate}
          className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Categoria</label>
            <select
              value={categoryId || expenseCategories[0]?.id || ''}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
            >
              {expenseCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Pessoa (opcional)</label>
            <select
              value={memberId}
              onChange={(e) => setMemberId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
            >
              <option value="">Grupo inteiro</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.display_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Ciclo</label>
            <select
              value={ciclo}
              onChange={(e) => setCiclo(e.target.value as '' | BillingCycle)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
            >
              <option value="">Mês inteiro</option>
              <option value="DIA_01">Somente Dia 01</option>
              <option value="DIA_15">Somente Dia 15</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Teto (R$)</label>
            <input
              type="text"
              inputMode="decimal"
              placeholder="Ex.: 1200,00"
              value={limiteStr}
              onChange={(e) => setLimiteStr(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl"
            />
          </div>
          <button
            type="submit"
            className="py-2 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> Definir Meta
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {budgets.length === 0 ? (
          <div className="col-span-2 bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-400">
            Nenhum orçamento definido para este mês.
          </div>
        ) : (
          budgets.map((b) => {
            const pctClamped = Math.min(100, b.percentual);
            const barColor =
              b.alerta === 'EXCEDIDO_100'
                ? 'bg-rose-600'
                : b.alerta === 'ALERTA_80'
                ? 'bg-amber-500'
                : 'bg-emerald-500';
            return (
              <div key={b.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: b.category_cor || '#6366F1' }}
                      />
                      <h3 className="font-bold text-slate-900">{b.category_nome}</h3>
                      {b.ciclo_pagamento && (
                        <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-slate-100 text-slate-700">
                          {cycleShortLabel(b.ciclo_pagamento)}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {b.member_nome ? `Pessoa: ${b.member_nome}` : 'Escopo: Todo o espaço'}
                    </p>
                  </div>
                  {activeWorkspace?.my_role === 'ADMIN' && (
                    <button
                      onClick={() => handleDelete(b.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                  <div className={`h-full ${barColor} transition-all`} style={{ width: `${pctClamped}%` }} />
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    Gasto: <strong>{formatBRL(b.valor_gasto)}</strong> de {formatBRL(b.valor_limite)}
                  </span>
                  <span
                    className={`font-extrabold flex items-center gap-1 ${
                      b.alerta === 'EXCEDIDO_100'
                        ? 'text-rose-600'
                        : b.alerta === 'ALERTA_80'
                        ? 'text-amber-600'
                        : 'text-emerald-600'
                    }`}
                  >
                    {b.alerta !== 'OK' && <AlertTriangle className="w-3.5 h-3.5" />}
                    {b.percentual}%
                    {b.alerta === 'EXCEDIDO_100' ? ' (Limite excedido!)' : b.alerta === 'ALERTA_80' ? ' (Atenção 80%)' : ''}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
