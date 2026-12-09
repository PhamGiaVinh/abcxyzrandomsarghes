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

export function fixtureFailure(raw){
  if(typeof raw!=='string')return 'unclassified_fixture_failure';
  for(const [code,label] of [['P0002','no_data_found'],['23505','unique_violation'],['23514','check_violation'],['42501','insufficient_privilege'],['42P01','undefined_table'],['42883','undefined_function'],['P0001','fixture_exception']]){
    if(new RegExp('ERROR:\\s+'+code+'\\b').test(raw))return label;
  }
  return 'unclassified_fixture_failure';
}
