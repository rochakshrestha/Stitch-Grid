import net from 'node:net';
import tls from 'node:tls';
import { randomUUID } from 'node:crypto';

export type EmailProvider = 'brevo' | 'smtp' | 'resend' | 'none';

export interface EmailConfig {
  provider: EmailProvider;
  from: string;
  publicUrl: string;
  fromValid: boolean;
  publicUrlValid: boolean;
  brevoApiKey: string;
  resendApiKey: string;
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
  };
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface ParsedAddress {
  name?: string;
  email: string;
}

function parseBoolEnv(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  if (/^(1|true|yes|on)$/i.test(value)) return true;
  if (/^(0|false|no|off)$/i.test(value)) return false;
  return fallback;
}

function sanitizeHeaderValue(value: string, label: string): string {
  const trimmed = value.trim();
  if (/[\r\n]/.test(trimmed)) {
    throw new Error(`Invalid newline character in email ${label}.`);
  }
  return trimmed;
}

export function parseEmailAddress(raw: string): ParsedAddress {
  const cleaned = sanitizeHeaderValue(raw, 'address');
  const match = cleaned.match(/^([^<]*)<\s*([^>\s]+@[^>\s]+)\s*>$/);
  if (match) {
    const name = match[1]!.trim().replace(/^"(.*)"$/, '$1').trim();
    const email = match[2]!.trim();
    return name ? { name, email } : { email };
  }
  if (!/^[^\s@<>]+@[^\s@<>]+$/.test(cleaned)) {
    throw new Error(`Invalid email address: "${cleaned}".`);
  }
  return { email: cleaned };
}

function formatAddressHeader(addr: ParsedAddress): string {
  if (!addr.name) return addr.email;
  const escaped = addr.name.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}" <${addr.email}>`;
}

function encodeBase64Mime(input: string): string {
  const b64 = Buffer.from(input, 'utf8').toString('base64');
  return b64.match(/.{1,76}/g)?.join('\r\n') ?? '';
}

function encodeHeaderUtf8(value: string): string {
  const clean = sanitizeHeaderValue(value, 'header');
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

export function loadEmailConfig(env: NodeJS.ProcessEnv = process.env): EmailConfig {
  const from = (env.STITCHGRID_FROM_EMAIL ?? '').trim();
  const publicUrl = (env.STITCHGRID_PUBLIC_URL ?? '').trim().replace(/\/+$/, '');
  const brevoApiKey = (env.BREVO_API_KEY ?? '').trim();
  const resendApiKey = (env.RESEND_API_KEY ?? '').trim();
  const smtpHost = (env.SMTP_HOST ?? '').trim();
  const rawPort = Number.parseInt((env.SMTP_PORT ?? '').trim(), 10);
  const smtpPort = Number.isFinite(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 587;
  const smtpSecure = parseBoolEnv(env.SMTP_SECURE, smtpPort === 465);
  const smtpUser = (env.SMTP_USER ?? '').trim();
  const smtpPass = env.SMTP_PASS ?? '';

  let fromValid = false;
  if (from) {
    try {
      parseEmailAddress(from);
      fromValid = true;
    } catch {
      fromValid = false;
    }
  }
  const publicUrlValid = /^https?:\/\/[^\s/]+/i.test(publicUrl);

  let provider: EmailProvider = 'none';
  if (fromValid && publicUrlValid) {
    // Priority: Brevo API -> generic SMTP -> Resend API (legacy fallback).
    if (brevoApiKey) {
      provider = 'brevo';
    } else if (smtpHost) {
      provider = 'smtp';
    } else if (resendApiKey) {
      provider = 'resend';
    }
  }

  return {
    provider,
    from,
    publicUrl,
    fromValid,
    publicUrlValid,
    brevoApiKey,
    resendApiKey,
    smtp: {
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      user: smtpUser,
      pass: smtpPass,
    },
  };
}

export async function sendEmail(config: EmailConfig, message: EmailMessage): Promise<void> {
  if (config.provider === 'brevo') {
    await sendViaBrevo(config, message);
    return;
  }
  if (config.provider === 'smtp') {
    await sendViaSmtp(config, message);
    return;
  }
  if (config.provider === 'resend') {
    await sendViaResend(config, message);
    return;
  }
  throw new Error('No email provider is configured.');
}

async function readProviderErrorDetail(res: Response): Promise<string> {
  try {
    const raw = (await res.text()).trim();
    if (!raw) return '';
    try {
      const parsed = JSON.parse(raw) as { message?: unknown; error?: unknown };
      const msg = typeof parsed.message === 'string' ? parsed.message : typeof parsed.error === 'string' ? parsed.error : '';
      return msg ? msg.slice(0, 180) : raw.slice(0, 180);
    } catch {
      return raw.slice(0, 180);
    }
  } catch {
    return '';
  }
}

async function sendViaBrevo(config: EmailConfig, message: EmailMessage): Promise<void> {
  const sender = parseEmailAddress(config.from);
  const recipient = parseEmailAddress(message.to);
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': config.brevoApiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      sender: sender.name ? { name: sender.name, email: sender.email } : { email: sender.email },
      to: [{ email: recipient.email }],
      subject: sanitizeHeaderValue(message.subject, 'subject'),
      textContent: message.text,
      htmlContent: message.html,
    }),
  });
  if (!res.ok) {
    const detail = await readProviderErrorDetail(res);
    throw new Error(detail ? `Brevo API returned HTTP ${res.status}: ${detail}` : `Brevo API returned HTTP ${res.status}.`);
  }
}

