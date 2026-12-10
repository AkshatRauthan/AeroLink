import nodemailer, { type Transporter } from 'nodemailer';
import { Logger } from '@aerolink/shared';

let transporter: Transporter | null = null;

function getTransporter(): Transporter {
    if (transporter) return transporter;

    const host = process.env.SMTP_HOST?.trim();
    const port = Number(process.env.SMTP_PORT || '587');
    const user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS?.trim();

    if (host) {
        transporter = nodemailer.createTransport({
            host,
            port,
            secure: port === 465,
            ...(user && pass ? { auth: { user, pass } } : {}),
        });
        Logger.info(`[email] configured SMTP transporter (${host}:${port})`);
    } else {
        transporter = nodemailer.createTransport({ jsonTransport: true });
        Logger.info('[email] SMTP_HOST not set — using nodemailer jsonTransport for local dev');
    }

    return transporter;
}

export interface SendEmailInput {
    to: string;
    subject: string;
    text: string;
    html: string;
}

export async function sendEmail(input: SendEmailInput): Promise<{ messageId: string }> {
    const from =
        process.env.MAIL_FROM?.trim() ||
        process.env.SMTP_FROM?.trim() ||
        'AeroLink <no-reply@aerolink.dev>';
    const info = await getTransporter().sendMail({
        from,
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
    });

    Logger.info(`[email] sent "${input.subject}" to ${input.to}`, {
        messageId: info.messageId,
        ...(!process.env.SMTP_HOST?.trim() ? { textPreview: input.text } : {}),
    });

    return { messageId: info.messageId };
}
