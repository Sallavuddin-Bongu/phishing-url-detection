/**
 * PhishGuard mail relay - sends OTP emails from YOUR Gmail account.
 * 1. Change SECRET below to your own long random word (letters and numbers).
 * 2. Deploy > New deployment > Web app > Execute as: Me, Who has access: Anyone.
 * 3. Copy the Web app URL with the Copy button (it ends with /exec) into MAIL_SCRIPT_URL.
 *    Do not copy it from the browser's address bar - Google changes the address there.
 * Opening the URL in a browser shows a hint (first letter, last letter, length) of the secret
 * in the deployed version, so you can check it matches MAIL_SCRIPT_SECRET.
 * Free Gmail accounts can send about 100 emails per day this way.
 */
var SECRET = 'PUT-YOUR-WORD-HERE';

function doPost(e) {
  try {
    var d = JSON.parse(e.postData.contents);
    if (String(d.secret).trim() !== SECRET.trim()) return reply({ ok: false, error: 'wrong secret' });
    if (!d.to || !d.subject) return reply({ ok: false, error: 'missing to/subject' });
    MailApp.sendEmail({ to: d.to, subject: d.subject, body: d.text || '', htmlBody: d.html || d.text || '',
                        name: d.name || 'PhishGuard AI' });
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  }
}

function doGet() {
  var s = SECRET.trim();
  return reply({ ok: true, hint: s.charAt(0) + '...' + s.charAt(s.length - 1) + ' (' + s.length + ' characters)' });
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