async function sendViaResend(config: EmailConfig, message: EmailMessage): Promise<void> {
  const recipient = parseEmailAddress(message.to);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: sanitizeHeaderValue(config.from, 'from'),
      to: [recipient.email],
      subject: sanitizeHeaderValue(message.subject, 'subject'),
      text: message.text,
      html: message.html,
    }),
  });
  if (!res.ok) {
    const detail = await readProviderErrorDetail(res);
    throw new Error(detail ? `Resend API returned HTTP ${res.status}: ${detail}` : `Resend API returned HTTP ${res.status}.`);
  }
}

interface SmtpResponse {
  code: number;
  lines: string[];
}

const MAX_SMTP_RESPONSE_BYTES = 256 * 1024;

class SmtpSocket {
  private buffer = '';
  private waiters: Array<{ resolve: (r: SmtpResponse) => void; reject: (e: Error) => void }> = [];
  private closedError: Error | null = null;

  constructor(private socket: net.Socket | tls.TLSSocket) {
    this.attach(socket);
  }

  private attach(socket: net.Socket | tls.TLSSocket) {
    this.socket = socket;
    socket.setTimeout(15_000, () => {
      this.fail(new Error('SMTP connection timed out.'));
      socket.destroy();
    });
    socket.on('data', (chunk: Buffer) => this.onData(chunk));
    socket.on('error', (err: Error) => this.fail(err));
    socket.on('close', () => this.fail(new Error('SMTP connection closed unexpectedly.')));
  }

  private fail(err: Error) {
    if (!this.closedError) this.closedError = err;
    while (this.waiters.length > 0) {
      this.waiters.shift()!.reject(err);
    }
  }

  private onData(chunk: Buffer) {
    if (this.buffer.length + chunk.length > MAX_SMTP_RESPONSE_BYTES) {
      this.fail(new Error('SMTP response exceeded the maximum allowed size.'));
      this.socket.destroy();
      return;
    }
    this.buffer += chunk.toString('utf8');
    while (true) {
      const lines = this.buffer.split(/\r?\n/);
      // Incomplete last line stays buffered.
      const completeLines = lines.slice(0, -1);
      const collected: string[] = [];
      let endIndex = -1;
      for (let i = 0; i < completeLines.length; i++) {
        const line = completeLines[i]!;
        collected.push(line);
        if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
          endIndex = i;
          break;
        }
      }
      if (endIndex === -1) break;
      const consumed = completeLines.slice(0, endIndex + 1);
      const remainder = lines.slice(endIndex + 1).join('\r\n');
      this.buffer = remainder;
      const last = consumed[consumed.length - 1]!;
      const code = Number.parseInt(last.slice(0, 3), 10);
      const waiter = this.waiters.shift();
      if (waiter) waiter.resolve({ code, lines: consumed });
    }
  }

  readResponse(): Promise<SmtpResponse> {
    if (this.closedError) return Promise.reject(this.closedError);
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }

  async command(line: string, expectedCodes: number[], label?: string): Promise<SmtpResponse> {
    const respPromise = this.readResponse();
    this.socket.write(`${line}\r\n`);
    const resp = await respPromise;
    if (!expectedCodes.includes(resp.code)) {
      const cmdLabel = label ?? line.split(' ')[0];
      throw new Error(`SMTP error (${resp.code}) on ${cmdLabel} command.`);
    }
    return resp;
  }

  writeRaw(data: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.socket.write(data, 'utf8', (err) => (err ? reject(err) : resolve()));
    });
  }

  upgradeTls(host: string): Promise<void> {
    const oldSocket = this.socket;
    oldSocket.removeAllListeners('data');
    oldSocket.removeAllListeners('error');
    oldSocket.removeAllListeners('close');
    oldSocket.removeAllListeners('timeout');
    return new Promise((resolve, reject) => {
      const tlsSocket = tls.connect(
        { socket: oldSocket, servername: host, rejectUnauthorized: true },
        () => {
          this.buffer = '';
          this.attach(tlsSocket);
          resolve();
        },
      );
      tlsSocket.once('error', (err) => reject(err));
    });
  }

  close() {
    try {
      this.socket.end();
    } catch {
      /* ignore */
    }
  }
}

