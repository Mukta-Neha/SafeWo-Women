/**
 * Phone number normalization & deep-link helpers for Call, WhatsApp, and SMS.
 * Ensures local 10-digit numbers (default India +91) and formatted numbers
 * work reliably with tel:, sms:, and WhatsApp URLs across Android, iOS, and Desktop.
 */

export const normalizePhone = (phone, defaultCountryCode = '91') => {
  if (!phone) {
    return { e164: '', whatsappDigits: '', telHref: '', local10: '' };
  }

  const trimmed = String(phone).trim();
  const hasPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D/g, '');

  if (!digits) {
    return { e164: '', whatsappDigits: '', telHref: '', local10: '' };
  }

  // Short helpline / emergency numbers (e.g., 112, 100, 1091, 181)
  if (!hasPlus && digits.length <= 6) {
    return {
      e164: digits,
      whatsappDigits: '',
      telHref: `tel:${digits}`,
      local10: '',
    };
  }

  // Convert international "00" prefix (e.g., 009198...) into E.164 digits
  if (!hasPlus && digits.startsWith('00') && digits.length > 10) {
    digits = digits.slice(2);
    return {
      e164: `+${digits}`,
      whatsappDigits: digits,
      telHref: `tel:+${digits}`,
      local10: digits.length >= 10 ? digits.slice(-10) : digits,
    };
  }

  if (hasPlus) {
    if (digits.startsWith('0')) {
      digits = digits.replace(/^0+/, '');
      if (digits.length === 10) {
        digits = `${defaultCountryCode}${digits}`;
      }
    }
    return {
      e164: `+${digits}`,
      whatsappDigits: digits,
      telHref: `tel:+${digits}`,
      local10: digits.length >= 10 ? digits.slice(-10) : digits,
    };
  }

  // No '+' provided: strip leading trunk zeros (e.g., 09876543210 -> 9876543210)
  digits = digits.replace(/^0+/, '');

  // Local 10-digit mobile number -> prepend default country code (91 for India)
  if (digits.length === 10) {
    const withCc = `${defaultCountryCode}${digits}`;
    return {
      e164: `+${withCc}`,
      whatsappDigits: withCc,
      telHref: `tel:+${withCc}`,
      local10: digits,
    };
  }

  return {
    e164: `+${digits}`,
    whatsappDigits: digits,
    telHref: `tel:+${digits}`,
    local10: digits.length >= 10 ? digits.slice(-10) : digits,
  };
};

export const sanitizeSmsText = (message = '') => {
  if (!message) return '';
  // Remove emoji pictographs / variation selectors so Android OEM SMS apps & GSM carriers parse body reliably
  return String(message)
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .trim();
};

export const isIOSDevice = () => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
  );
};

export const isMobileDevice = () => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) || isIOSDevice();
};

export const buildWhatsAppUrl = (phone, message = '') => {
  const { whatsappDigits } = normalizePhone(phone);
  const encodedText = encodeURIComponent(message);

  if (whatsappDigits) {
    return `https://api.whatsapp.com/send?phone=${whatsappDigits}&text=${encodedText}`;
  }
  return `https://api.whatsapp.com/send?text=${encodedText}`;
};

export const buildSmsUrl = (phone, message = '') => {
  const { e164 } = normalizePhone(phone);
  const cleanBody = sanitizeSmsText(message);
  const encodedBody = encodeURIComponent(cleanBody);
  const isIOS = isIOSDevice();
  const separator = isIOS ? '&' : '?';

  if (e164) {
    return `sms:${e164}${separator}body=${encodedBody}`;
  }
  return isIOS ? `sms:?&body=${encodedBody}` : `sms:?body=${encodedBody}`;
};

export const buildTelUrl = (phone) => {
  const { telHref } = normalizePhone(phone);
  return telHref || `tel:${phone || ''}`;
};

export const openSmsActionModal = (detail) => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('safewo:open-sms-modal', { detail }));
  }
};
