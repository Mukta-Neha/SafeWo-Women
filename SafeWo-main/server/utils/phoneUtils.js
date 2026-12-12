/**
 * Server-side phone number normalization helpers for SMS, WhatsApp, and Twilio E.164 formatting.
 */

const normalizePhone = (phone, defaultCountryCode = '91') => {
  if (!phone) {
    return { e164: '', whatsappDigits: '', local10: '' };
  }

  const trimmed = String(phone).trim();
  const hasPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D/g, '');

  if (!digits) {
    return { e164: '', whatsappDigits: '', local10: '' };
  }

  if (!hasPlus && digits.startsWith('00') && digits.length > 10) {
    digits = digits.slice(2);
    return {
      e164: `+${digits}`,
      whatsappDigits: digits,
      local10: digits.slice(-10),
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
      local10: digits.length >= 10 ? digits.slice(-10) : digits,
    };
  }

  digits = digits.replace(/^0+/, '');

  if (digits.length === 10) {
    const withCc = `${defaultCountryCode}${digits}`;
    return {
      e164: `+${withCc}`,
      whatsappDigits: withCc,
      local10: digits,
    };
  }

  return {
    e164: `+${digits}`,
    whatsappDigits: digits,
    local10: digits.length >= 10 ? digits.slice(-10) : digits,
  };
};

const buildWhatsAppUrl = (phone, message = '') => {
  const { whatsappDigits } = normalizePhone(phone);
  const encodedText = encodeURIComponent(message);
  if (whatsappDigits) {
    return `https://api.whatsapp.com/send?phone=${whatsappDigits}&text=${encodedText}`;
  }
  return `https://api.whatsapp.com/send?text=${encodedText}`;
};

const buildSmsUrl = (phone, message = '') => {
  const { e164 } = normalizePhone(phone);
  const encodedBody = encodeURIComponent(message);
  return e164 ? `sms:${e164}?body=${encodedBody}` : `sms:?body=${encodedBody}`;
};

module.exports = {
  normalizePhone,
  buildWhatsAppUrl,
  buildSmsUrl,
};
