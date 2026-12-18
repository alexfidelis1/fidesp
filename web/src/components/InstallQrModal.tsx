import React, { useEffect, useState } from 'react';
import { X, Smartphone, Copy, Check, Download, Wifi } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useApp } from '../contexts/AppContext';

interface Props {
  open: boolean;
  onClose: () => void;
}

export const InstallQrModal: React.FC<Props> = ({ open, onClose }) => {
  const { deferredInstallPrompt, triggerPwaInstall } = useApp();
  const [info, setInfo] = useState<{
    lanUrl: string;
    localUrl: string;
    qrDataUrl: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    apiFetch('/api/install-info')
      .then(setInfo)
      .catch(() => {
        setInfo({
          lanUrl: window.location.origin,
          localUrl: window.location.origin,
          qrDataUrl: '/api/qrcode.png',
        });
      });
  }, [open]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!info?.lanUrl) return;
    await navigator.clipboard.writeText(info.lanUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5" />
            <h2 className="font-bold text-base">Instalar Fidesp no Celular</h2>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-white/20 rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 text-center">
          <p className="text-sm text-slate-600">
            Aponte a câmera do celular (conectado no mesmo Wi-Fi) para o QR Code abaixo e instale o{' '}
            <strong className="text-slate-900">Fidesp</strong> como aplicativo com modo{' '}
            <strong className="text-emerald-700">Offline-First</strong>:
          </p>

          <div className="inline-block p-3 bg-white rounded-2xl border-2 border-emerald-100 shadow-inner">
            {info ? (
              <img
                src={info.qrDataUrl}
                alt="QR Code de instalação do Fidesp"
                className="w-56 h-56 mx-auto rounded-lg"
              />
            ) : (
              <div className="w-56 h-56 flex items-center justify-center text-slate-400 text-sm">
                Gerando QR Code...
              </div>
            )}
          </div>

          {info && (
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
              <Wifi className="w-4 h-4 text-emerald-600 shrink-0" />
              <code className="text-xs font-mono text-slate-800 truncate flex-1 text-left">
                {info.lanUrl}
              </code>
              <button
                onClick={handleCopy}
                className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg hover:bg-slate-100 flex items-center gap-1"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copiado' : 'Copiar'}
              </button>
            </div>
          )}

          {deferredInstallPrompt && (
            <button
              onClick={triggerPwaInstall}
              className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl flex items-center justify-center gap-2 shadow-sm"
            >
              <Download className="w-4 h-4" />
              Instalar Aplicativo Neste Dispositivo
            </button>
          )}

          <div className="text-left bg-emerald-50/70 border border-emerald-100 rounded-xl p-3.5 space-y-1.5 text-xs text-slate-700">
            <p className="font-semibold text-emerald-900">Como instalar em 2 toques:</p>
            <p>
              <strong>Android (Chrome):</strong> Abra pelo QR Code → toque no menu <strong>⋮</strong> →{' '}
              <em>"Instalar aplicativo"</em> ou <em>"Adicionar à tela inicial"</em>.
            </p>
            <p>
              <strong>iPhone (Safari):</strong> Abra pelo QR Code → toque em <strong>Compartilhar</strong> →{' '}
              <em>"Adicionar à Tela de Início"</em>.
            </p>
            <p className="text-emerald-800 pt-1">
              • Também incluímos o código nativo Android (Kotlin/Compose/Room) em <code>/android</code>.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
