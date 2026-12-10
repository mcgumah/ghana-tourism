/** Sends a text message. Implementations must never log the message body: it can hold a code. */
export interface SmsSender {
  send(to: string, message: string): Promise<void>;
}

export interface OutboxMessage {
  to: string;
  message: string;
  sentAt: string;
}

/**
 * Keeps the last few messages in memory instead of sending them.
 * For tests and local development only; config refuses it in production.
 */
export class FakeSmsSender implements SmsSender {
  private readonly outbox: OutboxMessage[] = [];

  constructor(private readonly capacity = 20) {}

  async send(to: string, message: string): Promise<void> {
    this.outbox.unshift({ to, message, sentAt: new Date().toISOString() });
    this.outbox.length = Math.min(this.outbox.length, this.capacity);
  }

  /** Newest first. */
  messages(): readonly OutboxMessage[] {
    return this.outbox;
  }

  /** The most recent message sent to a number. */
  lastTo(to: string): OutboxMessage | undefined {
    return this.outbox.find((entry) => entry.to === to);
  }
}

/** The provider refused or failed. Carries the HTTP status only, never the message. */
export class SmsDeliveryError extends Error {
  constructor(readonly status: number | null) {
    super(status === null ? "SMS provider unreachable" : `SMS provider returned ${status}`);
    this.name = "SmsDeliveryError";
  }
}

export interface ArkeselOptions {
  apiKey: string;
  senderId: string;
  sandbox: boolean;
  fetchImpl?: typeof fetch;
}

/** Arkesel SMS API v2. https://developers.arkesel.com */
export class ArkeselSmsSender implements SmsSender {
  constructor(private readonly options: ArkeselOptions) {}

  async send(to: string, message: string): Promise<void> {
    const fetchImpl = this.options.fetchImpl ?? fetch;
    let res: Response;
    try {
      res = await fetchImpl("https://sms.arkesel.com/api/v2/sms/send", {
        method: "POST",
        headers: { "api-key": this.options.apiKey, "content-type": "application/json" },
        body: JSON.stringify({
          sender: this.options.senderId,
          message,
          // Arkesel expects international numbers without the leading "+".
          recipients: [to.replace(/^\+/, "")],
          sandbox: this.options.sandbox,
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // Network error or timeout. The original error can quote the request, so drop it.
      throw new SmsDeliveryError(null);
    }
    if (!res.ok) throw new SmsDeliveryError(res.status);
  }
}
