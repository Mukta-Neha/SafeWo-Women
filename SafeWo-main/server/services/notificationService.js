/**
 * SafeWo Emergency Notification & Dispatch Service
 * Handles Automated Email, Fast2SMS / Twilio Carrier SMS, and WhatsApp deep links
 */

const https = require('https');
const { sendEmergencyEmail } = require('./emailService');
const { normalizePhone, buildWhatsAppUrl, buildSmsUrl } = require('../utils/phoneUtils');

const formatEmergencyMessage = (userName, userPhone, latitude, longitude) => {
  const mapsLink = `https://maps.google.com/?q=${latitude},${longitude}`;
  return `🚨 EMERGENCY SOS ALERT from ${userName} (${userPhone || 'Emergency'})!\nI need immediate assistance at my current location:\n📍 Live Map: ${mapsLink}\nPlease contact me or call emergency services 112 immediately!`;
};

const formatSmsSafeMessage = (text) => {
  if (!text) return '';
  // Strip emoji pictographs / variation selectors so GSM carriers and OEM Android sms: handlers never fail
  return String(text)
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .trim();
};

const getTwilioClient = () => {
  if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN) {
    return null;
  }
  try {
    return require('twilio')(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
  } catch (err) {
    console.warn('⚠️ [Twilio] SDK not installed. Run `npm install twilio` in server/ to enable Twilio SMS/WhatsApp.');
    return null;
  }
};

/**
 * Send SMS via Fast2SMS (Indian SMS Gateway)
 */
const sendFast2SMS = async (numbers, message) => {
  if (!process.env.FAST2SMS_API_KEY) return null;

  return new Promise((resolve) => {
    try {
      const postData = JSON.stringify({
        route: 'q',
        message,
        numbers,
        flash: 0,
      });

      const options = {
        hostname: 'www.fast2sms.com',
        path: '/dev/bulkV2',
        method: 'POST',
        headers: {
          authorization: process.env.FAST2SMS_API_KEY,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData),
        },
      };

      const req = https.request(options, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            const ok = res.statusCode >= 200 && res.statusCode < 300 && parsed.return !== false;
            if (ok) {
              console.log(`✅ [Fast2SMS] Response:`, parsed);
              resolve({ success: true, data: parsed });
            } else {
              console.warn(`⚠️ [Fast2SMS Rejected]:`, parsed);
              resolve({ success: false, error: parsed.message || 'Fast2SMS rejected request', data: parsed });
            }
          } catch {
            const ok = res.statusCode >= 200 && res.statusCode < 300;
            resolve({ success: ok, data });
          }
        });
      });

      req.on('error', (err) => {
        console.warn(`⚠️ [Fast2SMS Error]:`, err.message);
        resolve({ success: false, error: err.message });
      });

      req.write(postData);
      req.end();
    } catch (err) {
      console.warn(`⚠️ [Fast2SMS Exception]:`, err.message);
      resolve({ success: false, error: err.message });
    }
  });
};

/**
 * Build client-side 1-tap dispatch links without sending carrier/email messages
 */
const buildDispatchLinks = ({ user, alert, contacts }) => {
  const { latitude, longitude } = alert;
  const emergencyMessage = formatEmergencyMessage(user.name, user.phone, latitude, longitude);
  const mapsLink = `https://maps.google.com/?q=${latitude},${longitude}`;

  let primaryWhatsAppUrl = null;
  let primarySmsUrl = null;
  const smsBody = formatSmsSafeMessage(emergencyMessage);

  const contactsDispatched = contacts.map((contact) => {
    const normalized = normalizePhone(contact.phone);
    const whatsappLink = buildWhatsAppUrl(contact.phone, emergencyMessage);
    const smsLink = buildSmsUrl(contact.phone, smsBody);

    if (contact.isPrimary || !primaryWhatsAppUrl) {
      primaryWhatsAppUrl = whatsappLink;
      primarySmsUrl = smsLink;
    }

    return {
      contactId: contact._id,
      name: contact.name,
      phone: normalized.e164 || contact.phone,
      rawPhone: contact.phone,
      email: contact.email || null,
      status: 'LINK_READY',
      whatsappLink,
      smsLink,
    };
  });

  return {
    emergencyMessage,
    smsMessage: smsBody,
    mapsLink,
    generalWhatsAppLink: buildWhatsAppUrl('', emergencyMessage),
    generalSmsLink: buildSmsUrl('', smsBody),
    primaryWhatsAppUrl: primaryWhatsAppUrl || buildWhatsAppUrl('', emergencyMessage),
    primarySmsUrl: primarySmsUrl || buildSmsUrl('', smsBody),
    contactsDispatched,
  };
};

