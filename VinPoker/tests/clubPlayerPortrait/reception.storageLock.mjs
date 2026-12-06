import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';

// A real row-lock holder, not a sleep or a mocked RLS/storage transaction.
export async function whileStoragePublicationBlocked({database,member,sql,upload,revoke}) {
 const tag='portrait_wait_'+randomBytes(8).toString('hex');
 const holder=spawn('psql',[database,'-X','-qAt','-v','ON_ERROR_STOP=1'],{stdio:['pipe','pipe','pipe']});
 let output='';holder.stdout.on('data',chunk=>{output+=chunk;});holder.stderr.resume();
 const exit=new Promise((resolve,reject)=>{holder.on('error',reject);holder.on('exit',code=>resolve(code));});
 let pending;
 const until=async(check,label)=>{const deadline=Date.now()+10000;while(Date.now()<deadline){const result=check();if(result)return result;await new Promise(resolve=>setTimeout(resolve,30));}throw new Error(label);};
 try {
  holder.stdin.write(`SET application_name='${tag}';BEGIN;SELECT 1 FROM public.club_members WHERE id='${member}' FOR UPDATE;SELECT 'holder_ready';\n`);
  await until(()=>output.includes('holder_ready'),'member lock holder not ready');
  const pid=sql(`SELECT pid FROM pg_stat_activity WHERE application_name='${tag}'`);assert.match(pid,/^[0-9]+$/);
  pending=upload().then(response=>({response}),error=>({error}));
  const observed=await until(()=>sql(`SELECT count(*) FROM pg_stat_activity WHERE ${pid}=ANY(pg_blocking_pids(pid)) AND wait_event_type='Lock'`)!=='0','real Storage publication never waited on member holder');
  assert(observed);await revoke();
  holder.stdin.end('ROLLBACK;\n\\q\n');assert.equal(await exit,0,'lock holder exited cleanly');
  const completed=await pending;if(completed.error)throw completed.error;
  return {response:completed.response,blockingObserved:true,waitEventType:'Lock'};
 } finally {
  if(holder.exitCode===null&&!holder.stdin.destroyed)holder.stdin.end('ROLLBACK;\n\\q\n');
  await exit;if(pending)await pending;
 }
}
