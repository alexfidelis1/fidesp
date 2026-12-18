import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Search,
  Download,
  Printer,
  CheckCircle2,
  Clock,
  Pencil,
  Trash2,
  Paperclip,
  CloudOff,
  SlidersHorizontal,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { apiFetch, ServerOfflineError } from '../lib/api';
import { getOfflineCache, getPendingMutations, setOfflineCache } from '../lib/offlineDb';
import { syncEngine } from '../lib/syncEngine';
import {
  cycleShortLabel,
  exportTransactionsToCsv,
  formatBRL,
  formatDateBR,
  getDueAlert,
  paymentMethodLabel,
} from '../lib/format';
import type { BillingCycle, Transaction } from '../lib/types';

interface Props {
  initialCycleFilter: '' | BillingCycle;
  onEditTransaction: (tx: Transaction) => void;
}

export const TransactionsPage: React.FC<Props> = ({ initialCycleFilter, onEditTransaction }) => {
  const { activeWorkspace, selectedMonth, selectedMemberId, accounts, categories, members, showToast } = useApp();
  const queryClient = useQueryClient();

  const [cycleFilter, setCycleFilter] = useState<'' | BillingCycle>(initialCycleFilter);
  const [tipoFilter, setTipoFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  React.useEffect(() => {
    setCycleFilter(initialCycleFilter);
  }, [initialCycleFilter]);

  const { data: transactions = [], isLoading } = useQuery<Transaction[]>({
    queryKey: [
      'transactions',
      activeWorkspace?.id,
      selectedMonth,
      selectedMemberId,
      cycleFilter,
      tipoFilter,
      statusFilter,
      accountFilter,
      categoryFilter,
      search,
    ],
    enabled: Boolean(activeWorkspace?.id),
    queryFn: async () => {
      const wsId = activeWorkspace!.id;
      const cacheKey = `txs_${wsId}_${selectedMonth}`;
      let list: Transaction[] = [];

      try {
        const params = new URLSearchParams({ mes: selectedMonth });
        if (cycleFilter) params.set('ciclo', cycleFilter);
        if (tipoFilter) params.set('tipo', tipoFilter);
        if (statusFilter) params.set('status', statusFilter);
        if (selectedMemberId) params.set('memberId', selectedMemberId);
        if (accountFilter) params.set('accountId', accountFilter);
        if (categoryFilter) params.set('categoryId', categoryFilter);
        if (search.trim()) params.set('q', search.trim());

        const res = await apiFetch<{ transactions: Transaction[] }>(
          `/api/workspaces/${wsId}/transactions?${params.toString()}`
        );
        list = res.transactions;
        if (!cycleFilter && !tipoFilter && !statusFilter && !search) {
          await setOfflineCache(cacheKey, list);
        }
      } catch {
        list = (await getOfflineCache<Transaction[]>(cacheKey)) || [];
      }

      const pending = await getPendingMutations();
      const offlineTxs: Transaction[] = pending
        .filter((m) => m.workspace_id === wsId && m.entity_type === 'transaction')
        .map((m) => {
          const p = m.payload;
          return {
            ...p,
            workspace_id: wsId,
            category_nome: categories.find((c) => c.id === p.category_id)?.nome || 'Offline',
            category_cor: categories.find((c) => c.id === p.category_id)?.cor || '#64748B',
            account_nome: accounts.find((a) => a.id === p.account_id)?.nome || '-',
            paid_by_nome: members.find((mb) => mb.id === p.paid_by_member_id)?.display_name || '-',
            _pendingSync: true,
          } as Transaction;
        })
        .filter((t) => {
          if (cycleFilter && t.ciclo_pagamento !== cycleFilter) return false;
          if (tipoFilter && t.tipo !== tipoFilter) return false;
          return !list.some((existing) => existing.id === t.id);
        });

      return [...offlineTxs, ...list];
    },
  });

  const totals = useMemo(() => {
    let despesas01 = 0;
    let despesas15 = 0;
    for (const t of transactions) {
      if (t.tipo === 'DESPESA') {
        if (t.ciclo_pagamento === 'DIA_01') despesas01 += Number(t.valor);
        else despesas15 += Number(t.valor);
      }
    }
    return { despesas01, despesas15, totalDespesas: despesas01 + despesas15 };
  }, [transactions]);

  const togglePaid = async (tx: Transaction) => {
    if (!activeWorkspace) return;
    const nextStatus = tx.status === 'PAGO' ? 'PENDENTE' : 'PAGO';
    try {
      await apiFetch(`/api/workspaces/${activeWorkspace.id}/transactions/${tx.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await queryClient.invalidateQueries();
    } catch (err: any) {
      if (err instanceof ServerOfflineError) {
        await syncEngine.queueOfflineAction(
          'transaction_status',
          activeWorkspace.id,
          { id: tx.id, status: nextStatus },
          `Status -> ${nextStatus}: ${tx.descricao}`
        );
        showToast('Servidor offline: alteração salva na fila local.');
      } else {
        showToast(err.message || 'Erro ao alterar status.');
      }
    }
  };

  const handleDelete = async (tx: Transaction) => {
    if (!activeWorkspace || !confirm(`Excluir "${tx.descricao}"?`)) return;
    try {
      await apiFetch(`/api/workspaces/${activeWorkspace.id}/transactions/${tx.id}`, {
        method: 'DELETE',
      });
      showToast('Lançamento excluído.');
      await queryClient.invalidateQueries();
    } catch (err: any) {
      if (err instanceof ServerOfflineError) {
        await syncEngine.queueOfflineAction(
          'transaction_delete',
          activeWorkspace.id,
          { id: tx.id },
          `Excluir: ${tx.descricao}`
        );
        showToast('Servidor offline: exclusão gravada para sincronizar quando ligar.');
      } else {
        showToast(err.message || 'Sem permissão para excluir.');
      }
    }
  };

  return (
    <div className="space-y-4">
      {/* Abas grandes de separação Dia 01 / Dia 15 (super fáceis de tocar no celular) */}
      <div className="grid grid-cols-3 gap-1.5 bg-white border border-slate-200 p-1.5 rounded-2xl shadow-sm">
        <button
          onClick={() => setCycleFilter('')}
          className={`py-2.5 px-2 rounded-xl text-xs font-extrabold transition flex flex-col items-center ${
            cycleFilter === '' ? 'bg-slate-900 text-white shadow' : 'text-slate-600'
          }`}
        >
          <span>Todos</span>
          <span className={`text-[10px] font-medium mt-0.5 ${cycleFilter === '' ? 'text-slate-300' : 'text-slate-400'}`}>
            {formatBRL(totals.totalDespesas)}
          </span>
        </button>
        <button
          onClick={() => setCycleFilter('DIA_01')}
          className={`py-2.5 px-2 rounded-xl text-xs font-extrabold transition flex flex-col items-center ${
            cycleFilter === 'DIA_01' ? 'bg-indigo-600 text-white shadow' : 'text-indigo-700 bg-indigo-50/50'
          }`}
        >
          <span>Dia 01</span>
          <span className={`text-[10px] font-medium mt-0.5 ${cycleFilter === 'DIA_01' ? 'text-indigo-100' : 'text-indigo-500'}`}>
            {formatBRL(totals.despesas01)}
          </span>
        </button>
        <button
          onClick={() => setCycleFilter('DIA_15')}
          className={`py-2.5 px-2 rounded-xl text-xs font-extrabold transition flex flex-col items-center ${
            cycleFilter === 'DIA_15' ? 'bg-amber-500 text-white shadow' : 'text-amber-800 bg-amber-50/60'
          }`}
        >
          <span>Dia 15</span>
          <span className={`text-[10px] font-medium mt-0.5 ${cycleFilter === 'DIA_15' ? 'text-amber-50' : 'text-amber-600'}`}>
            {formatBRL(totals.despesas15)}
          </span>
        </button>
      </div>

      {/* Busca + Botão Filtros + Exportação */}
      <div className="flex items-center gap-2 no-print">
        <div className="flex-1 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Buscar conta..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl outline-none focus:border-emerald-500"
          />
        </div>
        <button
          onClick={() => setShowFilters((v) => !v)}
          className={`px-3 py-2 text-xs font-bold rounded-xl border flex items-center gap-1.5 ${
            showFilters ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span>Filtros</span>
        </button>
        <button
          onClick={() =>
            exportTransactionsToCsv(
              transactions,
              `fidesp-extrato-${selectedMonth}${cycleFilter ? `-${cycleFilter}` : ''}.csv`
            )
          }
          className="p-2 sm:px-3 bg-white border border-slate-200 text-slate-700 text-xs font-semibold rounded-xl flex items-center gap-1.5"
          title="Exportar CSV (Excel)"
        >
          <Download className="w-4 h-4 text-emerald-600" />
          <span className="hidden sm:inline">CSV</span>
        </button>
        <button
          onClick={() => window.print()}
          className="hidden sm:flex p-2 sm:px-3 bg-white border border-slate-200 text-slate-700 text-xs font-semibold rounded-xl items-center gap-1.5"
        >
          <Printer className="w-4 h-4 text-slate-600" />
          <span>PDF</span>
        </button>
      </div>

      {/* Filtros avançados (recolhíveis no celular!) */}
      {showFilters && (
        <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm grid grid-cols-2 sm:grid-cols-4 gap-2.5 no-print">
          <select
            value={tipoFilter}
            onChange={(e) => setTipoFilter(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-200 rounded-xl bg-white"
          >
            <option value="">Todos os tipos</option>
            <option value="DESPESA">Despesas</option>
            <option value="RECEITA">Receitas</option>
            <option value="TRANSFERENCIA">Transferências</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-200 rounded-xl bg-white"
          >
            <option value="">Todos status</option>
            <option value="PAGO">Pago</option>
            <option value="PENDENTE">Pendente</option>
            <option value="ATRASADO">Atrasado</option>
          </select>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-200 rounded-xl bg-white"
          >
            <option value="">Todas categorias</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-200 rounded-xl bg-white"
          >
            <option value="">Todas contas</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
          </select>
        </div>
      )}

      {isLoading ? (
        <div className="p-8 text-center text-sm text-slate-400">Carregando contas...</div>
      ) : transactions.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          Nenhum lançamento encontrado neste filtro.
        </div>
      ) : (
        <>
          {/* VISUALIZAÇÃO MOBILE EM CARDS (Zero scroll horizontal, super fácil de entender!) */}
          <div className="md:hidden space-y-2.5">
            {transactions.map((tx) => {
              const due = getDueAlert(tx.status, tx.data_vencimento || tx.data_competencia);
              return (
                <div
                  key={tx.id}
                  className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                            tx.ciclo_pagamento === 'DIA_01'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {cycleShortLabel(tx.ciclo_pagamento)}
                        </span>
                        <span className="text-[11px] text-slate-400 font-medium">
                          {formatDateBR(tx.data_vencimento || tx.data_competencia)}
                        </span>
                        {tx._pendingSync && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded text-[10px] font-bold">
                            <CloudOff className="w-3 h-3" /> Offline
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-slate-900 text-sm mt-1 truncate">{tx.descricao}</h3>
                      <p className="text-[11px] text-slate-500 truncate">
                        {tx.category_nome || 'Sem categoria'} • {tx.paid_by_nome}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <p
                        className={`text-base font-black ${
                          tx.tipo === 'RECEITA'
                            ? 'text-emerald-600'
                            : tx.tipo === 'DESPESA'
                            ? 'text-rose-600'
                            : 'text-sky-600'
                        }`}
                      >
                        {tx.tipo === 'RECEITA' ? '+' : tx.tipo === 'DESPESA' ? '-' : ''}
                        {formatBRL(tx.valor)}
                      </p>
                      <p className="text-[10px] text-slate-400">{paymentMethodLabel(tx.forma_pagamento)}</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                    <button
                      onClick={() => togglePaid(tx)}
                      disabled={activeWorkspace?.my_role === 'VISUALIZADOR'}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold ${
                        tx.tipo === 'RECEITA'
                          ? tx.status === 'PAGO'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-sky-100 text-sky-800'
                          : due.level === 'PAGO'
                          ? 'bg-emerald-100 text-emerald-800'
                          : due.level === 'VENCIDO'
                          ? 'bg-rose-600 text-white'
                          : due.level === 'HOJE'
                          ? 'bg-orange-500 text-white'
                          : due.level === 'PROXIMO'
                          ? 'bg-amber-400 text-slate-900'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {tx.status === 'PAGO' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                      {tx.tipo === 'RECEITA'
                        ? tx.status === 'PAGO'
                          ? '✓ Recebido'
                          : 'A Receber • Marcar Recebido'
                        : due.level === 'PAGO'
                        ? '✓ Pago'
                        : `${due.label} • Marcar Pago`}
                    </button>

                    {activeWorkspace?.my_role !== 'VISUALIZADOR' && !tx._pendingSync && (
                      <div className="flex items-center gap-1">
                        {tx.attachment_url && (
                          <a
                            href={tx.attachment_url}
                            target="_blank"
                            rel="noreferrer"
                            className="p-2 text-emerald-600 bg-emerald-50 rounded-xl"
                          >
                            <Paperclip className="w-4 h-4" />
                          </a>
                        )}
                        <button
                          onClick={() => onEditTransaction(tx)}
                          className="p-2 text-slate-500 bg-slate-100 rounded-xl"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(tx)}
                          className="p-2 text-rose-500 bg-rose-50 rounded-xl"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* VISUALIZAÇÃO DESKTOP EM TABELA COMPLETA */}
          <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 text-left">Ciclo / Data</th>
                  <th className="py-3 px-4 text-left">Descrição</th>
                  <th className="py-3 px-4 text-left">Categoria & Conta</th>
                  <th className="py-3 px-4 text-left">Pessoa</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-right">Valor</th>
                  <th className="py-3 px-4 text-right no-print">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.map((tx) => {
                  const due = getDueAlert(tx.status, tx.data_vencimento || tx.data_competencia);
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold mr-2 ${
                            tx.ciclo_pagamento === 'DIA_01'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {cycleShortLabel(tx.ciclo_pagamento)}
                        </span>
                        <span className="text-xs text-slate-600">
                          {formatDateBR(tx.data_vencimento || tx.data_competencia)}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-900">{tx.descricao}</span>
                          {tx._pendingSync && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded text-[10px] font-bold">
                              <CloudOff className="w-3 h-3" /> Offline
                            </span>
                          )}
                          {tx.attachment_url && (
                            <a href={tx.attachment_url} target="_blank" rel="noreferrer" className="text-emerald-600">
                              <Paperclip className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {paymentMethodLabel(tx.forma_pagamento)}
                          {tx.notes ? ` • ${tx.notes}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <span className="text-xs font-medium text-slate-700 block">
                          {tx.category_nome || (tx.tipo === 'TRANSFERENCIA' ? 'Transferência' : 'Sem categoria')}
                        </span>
                        <span className="text-[11px] text-slate-400">{tx.account_nome}</span>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-700">{tx.paid_by_nome}</td>
                      <td className="py-3 px-4 text-center">
                        <button
                          onClick={() => togglePaid(tx)}
                          disabled={activeWorkspace?.my_role === 'VISUALIZADOR'}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold ${
                            tx.tipo === 'RECEITA'
                              ? tx.status === 'PAGO'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-sky-100 text-sky-800'
                              : due.level === 'PAGO'
                              ? 'bg-emerald-100 text-emerald-800'
                              : due.level === 'VENCIDO'
                              ? 'bg-rose-600 text-white'
                              : due.level === 'HOJE'
                              ? 'bg-orange-500 text-white'
                              : due.level === 'PROXIMO'
                              ? 'bg-amber-400 text-slate-900'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {tx.status === 'PAGO' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                          {tx.tipo === 'RECEITA'
                            ? tx.status === 'PAGO'
                              ? 'Recebido'
                              : 'A Receber'
                            : due.level === 'PAGO'
                            ? 'Pago'
                            : `${due.label}`}
                        </button>
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-extrabold whitespace-nowrap ${
                          tx.tipo === 'RECEITA'
                            ? 'text-emerald-600'
                            : tx.tipo === 'DESPESA'
                            ? 'text-rose-600'
                            : 'text-sky-600'
                        }`}
                      >
                        {tx.tipo === 'RECEITA' ? '+' : tx.tipo === 'DESPESA' ? '-' : ''}
                        {formatBRL(tx.valor)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap no-print">
                        {activeWorkspace?.my_role !== 'VISUALIZADOR' && !tx._pendingSync && (
                          <div className="inline-flex gap-1">
                            <button onClick={() => onEditTransaction(tx)} className="p-1.5 text-slate-400 hover:text-indigo-600 rounded-lg">
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button onClick={() => handleDelete(tx)} className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
