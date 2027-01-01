// Read-only review list for the disposable rehearsals. No database connection.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../supabase/", import.meta.url));
const dir = join(root, "pending-migrations");
const pins = JSON.parse(readFileSync(new URL("./release-sql.json",import.meta.url),"utf8"));
const sha = text => createHash("sha256").update(text).digest("hex");
const version = name => Number(name.slice(8,14));

export function reviewSequence(files, catalog, digest) {
  const names = files.filter(f=>/^(?:ROLLBACK_)?202701(?:29|30).*\.sql$/i.test(f)).sort();
  if (JSON.stringify(names)!==JSON.stringify(Object.keys(pins).sort())) throw Error("Unexpected SQL inventory");
  const promoted = new Set(catalog.map(f=>f.slice(0,14)));
  for (const name of names) {
    if (!/^(?:ROLLBACK_)?202701(?:29|30)\d{6}_\w+\.sql$/.test(name)) throw Error("Invalid SQL inventory");
    if (promoted.has(name.slice(0,14))) throw Error("Migration collision " + name);
    if (digest(name)!==pins[name]) throw Error("SQL digest changed " + name);
  }
  const sequence = (prefix,count) => {
    const list = names.filter(f=>f.startsWith(prefix));
    if (list.length!==count || list.some((name,i)=>version(name)!==i+1)) throw Error("Invalid sequence " + prefix);
    return list;
  };
  const january = sequence("20270129",162);
  const extensions = sequence("20270130",110);
  const rollbacks = extensions.toReversed().map(name=>"ROLLBACK_"+name);
  if (rollbacks.some(name=>!pins[name])) throw Error("Missing rollback");
  const excluded = [17,48,85].map(n=>january[n-1]);
  const activations = [106,107].map(n=>january[n-1]);
  // 111 replaces unapplied 85 at its dependency position. Never replay both.
  const base = january.filter(name=>![17,48,106,107,111].includes(version(name)))
    .map(name=>version(name)===85?january[110]:name);
  return {base,extensions,activations,excluded,rollbacks};
}

export function loadSequence() {
  return reviewSequence(readdirSync(dir),readdirSync(join(root,"migrations")),
    name=>sha(readFileSync(join(dir,name),"utf8").replaceAll("\r\n","\n")));
}

if (import.meta.main) {
  const plan=loadSequence();
  console.log("REVIEW ONLY | no production catalog check | SHA-256 LF");
  for (const [group,list] of Object.entries(plan)) {
    console.log(group,list.length);
    list.forEach((name,i)=>console.log(group,i+1,name,pins[name]));
  }
}
