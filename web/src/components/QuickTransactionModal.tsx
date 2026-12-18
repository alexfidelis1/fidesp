import React, { useEffect, useMemo, useState } from 'react';
import { X, Users, Paperclip, ChevronDown, ChevronUp, ScanLine, ClipboardPaste } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { apiFetch, ServerOfflineError } from '../lib/api';
import { syncEngine } from '../lib/syncEngine';
import { generateUuid, inferCycleFromDate, todayISO } from '../lib/format';
import { parseBrazilianPaymentCode } from '../lib/brPaymentParser';
import type {
  BillingCycle,
  PaymentMethod,
  RecurrenceType,
  Transaction,
  TransactionStatus,
  TransactionType,
} from '../lib/types';

interface Props {
  open: boolean;
  onClose: () => void;
  editingTx?: Transaction | null;
  defaultCycle?: BillingCycle;
  defaultType?: TransactionType;
  onSaved: () => void;
}

export const QuickTransactionModal: React.FC<Props> = ({
  open,
  onClose,
  editingTx,
  defaultCycle,
  defaultType,
  onSaved,
}) => {
  const { activeWorkspace, members, accounts, categories, showToast } = useApp();

  const [tipo, setTipo] = useState<TransactionType>('DESPESA');
  const [descricao, setDescricao] = useState('');
  const [valorStr, setValorStr] = useState('');
  const [dataCompetencia, setDataCompetencia] = useState(todayISO());
  const [ciclo, setCiclo] = useState<BillingCycle>(defaultCycle || inferCycleFromDate(todayISO()));
  const [status, setStatus] = useState<TransactionStatus>('PAGO');
  const [accountId, setAccountId] = useState('');
  const [destAccountId, setDestAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [paidByMemberId, setPaidByMemberId] = useState('');
  const [formaPagamento, setFormaPagamento] = useState<PaymentMethod>('PIX');
  const [recorrencia, setRecorrencia] = useState<RecurrenceType>('UNICA');
  const [parcelas, setParcelas] = useState(2);
  const [repeticoes, setRepeticoes] = useState(12);
  const [monthMode, setMonthMode] = useState<'ATUAL' | 'PROXIMO'>('ATUAL');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [enableSplit, setEnableSplit] = useState(false);
  const [splitMode, setSplitMode] = useState<'IGUAL' | 'PERCENTUAL' | 'FIXO'>('IGUAL');
  const [selectedSplitMembers, setSelectedSplitMembers] = useState<string[]>([]);
  const [customSplitValues, setCustomSplitValues] = useState<Record<string, string>>({});

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [importCode, setImportCode] = useState('');
  const [importFeedback, setImportFeedback] = useState('');

  const filteredCategories = useMemo(
    () => categories.filter((c) => (tipo === 'RECEITA' ? c.tipo === 'RECEITA' : c.tipo === 'DESPESA')),
    [categories, tipo]
  );

  useEffect(() => {
    if (!open) return;
    setError('');
    setFile(null);
    setImportCode('');
    setImportFeedback('');

    if (editingTx) {
      setShowAdvanced(true);
      setTipo(editingTx.tipo);
      setDescricao(editingTx.descricao);
      setValorStr(String(editingTx.valor).replace('.', ','));
      setDataCompetencia(editingTx.data_competencia.slice(0, 10));
      setCiclo(editingTx.ciclo_pagamento);
      setStatus(editingTx.status);
      setAccountId(editingTx.account_id);
      setDestAccountId(editingTx.destination_account_id || '');
      setCategoryId(editingTx.category_id || '');
      setPaidByMemberId(editingTx.paid_by_member_id);
      setFormaPagamento(editingTx.forma_pagamento);
      setRecorrencia(editingTx.recorrencia || 'UNICA');
      setNotes(editingTx.notes || '');
      if (editingTx.splits && editingTx.splits.length > 0) {
        setEnableSplit(true);
        setSelectedSplitMembers(editingTx.splits.map((s) => s.member_id));
      } else {
        setEnableSplit(false);
        setSelectedSplitMembers(members.map((m) => m.id));
      }
    } else {
      const today = todayISO();
      const initType = defaultType || 'DESPESA';
      setShowAdvanced(false);
      setTipo(initType);
      setDescricao('');
      setValorStr('');
      setDataCompetencia(today);
      setCiclo(defaultCycle || inferCycleFromDate(today));
      setStatus('PAGO');
      setAccountId(accounts[0]?.id || '');
      setDestAccountId(accounts[1]?.id || '');
      const defaultCat = categories.find((c) => c.tipo === (initType === 'RECEITA' ? 'RECEITA' : 'DESPESA'));
      setCategoryId(defaultCat?.id || '');
      setPaidByMemberId(activeWorkspace?.my_member_id || members[0]?.id || '');
      setFormaPagamento('PIX');
      setRecorrencia('UNICA');
      setParcelas(2);
      setRepeticoes(12);
      setMonthMode('ATUAL');
      setNotes('');
      setEnableSplit(false);
      setSplitMode('IGUAL');
      setSelectedSplitMembers(members.map((m) => m.id));
      setCustomSplitValues({});
    }
  }, [open, editingTx, defaultCycle, defaultType, accounts, categories, members, activeWorkspace?.my_member_id]);

  useEffect(() => {
    if (!open || editingTx) return;
    if (tipo === 'TRANSFERENCIA') {
      setCategoryId('');
      setShowAdvanced(true);
      return;
    }
    const valid = filteredCategories.some((c) => c.id === categoryId);
    if (!valid && filteredCategories[0]) {
      setCategoryId(filteredCategories[0].id);
    }
  }, [tipo, filteredCategories, categoryId, open, editingTx]);

  if (!open || !activeWorkspace) return null;

  const parseValor = () => Number(valorStr.replace(/\./g, '').replace(',', '.').trim());

  const buildSplits = (valor: number) => {
    if (!enableSplit || tipo !== 'DESPESA' || selectedSplitMembers.length === 0) return [];
    if (splitMode === 'IGUAL') {
      const n = selectedSplitMembers.length;
      const base = Math.floor((valor / n) * 100) / 100;
      const resto = Number((valor - base * n).toFixed(2));
      return selectedSplitMembers.map((mid, idx) => ({
        member_id: mid,
        valor_parte: idx === 0 ? Number((base + resto).toFixed(2)) : base,
        percentual: Number((100 / n).toFixed(2)),
      }));
    }
    if (splitMode === 'PERCENTUAL') {
      return selectedSplitMembers.map((mid) => {
        const pct = Number((customSplitValues[mid] || '0').replace(',', '.'));
        return {
          member_id: mid,
          valor_parte: Number(((valor * pct) / 100).toFixed(2)),
          percentual: pct,
        };
      });
    }
    return selectedSplitMembers.map((mid) => {
      const fixedVal = Number((customSplitValues[mid] || '0').replace(',', '.'));
      return {
        member_id: mid,
        valor_parte: Number(fixedVal.toFixed(2)),
        percentual: valor > 0 ? Number(((fixedVal / valor) * 100).toFixed(2)) : 0,
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const valor = parseValor();
    if (!valor || valor <= 0 || Number.isNaN(valor)) {
      setError('Digite um valor maior que zero.');
      return;
    }
    if (!descricao.trim()) {
      setError('Digite uma descrição (ex.: Mercado, Luz, Aluguel).');
      return;
    }

    const splits = buildSplits(valor);
    const txId = editingTx?.id || generateUuid();

    const payload = {
      id: txId,
      account_id: accountId || accounts[0]?.id,
      destination_account_id: tipo === 'TRANSFERENCIA' ? destAccountId || null : null,
      category_id: tipo === 'TRANSFERENCIA' ? null : categoryId || null,
      paid_by_member_id: paidByMemberId || activeWorkspace.my_member_id,
      tipo,
      descricao: descricao.trim(),
      valor,
      data_competencia: dataCompetencia,
      data_vencimento: dataCompetencia,
      ciclo_pagamento: ciclo,
      status,
      forma_pagamento: formaPagamento,
      recorrencia,
      installment_total: recorrencia === 'PARCELADA' ? parcelas : null,
      repeticoes:
        recorrencia === 'MENSAL' || recorrencia === 'SEMANAL' || recorrencia === 'ANUAL'
          ? repeticoes
          : null,
      notes: notes.trim() || null,
      splits,
    };

    setSubmitting(true);
    try {
      if (editingTx) {
        await apiFetch(`/api/workspaces/${activeWorkspace.id}/transactions/${editingTx.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        const res = await apiFetch(`/api/workspaces/${activeWorkspace.id}/transactions`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        const savedId = res.transaction?.id || txId;
        if (file && savedId) {
          const fd = new FormData();
          fd.append('file', file);
          await apiFetch(`/api/workspaces/${activeWorkspace.id}/transactions/${savedId}/attachment`, {
            method: 'POST',
            body: fd,
          }).catch(() => {});
        }
      }
      showToast(editingTx ? 'Lançamento atualizado!' : 'Salvo com sucesso!');
      onSaved();
      onClose();
    } catch (err: any) {
      if (err instanceof ServerOfflineError) {
        await syncEngine.queueOfflineAction(
          'transaction',
          activeWorkspace.id,
          payload,
          `${tipo}: ${descricao.trim()} (R$ ${valor.toFixed(2).replace('.', ',')}) • ${ciclo === 'DIA_01' ? 'Dia 01' : 'Dia 15'}`
        );
        showToast('Servidor offline: salvo no celular! Subirá automaticamente ao ligar.');
        onSaved();
        onClose();
      } else {
        setError(err.message || 'Erro ao salvar.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const toggleSplitMember = (id: string) => {
    setSelectedSplitMembers((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectMonthMode = (mode: 'ATUAL' | 'PROXIMO', targetCycle: BillingCycle = ciclo) => {
    setMonthMode(mode);
    const now = new Date();
    const targetDay = targetCycle === 'DIA_01' ? 1 : 15;
    if (mode === 'PROXIMO') {
      const next = new Date(now.getFullYear(), now.getMonth() + 1, targetDay);
      const iso = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
      setDataCompetencia(iso);
      setStatus('PENDENTE');
    } else {
      setDataCompetencia(todayISO());
    }
  };

  const applyPaymentCode = (rawText: string) => {
    setImportCode(rawText);
    setImportFeedback('');
    const parsed = parseBrazilianPaymentCode(rawText);
    if (!parsed) {
      if (rawText.trim().length > 15) {
        setImportFeedback('Código não reconhecido. Cole a linha digitável (47/48 dígitos) ou PIX Copia e Cola (000201...).');
      }
      return;
    }
    setTipo('DESPESA');
    setDescricao(parsed.descricao);
    if (parsed.valor !== null) {
      setValorStr(parsed.valor.toFixed(2).replace('.', ','));
    }
    if (parsed.dataVencimento) {
      setDataCompetencia(parsed.dataVencimento);
      setCiclo(parsed.cicloPagamento || inferCycleFromDate(parsed.dataVencimento));
    }
    setFormaPagamento(parsed.formaPagamento);
    setStatus(parsed.vencido ? 'ATRASADO' : 'PENDENTE');
    setNotes(parsed.codigoOriginal);
    const vencBr = parsed.dataVencimento
      ? parsed.dataVencimento.split('-').reverse().join('/')
      : 'Sem vencimento no código';
    setImportFeedback(
      `${parsed.kind === 'PIX' ? 'PIX lido' : 'Boleto conferido'} (${parsed.digitoValido ? '✓ válido' : '⚠ confira dígitos'}) • ` +
        `${parsed.detalhe} • Valor: ${parsed.valor ? `R$ ${parsed.valor.toFixed(2).replace('.', ',')}` : 'A informar'} • ` +
        `Venc.: ${vencBr}${parsed.vencido ? ' (VENCIDO)' : ''}`
    );
  };

  const handlePasteCode = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) applyPaymentCode(text);
    } catch {
      setImportFeedback('Cole o código manualmente no campo abaixo.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4">
      <div className="bg-white w-full md:max-w-lg rounded-t-3xl md:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h2 className="font-extrabold text-slate-900 text-base">
            {editingTx ? 'Editar Conta' : 'Novo Lançamento Rápido'}
          </h2>
          <button onClick={onClose} className="p-1.5 hover:bg-slate-100 rounded-xl text-slate-500">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold rounded-xl">
              {error}
            </div>
          )}

          {/* Leitor Grátis de Boleto (47/48 dígitos) ou PIX Copia e Cola (somente para Despesas) */}
          {!editingTx && tipo === 'DESPESA' && (
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-emerald-900 flex items-center gap-1.5">
                  <ScanLine className="w-4 h-4 text-emerald-600" />
                  Importar Boleto ou PIX Copia e Cola
                </span>
                <button
                  type="button"
                  onClick={handlePasteCode}
                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg flex items-center gap-1"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" /> Colar
                </button>
              </div>
              <input
                type="text"
                placeholder="Cole aqui a linha digitável do boleto ou código PIX (000201...)..."
                value={importCode}
                onChange={(e) => applyPaymentCode(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-emerald-200 rounded-xl outline-none focus:border-emerald-500 font-mono"
              />
              {importFeedback && (
                <p className="text-[11px] font-semibold text-emerald-800">{importFeedback}</p>
              )}
            </div>
          )}

          {/* 1. Tipo */}
          <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-2xl">
            {(['DESPESA', 'RECEITA', 'TRANSFERENCIA'] as TransactionType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTipo(t)}
                className={`py-2.5 text-xs font-extrabold rounded-xl transition ${
                  tipo === t
                    ? t === 'DESPESA'
                      ? 'bg-rose-600 text-white shadow'
                      : t === 'RECEITA'
                      ? 'bg-emerald-600 text-white shadow'
                      : 'bg-sky-600 text-white shadow'
                    : 'text-slate-600'
                }`}
              >
                {t === 'DESPESA' ? 'Despesa' : t === 'RECEITA' ? 'Receita' : 'Transf.'}
              </button>
            ))}
          </div>

          {/* 2. Valor Grande + Descrição */}
          <div className="space-y-3">
            <div className="bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 flex items-center gap-2">
              <span className="text-lg font-extrabold text-slate-400">R$</span>
              <input
                type="text"
                inputMode="decimal"
                placeholder="0,00"
                autoFocus
                value={valorStr}
                onChange={(e) => setValorStr(e.target.value)}
                className="w-full bg-transparent text-3xl font-black text-slate-900 outline-none"
              />
            </div>

            <input
              type="text"
              placeholder="O que é? (ex.: Mercado, Aluguel, Luz, Salário...)"
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              className="w-full px-4 py-3 text-sm font-medium border border-slate-300 rounded-2xl focus:ring-2 focus:ring-emerald-500 outline-none"
            />
          </div>

          {/* 3. Escolha rápida: Dia 01 ou Dia 15 + Mês Atual / Próximo Mês */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setCiclo('DIA_01');
                if (monthMode === 'PROXIMO') selectMonthMode('PROXIMO', 'DIA_01');
              }}
              className={`py-3 px-3 rounded-2xl border-2 text-sm font-extrabold transition ${
                ciclo === 'DIA_01'
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow'
                  : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              {tipo === 'RECEITA' ? 'Recebimento Dia 01' : 'Pagar c/ Dia 01'}
              <span className={`block text-[10px] font-medium ${ciclo === 'DIA_01' ? 'text-indigo-100' : 'text-slate-400'}`}>
                1ª Quinzena (Salário)
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCiclo('DIA_15');
                if (monthMode === 'PROXIMO') selectMonthMode('PROXIMO', 'DIA_15');
              }}
              className={`py-3 px-3 rounded-2xl border-2 text-sm font-extrabold transition ${
                ciclo === 'DIA_15'
                  ? 'bg-amber-500 text-white border-amber-500 shadow'
                  : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              {tipo === 'RECEITA' ? 'Recebimento Dia 15' : 'Pagar c/ Dia 15'}
              <span className={`block text-[10px] font-medium ${ciclo === 'DIA_15' ? 'text-amber-50' : 'text-slate-400'}`}>
                2ª Quinzena (Adiant.)
              </span>
            </button>
          </div>

          {/* Atalho: Mês Atual vs Próximo Mês + Recorrência */}
          {!editingTx && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => selectMonthMode('ATUAL')}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                    monthMode === 'ATUAL'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  Mês Atual
                </button>
                <button
                  type="button"
                  onClick={() => selectMonthMode('PROXIMO')}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                    monthMode === 'PROXIMO'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-emerald-700 border-emerald-200'
                  }`}
                >
                  + Próximo Mês ({ciclo === 'DIA_01' ? 'Dia 01' : 'Dia 15'})
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 items-center">
                <select
                  value={recorrencia}
                  onChange={(e) => {
                    const val = e.target.value as RecurrenceType;
                    setRecorrencia(val);
                    if (val === 'MENSAL') setRepeticoes(12);
                    if (val === 'SEMANAL') setRepeticoes(12);
                    if (val === 'ANUAL') setRepeticoes(3);
                  }}
                  className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-xl bg-white"
                >
                  <option value="UNICA">Conta única</option>
                  <option value="MENSAL">🔁 Recorrente Mensal</option>
                  <option value="PARCELADA">💳 Parcelada (ex: 6x)</option>
                  <option value="SEMANAL">🔁 Recorrente Semanal</option>
                  <option value="ANUAL">🔁 Recorrente Anual</option>
                </select>

                {recorrencia === 'PARCELADA' ? (
                  <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5">
                    <span className="text-[11px] font-bold text-amber-900">Parcelas:</span>
                    <input
                      type="number"
                      min={2}
                      max={120}
                      value={parcelas}
                      onChange={(e) => setParcelas(Math.max(2, Number(e.target.value)))}
                      className="w-14 text-xs font-extrabold text-center bg-white border border-amber-300 rounded-lg py-0.5"
                    />
                  </div>
                ) : recorrencia !== 'UNICA' ? (
                  <div className="flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 rounded-xl px-2.5 py-1.5">
                    <span className="text-[11px] font-bold text-emerald-900">Repetir:</span>
                    <input
                      type="number"
                      min={2}
                      max={60}
                      value={repeticoes}
                      onChange={(e) => setRepeticoes(Math.max(2, Math.min(60, Number(e.target.value))))}
                      className="w-14 text-xs font-extrabold text-center bg-white border border-emerald-300 rounded-lg py-0.5"
                    />
                    <span className="text-[10px] text-emerald-700 font-semibold">
                      {recorrencia === 'MENSAL' ? 'meses' : recorrencia === 'SEMANAL' ? 'sem.' : 'anos'}
                    </span>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400 px-1">
                    Data: <strong className="text-slate-600">{dataCompetencia.split('-').reverse().join('/')}</strong>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Vencimento/Data + Situação + Categoria bem visíveis */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                {tipo === 'RECEITA' ? 'Data do Recebimento' : 'Vencimento'}
              </label>
              <input
                type="date"
                value={dataCompetencia}
                onChange={(e) => {
                  setDataCompetencia(e.target.value);
                  setCiclo(inferCycleFromDate(e.target.value));
                }}
                className="w-full px-3 py-2 text-xs font-semibold border border-slate-300 rounded-xl bg-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Situação</label>
              <select
                value={tipo === 'RECEITA' && status === 'ATRASADO' ? 'PENDENTE' : status}
                onChange={(e) => setStatus(e.target.value as TransactionStatus)}
                className="w-full px-3 py-2 text-xs font-semibold border border-slate-300 rounded-xl bg-white"
              >
                {tipo === 'RECEITA' ? (
                  <>
                    <option value="PAGO">✓ Recebido</option>
                    <option value="PENDENTE">⏳ A Receber</option>
                  </>
                ) : (
                  <>
                    <option value="PAGO">✓ Já está Pago</option>
                    <option value="PENDENTE">⏳ Pendente</option>
                    <option value="ATRASADO">⚠ Atrasado</option>
                  </>
                )}
              </select>
            </div>

            {tipo !== 'TRANSFERENCIA' && (
              <div className="col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Categoria</label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs font-semibold border border-slate-300 rounded-xl bg-white"
                >
                  {filteredCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Botão expansível para opções avançadas (mantém o celular limpo!) */}
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="w-full py-2 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 flex items-center justify-between"
          >
            <span>Compartilhar com outro usuário, Data, Conta ou Foto</span>
            {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showAdvanced && (
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Data</label>
                  <input
                    type="date"
                    value={dataCompetencia}
                    onChange={(e) => {
                      setDataCompetencia(e.target.value);
                      setCiclo(inferCycleFromDate(e.target.value));
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Conta</label>
                  <select
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.nome}</option>
                    ))}
                  </select>
                </div>

                {tipo === 'TRANSFERENCIA' && (
                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">Conta de Destino</label>
                    <select
                      value={destAccountId}
                      onChange={(e) => setDestAccountId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
                    >
                      {accounts.filter((a) => a.id !== accountId).map((a) => (
                        <option key={a.id} value={a.id}>{a.nome}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Pessoa</label>
                  <select
                    value={paidByMemberId}
                    onChange={(e) => setPaidByMemberId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>{m.display_name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Pagamento</label>
                  <select
                    value={formaPagamento}
                    onChange={(e) => setFormaPagamento(e.target.value as PaymentMethod)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="PIX">PIX</option>
                    <option value="CARTAO_CREDITO">Cartão Crédito</option>
                    <option value="CARTAO_DEBITO">Cartão Débito</option>
                    <option value="BOLETO">Boleto</option>
                    <option value="DINHEIRO">Dinheiro</option>
                    <option value="TRANSFERENCIA">Transferência</option>
                  </select>
                </div>
              </div>

              {!editingTx && (
                <div className="grid grid-cols-2 gap-2.5 items-center">
                  <select
                    value={recorrencia}
                    onChange={(e) => setRecorrencia(e.target.value as RecurrenceType)}
                    className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="UNICA">Lançamento único</option>
                    <option value="MENSAL">Mensal</option>
                    <option value="PARCELADA">Parcelado</option>
                    <option value="SEMANAL">Semanal</option>
                    <option value="ANUAL">Anual</option>
                  </select>
                  {recorrencia === 'PARCELADA' && (
                    <input
                      type="number"
                      min={2}
                      max={120}
                      value={parcelas}
                      onChange={(e) => setParcelas(Math.max(2, Number(e.target.value)))}
                      placeholder="Nº parcelas"
                      className="px-3 py-2 text-xs font-bold border border-amber-300 rounded-xl bg-amber-50"
                    />
                  )}
                </div>
              )}

              {tipo === 'DESPESA' && members.length > 1 && (
                <div className="border border-slate-200 rounded-xl p-3 space-y-2.5">
                  <label className="flex items-center justify-between text-xs font-bold text-slate-700 cursor-pointer">
                    <span className="flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-emerald-600" /> Dividir despesa entre pessoas
                    </span>
                    <input
                      type="checkbox"
                      checked={enableSplit}
                      onChange={(e) => setEnableSplit(e.target.checked)}
                      className="w-4 h-4 accent-emerald-600"
                    />
                  </label>
                  {enableSplit && (
                    <div className="space-y-2 pt-1">
                      <div className="flex gap-1">
                        {(['IGUAL', 'PERCENTUAL', 'FIXO'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setSplitMode(m)}
                            className={`flex-1 py-1 text-[11px] font-bold rounded-lg border ${
                              splitMode === m ? 'bg-emerald-50 border-emerald-500 text-emerald-700' : 'border-slate-200 text-slate-600'
                            }`}
                          >
                            {m === 'IGUAL' ? 'Igual' : m === 'PERCENTUAL' ? '%' : 'R$'}
                          </button>
                        ))}
                      </div>
                      {members.map((m) => {
                        const checked = selectedSplitMembers.includes(m.id);
                        return (
                          <div key={m.id} className="flex items-center justify-between text-xs">
                            <label className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleSplitMember(m.id)}
                                className="accent-emerald-600"
                              />
                              <span>{m.display_name}</span>
                            </label>
                            {checked && splitMode !== 'IGUAL' && (
                              <input
                                type="text"
                                inputMode="decimal"
                                placeholder={splitMode === 'PERCENTUAL' ? '%' : 'R$'}
                                value={customSplitValues[m.id] || ''}
                                onChange={(e) =>
                                  setCustomSplitValues((prev) => ({ ...prev, [m.id]: e.target.value }))
                                }
                                className="w-20 px-2 py-1 border border-slate-300 rounded-lg text-right"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  placeholder="Observação..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-xl"
                />
                {!editingTx && (
                  <label className="flex items-center gap-1.5 px-3 py-2 text-xs border border-dashed border-slate-300 rounded-xl cursor-pointer text-slate-600 truncate">
                    <Paperclip className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{file ? file.name : 'Foto/Cupom'}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={(e) => setFile(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
            </div>
          )}

          {/* Botão Salvar Grande */}
          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 bg-emerald-600 active:bg-emerald-700 disabled:opacity-50 text-white font-extrabold text-sm rounded-2xl shadow-lg shadow-emerald-600/20 transition"
          >
            {submitting ? 'Salvando...' : editingTx ? 'Salvar Alterações' : 'Salvar Lançamento'}
          </button>
        </form>
      </div>
    </div>
  );
};
