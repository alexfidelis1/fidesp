import React, { useEffect, useState } from 'react';
import {
  Lock,
  User,
  ArrowRight,
  ShieldCheck,
  CalendarDays,
  WifiOff,
  ScanLine,
  Server,
  UserPlus,
  Mail,
  Smartphone,
  CheckCircle2,
} from 'lucide-react';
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

  // Fluxo de auto-cadastro via link (?convite=TOKEN)
  const [inviteToken, setInviteToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('convite');
  });
  const [inviteInfo, setInviteInfo] = useState<{ observacao?: string | null; espaco_nome?: string | null } | null>(null);
  const [inviteError, setInviteError] = useState('');
  const [regNome, setRegNome] = useState('');
  const [regUser, setRegUser] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regSenha, setRegSenha] = useState('');
  const [regSuccess, setRegSuccess] = useState('');

  useEffect(() => {
    if (!inviteToken) return;
    apiFetch<{ invite: { observacao?: string | null; espaco_nome?: string | null } }>(`/api/auth/invite/${inviteToken}`)
      .then((res) => setInviteInfo(res.invite))
      .catch((err: any) => setInviteError(err.message || 'Link de cadastro inválido ou expirado.'));
  }, [inviteToken]);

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

  const handleInviteRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteToken) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>(`/api/auth/register-invite/${inviteToken}`, {
        method: 'POST',
        body: JSON.stringify({
          nome: regNome,
          username: regUser,
          email: regEmail,
          telefone: regPhone || null,
          senha: regSenha,
        }),
      });
      setRegSuccess(
        res.message || 'Cadastro enviado! Aguarde o administrador ajustar seu perfil e liberar o acesso.'
      );
    } catch (err: any) {
      setError(err.message || 'Erro ao enviar cadastro.');
    } finally {
      setLoading(false);
    }
  };

  const exitInviteMode = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('convite');
    window.history.replaceState({}, '', url.toString());
    setInviteToken(null);
    setInviteError('');
    setRegSuccess('');
    setError('');
  };

  return (
    <div className="min-h-screen bg-[#090F1A] flex items-center justify-center p-4 relative overflow-hidden">
      {/* Glow decorativo moderno */}
      <div className="pointer-events-none absolute -top-32 -left-32 w-96 h-96 bg-emerald-500/20 rounded-full blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -right-32 w-96 h-96 bg-teal-500/15 rounded-full blur-3xl" />

      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 bg-white/5 backdrop-blur-xl border border-white/10 rounded-[32px] overflow-hidden shadow-2xl relative z-10">
        {/* Painel Esquerdo — Marca & Proposta de Valor */}
        <div className="hidden lg:flex lg:col-span-6 flex-col justify-between p-10 bg-gradient-to-br from-slate-900 via-[#0C1B2A] to-emerald-950 text-white">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center font-black text-xl text-slate-950 shadow-lg shadow-emerald-500/30">
              F
            </div>
            <div>
              <p className="text-xl font-extrabold tracking-tight">Fidesp</p>
              <p className="text-[11px] text-emerald-300/80 font-medium">Gestão Financeira Inteligente</p>
            </div>
          </div>

          <div className="space-y-6 my-8">
            <h2 className="text-3xl font-extrabold leading-tight tracking-tight">
              Suas finanças claras, rápidas e sob controle.
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Organize seus recebimentos do Dia 01 e Dia 15, leia boletos e PIX em segundos e acompanhe vencimentos mesmo sem internet.
            </p>

            <div className="space-y-3 pt-2">
              <div className="flex items-center gap-3 text-xs text-slate-200">
                <span className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center text-emerald-400">
                  <CalendarDays className="w-4 h-4" />
                </span>
                <span>Recebimentos e contas separados por Dia 01 e Dia 15</span>
              </div>
              <div className="flex items-center gap-3 text-xs text-slate-200">
                <span className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center text-emerald-400">
                  <ScanLine className="w-4 h-4" />
                </span>
                <span>Leitura automática de Boletos e PIX Copia e Cola</span>
              </div>
              <div className="flex items-center gap-3 text-xs text-slate-200">
                <span className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center text-emerald-400">
                  <WifiOff className="w-4 h-4" />
                </span>
                <span>100% Offline-First com sincronização automática</span>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-400">
            Privacidade total • Dados sob seu controle
          </p>
        </div>

        {/* Painel Direito — Login OU Auto-Cadastro por Link */}
        <div className="lg:col-span-6 bg-white p-7 sm:p-10 flex flex-col justify-center">
          <div className="lg:hidden flex items-center gap-3 mb-6">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center font-black text-xl text-white shadow-lg shadow-emerald-500/25">
              F
            </div>
            <div>
              <p className="text-xl font-extrabold text-slate-900 tracking-tight leading-none">Fidesp</p>
              <p className="text-xs text-slate-500 mt-0.5">Gestão Financeira Inteligente</p>
            </div>
          </div>

          {inviteToken ? (
            <div className="space-y-4">
              <div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-extrabold mb-2">
                  <UserPlus className="w-3.5 h-3.5" /> Cadastro por Convite
                </span>
                <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Criar seu cadastro</h1>
                <p className="text-xs text-slate-500 mt-1">
                  {inviteInfo?.observacao
                    ? `${inviteInfo.observacao} • Após enviar, o administrador ajustará seu perfil e liberará o acesso.`
                    : 'Preencha seus dados. Após enviar, o administrador ajustará seu perfil e liberará seu acesso.'}
                </p>
              </div>

              {inviteError ? (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold space-y-3">
                  <p>{inviteError}</p>
                  <button
                    type="button"
                    onClick={exitInviteMode}
                    className="px-4 py-2 bg-slate-900 text-white rounded-xl font-bold"
                  >
                    Ir para tela de login
                  </button>
                </div>
              ) : regSuccess ? (
                <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-3">
                  <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                  <p className="text-sm font-extrabold text-emerald-900">Cadastro enviado com sucesso!</p>
                  <p className="text-xs text-emerald-800 leading-relaxed">{regSuccess}</p>
                  <button
                    type="button"
                    onClick={exitInviteMode}
                    className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-xl"
                  >
                    Voltar para o Login
                  </button>
                </div>
              ) : (
                <form onSubmit={handleInviteRegister} className="space-y-3">
                  {error && (
                    <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                      {error}
                    </div>
                  )}

                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      type="text"
                      required
                      placeholder="Seu nome completo"
                      value={regNome}
                      onChange={(e) => setRegNome(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 text-sm bg-slate-50 border border-slate-200 rounded-2xl focus:bg-white focus:border-emerald-500 outline-none"
                    />
                  </div>

                  <div className="relative">
                    <UserPlus className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      type="text"
                      required
                      placeholder="Escolha um usuário (ex: joao.silva)"
                      value={regUser}
                      onChange={(e) => setRegUser(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 text-sm bg-slate-50 border border-slate-200 rounded-2xl focus:bg-white focus:border-emerald-500 outline-none"
                    />
                  </div>

                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      type="email"
                      required
                      placeholder="Seu e-mail"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 text-sm bg-slate-50 border border-slate-200 rounded-2xl focus:bg-white focus:border-emerald-500 outline-none"
                    />
                  </div>

                  <div className="relative">
                    <Smartphone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      type="tel"
                      placeholder="WhatsApp / Celular (com DDD)"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 text-sm bg-slate-50 border border-slate-200 rounded-2xl focus:bg-white focus:border-emerald-500 outline-none"
                    />
                  </div>

                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                    <input
                      type="password"
                      required
                      placeholder="Crie uma senha (mín. 6 caracteres)"
                      value={regSenha}
                      onChange={(e) => setRegSenha(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 text-sm bg-slate-50 border border-slate-200 rounded-2xl focus:bg-white focus:border-emerald-500 outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 disabled:opacity-50 text-white font-extrabold text-sm rounded-2xl shadow-lg flex items-center justify-center gap-2 transition"
                  >
                    <span>{loading ? 'Enviando cadastro...' : 'Enviar Cadastro para Liberação'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={exitInviteMode}
                    className="w-full py-2 text-xs font-bold text-slate-500 hover:text-slate-800"
                  >
                    Já tenho conta liberada • Fazer login
                  </button>
                </form>
              )}
            </div>
          ) : (
            <>
              <div className="mb-6">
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
            </>
          )}
        </div>
      </div>
    </div>
  );
};
