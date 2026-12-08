'use client';

import React, { useState } from 'react';
import type { PaymentOrderResponse } from '@/types/payment';

interface CashfreeCheckoutModalProps {
  order: PaymentOrderResponse;
  bookingReference: string;
  amountFormatted: string;
  isVerifying: boolean;
  onComplete: (
    outcome: 'CAPTURED' | 'AUTHORIZED' | 'FAILED',
    method: string
  ) => Promise<void>;
  onDismiss: () => void;
}

type PaymentTab = 'upi' | 'card' | 'netbanking' | 'wallet';
type ModalStep = 'select' | 'otp' | 'bank_auth' | 'processing';

const BANKS = [
  { code: 'HDFC', name: 'HDFC Bank' },
  { code: 'ICIC', name: 'ICICI Bank' },
  { code: 'SBIN', name: 'State Bank of India' },
  { code: 'UTIB', name: 'Axis Bank' },
  { code: 'KKBK', name: 'Kotak Mahindra Bank' },
];

const WALLETS = [
  { id: 'amazon', name: 'Amazon Pay' },
  { id: 'paytm', name: 'Paytm Wallet' },
  { id: 'mobikwik', name: 'Mobikwik' },
];

export function CashfreeCheckoutModal({
  order,
  bookingReference,
  amountFormatted,
  isVerifying,
  onComplete,
  onDismiss,
}: CashfreeCheckoutModalProps) {
  const [activeTab, setActiveTab] = useState<PaymentTab>('upi');
  const [step, setStep] = useState<ModalStep>('select');
  const [processingMessage, setProcessingMessage] = useState('Connecting to Cashfree Payments...');

  // UPI state
  const [upiMode, setUpiMode] = useState<'id' | 'qr'>('id');
  const [upiId, setUpiId] = useState('player@okaxis');
  const [selectedUpiApp, setSelectedUpiApp] = useState<string>('GPay');

  // Card state
  const [cardNumber, setCardNumber] = useState('4576 2389 1277 1450');
  const [cardExpiry, setCardExpiry] = useState('03/28');
  const [cardCvv, setCardCvv] = useState('428');
  const [cardName, setCardName] = useState('');
  const [otpCode, setOtpCode] = useState('111000');

  // Netbanking & Wallet state
  const [selectedBank, setSelectedBank] = useState('HDFC');
  const [selectedWallet, setSelectedWallet] = useState('amazon');

  const [localError, setLocalError] = useState<string | null>(null);

  const runGatewayStep = async (
    outcome: 'CAPTURED' | 'FAILED',
    method: string,
    msg1: string,
    msg2: string
  ) => {
    setStep('processing');
    setProcessingMessage(msg1);
    await new Promise((r) => setTimeout(r, 550));
    setProcessingMessage(msg2);
    await new Promise((r) => setTimeout(r, 450));
    await onComplete(outcome, method);
  };

  const handleUpiPay = async () => {
    setLocalError(null);
    if (upiMode === 'id' && (!upiId.trim() || !upiId.includes('@'))) {
      setLocalError('Please enter a valid UPI ID (e.g. name@okaxis).');
      return;
    }
    const lowerUpi = upiId.trim().toLowerCase();
    const isDeclined =
      upiMode === 'id' &&
      (lowerUpi.startsWith('fail') ||
        lowerUpi.startsWith('decline') ||
        lowerUpi.includes('failure'));

    await runGatewayStep(
      isDeclined ? 'FAILED' : 'CAPTURED',
      'upi',
      upiMode === 'qr'
        ? 'Waiting for QR scan confirmation...'
        : `Sending payment request to ${selectedUpiApp}...`,
      'Confirming payment status with bank...'
    );
  };

  const handleCardProceed = () => {
    setLocalError(null);
    const digits = cardNumber.replace(/\D/g, '');
    if (digits.length < 13) {
      setLocalError('Please enter a valid card number.');
      return;
    }
    if (!/^\d{2}\/\d{2}$/.test(cardExpiry.trim())) {
      setLocalError('Enter expiry in MM/YY format.');
      return;
    }
    if (cardCvv.replace(/\D/g, '').length < 3) {
      setLocalError('Enter a valid 3 or 4 digit CVV.');
      return;
    }
    setStep('otp');
  };

  const handleCardOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (otpCode.trim().length < 4) {
      setLocalError('Enter the 6-digit OTP sent to your mobile.');
      return;
    }
    await runGatewayStep(
      'CAPTURED',
      'card',
      'Validating 3D Secure authentication...',
      'Completing transaction with Cashfree...'
    );
  };

  const handleNetbankingProceed = () => {
    setLocalError(null);
    setStep('bank_auth');
  };

  const handleBankAuthorize = async (approved: boolean) => {
    await runGatewayStep(
      approved ? 'CAPTURED' : 'FAILED',
      'netbanking',
      approved ? 'Authorizing bank transfer...' : 'Cancelling bank request...',
      'Updating payment status...'
    );
  };

  const handleWalletPay = async () => {
    setLocalError(null);
    await runGatewayStep(
      'CAPTURED',
      'wallet',
      'Connecting to wallet provider...',
      'Confirming wallet debit...'
    );
  };

  const selectedBankName = BANKS.find((b) => b.code === selectedBank)?.name || 'Bank';

  return (
    <div
      data-testid="cashfree-checkout-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-[2px] p-4"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden animate-fade-in">
        {/* Cashfree Branded Header */}
        <div className="bg-gradient-to-r from-[#5b21b6] via-[#4c1d95] to-[#1e1b4b] px-5 py-4 text-white">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center font-extrabold text-lg">
                CF
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm tracking-tight">GrydFynd</span>
                  <span className="rounded-full bg-emerald-400/20 border border-emerald-300/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-100">
                    Cashfree Payments
                  </span>
                </div>
                <p className="text-[11px] text-purple-200 mt-0.5 font-mono">
                  Ref: {bookingReference} &middot; {order.gatewayOrderId}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              disabled={step === 'processing' || isVerifying}
              className="rounded-lg p-1.5 text-purple-200 hover:bg-white/10 hover:text-white transition-colors disabled:opacity-40"
              aria-label="Close checkout"
            >
              ✕
            </button>
          </div>

          <div className="mt-4 flex items-baseline justify-between border-t border-white/15 pt-3">
            <span className="text-xs text-purple-200">Payable Amount</span>
            <span className="text-2xl font-extrabold tracking-tight">{amountFormatted}</span>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6">
          {localError && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {localError}
            </div>
          )}

          {step === 'processing' || isVerifying ? (
            <div className="py-10 text-center space-y-4">
              <div className="mx-auto h-11 w-11 rounded-full border-4 border-purple-600 border-t-transparent animate-spin" />
              <div>
                <p className="text-sm font-bold text-slate-900">{processingMessage}</p>
                <p className="text-xs text-slate-500 mt-1">Please do not close or refresh this window.</p>
              </div>
            </div>
          ) : step === 'otp' ? (
            <form onSubmit={handleCardOtpSubmit} className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>3D Secure Verification</span>
                  <span className="font-mono font-semibold text-slate-700">
                    •••• {cardNumber.replace(/\D/g, '').slice(-4) || '1450'}
                  </span>
                </div>
                <p className="text-sm font-bold text-slate-900 mt-1">
                  Enter One-Time Password (OTP)
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  A 6-digit OTP has been sent to your registered mobile number ending in ••••8910.
                </p>
              </div>

              <div>
                <label htmlFor="cf-otp" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  6-Digit OTP
                </label>
                <input
                  id="cf-otp"
                  type="text"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-center font-mono text-lg font-bold tracking-[0.35em] text-slate-900 focus:border-purple-600 focus:outline-none focus:ring-1 focus:ring-purple-600"
                />
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-purple-700 py-3 text-sm font-bold text-white hover:bg-purple-800 transition-colors"
              >
                Verify &amp; Pay {amountFormatted}
              </button>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => setStep('select')}
                  className="text-slate-500 hover:text-slate-800"
                >
                  &larr; Change Card
                </button>
                <button
                  type="button"
                  onClick={() =>
                    runGatewayStep(
                      'FAILED',
                      'card',
                      'Cancelling authentication...',
                      'Recording declined status...'
                    )
                  }
                  className="font-medium text-red-600 hover:underline"
                >
                  Cancel Payment
                </button>
              </div>
            </form>
          ) : step === 'bank_auth' ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
                  Netbanking Authorization
                </p>
                <h3 className="text-base font-bold text-slate-900 mt-1">{selectedBankName}</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Authorize debit of <strong>{amountFormatted}</strong> to <strong>GrydFynd</strong> via Cashfree Payments.
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleBankAuthorize(true)}
                className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 transition-colors"
              >
                Approve &amp; Pay {amountFormatted}
              </button>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => setStep('select')}
                  className="text-slate-500 hover:text-slate-800"
                >
                  &larr; Choose Different Bank
                </button>
                <button
                  type="button"
                  onClick={() => handleBankAuthorize(false)}
                  className="font-medium text-red-600 hover:underline"
                >
                  Decline &amp; Return
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Payment Method Tabs */}
              <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-slate-100 p-1">
                {(
                  [
                    { id: 'upi', label: 'UPI / QR' },
                    { id: 'card', label: 'Cards' },
                    { id: 'netbanking', label: 'Netbanking' },
                    { id: 'wallet', label: 'Wallets' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setLocalError(null);
                      setActiveTab(t.id);
                    }}
                    className={`rounded-lg py-2 text-xs font-semibold transition-all ${
                      activeTab === t.id
                        ? 'bg-white text-purple-800 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* UPI / QR Tab */}
              {activeTab === 'upi' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setUpiMode('id')}
                      className={`px-3 py-1.5 rounded-lg font-semibold ${
                        upiMode === 'id'
                          ? 'bg-purple-50 text-purple-800 border border-purple-200'
                          : 'text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      Pay via UPI ID / App
                    </button>
                    <button
                      type="button"
                      onClick={() => setUpiMode('qr')}
                      className={`px-3 py-1.5 rounded-lg font-semibold ${
                        upiMode === 'qr'
                          ? 'bg-purple-50 text-purple-800 border border-purple-200'
                          : 'text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      Scan UPI QR
                    </button>
                  </div>

                  {upiMode === 'id' ? (
                    <>
                      <div>
                        <span className="block text-[11px] font-semibold text-slate-500 uppercase mb-2">
                          Quick Pay Apps
                        </span>
                        <div className="grid grid-cols-4 gap-2">
                          {['GPay', 'PhonePe', 'Paytm', 'BHIM'].map((app) => (
                            <button
                              key={app}
                              type="button"
                              onClick={() => setSelectedUpiApp(app)}
                              className={`rounded-xl border py-2 text-xs font-semibold transition-all ${
                                selectedUpiApp === app
                                  ? 'border-purple-500 bg-purple-50 text-purple-800'
                                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                              }`}
                            >
                              {app}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label htmlFor="cf-upi-id" className="block text-xs font-semibold text-slate-700 mb-1">
                          UPI ID / VPA
                        </label>
                        <input
                          id="cf-upi-id"
                          type="text"
                          value={upiId}
                          onChange={(e) => setUpiId(e.target.value)}
                          placeholder="yourname@okaxis"
                          className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-purple-600 focus:outline-none focus:ring-1 focus:ring-purple-600"
                        />
                      </div>
                    </>
                  ) : (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center space-y-2">
                      <div className="mx-auto w-32 h-32 rounded-xl bg-white border border-slate-200 p-2 flex items-center justify-center">
                        <svg viewBox="0 0 100 100" className="w-full h-full text-slate-900" aria-label="UPI QR Code">
                          <rect x="6" y="6" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="5" />
                          <rect x="13" y="13" width="12" height="12" fill="currentColor" />
                          <rect x="68" y="6" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="5" />
                          <rect x="75" y="13" width="12" height="12" fill="currentColor" />
                          <rect x="6" y="68" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="5" />
                          <rect x="13" y="75" width="12" height="12" fill="currentColor" />
                          <rect x="42" y="12" width="8" height="8" fill="currentColor" />
                          <rect x="54" y="24" width="8" height="8" fill="currentColor" />
                          <rect x="40" y="40" width="20" height="20" fill="currentColor" />
                          <rect x="14" y="44" width="10" height="10" fill="currentColor" />
                          <rect x="68" y="44" width="10" height="10" fill="currentColor" />
                          <rect x="82" y="56" width="10" height="10" fill="currentColor" />
                          <rect x="44" y="70" width="12" height="10" fill="currentColor" />
                          <rect x="64" y="74" width="10" height="16" fill="currentColor" />
                          <rect x="80" y="78" width="12" height="12" fill="currentColor" />
                        </svg>
                      </div>
                      <p className="text-xs font-medium text-slate-700">
                        Scan with any UPI app to pay {amountFormatted}
                      </p>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleUpiPay}
                    className="w-full rounded-xl bg-purple-700 py-3 text-sm font-bold text-white hover:bg-purple-800 transition-colors"
                  >
                    {upiMode === 'qr' ? `I've Completed QR Payment (${amountFormatted})` : `Pay ${amountFormatted}`}
                  </button>
                </div>
              )}

              {/* Cards Tab */}
              {activeTab === 'card' && (
                <div className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Card Number
                    </label>
                    <input
                      type="text"
                      value={cardNumber}
                      onChange={(e) => setCardNumber(e.target.value)}
                      placeholder="4576 2389 1277 1450"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-purple-600 focus:outline-none focus:ring-1 focus:ring-purple-600"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Expiry (MM/YY)
                      </label>
                      <input
                        type="text"
                        value={cardExpiry}
                        onChange={(e) => setCardExpiry(e.target.value)}
                        placeholder="03/28"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-purple-600 focus:outline-none focus:ring-1 focus:ring-purple-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        CVV
                      </label>
                      <input
                        type="password"
                        maxLength={4}
                        value={cardCvv}
                        onChange={(e) => setCardCvv(e.target.value)}
                        placeholder="123"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-purple-600 focus:outline-none focus:ring-1 focus:ring-purple-600"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Cardholder Name
                    </label>
                    <input
                      type="text"
                      value={cardName}
                      onChange={(e) => setCardName(e.target.value)}
                      placeholder="Name on card"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-purple-600 focus:outline-none focus:ring-1 focus:ring-purple-600"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleCardProceed}
                    className="w-full rounded-xl bg-purple-700 py-3 text-sm font-bold text-white hover:bg-purple-800 transition-colors"
                  >
                    Proceed to Pay {amountFormatted}
                  </button>
                </div>
              )}

              {/* Netbanking Tab */}
              {activeTab === 'netbanking' && (
                <div className="space-y-3.5">
                  <span className="block text-xs font-semibold text-slate-700">
                    Select Your Bank
                  </span>
                  <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto pr-1">
                    {BANKS.map((bank) => (
                      <button
                        key={bank.code}
                        type="button"
                        onClick={() => setSelectedBank(bank.code)}
                        className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-all ${
                          selectedBank === bank.code
                            ? 'border-purple-500 bg-purple-50 text-purple-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <span>{bank.name}</span>
                        {selectedBank === bank.code && <span className="text-purple-700">✓</span>}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleNetbankingProceed}
                    className="w-full rounded-xl bg-purple-700 py-3 text-sm font-bold text-white hover:bg-purple-800 transition-colors"
                  >
                    Proceed to {selectedBankName}
                  </button>
                </div>
              )}

              {/* Wallets Tab */}
              {activeTab === 'wallet' && (
                <div className="space-y-3.5">
                  <span className="block text-xs font-semibold text-slate-700">
                    Select Wallet
                  </span>
                  <div className="grid grid-cols-1 gap-2">
                    {WALLETS.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => setSelectedWallet(w.id)}
                        className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-all ${
                          selectedWallet === w.id
                            ? 'border-purple-500 bg-purple-50 text-purple-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <span>{w.name}</span>
                        {selectedWallet === w.id && <span className="text-purple-700">✓</span>}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleWalletPay}
                    className="w-full rounded-xl bg-purple-700 py-3 text-sm font-bold text-white hover:bg-purple-800 transition-colors"
                  >
                    Pay {amountFormatted}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Footer Security Badge */}
          <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
            <span>🔒 Secured by Cashfree Payments</span>
            <span>UPI &middot; Cards &middot; Netbanking</span>
          </div>
        </div>
      </div>
    </div>
  );
}
