import nodemailer, { type Transporter } from "nodemailer";

// Sends an email (today: the "forgot password" link of the admin).
//
// With SMTP_HOST set, the email goes out through that mail server (for example the mailbox of your own domain in hPanel).
// Without it nothing can be sent, so the message is written to the server log instead: whoever can read the log of the server
// (the owner of the hosting) can still open the link. Set SMTP_HOST, SMTP_USER, SMTP_PASSWORD and MAIL_FROM in .env to send
// real emails. A student OTP by SMS is a different service (see sms.service.ts).

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export function isEmailConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST?.trim());
}

let transporter: Transporter | null = null;

function smtp(): Transporter {
  if (transporter) return transporter;
  const port = Number(process.env.SMTP_PORT) || 587;
  const user = process.env.SMTP_USER?.trim();
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST?.trim(),
    port,
    // Port 465 talks TLS from the first byte; other ports (587) upgrade to TLS after hello. SMTP_SECURE=true forces the first kind.
    secure: process.env.SMTP_SECURE === "true" || port === 465,
    auth: user ? { user, pass: process.env.SMTP_PASSWORD ?? "" } : undefined,
    // Do not let a mail server that does not answer hold a request open for minutes
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return transporter;
}

function fromAddress(): string {
  return process.env.MAIL_FROM?.trim() || process.env.SMTP_USER?.trim() || "no-reply@localhost";
}

// description: for an email about a student (the welcome email). Without SMTP_HOST the log then says only what was not sent,
// not who it was for and not what it said (the log of a server is not the place for a student's name and address).
export async function sendMail(message: MailMessage, options: { description?: string } = {}): Promise<void> {
  if (!isEmailConfigured()) {
    if (options.description) {
      console.log(`Email is not set up (SMTP_HOST is empty), so the ${options.description} was not sent.`);
      return;
    }
    console.log(
      `Email is not set up (SMTP_HOST is empty), so nothing was sent. The message was:\n  To: ${message.to}\n  Subject: ${message.subject}\n${message.text
        .split("\n")
        .map((line) => `  ${line}`)
        .join("\n")}`,
    );
    return;
  }
  await smtp().sendMail({ from: fromAddress(), to: message.to, subject: message.subject, text: message.text, html: message.html });
}
