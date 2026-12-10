export interface PasswordResetEmailPayload {
  to: string;
  userName: string;
  resetUrl: string;
}

export interface EmailProvider {
  sendPasswordReset(payload: PasswordResetEmailPayload): Promise<void>;
}

export class ResendEmailProvider implements EmailProvider {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async sendPasswordReset(payload: PasswordResetEmailPayload): Promise<void> {
    const html = `
      <div style="font-family: 'Plus Jakarta Sans', system-ui, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #172536;">
        <h2 style="color: #315B50; margin-bottom: 12px;">Redefinição de senha — Descomplica Rolês</h2>
        <p>Olá, <strong>${payload.userName}</strong>!</p>
        <p>Recebemos um pedido para redefinir a senha da sua conta. Clique no botão abaixo para escolher uma nova senha (link válido por 30 minutos):</p>
        <p style="margin: 24px 0;">
          <a href="${payload.resetUrl}" style="background-color: #315B50; color: #F7F7F3; padding: 12px 22px; border-radius: 10px; text-decoration: none; font-weight: 600; display: inline-block;">
            Redefinir minha senha
          </a>
        </p>
        <p style="font-size: 13px; color: #4A5A6B;">Se você não solicitou essa alteração, basta ignorar este e-mail.</p>
      </div>
    `;

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.from,
        to: [payload.to],
        subject: 'Redefinição de senha — Descomplica Rolês',
        html,
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Resend API error (${res.status}): ${detail.slice(0, 200)}`);
    }
  }
}

export class ConsoleEmailProvider implements EmailProvider {
  async sendPasswordReset(payload: PasswordResetEmailPayload): Promise<void> {
    console.info(
      `[Descomplica Rolês - Dev Mail] Link de redefinição para ${payload.to}: ${payload.resetUrl}`,
    );
  }
}

export function createEmailProvider(apiKey?: string, from?: string): EmailProvider {
  if (apiKey && apiKey.trim().length > 0) {
    return new ResendEmailProvider(apiKey.trim(), from || 'Descomplica Rolês <onboarding@resend.dev>');
  }
  return new ConsoleEmailProvider();
}
