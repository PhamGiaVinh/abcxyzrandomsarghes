// Disposable E2E diagnostics only. Never print arbitrary response bodies,
// credentials, headers or database error text into an Actions log.
const knownErrors=new Set([
  'Payment configuration unavailable',
  'SePay master account missing',
  'Club bank account unavailable',
  'SePay master account is not exclusive to this club',
  'Registration unavailable',
  'Registration intent unavailable',
]);
export function registrationFailure(status,body){
  const http=Number.isInteger(status)&&status>=100&&status<=599?status:'unknown';
  const reason=knownErrors.has(body?.error)?body.error:'unclassified backend response';
  return `registration failed (${http}; ${reason})`;
}
