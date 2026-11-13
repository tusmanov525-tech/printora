// DEMO data for the 11.11.2026 presentation (PO decisions 10.11.2026). TEST data only (D-65): every row is
// is_test = true and every organisation name ends with "(DEMO)". It only ADDS rows — nothing existing is changed
// or deleted — and each part runs once: a part whose data already exists is skipped.
//   part 1: 3 customers (ILM, BLP, LNG), 8 orders            — presentation slides, 10.11.2026
//   part 2: 9 more books, 3 customers (ZKO, KLJ, AKD), 8 orders — presentation demo v0.1 (admin + mobile store)
// Usage: npm run db:demo   (after db:migrate and db:seed; local database only)
import pg from "pg";
import { url, isTest } from "./env.mjs";

const e = process.env;
// local database, or the dedicated hosted DEMO database (marker set by scripts/neon-setup.mjs, PO 13.11.2026)
const local = ["localhost", "127.0.0.1", "::1"].includes(e.DB_HOST);
if (isTest) { console.error("demo: refused — the test database is managed by the tests"); process.exit(2); }

const c = new pg.Client({ connectionString: url("printora_migrator", false) });
await c.connect();
const q = (sql, p = []) => c.query(sql, p);
if (!local) {
  const m = (await q("select shobj_description(oid, 'pg_database') as c from pg_database where datname = current_database()")).rows[0]?.c;
  if (m !== "PRINTORA_DEMO_DATABASE") { console.error("demo: refused — not local and not the marked DEMO database"); await c.end(); process.exit(2); }
}
const has = async (prefix) => (await q("select 1 from organizations where order_prefix = $1", [prefix])).rowCount > 0;
try {
  await q("begin");
  await q("select set_config('app.zone','internal',true)");
  const admin = (await q("select id from users where phone = '+998900000002' and is_test")).rows[0]?.id;
  if (!admin) throw new Error("run `npm run db:seed` first (test PRINTORA admin +998900000002 not found)");
  // status history and payments are recorded in the name of the test PRINTORA admin
  await q("select set_config('app.user_id', $1, true)", [admin]);

  const days = (n) => new Date(Date.now() - n * 86400000);
  const ymd = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(d);
  let books = {};
  const loadBooks = async () => {
    books = Object.fromEntries((await q("select id, title, price_tiyin from books where is_test and is_active")).rows
      .map((b) => [b.title.replace(/\s*\(TEST\)$/, ""), b]));
  };
  const book = (t) => { if (!books[t]) throw new Error(`test book missing: ${t}`); return books[t]; };

  async function org(name, prefix, phone, person, address, type = "CENTER") {
    const o = (await q("insert into organizations(org_type, name, contact_phone, address, is_test, created_by, order_prefix) values ($1,$2,$3,$4,true,$5,$6) returning id",
      [type, name, phone, address, admin, prefix])).rows[0].id;
    const u = (await q("insert into users(phone, full_name, is_test) values ($1,$2,true) returning id", [phone, person])).rows[0].id;
    await q("insert into memberships(user_id, org_id, role) values ($1,$2,'OWNER')", [u, o]);
    return { id: o, owner: u };
  }
  async function order(o, via, ago, lines, note = null) {
    const total = lines.reduce((s, [t, n]) => s + Number(book(t).price_tiyin) * n, 0);
    const id = (await q("insert into orders(org_id, total_tiyin, note, created_by, placed_via, created_at, updated_at) values ($1,$2,$3,$4,$5,$6,$6) returning id",
      [o.id, total, note, via === "PRINTORA" ? admin : o.owner, via, days(ago)])).rows[0].id;
    for (const [t, n] of lines) {
      const b = book(t);
      await q("insert into order_items(order_id, org_id, book_id, title_snapshot, unit_price_tiyin, quantity, line_total_tiyin) values ($1,$2,$3,$4,$5,$6,$7)",
        [id, o.id, b.id, b.title, b.price_tiyin, n, Number(b.price_tiyin) * n]);
    }
    return { id, total };
  }
  async function move(id, ...path) {
    for (const s of path) {
      await q("select set_config('app.status_note', $1, true)", [s === "CANCELLED" ? "Mijoz buyurtmani o‘zgartirmoqchi — yangisini beradi (DEMO)" : ""]);
      // 012: DELIVERED needs a receipt record — in the demo, staff confirmed it by phone
      if (s === "DELIVERED") await q("update orders set status = $2, updated_at = now(), received_via = 'STAFF', received_note = 'Mijoz telefonda tasdiqladi (DEMO)' where id = $1", [id, s]);
      else await q("update orders set status = $2, updated_at = now() where id = $1", [id, s]);
    }
  }
  async function payment(o, ord, som, method, ago, note = null) {
    return (await q("insert into payments(org_id, order_id, amount_tiyin, method, paid_on, note, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id",
      [o.id, ord.id, Math.round(som * 100), method, ymd(days(ago)), note, admin])).rows[0].id;
  }
  const done = [];

  // ---------------- part 1 ----------------
  if (await has("ILM")) {
    console.log("demo: part 1 already present, skipped");
  } else {
    await loadBooks();
    // 1) Ilm Nuri — loyal customer: one delivered and paid, one ready and half paid, one new
    const ilm = await org("Ilm Nuri o‘quv markazi (DEMO)", "ILM", "+998900000031", "Ilm Nuri mas’uli (DEMO)", "Toshkent sh., Chilonzor tumani (DEMO)");
    const i1 = await order(ilm, "WORKSPACE", 9, [["Ingliz tili A1 — ish daftari", 40], ["Ingliz tili A2 — ish daftari", 30]], "Sentabr guruhlari uchun");
    await move(i1.id, "CONFIRMED", "PRINTING", "READY", "DELIVERED");
    await payment(ilm, i1, i1.total / 100, "BANK_TRANSFER", 6, "To‘lov topshirig‘i №118 (DEMO)");
    const i2 = await order(ilm, "PRINTORA", 4, [["IELTS Reading praktikum", 25]], "Telefon orqali qabul qilindi");
    await move(i2.id, "CONFIRMED", "PRINTING", "READY");
    await payment(ilm, i2, i2.total / 100 / 2, "CASH", 3, "Avans 50% (DEMO)");
    await order(ilm, "WORKSPACE", 0, [["Matematika — 5-sinf mashqlari", 20]]);

    // 2) Bilim Plus — printing now, one cancelled, one confirmed with a voided wrong payment
    const blp = await org("Bilim Plus maktabi (DEMO)", "BLP", "+998900000032", "Bilim Plus mas’uli (DEMO)", "Samarqand sh. (DEMO)");
    const b1 = await order(blp, "WORKSPACE", 6, [["Matematika — 5-sinf mashqlari", 60], ["Rus tili — boshlang'ich ish daftari", 45]]);
    await move(b1.id, "CONFIRMED", "PRINTING");
    const b2 = await order(blp, "WORKSPACE", 5, [["Kimyo — testlar to'plami", 15]]);
    await move(b2.id, "CANCELLED");
    const b3 = await order(blp, "PRINTORA", 2, [["Kimyo — testlar to'plami", 35]], "Direktor bilan kelishildi");
    await move(b3.id, "CONFIRMED");
    const wrong = await payment(blp, b3, 98000, "CARD", 1, "Terminal, chek 0042 (DEMO)");
    await q("update payments set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1", [wrong, admin, "Summa xato kiritilgan: 98 000 o‘rniga 49 000 (DEMO)"]);
    await payment(blp, b3, 49000, "CARD", 1, "Terminal, chek 0043 (DEMO)");

    // 3) Lingua — new customer: one confirmed unpaid, one just placed
    const lng = await org("Lingua til markazi (DEMO)", "LNG", "+998900000033", "Lingua mas’uli (DEMO)", "Buxoro sh. (DEMO)");
    const l1 = await order(lng, "WORKSPACE", 3, [["IELTS Reading praktikum", 12], ["Ingliz tili A2 — ish daftari", 18]]);
    await move(l1.id, "CONFIRMED");
    await order(lng, "WORKSPACE", 0, [["Ingliz tili A1 — ish daftari", 10]], "Iloji bo‘lsa, hafta oxirigacha");
    done.push("part 1: ILM, BLP, LNG");
  }

  // ---------------- part 2 ----------------
  if (await has("ZKO")) {
    console.log("demo: part 2 already present, skipped");
  } else {
    // 9 more TEST books (title, subject, level, pages, price so'm, added N days ago, description)
    const newBooks = [
      ["Alifbe — 1-sinf yozuv daftari", "Ona tili", "1-sinf", 48, 18000, 30, "Harflarni yozishni o‘rgatuvchi chiziqli daftar: har bir harf uchun namuna va mashq sahifasi."],
      ["Ona tili — 3-sinf ish daftari", "Ona tili", "3-sinf", 64, 25000, 28, "Darslik mavzulari bo‘yicha mashqlar, imlo va nutq o‘stirish topshiriqlari."],
      ["Mental arifmetika — 1-daraja", "Matematika", "Boshlang'ich", 60, 27000, 26, "Abakus bilan og‘zaki hisoblash mashqlari, bosqichma-bosqich murakkablashadi."],
      ["Matematika — 7-sinf mashqlari", "Matematika", "7-sinf", 96, 32000, 24, "Algebra va geometriya bo‘yicha mavzulashtirilgan mashqlar, javoblar ilovada."],
      ["Fizika — 8-sinf masalalar to‘plami", "Fizika", "8-sinf", 120, 36000, 6, "Mexanika, issiqlik va elektr bo‘limlari bo‘yicha 400 dan ortiq masala."],
      ["Tarix — 9-sinf qo‘llanma", "Tarix", "9-sinf", 140, 34000, 5, "O‘zbekiston va jahon tarixi: xronologik jadvallar, xaritalar va savollar."],
      ["Biologiya — DTM testlari", "Biologiya", "DTM", 180, 42000, 4, "Abituriyentlar uchun mavzulashtirilgan testlar va izohli javoblar."],
      ["Ingliz tili B1 — Grammar practice", "Ingliz tili", "B1", 128, 45000, 3, "B1 darajasidagi grammatika: qoidalar, misollar va mustahkamlovchi mashqlar."],
      ["IELTS Writing — Task 1 & 2", "Ingliz tili", "B2–C1", 150, 59000, 1, "IELTS yozma qismi: namunaviy javoblar, baholash mezonlari va shablonlar."],
    ];
    for (const [title, subject, level, pages, som, ago, description] of newBooks) {
      const full = `${title} (TEST)`;
      if ((await q("select 1 from books where title = $1", [full])).rowCount) continue;
      const id = (await q(
        "insert into books(title, subject, level, pages, price_tiyin, is_test, created_by, description, created_at, updated_at) values ($1,$2,$3,$4,$5,true,$6,$7,$8,$8) returning id",
        [full, subject, level, pages, som * 100, admin, description + " (DEMO)", days(ago)])).rows[0].id;
      await q("insert into book_prices(book_id, price_tiyin, set_by, valid_from) values ($1,$2,$3,$4)", [id, som * 100, admin, days(ago)]);
    }
    await loadBooks();

    // 4) Zukko — private tutor: one delivered and paid, one new
    const zko = await org("Zukko repetitor (DEMO)", "ZKO", "+998900000034", "Zukko repetitor (DEMO)", "Toshkent sh., Yunusobod tumani (DEMO)", "TUTOR");
    const z1 = await order(zko, "WORKSPACE", 22, [["Ingliz tili B1 — Grammar practice", 15]], "Yetkazish manzili: Yunusobod, 4-kvartal (DEMO)");
    await move(z1.id, "CONFIRMED", "PRINTING", "READY", "DELIVERED");
    await payment(zko, z1, z1.total / 100, "CARD", 20, "Terminal, chek 0017 (DEMO)");
    await order(zko, "WORKSPACE", 1, [["IELTS Writing — Task 1 & 2", 8], ["IELTS Reading praktikum", 8]]);

    // 5) Kelajak maktabi — school: big order last month (paid), printing now (partly paid), one cancelled
    const klj = await org("Kelajak maktabi №21 (DEMO)", "KLJ", "+998900000035", "Kelajak maktabi direktori (DEMO)", "Namangan sh., Davlatobod (DEMO)", "SCHOOL");
    const k1 = await order(klj, "PRINTORA", 35, [["Ona tili — 3-sinf ish daftari", 120], ["Alifbe — 1-sinf yozuv daftari", 90]], "Yangi o‘quv yili uchun (DEMO)");
    await move(k1.id, "CONFIRMED", "PRINTING", "READY", "DELIVERED");
    await payment(klj, k1, k1.total / 100, "BANK_TRANSFER", 30, "To‘lov topshirig‘i №52 (DEMO)");
    const k2 = await order(klj, "WORKSPACE", 12, [["Matematika — 7-sinf mashqlari", 100], ["Fizika — 8-sinf masalalar to‘plami", 80]]);
    await move(k2.id, "CONFIRMED", "PRINTING");
    await payment(klj, k2, 3000000, "BANK_TRANSFER", 10, "Avans (DEMO)");
    const k3 = await order(klj, "WORKSPACE", 9, [["Tarix — 9-sinf qo‘llanma", 40]]);
    await move(k3.id, "CANCELLED");

    // 6) Akademik — learning centre: ready (partly paid), confirmed, new
    const akd = await org("Akademik o‘quv markazi (DEMO)", "AKD", "+998900000036", "Akademik mas’uli (DEMO)", "Farg‘ona sh., Mustaqillik ko‘chasi (DEMO)");
    const a1 = await order(akd, "WORKSPACE", 18, [["Biologiya — DTM testlari", 40], ["Kimyo — testlar to'plami", 30]]);
    await move(a1.id, "CONFIRMED", "PRINTING", "READY");
    await payment(akd, a1, 1500000, "CASH", 15, "Naqd, kvitansiya 0091 (DEMO)");
    const a2 = await order(akd, "PRINTORA", 7, [["Mental arifmetika — 1-daraja", 25]], "Telegram orqali qabul qilindi (DEMO)");
    await move(a2.id, "CONFIRMED");
    await order(akd, "WORKSPACE", 2, [["Biologiya — DTM testlari", 20], ["Fizika — 8-sinf masalalar to‘plami", 15]]);
    done.push("part 2: 9 books, ZKO, KLJ, AKD");
  }

  await q("commit");
  const sum = await q(`select g.order_prefix, count(o.*)::int orders from organizations g join orders o on o.org_id = g.id
                        where g.name like '%(DEMO)' group by 1 order by 1`);
  const nb = (await q("select count(*)::int n from books where is_test and is_active")).rows[0].n;
  console.log("demo:", done.length ? "created " + done.join("; ") : "nothing new",
    "| demo orders —", sum.rows.map((r) => `${r.order_prefix}: ${r.orders}`).join(", "), `| test books: ${nb}`);
} catch (err) {
  await q("rollback").catch(() => {});
  console.error("demo: FAILED, nothing was saved —", err.message);
  process.exitCode = 1;
} finally {
  await c.end();
}
