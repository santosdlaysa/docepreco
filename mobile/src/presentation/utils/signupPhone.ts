export function getSignupPhone(phone: string, countryCode: string): string | null {
  const input = phone.trim();
  if (!/^\+?[\d\s().-]+$/.test(input)) return null;

  const digits = (input.startsWith('+') ? input : countryCode + input).replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}
