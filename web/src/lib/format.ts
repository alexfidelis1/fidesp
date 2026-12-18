import type { BillingCycle, PaymentMethod, Transaction } from './types';

export function formatBRL(value: number | string | null | undefined): string {
  const num = Number(value || 0);
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(num);
}

export function formatDateBR(isoDate?: string | null): string {
  if (!isoDate) return '-';
  const clean = isoDate.slice(0, 10);
  const [y, m, d] = clean.split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

export function currentYearMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function todayISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export interface DueAlertInfo {
  level: 'PAGO' | 'VENCIDO' | 'HOJE' | 'PROXIMO' | 'NORMAL';
  label: string;
  daysDiff: number;
}

/**
 * Classifica o vencimento da conta:
 * - PAGO
 * - VENCIDO (data < hoje)
 * - HOJE (data == hoje)
 * - PROXIMO (vence em 1 a 3 dias)
 * - NORMAL (vence em 4+ dias)
 */
export function getDueAlert(status: string, isoDate?: string | null): DueAlertInfo {
  if (status === 'PAGO') {
    return { level: 'PAGO', label: 'Pago', daysDiff: 0 };
  }
  if (!isoDate) {
    return { level: 'NORMAL', label: 'Pendente', daysDiff: 99 };
  }
  const clean = isoDate.slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  const dueMs = Date.UTC(y, m - 1, d);
  const now = new Date();
  const todayMs = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((dueMs - todayMs) / 86400000);

  if (diffDays < 0) {
    const abs = Math.abs(diffDays);
    return {
      level: 'VENCIDO',
      label: abs === 1 ? 'Vencido há 1 dia' : `Vencido há ${abs} dias`,
      daysDiff: diffDays,
    };
  }
  if (diffDays === 0) {
    return { level: 'HOJE', label: 'Vence hoje!', daysDiff: 0 };
  }
  if (diffDays <= 3) {
    return {
      level: 'PROXIMO',
      label: diffDays === 1 ? 'Vence amanhã' : `Vence em ${diffDays} dias`,
      daysDiff: diffDays,
    };
  }
  return { level: 'NORMAL', label: 'Pendente', daysDiff: diffDays };
}

export function inferCycleFromDate(isoDate: string): BillingCycle {
  const day = Number(isoDate.slice(8, 10));
  return day < 15 ? 'DIA_01' : 'DIA_15';
}

export function cycleLabel(cycle: BillingCycle): string {
  return cycle === 'DIA_01' ? 'Dia 01 (1ª Quinzena)' : 'Dia 15 (2ª Quinzena)';
}

export function cycleShortLabel(cycle: BillingCycle): string {
  return cycle === 'DIA_01' ? 'Dia 01' : 'Dia 15';
}

export function paymentMethodLabel(method: PaymentMethod): string {
  const map: Record<PaymentMethod, string> = {
    PIX: 'PIX',
    CARTAO_CREDITO: 'Cartão de Crédito',
    CARTAO_DEBITO: 'Cartão de Débito',
    BOLETO: 'Boleto',
    DINHEIRO: 'Dinheiro',
    TRANSFERENCIA: 'Transferência',
    OUTRO: 'Outro',
  };
  return map[method] || method;
}

export function monthLabelPT(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const date = new Date(y, m - 1, 1);
  const str = date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Exportação CSV em UTF-8 com BOM (\uFEFF) e separador ';',
 * 100% compatível com Microsoft Excel e LibreOffice Calc em pt-BR.
 */
export function exportTransactionsToCsv(transactions: Transaction[], filename: string) {
  const headers = [
    'Data Competência',
    'Vencimento',
    'Ciclo',
    'Tipo',
    'Descrição',
    'Valor (R$)',
    'Status',
    'Categoria',
    'Conta',
    'Pago por',
    'Forma de Pagamento',
    'Observações',
  ];

  const escapeCell = (v: unknown) => {
    const s = String(v ?? '').replace(/"/g, '""');
    return `"${s}"`;
  };

  const rows = transactions.map((t) => [
    formatDateBR(t.data_competencia),
    formatDateBR(t.data_vencimento || t.data_competencia),
    cycleLabel(t.ciclo_pagamento),
    t.tipo,
    t.descricao,
    Number(t.valor).toFixed(2).replace('.', ','),
    t.status_efetivo || t.status,
    t.category_nome || '-',
    t.account_nome || '-',
    t.paid_by_nome || '-',
    paymentMethodLabel(t.forma_pagamento),
    t.notes || '',
  ]);

  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCell).join(';'), ...rows.map((r) => r.map(escapeCell).join(';'))].join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
