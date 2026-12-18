import React, { useState } from 'react';
import { Lock, User, ArrowRight, ShieldCheck, CalendarDays, WifiOff, ScanLine, Server } from 'lucide-react';
import { apiFetch, getApiBaseUrl, setApiBaseUrl } from '../lib/api';
import { useApp } from '../contexts/AppContext';

export const LoginPage: React.FC = () => {
  const { loginWithSession } = useApp();
  const [login, setLogin] = useState('');
  const [senha, setSenha] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showServerCfg, setShowServerCfg] = useState(false);
  const [serverUrl, setServerUrl] = useState(() => getApiBaseUrl());
  const [serverSaved, setServerSaved] = useState(false);

  const handleSaveServer = () => {
    setApiBaseUrl(serverUrl);
    setServerSaved(true);
    setTimeout(() => setServerSaved(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ login, senha }),
      });
      await loginWithSession(res.token, res.user);
    } catch (err: any) {
      setError(err.message || 'Usuário ou senha incorretos.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090F1A] flex items-center justify-center p-4 relative overflow-hidden">
      {/* Glow decorativo moderno */}
      <div className="pointer-events-none absolute -top-32 -left-32 w-96 h-96 bg-emerald-500/20 rounded-full blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -right-32 w-96 h-96 bg-teal-500/15 rounded-full blur-3xl" />

      <div className="relative z-10 w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 bg-white rounded-[32px] shadow-2xl overflow-hidden border border-white/10">
        {/* Lado Esquerdo: Identidade Visual Fintech (Desktop) */}
        <div className="hidden md:flex flex-col justify-between p-10 bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 text-white relative overflow-hidden">
          <div className="pointer-events-none absolute -bottom-24 -right-24 w-72 h-72 bg-emerald-500/20 rounded-full blur-3xl" />
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-600 text-slate-950 font-black text-2xl flex items-center justify-center shadow-lg shadow-emerald-500/25">
              F
            </div>
            <div>
              <span className="font-extrabold text-xl tracking-tight">Fidesp</span>
              <span className="block text-[11px] text-emerald-400 font-semibold">Gestão Financeira Pessoal & Grupo</span>
            </div>
          </div>

          <div className="space-y-5 my-8">
            <h2 className="text-3xl font-extrabold leading-tight tracking-tight">
              Suas contas do <span className="text-emerald-400">Dia 01</span> e{' '}
              <span className="text-amber-300">Dia 15</span> sempre no controle.
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Organize salários, boletos, PIX, contas recorrentes e rateios com privacidade total e banco de dados local.
            </p>
            <div className="space-y-2.5 pt-2">
              <div className="flex items-center gap-2.5 text-xs text-slate-200">
                <CalendarDays className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Separação automática Dia 01 / Dia 15 e alertas de vencimento</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-slate-200">
                <ScanLine className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Importação instantânea de Boletos e PIX Copia e Cola</span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-slate-200">
                <WifiOff className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Funciona no celular mesmo com o servidor offline</span>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-400">
            100% Open Source • PostgreSQL Local
          </p>
        </div>

        {/* Lado Direito: Formulário de Acesso */}
        <div className="p-7 sm:p-10 flex flex-col justify-center bg-white">
          <div className="md:hidden text-center mb-6">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white font-black text-3xl flex items-center justify-center shadow-lg shadow-emerald-600/25 mb-3">
              F
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Fidesp</h1>
            <p className="text-xs text-slate-500 mt-0.5">Dia 01 & Dia 15 • Offline-First</p>
          </div>

          <div className="hidden md:block mb-6">
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Acessar sua conta</h1>
            <p className="text-xs text-slate-500 mt-1">Informe seu usuário e senha para entrar no Fidesp.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Usuário ou E-mail</label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Ex.: afsantos"
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 text-sm font-medium bg-slate-50 border border-slate-200 rounded-2xl focus:bg-white focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 outline-none transition"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Senha</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  type="password"
                  required
                  placeholder="Digite sua senha"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 text-sm font-medium bg-slate-50 border border-slate-200 rounded-2xl focus:bg-white focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 outline-none transition"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 active:scale-[0.99] disabled:opacity-50 text-white font-extrabold text-sm rounded-2xl shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 transition"
            >
              <span>{loading ? 'Entrando...' : 'Entrar no Fidesp'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="pt-4 border-t border-slate-100 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  Acesso seguro • Offline-First
                </span>
                <button
                  type="button"
                  onClick={() => setShowServerCfg((v) => !v)}
                  className="inline-flex items-center gap-1 text-slate-500 hover:text-emerald-700 font-semibold transition"
                >
                  <Server className="w-3.5 h-3.5" />
                  Servidor API
                </button>
              </div>

              {showServerCfg && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
                  <label className="block text-[11px] font-bold text-slate-600">
                    URL do servidor Fidesp (deixe vazio para usar o servidor local)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      placeholder="https://seu-tunel.trycloudflare.com"
                      value={serverUrl}
                      onChange={(e) => setServerUrl(e.target.value)}
                      className="flex-1 px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={handleSaveServer}
                      className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition"
                    >
                      {serverSaved ? 'Salvo!' : 'Salvar'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
