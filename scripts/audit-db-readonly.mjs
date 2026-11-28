import pg from "pg";
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
// Only the disposable database created by this CI run is allowed.
if (process.env.GITHUB_ACTIONS !== "true" || process.env.LOCAL_HOMOLOGATION === "true") throw Error("CI_ISOLATED_ONLY");
const url = new URL(process.env.LOCAL_ADMIN_DATABASE_URL || "");
if (!["127.0.0.1","localhost","[::1]"].includes(url.hostname) || url.pathname !== "/horse_power_local")
  throw Error("CI_ISOLATED_ONLY");
const client = new pg.Client({connectionString:url.toString(),ssl:false,connectionTimeoutMillis:5000});
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  // Inventory structural metadata, not business data. An absent policy is not evidence of exposure.
  const schemas = ["horse_power","platform_admin"];
  const fk = await client.query(`
    SELECT n.nspname AS schema, COUNT(*)::int AS foreign_keys,
     COUNT(*) FILTER (WHERE NOT EXISTS (
      SELECT 1 FROM pg_index i WHERE i.indrelid=c.conrelid AND i.indisvalid AND i.indisready
        AND i.indpred IS NULL AND i.indnkeyatts>=cardinality(c.conkey)
        AND (i.indkey[0:cardinality(c.conkey)-1]::smallint[]) @> c.conkey
     ))::int AS without_covering_index
    FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE c.contype='f' AND n.nspname=ANY($1::text[]) GROUP BY n.nspname ORDER BY n.nspname`,[schemas]);
  const rls = await client.query(`
    SELECT n.nspname AS schema, COUNT(*) FILTER(WHERE c.relrowsecurity)::int AS rls_tables,
    COUNT(*) FILTER(WHERE c.relrowsecurity AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid))::int AS rls_without_policy
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relkind IN ('r','p') AND n.nspname=ANY($1::text[]) GROUP BY n.nspname ORDER BY n.nspname`,[schemas]);
  const plans = [];
  for (const [name,sql] of [
    ["orders-list","SELECT id,number,status FROM horse_power.orders WHERE tenant_id=$1 ORDER BY number DESC"],
    ["customer-list","SELECT id,name FROM horse_power.customers WHERE tenant_id=$1 ORDER BY name"],
    ["agenda-date","SELECT id,starts_at FROM horse_power.appointments WHERE tenant_id=$1 AND starts_at>=$2 AND starts_at<$3"],
  ]) {
    const args=name==="agenda-date"?["local-a","2026-11-23","2026-11-24"]:["local-a"];
    const {rows}=await client.query("EXPLAIN (FORMAT JSON) "+sql,args);
    const plan=rows[0]["QUERY PLAN"][0].Plan;
    plans.push({query:name,node:plan["Node Type"],estimated_rows:plan["Plan Rows"],estimated_cost:plan["Total Cost"]});
  }
  const result={scope:"PostgreSQL 17 disposable seeded database only; not a production diagnosis",foreign_keys:fk.rows,rls:rls.rows,plans};
  const output=resolve(process.env.RUNNER_TEMP||"/tmp","audit-db-readonly");mkdirSync(output,{recursive:true});
  writeFileSync(resolve(output,"metadata-and-plans.json"),JSON.stringify(result,null,2)+"\n");
  await client.query("ROLLBACK");
  console.log("AUD-15/21: collected structural metadata and representative read-only query plans; no index/policy writes.");
} finally {
  await client.end().catch(()=>{});
}