/**
 * Master Emergency Notifications Dispatcher
 */
const sendEmergencyNotifications = async ({ user, alert, contacts }) => {
  const { latitude, longitude, accuracy } = alert;
  const links = buildDispatchLinks({ user, alert, contacts });

  // 1. 📧 Auto-dispatch Emergency Emails
  console.log(`\n🚀 [SafeWo Auto-Dispatch] Initiating SOS Broadcast for ${user.name}...`);
  const emailDispatchResult = await sendEmergencyEmail({
    user,
    alert: { latitude, longitude, accuracy },
    contacts,
  });

  const twilioClient = getTwilioClient();
  const hasTwilioSms = Boolean(twilioClient && process.env.TWILIO_PHONE_NUMBER);
  const hasTwilioWa = Boolean(twilioClient && process.env.TWILIO_WHATSAPP_NUMBER);
  const hasFast2Sms = Boolean(process.env.FAST2SMS_API_KEY);

  const smsDispatch = {
    configured: hasTwilioSms || hasFast2Sms,
    sent: false,
    provider: hasTwilioSms ? 'twilio' : hasFast2Sms ? 'fast2sms' : null,
    sentCount: 0,
    errors: [],
  };

  const whatsappDispatch = {
    configured: hasTwilioWa,
    sent: false,
    provider: hasTwilioWa ? 'twilio' : null,
    sentCount: 0,
    errors: [],
  };

  const phoneNumbersForSMS = [];
  const dispatchResults = [];

  for (let i = 0; i < contacts.length; i += 1) {
    const contact = contacts[i];
    const linkEntry = links.contactsDispatched[i];
    const { e164, local10 } = normalizePhone(contact.phone);

    if (local10 && local10.length === 10) {
      phoneNumbersForSMS.push(local10);
    }

    let contactSmsSent = false;
    let contactWaSent = false;

    // A. Twilio SMS
    if (hasTwilioSms && e164) {
      try {
        await twilioClient.messages.create({
          body: links.emergencyMessage,
          from: process.env.TWILIO_PHONE_NUMBER,
          to: e164,
        });
        contactSmsSent = true;
        smsDispatch.sentCount += 1;
        console.log(`✅ [Twilio SMS] Delivered to ${contact.name} (${e164})`);
      } catch (twilioErr) {
        smsDispatch.errors.push(`${contact.name}: ${twilioErr.message}`);
        console.warn(`⚠️ [Twilio SMS Error] ${e164}:`, twilioErr.message);
      }
    }

    // B. Twilio WhatsApp API
    if (hasTwilioWa && e164) {
      try {
        const fromWa = process.env.TWILIO_WHATSAPP_NUMBER.startsWith('whatsapp:')
          ? process.env.TWILIO_WHATSAPP_NUMBER
          : `whatsapp:${process.env.TWILIO_WHATSAPP_NUMBER}`;
        await twilioClient.messages.create({
          body: links.emergencyMessage,
          from: fromWa,
          to: `whatsapp:${e164}`,
        });
        contactWaSent = true;
        whatsappDispatch.sentCount += 1;
        console.log(`✅ [Twilio WhatsApp] Delivered to ${contact.name} (${e164})`);
      } catch (waErr) {
        whatsappDispatch.errors.push(`${contact.name}: ${waErr.message}`);
        console.warn(`⚠️ [Twilio WhatsApp Error] ${e164}:`, waErr.message);
      }
    }

    dispatchResults.push({
      ...linkEntry,
      smsSent: contactSmsSent,
      whatsappSent: contactWaSent,
      status:
        contactSmsSent || contactWaSent || emailDispatchResult?.success
          ? 'DISPATCHED'
          : 'LINK_READY',
    });
  }

  // 3. Fast2SMS Indian Carrier SMS Bulk Dispatch
  if (phoneNumbersForSMS.length > 0 && hasFast2Sms) {
    const f2sRes = await sendFast2SMS(phoneNumbersForSMS.join(','), links.emergencyMessage);
    if (f2sRes?.success) {
      smsDispatch.sent = true;
      smsDispatch.sentCount = phoneNumbersForSMS.length;
      dispatchResults.forEach((entry) => {
        entry.smsSent = true;
        entry.status = 'DISPATCHED';
      });
    } else if (f2sRes?.error) {
      smsDispatch.errors.push(String(f2sRes.error));
    }
  }

  if (smsDispatch.sentCount > 0) {
    smsDispatch.sent = true;
  }
  if (whatsappDispatch.sentCount > 0) {
    whatsappDispatch.sent = true;
  }

  return {
    ...links,
    emailDispatch: emailDispatchResult,
    smsDispatch,
    whatsappDispatch,
    contactsDispatched: dispatchResults,
  };
};

