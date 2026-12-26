const minutes = 15;

function resetEmail(origin, token) {
  // The origin and base64url token are validated before interpolation.
  const link = origin + '/reset-password#' + token;
  const intro = 'Use this single-use link within ' + minutes + ' minutes to choose a new FitPod password.';
  const safety = 'If you didn’t request this, ignore this email. Your password will stay the same.';
  const security = 'Never share this link. Resetting your password signs you out of all devices.';
  return {
    subject: 'Reset your FitPod password',
    text: ['FitPod', 'Reset your password', intro, 'Copy the entire address into your browser:', link, safety, security].join('\n\n'),
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#080908;color:#fff;font:16px/1.55 Arial,sans-serif">
<div style="max-width:520px;margin:0 auto;padding:28px 20px;background:#151615">
  <strong style="color:#C6F135;font-size:24px">.FitPod</strong>
  <h1 style="font-size:26px;line-height:1.2">Reset your password</h1>
  <p>${intro}</p>
  <p style="font-size:14px;color:#ddd">Copy the entire address below into your browser to reset your password. Never forward this email.</p>
  <div style="background:#222;padding:14px;border-radius:10px;color:#C6F135;word-break:break-all;font-size:15px">${link}</div>
  <p style="border-top:1px solid #444;padding-top:18px">${safety}</p>
  <p style="color:#ccc;font-size:14px">${security}</p>
</div></body></html>`,
  };
}

module.exports = { minutes, resetEmail };
