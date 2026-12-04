/**
 * HSF email relay: a Google Apps Script web app that sends the platform's
 * notification emails from the Gmail account that deploys it. No domain or DNS
 * setup is needed. Setup steps are in docs/email-setup.md.
 *
 * The Supabase Edge Functions POST JSON to this web app:
 *   { secret, to, subject, html, reply_to?, name? }
 * and it answers (always HTTP 200, which is how Apps Script works):
 *   { ok: true, remaining }  or  { ok: false, error }
 *
 * The shared secret lives in Script Properties (RELAY_SECRET), never in this file.
 * Run setup() once to create it; run rotateSecret() to replace it.
 */

var LIMITS = { subject: 200, html: 200000, name: 80 };
// One plain address: no lists, names or angle brackets.
var EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

/** Run once after pasting this file. Creates the secret and shows it in the log. */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('RELAY_SECRET');
  if (!secret) {
    secret = newSecret_();
    props.setProperty('RELAY_SECRET', secret);
  }
  Logger.log('Relay secret (give this to the developers privately): ' + secret);
  Logger.log('Emails this account can still send today: ' + MailApp.getRemainingDailyQuota());
}

/** Replaces the secret, for example if it was shared by mistake. Update GMAIL_RELAY_SECRET in Supabase afterwards. */
function rotateSecret() {
  var secret = newSecret_();
  PropertiesService.getScriptProperties().setProperty('RELAY_SECRET', secret);
  Logger.log('New relay secret: ' + secret);
}

function doPost(e) {
  try {
    var secret = PropertiesService.getScriptProperties().getProperty('RELAY_SECRET');
    if (!secret) return reply_({ ok: false, error: 'not configured: run setup()' });

    var request;
    try {
      request = JSON.parse((e && e.postData && e.postData.contents) || '');
    } catch (err) {
      return reply_({ ok: false, error: 'invalid request' });
    }
    if (!request || typeof request !== 'object') return reply_({ ok: false, error: 'invalid request' });
    if (!safeEqual_(String(request.secret || ''), secret)) return reply_({ ok: false, error: 'unauthorized' });

    var to = String(request.to || '').trim();
    var subject = String(request.subject || '').trim();
    var html = String(request.html || '');
    var replyTo = request.reply_to == null ? '' : String(request.reply_to).trim();
    var name = request.name == null ? 'HSF' : String(request.name).trim();

    if (!EMAIL.test(to)) return reply_({ ok: false, error: 'invalid recipient' });
    if (replyTo && !EMAIL.test(replyTo)) return reply_({ ok: false, error: 'invalid reply_to' });
    if (!subject || subject.length > LIMITS.subject || /[\r\n]/.test(subject)) return reply_({ ok: false, error: 'invalid subject' });
    if (!html.trim() || html.length > LIMITS.html) return reply_({ ok: false, error: 'invalid html' });
    if (!name || name.length > LIMITS.name || /[\r\n]/.test(name)) return reply_({ ok: false, error: 'invalid name' });

    var quota = MailApp.getRemainingDailyQuota();
    if (quota < 1) return reply_({ ok: false, error: 'daily email limit reached' });

    // Supply the plain-text body required by MailApp alongside the HTML versions of our templates.
    var body = html.replace(/<(?:br\s*\/?|\/p|hr\s*\/?)>/gi, '\n')
      .replace(/<[^>]*>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
    var message = { to: to, subject: subject, body: body || subject, htmlBody: html, name: name };
    if (replyTo) message.replyTo = replyTo;
    MailApp.sendEmail(message);
    return reply_({ ok: true, remaining: quota - 1 });
  } catch (err) {
    // Shown to the Edge Function (which only logs it); never includes the secret.
    return reply_({ ok: false, error: 'send failed: ' + (err && err.message ? err.message : String(err)) });
  }
}

/** Visiting the URL in a browser shows this, which confirms the deployment is reachable. */
function doGet() {
  return reply_({ ok: false, error: 'HSF email relay is running; send a POST request' });
}

function reply_(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

// Compares without stopping at the first different character.
function safeEqual_(a, b) {
  var diff = a.length ^ b.length;
  for (var i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function newSecret_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}
