import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registrationFailure} from './cashier-tour-edge-failure.mjs';

test('distinguishes a known routing failure from a payment configuration failure',()=>{
  assert.equal(registrationFailure(500,{error:'Registration unavailable'}),'registration failed (500; Registration unavailable)');
  assert.equal(registrationFailure(500,{error:'Payment configuration unavailable'}),'registration failed (500; Payment configuration unavailable)');
});
test('never serializes an arbitrary backend payload, token or account into failure logs',()=>{
  for(const body of [null,{},'private body',{error:'PRIVATE_TOKEN_123',account:'private account'},{error:{message:'private nested value'}},['private array']]){
    assert.equal(registrationFailure(500,body),'registration failed (500; unclassified backend response)');
  }
  assert.equal(registrationFailure(500,{error:'Registration unavailable',token:'PRIVATE_TOKEN_123'}),'registration failed (500; Registration unavailable)');
});
test('only prints a valid integer HTTP status',()=>{
  for(const status of ['PRIVATE_STATUS',null,NaN,99,600,500.1])assert.equal(registrationFailure(status,null),'registration failed (unknown; unclassified backend response)');
});
