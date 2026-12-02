import type { AuthError } from '@supabase/supabase-js';

const messages: Record<string, string> = {
  invalid_credentials: 'Nesprávný e-mail nebo heslo.',
  user_already_exists: 'Účet s tímto e-mailem už existuje. Přihlas se.',
  email_exists: 'Účet s tímto e-mailem už existuje. Přihlas se.',
  same_password: 'Nové heslo musí být jiné než současné.',
  weak_password: 'Heslo je příliš slabé. Použij aspoň 8 znaků.',
  email_address_invalid: 'E-mail nevypadá platně.',
  validation_failed: 'Zkontroluj e-mail a heslo.',
  over_request_rate_limit: 'Příliš mnoho pokusů. Zkus to za chvíli.',
  signup_disabled: 'Registrace je teď vypnutá.',
};

export function authErrorMessage(error: AuthError): string {
  if (error.code && messages[error.code]) return messages[error.code]!;
  if (error.name === 'AuthRetryableFetchError') return 'Nejde se připojit. Zkontroluj internet a zkus to znovu.';
  return 'Něco se nepovedlo. Zkus to znovu.';
}
