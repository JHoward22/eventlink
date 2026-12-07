// @ts-nocheck -- ported prototype code; strict types pending
export type Money = { amountMinor: number; currency: string };

export type CheckoutRequest = {
  orderId: string;
  idempotencyKey: string;
  amount: Money;
  successUrl: string;
  cancelUrl: string;
  customerEmail: string;
};

export type CheckoutSession = {
  provider: string;
  providerReference: string;
  redirectUrl: string;
};
export type VerifiedPaymentEvent = {
  provider: string;
  providerEventRef: string;
  providerOrderRef: string;
  status: "succeeded" | "failed" | "refunded" | "disputed";
  amount: Money;
};

export interface PaymentProvider {
  createCheckout(request: CheckoutRequest): Promise<CheckoutSession>;
  verifyWebhook(rawBody: Uint8Array, signature: string): Promise<VerifiedPaymentEvent>;
  refund(input: {
    providerReference: string;
    idempotencyKey: string;
    amount: Money;
  }): Promise<{ providerReference: string }>;
}

export interface TransactionalEmailProvider {
  send(input: {
    idempotencyKey: string;
    to: string;
    template: string;
    variables: Record<string, unknown>;
  }): Promise<{ providerReference: string }>;
}

export interface TransactionalSmsProvider {
  send(input: {
    idempotencyKey: string;
    to: string;
    template: string;
    variables: Record<string, unknown>;
  }): Promise<{ providerReference: string }>;
}

export class PaymentProviderNotConfigured implements PaymentProvider {
  private fail(): never {
    throw new Error("Paid checkout is disabled until a payment provider is selected and approved.");
  }
  async createCheckout(_request: CheckoutRequest): Promise<CheckoutSession> {
    return this.fail();
  }
  async verifyWebhook(_rawBody: Uint8Array, _signature: string): Promise<VerifiedPaymentEvent> {
    return this.fail();
  }
  async refund(_input: {
    providerReference: string;
    idempotencyKey: string;
    amount: Money;
  }): Promise<{ providerReference: string }> {
    return this.fail();
  }
}
