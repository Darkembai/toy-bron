// Той брондау — API (Netlify Function + Netlify Database)
import { getDatabase } from "@netlify/database";

const db = getDatabase();
const J = (d, s = 200) => Response.json(d, { status: s });
const str = (v, n = 200) => String(v ?? "").trim().slice(0, n);
const int = (v) => Math.max(0, Math.round(Number(v) || 0));
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES = ["reserved", "paid", "half", "full", "done"];
const LEAD_REMIND_H = 12; // келушіге қанша сағаттан кейін қайта хабарласу

// Уақыт белгісі (Ақтөбе, UTC+5) — келушінің ескертулер тарихына
function stamp() {
  const d = new Date(Date.now() + 5 * 3600e3);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

// +7XXXXXXXXXX түріне келтіру
function normPhone(v) {
  let d = String(v ?? "").replace(/\D/g, "");
  if (d.length === 11 && d[0] === "8") d = "7" + d.slice(1);
  if (d.length === 10) d = "7" + d;
  return d ? "+" + d : "";
}

// Бірінші клиент (toy-bron) 'config' кілтін қолданады; жаңа клиенттер өз кілтін алады
const FIRST_SITE = "ee2816aa-5792-4a29-aeb2-25c1bfee5994";
let KEY = "config";
let UKEY = "users";

// Жаңа сайттардың бастапқы баптауы (сайт id бойынша). Әкімші кейін «Баптау» бетінен өзгертеді.
const EVENTS = [
  { t: "Той, ұзату", p: 0 }, { t: "Мерейтой, туған күн", p: 0 }, { t: "Көңіл шай", p: 0 },
  { t: "Садақа, ас", p: 0 }, { t: "Корпоратив", p: 0 },
];
const SEEDS = {
  // Әлібек: Dias Hall + Sadia + Айзере
  "352dc416-a663-4c18-ad7f-64dcd3b86af5": {
    prepay: 30,
    deposit: 100000,
    slots: [{ id: "day", n: "Түскі ас", t: "12:00–17:00" }, { id: "night", n: "Кешкі той", t: "18:00–01:00" }],
    rests: [
      {
        id: "r1", name: "Dias Hall", cuisine: "", hours: "", kaspi: "",
        halls: [{ id: "h1", n: "Үлкен зал", min: 1, cap: 300 }, { id: "h2", n: "Кіші зал", min: 1, cap: 100 }],
        tiers: [
          { n: "Стандарт", p: 13000 }, { n: "Премиум", p: 16000 },
          { n: "Садақа 4 900", p: 4900, for: "Садақа" }, { n: "Садақа 5 900", p: 5900, for: "Садақа" },
          { n: "Садақа 6 900", p: 6900, for: "Садақа" },
        ],
        menus: EVENTS, extras: [],
      },
      {
        id: "r2", name: "Sadia", cuisine: "", hours: "", kaspi: "",
        halls: [{ id: "h1", n: "Зал", min: 1, cap: 300 }],
        tiers: [
          { n: "Стандарт", p: 16500 }, { n: "Премиум", p: 18500 }, { n: "Люкс", p: 20500 },
          { n: "Садақа 5 900", p: 5900, for: "Садақа" }, { n: "Садақа 6 900", p: 6900, for: "Садақа" },
        ],
        menus: EVENTS, extras: [],
      },
      {
        id: "r3", name: "Айзере", cuisine: "", hours: "", kaspi: "",
        halls: [{ id: "h1", n: "Зал", min: 1, cap: 300 }],
        tiers: [],
        menus: EVENTS, extras: [],
      },
    ],
  },
};
function seedFor(siteId) { return SEEDS[siteId] ? JSON.parse(JSON.stringify(SEEDS[siteId])) : null; }

// Әкімшілер тізімі: [{ name, pass }] — бас әкімші «Баптау» бетінен басқарады
async function getUsers() {
  const rows = await db.sql`SELECT value FROM settings WHERE key = ${UKEY}`;
  return Array.isArray(rows[0]?.value) ? rows[0].value : [];
}

// Жаңа клиенттің бастапқы баптауы (әкімші «Баптау» бетінен өзгертеді)
function template() {
  return {
    prepay: 30,
    slots: [{ id: "day", n: "Күндіз", t: "12:00–17:00" }, { id: "night", n: "Кеш", t: "18:00–01:00" }],
    rests: [{
      id: "r1", name: Netlify.env.get("RESTAURANT_NAME") || "Мейрамхана", cuisine: "", hours: "", kaspi: "",
      halls: [{ id: "h1", n: "Үлкен зал", min: 1, cap: 300 }],
      menus: [
        { t: "Той, ұзату", p: 25000 }, { t: "Мерейтой, туған күн", p: 22000 },
        { t: "Көңіл шай", p: 20000 }, { t: "Садақа, ас", p: 20000 }, { t: "Корпоратив", p: 22000 },
      ],
      extras: [{ n: "Дыбыс аппаратурасы", p: 0 }, { n: "Светомузыка", p: 0 }],
    }],
  };
}

// Мейрамханалар тізімін (саны мен атауларын) тек жүйе иесі басқарады — төлем осы санға байланысты.
// Клиенттің бас әкімшісі залдарды, мәзірді, бағаны өзгерте алады, бірақ мейрамхана қоса алмайды, атауын өзгерте алмайды.
function lockedRests() {
  if (KEY === "config") return null; // toy-bron (өз сайтым) — шектеусіз
  const seed = seedFor(KEY.slice(7)) || template();
  return seed.rests;
}
function enforceRests(cfg) {
  const lock = lockedRests();
  if (!cfg || !lock) return cfg;
  const byId = new Map((cfg.rests || []).map((r) => [r.id, r]));
  cfg.rests = lock.map((L) => {
    const r = byId.get(L.id);
    return r ? { ...r, name: L.name } : JSON.parse(JSON.stringify(L));
  });
  cfg.locked = true;
  return cfg;
}

async function getConfig() {
  const rows = await db.sql`SELECT value FROM settings WHERE key = ${KEY}`;
  return enforceRests(rows[0]?.value || (KEY === "config" ? null : seedFor(KEY.slice(7)) || template()));
}

export default async (req, context) => {
  const siteId = context?.site?.id;
  KEY = !siteId || siteId === FIRST_SITE ? "config" : "config:" + siteId;
  UKEY = KEY === "config" ? "users" : "users:" + siteId;

  // Құпиясөздер бос орын, тырнақша, бас әріпке сезімтал емес (телефон бас әріп қойып жібереді)
  const clean = (v) => String(v ?? "").trim().replace(/^[`'"«]+|[`'"»]+$/g, "").trim().toLowerCase();
  // «ADMIN_PASSWORD=...» деп мәнімен бірге жазылып кетсе де дұрыс оқылады
  const envPass = (k) => clean(String(Netlify.env.get(k) ?? "").replace(/^\s*[A-Za-z_]+\s*=\s*/, ""));
  const P = envPass("APP_PASSWORD");
  const A = envPass("ADMIN_PASSWORD");
  if (!P || !A) return J({ error: "not_configured" }, 500);

  const pass = clean(decodeURIComponent(req.headers.get("x-pass") || ""));
  // Бір IP-ден 15 минутта 10 қате әрекеттен кейін кіру уақытша жабылады
  const ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || "?";
  const [{ n: fails }] = await db.sql`SELECT COUNT(*)::int AS n FROM auth_fails WHERE ip = ${ip} AND at > now() - interval '15 minutes'`;
  if (fails >= 10) return J({ error: "locked" }, 429);

  let role = null, me = "", allowed = null; // allowed: әкімшіге рұқсат етілген мейрамханалар (null = барлығы)
  if (pass && pass === A) { role = "admin"; me = "Бас әкімші"; }
  else if (pass && pass === P) { role = "op"; me = "Оператор"; }
  else if (pass) {
    const u = (await getUsers()).find((x) => clean(x.pass) === pass);
    if (u) { role = "op"; me = u.name; allowed = Array.isArray(u.rests) && u.rests.length ? u.rests : null; }
  }
  if (!role) {
    if (pass) {
      await db.sql`INSERT INTO auth_fails (ip) VALUES (${ip})`;
      if (Math.random() < 0.05) await db.sql`DELETE FROM auth_fails WHERE at < now() - interval '1 day'`;
    }
    return J({ error: "auth" }, 401);
  }

  const can = (r) => !allowed || allowed.includes(r);
  const parts = new URL(req.url).pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const m = req.method;

  try {
    // Барлық деректер
    if (parts[0] === "data" && m === "GET") {
      const [config, bookings, leads, clients] = await Promise.all([
        getConfig(),
        db.sql`SELECT id, date, slot, r, h, rn, hn, type, g, menu, pp, extras, total, av, name, phone, c, status, by_name, created_at
               FROM bookings ORDER BY date, slot`,
        db.sql`SELECT id, r, rn, name, phone, date, g, reason, notes, status, remind_at, by_name, created_at,
                      (status = 'open' AND remind_at <= now()) AS due
               FROM leads WHERE status = 'open' OR created_at > now() - interval '60 days'
               ORDER BY (status = 'open') DESC, remind_at`,
        db.sql`SELECT c.phone, c.name, c.note, COUNT(b.id)::int AS n,
                      COALESCE(SUM(b.total), 0)::float8 AS sum, MAX(b.date) AS last
               FROM clients c LEFT JOIN bookings b ON b.phone = c.phone
               GROUP BY c.phone, c.name, c.note
               ORDER BY MAX(b.date) DESC NULLS LAST, c.name`,
      ]);
      const users = role === "admin" ? await getUsers() : undefined;
      if (allowed) {
        // Әкімші тек өз мейрамханасын көреді
        const cfgF = config ? { ...config, rests: config.rests.filter((r) => can(r.id)) } : config;
        const bF = bookings.filter((b) => can(b.r));
        const lF = leads.filter((l) => !l.r || can(l.r));
        const phones = new Set([...bF.map((b) => b.phone), ...lF.map((l) => l.phone)]);
        return J({ role, me, config: cfgF, bookings: bF, leads: lF, clients: clients.filter((c) => phones.has(c.phone)) });
      }
      return J({ role, me, config, bookings, leads, clients, users });
    }

    // Жаңа бронь (баға серверде қайта есептеледі)
    if (parts[0] === "bookings" && !parts[1] && m === "POST") {
      const b = await req.json();
      const cfg = await getConfig();
      if (!can(b.r)) return J({ error: "forbidden" }, 403);
      const rest = cfg?.rests?.find((x) => x.id === b.r);
      const hall = rest?.halls?.find((x) => x.id === b.h);
      const slot = cfg?.slots?.find((x) => x.id === b.slot);
      if (!rest || !hall || !slot || !DATE.test(String(b.date || ""))) return J({ error: "bad" }, 400);
      const g = int(b.g);
      if (g < int(hall.min) || g > int(hall.cap)) return J({ error: "guests" }, 400);
      const types = (rest.menus || []).map((x) => x.t);
      if (!types.includes(b.type)) return J({ error: "menu" }, 400);
      const tier = (rest.tiers || []).some((x) => x.n === b.menu) ? str(b.menu, 60) : "";
      const pp = int(b.pp); // 1 адамға баға — оператор еркін енгізеді
      if (pp < 100 || pp > 10000000) return J({ error: "price" }, 400);
      const chosen = Array.isArray(b.extras) ? b.extras : [];
      const ex = (rest.extras || []).filter((x) => chosen.includes(x.n) || int(x.p) === 0);
      const total = g * pp + ex.reduce((s, x) => s + int(x.p), 0);
      const name = str(b.name, 100);
      const phone = normPhone(b.phone);
      if (!name || phone.length < 8) return J({ error: "contact" }, 400);
      const status = STATUSES.includes(b.status) && b.status !== "done" ? b.status : "reserved";

      await db.sql`INSERT INTO clients (phone, name) VALUES (${phone}, ${name})
                   ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name`;
      const rows = await db.sql`
        INSERT INTO bookings (date, slot, r, h, rn, hn, type, g, menu, pp, extras, total, av, name, phone, c, status, by_name)
        VALUES (${b.date}, ${slot.id}, ${rest.id}, ${hall.id}, ${rest.name}, ${hall.n}, ${b.type}, ${g}, ${tier}, ${pp},
                ${JSON.stringify(ex.map((x) => x.n))}::jsonb, ${total}, ${Math.min(int(b.av), total)}, ${name}, ${phone},
                ${str(b.c, 300)}, ${status}, ${me})
        ON CONFLICT (date, slot, r, h) DO NOTHING
        RETURNING id`;
      if (!rows.length) return J({ error: "taken" }, 409);
      return J({ id: rows[0].id, total }, 201);
    }

    // Статус / аванс өзгерту
    if (parts[0] === "bookings" && parts[1] && allowed) {
      const own = await db.sql`SELECT r FROM bookings WHERE id = ${int(parts[1])}`;
      if (own.length && !can(own[0].r)) return J({ error: "forbidden" }, 403);
    }
    if (parts[0] === "leads" && parts[1] && allowed) {
      const own = await db.sql`SELECT r FROM leads WHERE id = ${int(parts[1])}`;
      if (own.length && own[0].r && !can(own[0].r)) return J({ error: "forbidden" }, 403);
    }

    if (parts[0] === "bookings" && parts[1] && m === "PATCH") {
      const b = await req.json();
      const st = STATUSES.includes(b.status) ? b.status : null;
      const av = b.av == null ? null : int(b.av);
      const rows = await db.sql`UPDATE bookings
        SET status = COALESCE(${st}::text, status), av = COALESCE(${av}::int, av)
        WHERE id = ${int(parts[1])} RETURNING id`;
      return rows.length ? J({ ok: true }) : J({ error: "not_found" }, 404);
    }

    // Броньнан бас тарту
    if (parts[0] === "bookings" && parts[1] && m === "DELETE") {
      await db.sql`DELETE FROM bookings WHERE id = ${int(parts[1])}`;
      return J({ ok: true });
    }

    // Клиент ескертуі
    if (parts[0] === "clients" && m === "PATCH") {
      const b = await req.json();
      await db.sql`UPDATE clients SET note = ${str(b.note, 500)} WHERE phone = ${str(b.phone, 30)}`;
      return J({ ok: true });
    }

    // Әкімшілер мен олардың құпиясөздері (тек бас әкімші)
    if (parts[0] === "users" && m === "PUT") {
      if (role !== "admin") return J({ error: "admin_only" }, 403);
      const list = await req.json();
      if (!Array.isArray(list) || list.length > 30) return J({ error: "bad" }, 400);
      const ids = new Set(((await getConfig())?.rests || []).map((r) => r.id));
      const users = list.map((u) => ({
        name: str(u?.name, 60), pass: clean(str(u?.pass, 60)),
        rests: (Array.isArray(u?.rests) ? u.rests : []).filter((x) => ids.has(x)).slice(0, 20),
      }));
      const seen = new Set();
      for (const u of users) {
        if (!u.name) return J({ error: "name" }, 400);
        if (u.pass.length < 6 || /\s/.test(u.pass)) return J({ error: "short" }, 400);
        if (u.pass === A || u.pass === P || seen.has(u.pass)) return J({ error: "dup" }, 400);
        seen.add(u.pass);
      }
      await db.sql`INSERT INTO settings (key, value) VALUES (${UKEY}, ${JSON.stringify(users)}::jsonb)
                   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
      return J({ ok: true });
    }

    // Келушілер: жаңа келуші
    if (parts[0] === "leads" && !parts[1] && m === "POST") {
      const b = await req.json();
      const name = str(b.name, 100);
      const phone = normPhone(b.phone);
      if (!name || phone.length < 8) return J({ error: "contact" }, 400);
      if (b.r && !can(b.r)) return J({ error: "forbidden" }, 403);
      const cfg = await getConfig();
      const rest = cfg?.rests?.find((x) => x.id === b.r);
      const date = DATE.test(String(b.date || "")) ? b.date : null;
      const note = str(b.note, 500);
      const notes = note ? `${stamp()} ${me}: ${note}` : "";
      const rows = await db.sql`INSERT INTO leads (r, rn, name, phone, date, g, reason, notes, remind_at, by_name)
        VALUES (${rest?.id || null}, ${rest?.name || null}, ${name}, ${phone}, ${date}, ${int(b.g)}, ${str(b.reason, 60)},
                ${notes}, now() + make_interval(hours => ${LEAD_REMIND_H}::int), ${me})
        RETURNING id`;
      return J({ id: rows[0].id }, 201);
    }

    // Келушімен жұмыс: хабарластым (12 сағатқа жабылады) / бронь жасады / бас тартты / қайта ашу
    if (parts[0] === "leads" && parts[1] && m === "PATCH") {
      const b = await req.json();
      const id = int(parts[1]);
      const note = str(b.note, 500);
      const line = note ? `${stamp()} ${me}: ${note}` : "";
      const reason = b.reason == null ? null : str(b.reason, 60);
      let rows;
      if (b.action === "contact") {
        rows = await db.sql`UPDATE leads SET remind_at = now() + make_interval(hours => ${LEAD_REMIND_H}::int),
            reason = COALESCE(${reason}::text, reason),
            notes = CASE WHEN ${line}::text = '' THEN notes WHEN notes = '' THEN ${line}::text ELSE notes || E'\n' || ${line}::text END
          WHERE id = ${id} RETURNING id`;
      } else if (["won", "lost", "open"].includes(b.action)) {
        rows = await db.sql`UPDATE leads SET status = ${b.action},
            remind_at = CASE WHEN ${b.action}::text = 'open' THEN now() ELSE remind_at END,
            notes = CASE WHEN ${line}::text = '' THEN notes WHEN notes = '' THEN ${line}::text ELSE notes || E'\n' || ${line}::text END
          WHERE id = ${id} RETURNING id`;
      } else return J({ error: "bad" }, 400);
      return rows.length ? J({ ok: true }) : J({ error: "not_found" }, 404);
    }

    // Баптау (тек әкімші)
    if (parts[0] === "config" && m === "PUT") {
      if (role !== "admin") return J({ error: "admin_only" }, 403);
      const cfg = await req.json();
      if (!cfg || !Array.isArray(cfg.rests) || !Array.isArray(cfg.slots)) return J({ error: "bad" }, 400);
      enforceRests(cfg);
      delete cfg.locked;
      await db.sql`INSERT INTO settings (key, value) VALUES (${KEY}, ${JSON.stringify(cfg)}::jsonb)
                   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
      return J({ ok: true });
    }

    return J({ error: "not_found" }, 404);
  } catch (e) {
    console.error(e);
    return J({ error: "server" }, 500);
  }
};

export const config = { path: "/api/*" };
