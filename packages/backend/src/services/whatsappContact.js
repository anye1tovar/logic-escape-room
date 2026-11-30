function normalizeWhatsAppUsername(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const username = raw.replace(/^@/, '');
  if (!/^(?=.*[a-zA-Z])[a-zA-Z0-9._]{1,64}$/.test(username)) {
    const error = new Error('Nombre de usuario de WhatsApp invalido');
    error.status = 400;
    throw error;
  }
  return username;
}

module.exports = { normalizeWhatsAppUsername };
