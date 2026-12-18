import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useApp } from './contexts/AppContext';
import { LoginPage } from './pages/LoginPage';
import { Layout, type PageKey } from './components/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { SplitsPage } from './pages/SplitsPage';
import { BudgetsPage } from './pages/BudgetsPage';
import { SettingsPage } from './pages/SettingsPage';
import { QuickTransactionModal } from './components/QuickTransactionModal';
import type { BillingCycle, Transaction, TransactionType } from './lib/types';

export const App: React.FC = () => {
  const { user } = useApp();
  const queryClient = useQueryClient();

  const [page, setPage] = useState<PageKey>('dashboard');
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [modalDefaultCycle, setModalDefaultCycle] = useState<BillingCycle | undefined>(undefined);
  const [modalDefaultType, setModalDefaultType] = useState<TransactionType>('DESPESA');
  const [statementCycleFilter, setStatementCycleFilter] = useState<'' | BillingCycle>('');

  if (!user) {
    return <LoginPage />;
  }

  const openQuickAdd = (cycle?: BillingCycle, type: TransactionType = 'DESPESA') => {
    setEditingTx(null);
    setModalDefaultCycle(cycle);
    setModalDefaultType(type);
    setQuickModalOpen(true);
  };

  const openEdit = (tx: Transaction) => {
    setEditingTx(tx);
    setModalDefaultCycle(tx.ciclo_pagamento);
    setModalDefaultType(tx.tipo);
    setQuickModalOpen(true);
  };

  return (
    <Layout
      activePage={page}
      onNavigate={(p) => {
        if (p !== 'transactions') setStatementCycleFilter('');
        setPage(p);
      }}
      onOpenQuickAdd={() => openQuickAdd()}
    >
      {page === 'dashboard' && (
        <DashboardPage
          onQuickAddCycle={(cycle) => openQuickAdd(cycle, 'DESPESA')}
          onQuickAddType={(type) => openQuickAdd(undefined, type)}
          onGoToCycleStatement={(cycle) => {
            setStatementCycleFilter(cycle);
            setPage('transactions');
          }}
        />
      )}
      {page === 'transactions' && (
        <TransactionsPage
          initialCycleFilter={statementCycleFilter}
          onEditTransaction={openEdit}
        />
      )}
      {page === 'splits' && <SplitsPage />}
      {page === 'budgets' && <BudgetsPage />}
      {page === 'settings' && <SettingsPage />}

      <QuickTransactionModal
        open={quickModalOpen}
        onClose={() => setQuickModalOpen(false)}
        editingTx={editingTx}
        defaultCycle={modalDefaultCycle}
        defaultType={modalDefaultType}
        onSaved={() => void queryClient.invalidateQueries()}
      />
    </Layout>
  );
};

export default App;
