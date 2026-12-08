export function formatPaymentMethod(method?: string | null): string {
  if (!method) return 'Online Payment';
  const norm = method.trim().toUpperCase();
  switch (norm) {
    case 'SIMULATED_GATEWAY':
    case 'CASHFREE':
      return 'Cashfree Online';
    case 'UPI':
    case 'SIMULATED_UPI':
      return 'UPI';
    case 'CARD':
      return 'Card';
    case 'NETBANKING':
      return 'Netbanking';
    case 'WALLET':
      return 'Wallet';
    case 'CASH':
      return 'Cash';
    case 'UPI_OFFLINE':
      return 'UPI (Venue)';
    default:
      return method;
  }
}

export function formatVerificationType(verificationType?: string | null): string {
  if (!verificationType) return 'Verified';
  const norm = verificationType.trim().toUpperCase();
  if (norm === 'STAFF_RECORDED') return 'Venue POS';
  if (norm === 'GATEWAY_VERIFIED' || norm === 'SIMULATED_DEV') return 'Online Verified';
  return verificationType;
}
