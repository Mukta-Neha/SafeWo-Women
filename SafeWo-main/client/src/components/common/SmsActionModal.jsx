import React, { useState, useEffect } from 'react';
import {
  MessageSquare,
  Copy,
  Check,
  ExternalLink,
  Smartphone,
  CheckCircle2,
  AlertTriangle,
  Share2,
} from 'lucide-react';
import { Modal } from './Modal';
import {
  normalizePhone,
  sanitizeSmsText,
  buildSmsUrl,
  buildWhatsAppUrl,
} from '../../utils/phoneUtils';

export const SmsActionModal = () => {
  const [payload, setPayload] = useState(null);
  const [copiedField, setCopiedField] = useState('');

  useEffect(() => {
    const handler = (e) => {
      const detail = e.detail || null;
      if (!detail?.isUpdate) {
        setCopiedField('');
      }
      setPayload(detail);
    };
    window.addEventListener('safewo:open-sms-modal', handler);
    return () => window.removeEventListener('safewo:open-sms-modal', handler);
  }, []);

  if (!payload) return null;

  const {
    phone = '',
    contactName = '',
    message = '',
    checkingGateway = false,
    gatewayResult = null,
  } = payload;
  const { e164 } = normalizePhone(phone);
  const cleanMessage = sanitizeSmsText(message);
  const smsUrl = buildSmsUrl(phone, cleanMessage);
  const whatsappUrl = buildWhatsAppUrl(phone, message || cleanMessage);

  const handleCopy = async (text, field) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(''), 2200);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const sentViaGateway = Boolean(gatewayResult?.sent);

  return (
    <Modal
      isOpen={!!payload}
      onClose={() => setPayload(null)}
      title={sentViaGateway ? 'SMS Sent Automatically' : 'Send Emergency SMS'}
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        {checkingGateway ? (
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200">
            <p className="font-bold">Checking SMS gateway &amp; preparing message...</p>
            <p className="text-slate-500 dark:text-slate-400 mt-0.5">
              SOS message has been copied to your clipboard automatically.
            </p>
          </div>
        ) : sentViaGateway ? (
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
            <div className="text-xs text-emerald-800 dark:text-emerald-200 space-y-1">
              <p className="font-bold">
                SMS delivered via {gatewayResult.provider?.toUpperCase()}!
              </p>
              <p>
                Dispatched to <strong>{contactName || e164}</strong> ({e164}).
              </p>
            </div>
          </div>
        ) : (
          <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
            <div className="text-xs text-blue-900 dark:text-blue-200 space-y-1">
              <p className="font-bold">
                {gatewayResult?.error
                  ? `SMS Gateway Error: ${gatewayResult.error}`
                  : 'SMS text copied to clipboard — ready to send via Phone Link or mobile.'}
              </p>
              <p className="text-blue-700 dark:text-blue-300">
                1. Click <strong>Open Phone Link</strong> below &bull; 2. Select contact (or paste copied number) &bull; 3. Click <strong>Copy Message</strong> &rarr; press <strong>Ctrl+V</strong> &amp; Send.
              </p>
            </div>
          </div>
        )}

        {/* Recipient Row */}
        {e164 && (
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                Recipient {contactName ? `(${contactName})` : ''}
              </p>
              <p className="text-sm font-bold text-slate-900 dark:text-white font-mono">
                {e164}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(e164, 'phone')}
              className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {copiedField === 'phone' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedField === 'phone' ? 'Copied' : 'Copy Number'}</span>
            </button>
          </div>
        )}

        {/* SMS Message Preview + Copy */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              SMS Message Body
            </label>
            <button
              type="button"
              onClick={() => handleCopy(cleanMessage, 'message')}
              className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1"
            >
              {copiedField === 'message' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedField === 'message' ? 'Copied!' : 'Copy Message'}</span>
            </button>
          </div>
          <textarea
            readOnly
            rows={4}
            value={cleanMessage}
            className="w-full p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 resize-none focus:outline-none"
          />
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <a
            href={smsUrl}
            onClick={() => handleCopy(cleanMessage, 'message')}
            className="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-colors"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Retry Phone Link (sms:)</span>
          </a>

          <a
            href="yourphone:"
            onClick={() => {
              if (copiedField !== 'phone') {
                handleCopy(cleanMessage, 'message');
              }
            }}
            className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-colors"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Open Phone Link App</span>
          </a>

          <a
            href="https://messages.google.com/web"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => handleCopy(cleanMessage, 'message')}
            className="py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-colors"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Google Messages Web</span>
            <ExternalLink className="w-3 h-3 opacity-80" />
          </a>

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-colors"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Send via WhatsApp</span>
          </a>
        </div>

        <p className="text-[11px] text-slate-400 dark:text-slate-500 text-center">
          If clicking <strong>SMS</strong> opens a browser instead of Phone Link, open Windows{' '}
          <a href="ms-settings:defaultapps" className="underline text-blue-600 dark:text-blue-400">
            Default Apps
          </a>{' '}
          and set <strong>URL:sms → Phone Link</strong>. For automatic background SMS, set{' '}
          <code className="font-mono">FAST2SMS_API_KEY</code>, <code className="font-mono">TEXTBELT_API_KEY</code>, or <code className="font-mono">TWILIO_*</code> in <code className="font-mono">server/.env</code>.
        </p>
      </div>
    </Modal>
  );
};
