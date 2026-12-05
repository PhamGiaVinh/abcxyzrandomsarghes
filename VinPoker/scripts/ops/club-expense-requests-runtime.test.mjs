import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseExpenseTestConfig} from './club-expense-requests-runtime.mjs';

const valid=()=>({PGHOST:'127.0.0.1',PGPORT:'5588',PGUSER:'postgres',
 EXPENSE_TEST_CLUSTER_DIRECTORY:'/tmp/owned-expense/data',EXPENSE_TEST_DATABASE:'vinpoker_ops_expense_ci_001',
 EXPENSE_TEST_AUTH_BINARY:'/tmp/auth',EXPENSE_TEST_AUTH_MIGRATIONS:'/tmp/auth-migrations',
 EXPENSE_TEST_REST_BINARY:'/tmp/postgrest',EXPENSE_TEST_SCHEMA_DIRECTORY:'/tmp/reviewed-schema',
 EXPENSE_TEST_OUTPUT_DIRECTORY:'/tmp/expense-evidence',EXPENSE_TEST_AUTH_PORT:'5610',EXPENSE_TEST_REST_PORT:'5611'});
test('requires explicit local database and fresh-test naming before any process launch',()=>{
 for(const patch of [{PGHOST:'db.example.com'},{PGHOST:'::'},{PGUSER:'service_role'},
  {EXPENSE_TEST_DATABASE:'postgres'},{EXPENSE_TEST_DATABASE:'vinpoker_ops_expense_a;DROP DATABASE postgres'},
  {EXPENSE_TEST_CLUSTER_DIRECTORY:''}])assert.throws(()=>parseExpenseTestConfig({...valid(),...patch}));
});
test('requires distinct valid service/database ports',()=>{
 for(const patch of [{PGPORT:'not-a-port'},{PGPORT:'0'},{EXPENSE_TEST_AUTH_PORT:'5588'},
  {EXPENSE_TEST_REST_PORT:'5610'},{EXPENSE_TEST_REST_PORT:'65536'}])assert.throws(()=>parseExpenseTestConfig({...valid(),...patch}));
});
test('does not guess binaries, schema, output or migration locations',()=>{
 for(const key of ['EXPENSE_TEST_AUTH_BINARY','EXPENSE_TEST_AUTH_MIGRATIONS','EXPENSE_TEST_REST_BINARY',
 'EXPENSE_TEST_SCHEMA_DIRECTORY','EXPENSE_TEST_OUTPUT_DIRECTORY'])assert.throws(()=>parseExpenseTestConfig({...valid(),[key]:''}));
});
test('accepts a complete local configuration without exposing inherited credentials',()=>{
 const config=parseExpenseTestConfig({...valid(),SUPABASE_SERVICE_ROLE_KEY:'DO_NOT_COPY',DATABASE_URL:'DO_NOT_COPY'});
 assert.equal(config.database,'vinpoker_ops_expense_ci_001');assert.equal(config.port,5588);
 assert(!JSON.stringify(config).includes('DO_NOT_COPY'));
});
