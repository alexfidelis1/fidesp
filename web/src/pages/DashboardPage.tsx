import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  Plus,
  ChevronRight,
  BarChart3,
  ChevronDown,
  ChevronUp,
  BellRing,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { useApp } from '../contexts/AppContext';
import { apiFetch, ServerOfflineError } from '../lib/api';
import { getOfflineCache, setOfflineCache } from '../lib/offlineDb';
import { syncEngine } from '../lib/syncEngine';
import { cycleShortLabel, formatBRL, formatDateBR, getDueAlert } from '../lib/format';
import type { BillingCycle, DashboardSummary, Transaction } from '../lib/types';

interface Props {
  onQuickAddCycle: (cycle: BillingCycle) => void;
  onQuickAddType: (type: 'RECEITA' | 'DESPESA') => void;
  onGoToCycleStatement: (cycle: BillingCycle) => void;
}

export const DashboardPage: React.FC<Props> = ({
  onQuickAddCycle,
  onQuickAddType,
  onGoToCycleStatement,
}) => {
  const { user, activeWorkspace, selectedMonth, selectedMemberId, showToast } = useApp();
  const queryClient = useQueryClient();
  const [showCharts, setShowCharts] = useState(true);

  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const rawDatePt = now.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const formattedTodayPt = rawDatePt.charAt(0).toUpperCase() + rawDatePt.slice(1);
  const firstName = (user?.nome || 'Usuário').split(' ')[0];

  const { data: summary, isLoading } = useQuery<DashboardSummary>({
    queryKey: ['summary', activeWorkspace?.id, selectedMonth, selectedMemberId],
    enabled: Boolean(activeWorkspace?.id),
    queryFn: async () => {
      const cacheKey = `summary_${activeWorkspace!.id}_${selectedMonth}_${selectedMemberId}`;
      try {
        const params = new URLSearchParams({ mes: selectedMonth });
        if (selectedMemberId) params.set('memberId', selectedMemberId);
        const res = await apiFetch<DashboardSummary>(
          `/api/workspaces/${activeWorkspace!.id}/transactions/summary?${params.toString()}`
        );
        await setOfflineCache(cacheKey, res);
        return res;
      } catch {
        const cached = await getOfflineCache<DashboardSummary>(cacheKey);
        if (cached) return cached;
        return {
          mes: selectedMonth,
          kpis: {
            saldo_atual: 0,
            saldo_previsto: 0,
            receitas_mes: 0,
            despesas_mes: 0,
            despesas_dia_01: 0,
            despesas_dia_15: 0,
            despesas_atrasadas: 0,
          },
          cycles: [],
          evolution: [],
          byCategory: [],
          byMember: [],
        };
      }
    },
  });

  const { data: pendingExpenses = [] } = useQuery<Transaction[]>({
    queryKey: ['pending-alerts', activeWorkspace?.id, selectedMonth],
    enabled: Boolean(activeWorkspace?.id),
    queryFn: async () => {
      const cacheKey = `txs_${activeWorkspace!.id}_${selectedMonth}`;
      try {
        const res = await apiFetch<{ transactions: Transaction[] }>(
          `/api/workspaces/${activeWorkspace!.id}/transactions?mes=${selectedMonth}&tipo=DESPESA`
        );
        return res.transactions.filter((t) => t.status !== 'PAGO');
      } catch {
        const cached = (await getOfflineCache<Transaction[]>(cacheKey)) || [];
        return cached.filter((t) => t.tipo === 'DESPESA' && t.status !== 'PAGO');
      }
    },
  });

  const dueAlerts = pendingExpenses
    .map((tx) => ({ tx, alert: getDueAlert(tx.status, tx.data_vencimento || tx.data_competencia) }))
    .filter((item) => item.alert.level === 'VENCIDO' || item.alert.level === 'HOJE' || item.alert.level === 'PROXIMO')
    .sort((a, b) => a.alert.daysDiff - b.alert.daysDiff);

  const markAsPaid = async (tx: Transaction) => {
    if (!activeWorkspace) return;
    try {
      await apiFetch(`/api/workspaces/${activeWorkspace.id}/transactions/${tx.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'PAGO' }),
      });
      showToast(`"${tx.descricao}" marcada como PAGA!`);
      await queryClient.invalidateQueries();
    } catch (err: any) {
      if (err instanceof ServerOfflineError) {
        await syncEngine.queueOfflineAction(
          'transaction_status',
          activeWorkspace.id,
          { id: tx.id, status: 'PAGO' },
          `Marcar como PAGO: ${tx.descricao}`
        );
        showToast('Servidor offline: pagamento salvo na fila local.');
      }
    }
  };

  if (isLoading || !summary) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-12 w-64 bg-slate-200 rounded-2xl" />
        <div className="h-44 bg-slate-200 rounded-[28px]" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-48 bg-white rounded-3xl border border-slate-200" />
          <div className="h-48 bg-white rounded-3xl border border-slate-200" />
        </div>
      </div>
    );
  }

  const ciclo01 = summary.cycles.find((c) => c.ciclo === 'DIA_01');
  const ciclo15 = summary.cycles.find((c) => c.ciclo === 'DIA_15');

  const totalDesp01 =
    Number(ciclo01?.despesas_pagas || 0) +
    Number(ciclo01?.despesas_pendentes || 0) +
    Number(ciclo01?.despesas_atrasadas || 0);
  const pctPago01 = totalDesp01 > 0 ? Math.min(100, Math.round((Number(ciclo01?.despesas_pagas || 0) / totalDesp01) * 100)) : 0;

  const totalDesp15 =
    Number(ciclo15?.despesas_pagas || 0) +
    Number(ciclo15?.despesas_pendentes || 0) +
    Number(ciclo15?.despesas_atrasadas || 0);
  const pctPago15 = totalDesp15 > 0 ? Math.min(100, Math.round((Number(ciclo15?.despesas_pagas || 0) / totalDesp15) * 100)) : 0;

  return (
    <div className="space-y-6">
      {/* SAUDAÇÃO MODERNA */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight leading-tight">
            {greeting}, {firstName}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 font-medium mt-0.5">{formattedTodayPt}</p>
        </div>
        {activeWorkspace && (
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border ${
              activeWorkspace.my_role === 'ADMIN'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-sky-50 text-sky-800 border-sky-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {activeWorkspace.my_role === 'ADMIN' ? 'Acesso Total (Admin)' : 'Meus Lançamentos'}
          </span>
        )}
      </div>

      {/* CARTÃO HERO FINTECH */}
      <div className="relative overflow-hidden bg-gradient-to-br from-[#0B1220] via-[#111C2E] to-[#064E3B] text-white p-6 sm:p-7 rounded-[28px] shadow-xl shadow-slate-900/15 space-y-5">
        <div className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 bg-emerald-400/20 rounded-full blur-3xl" />

        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-emerald-300/90 uppercase tracking-wider">
              Saldo Atual Disponível
            </p>
            <p className="text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums mt-1.5">
              {formatBRL(summary.kpis.saldo_atual)}
            </p>
          </div>
          <div className="bg-white/10 backdrop-blur-md border border-white/10 rounded-2xl px-4 py-2.5 text-right">
            <p className="text-[11px] text-slate-300 font-medium">Saldo Previsto no Mês</p>
            <p
              className={`text-base sm:text-lg font-extrabold tabular-nums mt-0.5 ${
                summary.kpis.saldo_previsto >= 0 ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {formatBRL(summary.kpis.saldo_previsto)}
            </p>
          </div>
        </div>

        <div className="relative grid grid-cols-2 gap-3">
          <div className="bg-white/10 backdrop-blur-md border border-white/10 rounded-2xl p-3.5 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/25 text-emerald-300 flex items-center justify-center shrink-0">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-slate-300 font-medium">Salários e Recebidos</p>
              <p className="text-sm sm:text-lg font-extrabold text-white tabular-nums truncate">
                {formatBRL(summary.kpis.receitas_mes)}
              </p>
            </div>
          </div>

          <div className="bg-white/10 backdrop-blur-md border border-white/10 rounded-2xl p-3.5 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/25 text-rose-300 flex items-center justify-center shrink-0">
              <TrendingDown className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-slate-300 font-medium">Despesas do Mês</p>
              <p className="text-sm sm:text-lg font-extrabold text-white tabular-nums truncate">
                {formatBRL(summary.kpis.despesas_mes)}
              </p>
            </div>
          </div>
        </div>

        {summary.kpis.despesas_atrasadas > 0 && (
          <div className="relative bg-rose-500/20 border border-rose-400/30 rounded-2xl px-4 py-2.5 flex items-center gap-2 text-xs text-rose-100 font-semibold">
            <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
            <span>Atenção: {formatBRL(summary.kpis.despesas_atrasadas)} em despesas vencidas neste mês.</span>
          </div>
        )}
      </div>

      {/* BOTÕES DE AÇÃO RÁPIDA EM 1 TOQUE */}
      <div className="grid grid-cols-2 gap-3">
        <button
          onClick={() => onQuickAddType('RECEITA')}
          className="group py-4 px-4 bg-white hover:bg-emerald-50/70 border border-emerald-200/90 active:scale-[0.98] rounded-2xl shadow-sm flex items-center justify-center gap-2.5 transition"
        >
          <span className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition">
            <TrendingUp className="w-4 h-4" />
          </span>
          <span className="font-extrabold text-xs sm:text-sm text-emerald-950">+ Salário / Recebido</span>
        </button>

        <button
          onClick={() => onQuickAddType('DESPESA')}
          className="group py-4 px-4 bg-white hover:bg-rose-50/70 border border-rose-200/90 active:scale-[0.98] rounded-2xl shadow-sm flex items-center justify-center gap-2.5 transition"
        >
          <span className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition">
            <TrendingDown className="w-4 h-4" />
          </span>
          <span className="font-extrabold text-xs sm:text-sm text-rose-950">- Nova Despesa</span>
        </button>
      </div>

      {/* ALERTAS DE VENCIMENTO */}
      {dueAlerts.length > 0 && (
        <div className="card-surface p-5 border-amber-200/90 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <span className="w-7 h-7 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                <BellRing className="w-4 h-4" />
              </span>
              Alertas de Vencimento ({dueAlerts.length})
            </h2>
          </div>
          <div className="space-y-2.5">
            {dueAlerts.map(({ tx, alert }) => (
              <div
                key={tx.id}
                className={`p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-2.5 ${
                  alert.level === 'VENCIDO'
                    ? 'bg-rose-50/80 border-rose-200'
                    : alert.level === 'HOJE'
                    ? 'bg-orange-50/80 border-orange-200'
                    : 'bg-amber-50/80 border-amber-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                        alert.level === 'VENCIDO'
                          ? 'bg-rose-600 text-white'
                          : alert.level === 'HOJE'
                          ? 'bg-orange-500 text-white'
                          : 'bg-amber-500 text-white'
                      }`}
                    >
                      {alert.label}
                    </span>
                    <span className="text-[11px] font-bold text-slate-600">
                      {cycleShortLabel(tx.ciclo_pagamento)} • {formatDateBR(tx.data_vencimento || tx.data_competencia)}
                    </span>
                  </div>
                  <p className="font-bold text-slate-900 text-sm mt-1 truncate">
                    {tx.descricao} — <span className="text-rose-700 tabular-nums">{formatBRL(tx.valor)}</span>
                  </p>
                </div>
                {activeWorkspace?.my_role !== 'VISUALIZADOR' && (
                  <button
                    onClick={() => markAsPaid(tx)}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-xl flex items-center gap-1.5 shrink-0 shadow-sm transition"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Marcar Pago
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SEPARAÇÃO QUINZENAL: RECEBIMENTO DIA 01 vs RECEBIMENTO DIA 15 */}
      <div className="space-y-3">
        <h2 className="text-sm sm:text-base font-extrabold text-slate-900 px-1">
          Recebimentos & Contas • Dia 01 e Dia 15
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Card DIA 01 */}
          <div className="card-surface p-5 space-y-4 hover:border-indigo-200 transition">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white font-black text-lg flex items-center justify-center shadow-md shadow-indigo-600/20">
                  01
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 text-base leading-tight">Recebimento Dia 01</h3>
                  <p className="text-xs text-slate-500">1ª Quinzena • Salário & Contas</p>
                </div>
              </div>
              <button
                onClick={() => onQuickAddCycle('DIA_01')}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl flex items-center gap-1 shadow-sm transition"
              >
                <Plus className="w-4 h-4" /> Lançar
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-emerald-50/70 border border-emerald-100 rounded-2xl p-2.5">
                <p className="text-[10px] font-bold text-emerald-700">Recebido</p>
                <p className="text-sm font-black text-emerald-700 tabular-nums mt-0.5">
                  {formatBRL(Number(ciclo01?.receitas_pagas || 0) + Number(ciclo01?.receitas_pendentes || 0))}
                </p>
              </div>
              <div className="bg-rose-50/70 border border-rose-100 rounded-2xl p-2.5">
                <p className="text-[10px] font-bold text-rose-700">Despesas</p>
                <p className="text-sm font-black text-rose-700 tabular-nums mt-0.5">{formatBRL(totalDesp01)}</p>
              </div>
              <div className="bg-indigo-50/70 border border-indigo-100 rounded-2xl p-2.5">
                <p className="text-[10px] font-bold text-indigo-700">Sobra</p>
                <p
                  className={`text-sm font-black tabular-nums mt-0.5 ${
                    Number(ciclo01?.saldo_previsto || 0) >= 0 ? 'text-indigo-800' : 'text-rose-700'
                  }`}
                >
                  {formatBRL(ciclo01?.saldo_previsto || 0)}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-indigo-500 to-violet-600 rounded-full transition-all duration-500"
                  style={{ width: `${pctPago01}%` }}
                />
              </div>
              <div className="flex justify-between text-[11px] text-slate-500 font-semibold">
                <span>Pagas: {formatBRL(ciclo01?.despesas_pagas || 0)} ({pctPago01}%)</span>
                <span>Falta pagar: {formatBRL(Number(ciclo01?.despesas_pendentes || 0) + Number(ciclo01?.despesas_atrasadas || 0))}</span>
              </div>
            </div>

            <button
              onClick={() => onGoToCycleStatement('DIA_01')}
              className="w-full py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-extrabold rounded-xl flex items-center justify-center gap-1 transition"
            >
              Ver movimentações do Dia 01
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Card DIA 15 */}
          <div className="card-surface p-5 space-y-4 hover:border-amber-300 transition">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white font-black text-lg flex items-center justify-center shadow-md shadow-amber-500/25">
                  15
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 text-base leading-tight">Recebimento Dia 15</h3>
                  <p className="text-xs text-slate-500">2ª Quinzena • Adiantamento & Contas</p>
                </div>
              </div>
              <button
                onClick={() => onQuickAddCycle('DIA_15')}
                className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl flex items-center gap-1 shadow-sm transition"
              >
                <Plus className="w-4 h-4" /> Lançar
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-emerald-50/70 border border-emerald-100 rounded-2xl p-2.5">
                <p className="text-[10px] font-bold text-emerald-700">Recebido</p>
                <p className="text-sm font-black text-emerald-700 tabular-nums mt-0.5">
                  {formatBRL(Number(ciclo15?.receitas_pagas || 0) + Number(ciclo15?.receitas_pendentes || 0))}
                </p>
              </div>
              <div className="bg-rose-50/70 border border-rose-100 rounded-2xl p-2.5">
                <p className="text-[10px] font-bold text-rose-700">Despesas</p>
                <p className="text-sm font-black text-rose-700 tabular-nums mt-0.5">{formatBRL(totalDesp15)}</p>
              </div>
              <div className="bg-amber-50/70 border border-amber-100 rounded-2xl p-2.5">
                <p className="text-[10px] font-bold text-amber-800">Sobra</p>
                <p
                  className={`text-sm font-black tabular-nums mt-0.5 ${
                    Number(ciclo15?.saldo_previsto || 0) >= 0 ? 'text-amber-800' : 'text-rose-700'
                  }`}
                >
                  {formatBRL(ciclo15?.saldo_previsto || 0)}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-amber-400 to-orange-500 rounded-full transition-all duration-500"
                  style={{ width: `${pctPago15}%` }}
                />
              </div>
              <div className="flex justify-between text-[11px] text-slate-500 font-semibold">
                <span>Pagas: {formatBRL(ciclo15?.despesas_pagas || 0)} ({pctPago15}%)</span>
                <span>Falta pagar: {formatBRL(Number(ciclo15?.despesas_pendentes || 0) + Number(ciclo15?.despesas_atrasadas || 0))}</span>
              </div>
            </div>

            <button
              onClick={() => onGoToCycleStatement('DIA_15')}
              className="w-full py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-extrabold rounded-xl flex items-center justify-center gap-1 transition"
            >
              Ver movimentações do Dia 15
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* RESUMO POR PESSOA */}
      {summary.byMember.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm sm:text-base font-extrabold text-slate-900 px-1">Resumo por Pessoa</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {summary.byMember.map((m) => (
              <div key={m.member_id} className="card-surface p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-slate-900 text-sm">{m.nome}</span>
                  <span
                    className={`text-sm font-extrabold tabular-nums ${
                      Number(m.saldo) >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {formatBRL(m.saldo)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                  <span>Dia 01: <strong className="text-indigo-700 tabular-nums">{formatBRL(m.despesas_dia_01)}</strong></span>
                  <span>Dia 15: <strong className="text-amber-700 tabular-nums">{formatBRL(m.despesas_dia_15)}</strong></span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* GRÁFICOS */}
      <div className="space-y-3">
        <button
          onClick={() => setShowCharts((v) => !v)}
          className="w-full card-surface px-5 py-3.5 flex items-center justify-between text-sm font-extrabold text-slate-800 hover:border-emerald-200 transition"
        >
          <span className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-emerald-600" />
            Análise Gráfica do Mês
          </span>
          {showCharts ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
        </button>

        {showCharts && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 card-surface p-5">
              <h3 className="font-extrabold text-slate-900 text-sm mb-4">Evolução Mensal (Entradas vs Dia 01 & Dia 15)</h3>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={summary.evolution.map((e) => ({
                      ...e,
                      receitas: Number(e.receitas),
                      despesas_dia_01: Number(e.despesas_dia_01),
                      despesas_dia_15: Number(e.despesas_dia_15),
                    }))}
                  >
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} width={54} tickFormatter={(v) => `R$${v}`} />
                    <Tooltip formatter={(val: any) => formatBRL(val)} contentStyle={{ borderRadius: 14, border: '1px solid #E2E8F0' }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="receitas" name="Entradas" fill="#10B981" radius={[8, 8, 0, 0]} />
                    <Bar dataKey="despesas_dia_01" name="Dia 01" stackId="desp" fill="#4F46E5" />
                    <Bar dataKey="despesas_dia_15" name="Dia 15" stackId="desp" fill="#F59E0B" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card-surface p-5">
              <h3 className="font-extrabold text-slate-900 text-sm mb-4">Para onde foi o dinheiro</h3>
              {summary.byCategory.length === 0 ? (
                <div className="h-60 flex items-center justify-center text-xs text-slate-400">
                  Nenhuma despesa registrada neste mês.
                </div>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={summary.byCategory.map((c) => ({ ...c, total: Number(c.total) }))}
                        dataKey="total"
                        nameKey="nome"
                        innerRadius={48}
                        outerRadius={78}
                        paddingAngle={3}
                      >
                        {summary.byCategory.map((c, idx) => (
                          <Cell key={idx} fill={c.cor || '#64748B'} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: any) => formatBRL(val)} contentStyle={{ borderRadius: 14, border: '1px solid #E2E8F0' }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
