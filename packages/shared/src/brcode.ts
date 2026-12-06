export interface BrCodeParams {
  pixKey: string;
  holderName: string;
  city?: string;
  amountCents: number;
  txId?: string;
}

function formatTlv(id: string, value: string): string {
  const length = value.length.toString().padStart(2, '0');
  return `${id}${length}${value}`;
}

function sanitizeAscii(input: string, maxLength: number): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .trim()
    .toUpperCase()
    .slice(0, maxLength);
}

function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function generateBrCode(params: BrCodeParams): string {
  const merchantAccount =
    formatTlv('00', 'BR.GOV.BCB.PIX') + formatTlv('01', params.pixKey.trim());
  const merchantName = sanitizeAscii(params.holderName, 25) || 'RECEBEDOR';
  const merchantCity = sanitizeAscii(params.city ?? 'BRASIL', 15) || 'BRASIL';
  const txId = sanitizeAscii(params.txId ?? '***', 25) || '***';
  const amount = (params.amountCents / 100).toFixed(2);

  const payloadWithoutCrc =
    formatTlv('00', '01') +
    formatTlv('26', merchantAccount) +
    formatTlv('52', '0000') +
    formatTlv('53', '986') +
    (params.amountCents > 0 ? formatTlv('54', amount) : '') +
    formatTlv('58', 'BR') +
    formatTlv('59', merchantName) +
    formatTlv('60', merchantCity) +
    formatTlv('62', formatTlv('05', txId)) +
    '6304';

  return payloadWithoutCrc + crc16Ccitt(payloadWithoutCrc);
}
