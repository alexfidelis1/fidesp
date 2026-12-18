import type { BillingCycle, PaymentMethod } from './types';
import { inferCycleFromDate, todayISO } from './format';

export interface ParsedPaymentCode {
  kind: 'PIX' | 'BOLETO_BANCARIO' | 'BOLETO_CONCESSIONARIA';
  descricao: string;
  valor: number | null;
  dataVencimento: string | null; // yyyy-MM-dd
  vencido: boolean;
  cicloPagamento: BillingCycle | null;
  formaPagamento: PaymentMethod;
  codigoOriginal: string;
  digitoValido: boolean;
  detalhe: string;
}

const BANCOS_BR: Record<string, string> = {
  '001': 'Banco do Brasil',
  '033': 'Santander',
  '077': 'Banco Inter',
  '104': 'Caixa Econômica',
  '208': 'BTG Pactual',
  '212': 'Banco Original',
  '237': 'Bradesco',
  '260': 'Nubank',
  '290': 'PagBank',
  '336': 'C6 Bank',
  '341': 'Itaú',
  '380': 'PicPay',
  '422': 'Banco Safra',
  '748': 'Sicredi',
  '756': 'Sicoob',
};

const SEGMENTOS_CONCESSIONARIA: Record<string, string> = {
  '1': 'Prefeitura / IPTU',
  '2': 'Água / Saneamento',
  '3': 'Energia Elétrica / Gás',
  '4': 'Telecomunicações / Internet',
  '5': 'Órgão Governamental / Tributo',
  '6': 'Carnê / Assemelhados',
  '7': 'Multas de Trânsito',
  '9': 'Uso Exclusivo do Banco',
};

/** Validação padrão FEBRABAN Módulo 10 */
function calcMod10(block: string): number {
  let sum = 0;
  let weight = 2;
  for (let i = block.length - 1; i >= 0; i--) {
    let prod = Number(block[i]) * weight;
    if (prod > 9) prod = Math.floor(prod / 10) + (prod % 10);
    sum += prod;
    weight = weight === 2 ? 1 : 2;
  }
  const rem = sum % 10;
  return rem === 0 ? 0 : 10 - rem;
}

function validateBoletoBancario47(digits: string): boolean {
  if (digits.length !== 47) return true;
  const dv1Ok = calcMod10(digits.slice(0, 9)) === Number(digits[9]);
  const dv2Ok = calcMod10(digits.slice(10, 20)) === Number(digits[20]);
  const dv3Ok = calcMod10(digits.slice(21, 31)) === Number(digits[31]);
  return dv1Ok && dv2Ok && dv3Ok;
}

function parsePixBrCode(raw: string): ParsedPaymentCode | null {
  const clean = raw.trim();
  if (!clean.startsWith('000201')) return null;

  const parseTlv = (str: string): Record<string, string> => {
    const map: Record<string, string> = {};
    let i = 0;
    while (i + 4 <= str.length) {
      const tag = str.slice(i, i + 2);
      const len = Number(str.slice(i + 2, i + 4));
      if (Number.isNaN(len) || len < 0 || i + 4 + len > str.length) break;
      map[tag] = str.slice(i + 4, i + 4 + len);
      i += 4 + len;
    }
    return map;
  };

  const tlv = parseTlv(clean);
  if (!tlv['00'] || !tlv['53']) return null;

  const valor = tlv['54'] ? Number(tlv['54'].replace(',', '.')) : null;
  const recebedor = (tlv['59'] || '').trim();
  const cidade = (tlv['60'] || '').trim();

  return {
    kind: 'PIX',
    descricao: recebedor ? `PIX - ${recebedor}` : 'Pagamento PIX',
    valor: valor && !Number.isNaN(valor) && valor > 0 ? Number(valor.toFixed(2)) : null,
    dataVencimento: null,
    vencido: false,
    cicloPagamento: null,
    formaPagamento: 'PIX',
    codigoOriginal: clean,
    digitoValido: Boolean(tlv['63']),
    detalhe: [recebedor, cidade].filter(Boolean).join(' • ') || 'PIX Copia e Cola',
  };
}

