export interface PasswordResetEmailPayload {
  to: string;
  userName: string;
  resetUrl: string;
}

export interface EmailProvider {
  sendPasswordReset(payload: PasswordResetEmailPayload): Promise<void>;
}

function buildResetHtml(payload: PasswordResetEmailPayload): string {
  return `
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
}

function parseFromHeader(from: string): { name: string; email: string } {
  const match = from.match(/^(.*)<([^>]+)>$/);
  if (match) {
    return {
      name: match[1].trim() || 'Descomplica Rolês',
      email: match[2].trim(),
    };
  }
  return { name: 'Descomplica Rolês', email: from.trim() };
}

export class BrevoEmailProvider implements EmailProvider {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async sendPasswordReset(payload: PasswordResetEmailPayload): Promise<void> {
    const sender = parseFromHeader(this.from);
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': this.apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender,
        to: [{ email: payload.to, name: payload.userName }],
        subject: 'Redefinição de senha — Descomplica Rolês',
        htmlContent: buildResetHtml(payload),
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Brevo API error (${res.status}): ${detail.slice(0, 200)}`);
    }
  }
}

export class ResendEmailProvider implements EmailProvider {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async sendPasswordReset(payload: PasswordResetEmailPayload): Promise<void> {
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
        html: buildResetHtml(payload),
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

export function createEmailProvider(opts: {
  brevoApiKey?: string;
  resendApiKey?: string;
  from?: string;
}): EmailProvider {
  const from = opts.from || 'Descomplica Rolês <onboarding@resend.dev>';
  if (opts.brevoApiKey && opts.brevoApiKey.trim().length > 0) {
    return new BrevoEmailProvider(opts.brevoApiKey.trim(), from);
  }
  if (opts.resendApiKey && opts.resendApiKey.trim().length > 0) {
    return new ResendEmailProvider(opts.resendApiKey.trim(), from);
  }
  return new ConsoleEmailProvider();
}