/**
 * Send a direct single SMS via configured backend gateway (Twilio or Fast2SMS),
 * falling back gracefully with normalized sms: and WhatsApp URLs.
 */
const sendSingleSMS = async ({ phone, contactName, message }) => {
  const { e164, local10 } = normalizePhone(phone);
  const cleanMessage = formatSmsSafeMessage(message);
  const smsUrl = buildSmsUrl(phone, cleanMessage);
  const whatsappUrl = buildWhatsAppUrl(phone, message || cleanMessage);

  const twilioClient = getTwilioClient();
  const hasTwilioSms = Boolean(twilioClient && process.env.TWILIO_PHONE_NUMBER);
  const hasFast2Sms = Boolean(process.env.FAST2SMS_API_KEY);
  const hasTextbelt = Boolean(process.env.TEXTBELT_API_KEY);

  if (hasTwilioSms && e164) {
    try {
      await twilioClient.messages.create({
        body: cleanMessage,
        from: process.env.TWILIO_PHONE_NUMBER,
        to: e164,
      });
      return {
        gatewayConfigured: true,
        sent: true,
        provider: 'twilio',
        recipient: e164,
        contactName: contactName || null,
        smsUrl,
        whatsappUrl,
      };
    } catch (err) {
      return {
        gatewayConfigured: true,
        sent: false,
        provider: 'twilio',
        recipient: e164,
        contactName: contactName || null,
        error: err.message,
        smsUrl,
        whatsappUrl,
      };
    }
  }

  if (hasFast2Sms && local10 && local10.length === 10) {
    const f2s = await sendFast2SMS(local10, cleanMessage);
    return {
      gatewayConfigured: true,
      sent: Boolean(f2s?.success),
      provider: 'fast2sms',
      recipient: e164 || local10,
      contactName: contactName || null,
      error: f2s?.success ? null : f2s?.error || 'Fast2SMS delivery failed',
      smsUrl,
      whatsappUrl,
    };
  }

  if (hasTextbelt && e164) {
    const tb = await new Promise((resolve) => {
      try {
        const postData = JSON.stringify({
          phone: e164,
          message: cleanMessage,
          key: process.env.TEXTBELT_API_KEY,
        });
        const req = https.request(
          {
            hostname: 'textbelt.com',
            path: '/text',
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(postData),
            },
          },
          (res) => {
            let data = '';
            res.on('data', (c) => (data += c));
            res.on('end', () => {
              try {
                resolve(JSON.parse(data));
              } catch {
                resolve({ success: false, error: 'Invalid response from Textbelt' });
              }
            });
          }
        );
        req.on('error', (err) => resolve({ success: false, error: err.message }));
        req.write(postData);
        req.end();
      } catch (err) {
        resolve({ success: false, error: err.message });
      }
    });

    return {
      gatewayConfigured: true,
      sent: Boolean(tb?.success),
      provider: 'textbelt',
      recipient: e164,
      contactName: contactName || null,
      error: tb?.success ? null : tb?.error || 'Textbelt delivery failed',
      smsUrl,
      whatsappUrl,
    };
  }

  return {
    gatewayConfigured: false,
    sent: false,
    provider: null,
    recipient: e164 || phone || '',
    contactName: contactName || null,
    smsUrl,
    whatsappUrl,
  };
};

module.exports = {
  formatEmergencyMessage,
  formatSmsSafeMessage,
  buildDispatchLinks,
  sendEmergencyNotifications,
  sendSingleSMS,
};