/**
 * Fator de Vencimento FEBRABAN (com suporte completo à virada de 22/02/2025, fator 1000).
 */
function febrabanFactorToIsoDate(factor: number): string | null {
  if (!factor || factor < 1000) return null;
  const baseNew = Date.UTC(2025, 1, 22); // 22/02/2025
  const baseOld = Date.UTC(1997, 9, 7);  // 07/10/1997
  const targetMs =
    factor < 8000
      ? baseNew + (factor - 1000) * 86400000
      : baseOld + factor * 86400000;
  const d = new Date(targetMs);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function parseBoletoBancario(digits: string): ParsedPaymentCode | null {
  let banco = '';
  let fatorStr = '';
  let valorStr = '';

  if (digits.length === 47) {
    banco = digits.slice(0, 3);
    fatorStr = digits.slice(33, 37);
    valorStr = digits.slice(37, 47);
  } else if (digits.length === 44 && !digits.startsWith('8')) {
    banco = digits.slice(0, 3);
    fatorStr = digits.slice(5, 9);
    valorStr = digits.slice(9, 19);
  } else {
    return null;
  }

  const valorCentavos = Number(valorStr);
  const valor = valorCentavos > 0 ? Number((valorCentavos / 100).toFixed(2)) : null;
  const dataVencimento = febrabanFactorToIsoDate(Number(fatorStr));
  const nomeBanco = BANCOS_BR[banco] || `Banco ${banco}`;
  const vencido = Boolean(dataVencimento && dataVencimento < todayISO());

  return {
    kind: 'BOLETO_BANCARIO',
    descricao: `Boleto ${nomeBanco}`,
    valor,
    dataVencimento,
    vencido,
    cicloPagamento: dataVencimento ? inferCycleFromDate(dataVencimento) : null,
    formaPagamento: 'BOLETO',
    codigoOriginal: digits,
    digitoValido: validateBoletoBancario47(digits),
    detalhe: nomeBanco,
  };
}

function parseBoletoConcessionaria(digits: string): ParsedPaymentCode | null {
  let barcode = '';
  if (digits.length === 48 && digits.startsWith('8')) {
    barcode =
      digits.slice(0, 11) +
      digits.slice(12, 23) +
      digits.slice(24, 35) +
      digits.slice(36, 47);
  } else if (digits.length === 44 && digits.startsWith('8')) {
    barcode = digits;
  } else {
    return null;
  }

  const segmento = barcode[1];
  const tipoValor = barcode[2];
  const nomeSegmento = SEGMENTOS_CONCESSIONARIA[segmento] || 'Conta de Consumo / Tributo';

  let valor: number | null = null;
  if (tipoValor === '6' || tipoValor === '8') {
    const centavos = Number(barcode.slice(4, 15));
    if (!Number.isNaN(centavos) && centavos > 0) {
      valor = Number((centavos / 100).toFixed(2));
    }
  }

  // Tenta localizar data AAAAMMDD no campo livre (usado por várias concessionárias e tributos)
  let dataVencimento: string | null = null;
  const livre = barcode.slice(19);
  const matchYmd = livre.match(/(202[4-9])(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/);
  if (matchYmd) {
    dataVencimento = `${matchYmd[1]}-${matchYmd[2]}-${matchYmd[3]}`;
  }

  return {
    kind: 'BOLETO_CONCESSIONARIA',
    descricao: `Conta - ${nomeSegmento}`,
    valor,
    dataVencimento,
    vencido: Boolean(dataVencimento && dataVencimento < todayISO()),
    cicloPagamento: dataVencimento ? inferCycleFromDate(dataVencimento) : null,
    formaPagamento: 'BOLETO',
    codigoOriginal: digits,
    digitoValido: true,
    detalhe: nomeSegmento,
  };
}

export function parseBrazilianPaymentCode(input: string): ParsedPaymentCode | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const pix = parsePixBrCode(trimmed);
  if (pix) return pix;

  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 48 || (digits.length === 44 && digits.startsWith('8'))) {
    return parseBoletoConcessionaria(digits);
  }
  if (digits.length === 47 || (digits.length === 44 && !digits.startsWith('8'))) {
    return parseBoletoBancario(digits);
  }

  return null;
}
