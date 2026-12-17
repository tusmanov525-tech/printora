// K-18 / K-20: safety checks before `npm run verify` drops and recreates the TEST database.
// Three independent conditions, all required:
//   1) name:    the database is exactly <DB_NAME>_test and DB_NAME itself is valid;
//   2) marker:  the database carries the comment PRINTORA_TEST_DATABASE (set only by db:setup,
//               only on the test database) — so a main database is never accepted;
//   3) content: EVERY table in the public schema is known to this guard and contains only test data.
//               A table the guard does not know about makes it refuse (new tables must be added here).
export const TEST_DB_MARKER = "PRINTORA_TEST_DATABASE";
const NAME = /^[a-z][a-z0-9_]{0,40}$/;

export function checkTestDbName(mainName, testName) {
  if (!mainName || !NAME.test(mainName)) return `DB_NAME "${mainName ?? ""}" is missing or invalid`;
  if (mainName.endsWith("_test")) return `DB_NAME "${mainName}" already ends with _test — refusing (it may be the main database)`;
  if (testName !== `${mainName}_test`) return `test database must be exactly "${mainName}_test", got "${testName}"`;
  return null;
}

/** For each table: SQL counting rows that are NOT test data. */
export const TABLE_CHECKS = {
  schema_migrations: null, // migration bookkeeping, no business data
  otp_challenges: null, // short-lived login codes, no business data
  users: "select count(*) from users where not is_test",
  organizations: "select count(*) from organizations where not is_test",
  books: "select count(*) from books where not is_test",
  internal_roles: "select count(*) from internal_roles r join users u on u.id = r.user_id where not u.is_test",
  memberships: "select count(*) from memberships m join organizations o on o.id = m.org_id join users u on u.id = m.user_id where not (o.is_test and u.is_test)",
  sessions: "select count(*) from sessions s join users u on u.id = s.user_id where not u.is_test",
  book_prices: "select count(*) from book_prices p join books b on b.id = p.book_id where not b.is_test",
  orders: "select count(*) from orders o join organizations g on g.id = o.org_id where not g.is_test",
  order_items: "select count(*) from order_items i join organizations g on g.id = i.org_id join books b on b.id = i.book_id where not (g.is_test and b.is_test)",
  order_number_counters: "select count(*) from order_number_counters c join organizations g on g.id = c.org_id where not g.is_test",
  payments: "select count(*) from payments p join organizations g on g.id = p.org_id join users u on u.id = p.created_by where not (g.is_test and u.is_test)",
  order_status_events: "select count(*) from order_status_events e join organizations g on g.id = e.org_id left join users u on u.id = e.changed_by where not g.is_test or (e.changed_by is not null and not coalesce(u.is_test, false))",
  order_delivery_events: "select count(*) from order_delivery_events e join organizations g on g.id = e.org_id left join users u on u.id = e.changed_by where not g.is_test or (e.changed_by is not null and not coalesce(u.is_test, false))",
  telegram_link_codes: "select count(*) from telegram_link_codes c join users u on u.id = c.user_id where not u.is_test",
  telegram_links: "select count(*) from telegram_links l join users u on u.id = l.user_id where not u.is_test",
  telegram_logins: "select count(*) from telegram_logins l join users u on u.id = l.user_id where not u.is_test",
  price_items: null, price_item_prices: null, price_rules: null, // PRINTORA tariffs (configuration)
  telegram_auto_messages: null, telegram_broadcasts: null, // bot message settings and send log (texts written by PRINTORA)
  owner_report_settings: null, owner_report_runs: null, // 033: the Owner's daily report — setting and send log (no customer data)
  backup_runs: null, // 034: nightly backup log (dates and sizes only)
  site_settings: null, // 038: landing page contacts and texts (PRINTORA's own, no customer data)
  signup_requests: "select count(*) from signup_requests where not is_test",
  order_feedback: "select count(*) from order_feedback where not is_test",
  monthly_salaries: "select count(*) from monthly_salaries where not is_test",
  salary_accruals: "select count(*) from salary_accruals where not is_test",
  staff_archive: "select count(*) from staff_archive a join users u on u.id = a.user_id where not u.is_test",
  staff_positions: null, // positions and their rights (configuration)
  finance_entries: "select count(*) from finance_entries where not is_test",
  cash_counts: "select count(*) from cash_counts c join users u on u.id = c.created_by where not (c.is_test and u.is_test)", // 046
  book_announcements: "select count(*) from book_announcements where not is_test", // 062
  brands: "select count(*) from brands where not is_test", // 063
  pay_reminder_settings: null, // 072: one setting row (PRINTORA texts, no customer data)
  pay_reminder_optout: "select count(*) from pay_reminder_optout x join organizations g on g.id = x.org_id where not g.is_test", // 072
  pay_reminders_sent: "select count(*) from pay_reminders_sent where not is_test", // 072
  contract_template: null, // 070: the contract text (a setting, no customer data)
  contracts: "select count(*) from contracts c join organizations g on g.id = c.org_id where not (c.is_test and g.is_test)", // 070
  order_files: "select count(*) from order_files f join organizations g on g.id = f.org_id where not g.is_test", // 074
  sales_targets: null, // 069: a target per month (a setting, no customer data)
  price_changes: "select count(*) from price_changes where not is_test", // 068
  price_change_lines: "select count(*) from price_change_lines l join price_changes c on c.id = l.change_id where not c.is_test", // 068
  equipment: null, // 067: the machine list (a setting, no customer data)
  equipment_events: "select count(*) from equipment_events where not is_test", // 067
  recurring_expenses: null, // 066: the list of monthly expenses (a setting, no customer data); payments are finance_entries
  finance_budgets: null, // 065: a limit per expense type (a setting, no customer data)
  monthly_statement_settings: null, monthly_statement_runs: null, // 061: one setting row and the send log (no customer data)
  purchase_orders: "select count(*) from purchase_orders where not is_test", // 058
  purchase_order_lines: "select count(*) from purchase_order_lines l join purchase_orders p on p.id = l.po_id where not p.is_test", // 058
  complaints: "select count(*) from complaints c join organizations g on g.id = c.org_id join users u on u.id = c.created_by where not (c.is_test and g.is_test and u.is_test)", // 056
  attendance_settings: null, // 055: one setting row
  attendance: "select count(*) from attendance a join users u on u.id = a.user_id where not (a.is_test and u.is_test)", // 055
  customer_advances: "select count(*) from customer_advances a join organizations g on g.id = a.org_id join users u on u.id = a.created_by where not (a.is_test and g.is_test and u.is_test)", // 054
  term_reminder_settings: null, // 053: one setting row (no customer data)
  term_reminders_sent: "select count(*) from term_reminders_sent t join organizations g on g.id = t.org_id where not (t.is_test and g.is_test)", // 053
  production_defects: "select count(*) from production_defects d join users u on u.id = d.created_by where not (d.is_test and u.is_test)", // 051
  customer_followups: "select count(*) from customer_followups c join organizations g on g.id = c.org_id join users u on u.id = c.created_by where not (c.is_test and g.is_test and u.is_test)", // 049
  wh_moves: "select count(*) from wh_moves where not is_test",
  wh_items: null, // 023: warehouse item list (materials and links to catalogue books)
  wh_supplier_payments: "select count(*) from wh_supplier_payments where not is_test",
  book_recipe: null, // 025: which materials go into a book (configuration)
  paper_types: null, // 026: paper types and their surcharge (configuration)
  wh_order_paper: "select count(*) from wh_order_paper where not is_test",
  production_work: "select count(*) from production_work where not is_test",
  salary_payments: "select count(*) from salary_payments where not is_test",
  production_tasks: "select count(*) from production_tasks where not is_test",
  pay_rates: null, // 030: pay rates per stage and format (configuration)
  book_formats: null, // 027: A4 / A5 and the A5 percentage (configuration)
  wh_suppliers: null, // 024: supplier names (configuration; debts are computed from test/real-marked records)
  finance_accounts: null, finance_categories: null, // 022: cash boxes and income/expense types (configuration)
  telegram_settings: null, // bot settings (files chat id), no business data
  book_requests: "select count(*) from book_requests r join organizations g on g.id = r.org_id where not g.is_test",
  audit_log: "select count(*) from audit_log a left join organizations g on g.id = a.org_id left join users u on u.id = a.actor_user_id where (a.org_id is not null and not coalesce(g.is_test, false)) or (a.actor_user_id is not null and not coalesce(u.is_test, false))",
};

/** Returns a list of problems (empty = safe to drop). `client` must be connected to the test DB as the owner. */
export async function checkTestDb(client) {
  const problems = [];
  const marker = await client.query("select shobj_description(oid, 'pg_database') as c from pg_database where datname = current_database()");
  if (marker.rows[0]?.c !== TEST_DB_MARKER) problems.push(`database is not marked ${TEST_DB_MARKER}`);
  const tables = (await client.query("select tablename from pg_tables where schemaname = 'public' order by 1")).rows.map((r) => r.tablename);
  await client.query("begin");
  try {
    await client.query("select set_config('app.zone','internal',true)"); // owner: sees all rows through RLS
    for (const t of tables) {
      if (!(t in TABLE_CHECKS)) { problems.push(`unknown table "${t}" — add it to scripts/verify-guard.mjs`); continue; }
      const sql = TABLE_CHECKS[t];
      if (!sql) continue;
      const n = Number((await client.query(sql)).rows[0].count);
      if (n) problems.push(`table "${t}" has ${n} non-test row(s)`);
    }
  } finally {
    await client.query("rollback");
  }
  return problems;
}
