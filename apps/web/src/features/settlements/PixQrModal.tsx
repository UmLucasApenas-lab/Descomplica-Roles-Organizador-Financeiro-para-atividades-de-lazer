import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy } from 'lucide-react';
import { formatCents } from '@descomplica/shared';
import { useToast } from '../../lib/toast-context';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';

export function PixQrModal({
  open,
  onOpenChange,
  receiverName,
  pixKey,
  brCode,
  amountCents,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  receiverName: string;
  pixKey: string;
  brCode: string;
  amountCents: number;
}) {
  const { notify } = useToast();

  const copy = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    notify(`${label} copiado!`, 'success');
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={`Pagar ${receiverName} via Pix`}
      description={`Valor exato: ${formatCents(amountCents)}`}
    >
      <div className="flex flex-col items-center gap-4">
        <div className="rounded-2xl bg-white p-4">
          <QRCodeSVG value={brCode} size={210} includeMargin />
        </div>
        <div className="flex w-full flex-col gap-2">
          <Button fullWidth onClick={() => copy(brCode, 'Pix Copia e Cola')}>
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copiar Pix Copia e Cola (com valor)
          </Button>
          <Button variant="secondary" fullWidth onClick={() => copy(pixKey, 'Chave Pix')}>
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copiar apenas chave Pix ({pixKey})
          </Button>
        </div>
      </div>
    </Modal>
  );
}
