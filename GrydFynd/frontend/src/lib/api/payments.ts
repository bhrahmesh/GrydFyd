import { apiFetch, ApiResponse } from './client';
import type {
  BookingPaymentStatusResponse,
  PaymentGatewayConfigResponse,
  PaymentOrderResponse,
  SimulatedOutcomeResponse,
  VerifyPaymentRequest,
} from '@/types/payment';

export async function fetchPaymentGatewayConfig(): Promise<ApiResponse<PaymentGatewayConfigResponse>> {
  return apiFetch<PaymentGatewayConfigResponse>('/api/v1/payments/config');
}

export async function createPaymentOrder(
  bookingId: string,
  idempotencyKey: string
): Promise<ApiResponse<PaymentOrderResponse>> {
  return apiFetch<PaymentOrderResponse>('/api/v1/payments/orders', {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ bookingId }),
  });
}

export async function verifyPayment(
  request: VerifyPaymentRequest
): Promise<ApiResponse<BookingPaymentStatusResponse>> {
  return apiFetch<BookingPaymentStatusResponse>('/api/v1/payments/verify', {
    method: 'POST',
    body: JSON.stringify(request),
  });
}

export async function fetchBookingPaymentStatus(
  bookingId: string
): Promise<ApiResponse<BookingPaymentStatusResponse>> {
  return apiFetch<BookingPaymentStatusResponse>(`/api/v1/payments/bookings/${bookingId}`);
}

export async function triggerSimulatedOutcome(
  bookingId: string,
  attemptId: string,
  outcome: 'CAPTURED' | 'AUTHORIZED' | 'FAILED' | 'DELAYED_WEBHOOK_CAPTURE',
  method?: string
): Promise<ApiResponse<SimulatedOutcomeResponse>> {
  return apiFetch<SimulatedOutcomeResponse>('/api/v1/payments/simulated/complete', {
    method: 'POST',
    body: JSON.stringify({ bookingId, attemptId, outcome, method }),
  });
}
