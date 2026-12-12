import React from 'react';
import api from '../../services/api';
import {
  buildSmsUrl,
  sanitizeSmsText,
  isMobileDevice,
  openSmsActionModal,
} from '../../utils/phoneUtils';

/**
 * Unified SMS trigger button:
 * - On Mobile (Android/iOS): launches native <a href="sms:..."> Messages app directly on tap.
 * - On Desktop (Windows/Mac/Linux): stops dead/browser-redirecting sms: clicks, copies clean SOS text,
 *   opens SmsActionModal immediately (0ms), and checks /api/alerts/send-sms in the background.
 */
export const SmsButton = ({
  phone = '',
  contactName = '',
  message = '',
  className = '',
  title = 'Send SMS',
  children,
}) => {
  const smsUrl = buildSmsUrl(phone, message);
  const cleanMessage = sanitizeSmsText(message);

  const handleClick = async (e) => {
    // On mobile phones, allow native synchronous <a href="sms:..."> navigation
    if (isMobileDevice()) {
      return;
    }

    e.preventDefault();

    // Auto-copy message on desktop so user can Ctrl+V straight into Phone Link
    if (cleanMessage && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(cleanMessage).catch(() => {});
    }

    // Open modal synchronously at 0ms so UI always responds immediately
    openSmsActionModal({
      phone,
      contactName,
      message,
      checkingGateway: true,
      gatewayResult: null,
    });

    let gatewayResult = null;
    try {
      const res = await api.post('/alerts/send-sms', {
        phone,
        contactName,
        message,
      });
      gatewayResult = res.data?.data || null;
    } catch {
      gatewayResult = null;
    }

    openSmsActionModal({
      phone,
      contactName,
      message,
      checkingGateway: false,
      gatewayResult,
      isUpdate: true,
    });
  };

  return (
    <a
      href={smsUrl}
      onClick={handleClick}
      className={className}
      title={title}
    >
      {children}
    </a>
  );
};
