export type WorkspaceType = 'PESSOAL' | 'COMPARTILHADO';
export type WorkspaceRole = 'ADMIN' | 'MEMBRO' | 'VISUALIZADOR';
export type TransactionType = 'RECEITA' | 'DESPESA' | 'TRANSFERENCIA';
export type TransactionStatus = 'PAGO' | 'PENDENTE' | 'ATRASADO';
export type BillingCycle = 'DIA_01' | 'DIA_15';
export type PaymentMethod =
  | 'PIX'
  | 'CARTAO_CREDITO'
  | 'CARTAO_DEBITO'
  | 'BOLETO'
  | 'DINHEIRO'
  | 'TRANSFERENCIA'
  | 'OUTRO';
export type RecurrenceType = 'UNICA' | 'SEMANAL' | 'MENSAL' | 'ANUAL' | 'PARCELADA';

export interface UserProfile {
  id: string;
  nome: string;
  username?: string;
  email: string;
  telefone?: string | null;
  avatar_url?: string | null;
  is_master_admin?: boolean;
}

export interface Workspace {
  id: string;
  nome: string;
  tipo: WorkspaceType;
  owner_id: string;
  invite_code: string;
  my_member_id: string;
  my_role: WorkspaceRole;
  my_display_name?: string;
}

export interface WorkspaceMember {
  id: string;
  workspace_id: string;
  user_id: string | null;
  display_name: string;
  role: WorkspaceRole;
  is_active: boolean;
}

export interface Account {
  id: string;
  workspace_id: string;
  nome: string;
  tipo: string;
  saldo_inicial: number;
  saldo_atual?: number;
  cor: string;
  icone: string;
}

export interface Category {
  id: string;
  workspace_id: string;
  parent_id: string | null;
  nome: string;
  tipo: 'RECEITA' | 'DESPESA';
  cor: string;
  icone: string;
}

export interface TransactionSplit {
  id?: string;
  member_id: string;
  member_nome?: string;
  valor_parte: number;
  percentual?: number | null;
  status_acerto?: 'PENDENTE' | 'ACERTADO';
}

export interface Transaction {
  id: string;
  workspace_id: string;
  account_id: string;
  destination_account_id?: string | null;
  category_id?: string | null;
  subcategory_id?: string | null;
  paid_by_member_id: string;
  tipo: TransactionType;
  descricao: string;
  valor: number;
  data_competencia: string;
  data_vencimento?: string | null;
  data_pagamento?: string | null;
  ciclo_pagamento: BillingCycle;
  status: TransactionStatus;
  status_efetivo?: TransactionStatus;
  forma_pagamento: PaymentMethod;
  recorrencia: RecurrenceType;
  installment_index?: number | null;
  installment_total?: number | null;
  attachment_url?: string | null;
  notes?: string | null;
  account_nome?: string;
  category_nome?: string;
  category_cor?: string;
  paid_by_nome?: string;
  splits?: TransactionSplit[];
  _pendingSync?: boolean;
}

export interface CycleSummary {
  ciclo: BillingCycle;
  receitas_pagas: number;
  receitas_pendentes: number;
  despesas_pagas: number;
  despesas_pendentes: number;
  despesas_atrasadas: number;
  saldo_realizado: number;
  saldo_previsto: number;
  qtd_lancamentos: number;
}

export interface DashboardSummary {
  mes: string;
  kpis: {
    saldo_atual: number;
    saldo_previsto: number;
    receitas_mes: number;
    despesas_mes: number;
    despesas_dia_01: number;
    despesas_dia_15: number;
    despesas_atrasadas: number;
  };
  cycles: CycleSummary[];
  evolution: Array<{
    label: string;
    ym: string;
    receitas: number;
    despesas: number;
    despesas_dia_01: number;
    despesas_dia_15: number;
  }>;
  byCategory: Array<{
    nome: string;
    cor: string;
    total: number;
    total_dia_01: number;
    total_dia_15: number;
  }>;
  byMember: Array<{
    member_id: string;
    nome: string;
    receitas: number;
    despesas: number;
    despesas_dia_01: number;
    despesas_dia_15: number;
    saldo: number;
  }>;
}

export interface BudgetItem {
  id: string;
  workspace_id: string;
  category_id: string;
  category_nome: string;
  category_cor: string;
  member_id: string | null;
  member_nome: string | null;
  mes_referencia: string;
  ciclo_pagamento: BillingCycle | null;
  valor_limite: number;
  valor_gasto: number;
  percentual: number;
  alerta: 'OK' | 'ALERTA_80' | 'EXCEDIDO_100';
}

export interface OfflineMutation {
  mutation_id: string;
  entity_type: 'transaction' | 'transaction_delete' | 'transaction_status' | 'split_settle';
  workspace_id: string;
  client_updated_at: string;
  payload: Record<string, any>;
  description_preview: string;
  created_at: string;
  attempts: number;
  last_error?: string;
}
