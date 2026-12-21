function requireCanonicalPaymentEmail(email) {
  if (typeof email !== 'string' || !email.trim()) {
    throw Object.assign(new Error('Please verify your email address before making a payment. Email verification is currently unavailable.'), {
      statusCode: 403,
    });
  }
}

module.exports = requireCanonicalPaymentEmail;