function connectSocket(host: string, port: number, secure: boolean): Promise<net.Socket | tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const onError = (err: Error) => reject(err);
    if (secure) {
      const sock = tls.connect({ host, port, servername: host, rejectUnauthorized: true }, () => {
        sock.off('error', onError);
        resolve(sock);
      });
      sock.once('error', onError);
    } else {
      const sock = net.connect({ host, port }, () => {
        sock.off('error', onError);
        resolve(sock);
      });
      sock.once('error', onError);
    }
  });
}

function buildMimeMessage(from: ParsedAddress, to: ParsedAddress, message: EmailMessage): string {
  const boundary = `sg_${randomUUID().replace(/-/g, '')}`;
  const domain = from.email.split('@')[1] || 'localhost';
  const headers = [
    `From: ${formatAddressHeader(from)}`,
    `To: ${to.email}`,
    `Subject: ${encodeHeaderUtf8(message.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const body = [
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    encodeBase64Mime(message.text),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    encodeBase64Mime(message.html),
    `--${boundary}--`,
    '',
  ];
  return `${headers.join('\r\n')}\r\n\r\n${body.join('\r\n')}`;
}

async function sendViaSmtp(config: EmailConfig, message: EmailMessage): Promise<void> {
  const from = parseEmailAddress(config.from);
  const to = parseEmailAddress(message.to);
  const { host, port, secure, user, pass } = config.smtp;
  const ehloHost = from.email.split('@')[1] || 'localhost';

  const rawSocket = await connectSocket(host, port, secure);
  const client = new SmtpSocket(rawSocket);

  try {
    const greeting = await client.readResponse();
    if (greeting.code !== 220) {
      throw new Error(`SMTP server rejected connection with code ${greeting.code}.`);
    }

    let ehlo = await client.command(`EHLO ${ehloHost}`, [250]);
    let capabilities = ehlo.lines.map((l) => l.slice(4).toUpperCase());

    if (!secure) {
      if (!capabilities.some((c) => c.startsWith('STARTTLS'))) {
        throw new Error('SMTP server does not offer STARTTLS; refusing to send credentials or messages over plaintext.');
      }
      await client.command('STARTTLS', [220]);
      await client.upgradeTls(host);
      ehlo = await client.command(`EHLO ${ehloHost}`, [250]);
      capabilities = ehlo.lines.map((l) => l.slice(4).toUpperCase());
    }

    if (user || pass) {
      const authLine = capabilities.find((c) => c.startsWith('AUTH ')) ?? '';
      if (authLine.includes('PLAIN')) {
        const creds = Buffer.from(`\0${user}\0${pass}`, 'utf8').toString('base64');
        await client.command(`AUTH PLAIN ${creds}`, [235], 'AUTH PLAIN');
      } else {
        await client.command('AUTH LOGIN', [334], 'AUTH LOGIN');
        await client.command(Buffer.from(user, 'utf8').toString('base64'), [334], 'AUTH LOGIN user');
        await client.command(Buffer.from(pass, 'utf8').toString('base64'), [235], 'AUTH LOGIN password');
      }
    }

    await client.command(`MAIL FROM:<${from.email}>`, [250]);
    await client.command(`RCPT TO:<${to.email}>`, [250, 251]);
    await client.command('DATA', [354]);
    const mime = buildMimeMessage(from, to, message);
    await client.writeRaw(`${mime}\r\n.\r\n`);
    const dataResp = await client.readResponse();
    if (dataResp.code !== 250) {
      throw new Error(`SMTP server rejected message data with code ${dataResp.code}.`);
    }
    try {
      await client.command('QUIT', [221]);
    } catch {
      /* ignore QUIT errors after message acceptance */
    }
  } finally {
    client.close();
  }
}
