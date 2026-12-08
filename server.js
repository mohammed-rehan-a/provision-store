const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, "data");
const DEFAULT_STORE_FILE = path.join(DATA_DIR, "store.json");
const BLOB_PATHNAME = "provision-store/store.json";

const UNITS = ["kg", "g", "litre", "ml", "piece", "packet", "dozen"];
const CATEGORIES = ["Grains & Pulses", "Oil & Spices", "Dairy & Essentials", "Beverages & Snacks", "Household", "Other"];
const ORDER_STATUSES = ["Pending", "Confirmed", "Packed", "Ready", "Completed", "Cancelled"];

function uid() {
  return crypto.randomBytes(4).toString("hex");
}

function seedStore() {
  const base = [
    ["Rice", "kg", 65, "Grains & Pulses"],
    ["Toor Dal", "kg", 148, "Grains & Pulses"],
    ["Atta", "kg", 46, "Grains & Pulses"],
    ["Sugar", "kg", 44, "Grains & Pulses"],
    ["Salt", "kg", 25, "Oil & Spices"],
    ["Sunflower Oil", "litre", 145, "Oil & Spices"],
    ["Tea Powder", "packet", 120, "Beverages & Snacks"],
    ["Milk", "litre", 56, "Dairy & Essentials"]
  ];
  const items = base.map(([name, unit, rate, category]) => ({
    id: uid(),
    name,
    unit,
    rate,
    category,
    inStock: true
  }));
  const qtys = [5, 1, 5, 2, 1, 1, 1, 2];
  return {
    items,
    defaultBasket: {
      name: "Every Day Basket",
      lines: items.map((it, i) => ({ itemId: it.id, qty: qtys[i] }))
    },
    orders: [],
    customers: [],
    otpChallenges: [],
    settings: {
      storeName: "My Provision Store",
      storeSubtitle: "Browse items, build baskets, and place your order.",
      storePhone: "",
      storeAddress: "",
      adminPin: "1234",
      nextOrderNum: 1001,
      sessionEpoch: 1
    }
  };
}

function normalizeStore(raw) {
  const def = seedStore();
  const s = raw && typeof raw === "object" ? raw : {};
  const items = Array.isArray(s.items)
    ? s.items.map(it => ({
        id: String(it.id || uid()),
        name: String(it.name || "Unnamed Item"),
        unit: UNITS.includes(it.unit) ? it.unit : "kg",
        rate: it.rate == null || it.rate === "" || isNaN(Number(it.rate))
          ? null
          : Math.max(0, Math.round(Number(it.rate) * 100) / 100),
        category: CATEGORIES.includes(it.category) ? it.category : "Other",
        inStock: it.inStock === undefined ? true : Boolean(it.inStock)
      }))
    : def.items;

  const itemIds = new Set(items.map(i => i.id));
  const defaultBasket = s.defaultBasket && Array.isArray(s.defaultBasket.lines)
    ? {
        name: String(s.defaultBasket.name || "Every Day Basket"),
        lines: s.defaultBasket.lines
          .filter(l => itemIds.has(l.itemId))
          .map(l => ({ itemId: String(l.itemId), qty: Math.max(0.01, Number(l.qty) || 1) }))
      }
    : {
        name: def.defaultBasket.name,
        lines: items.map((it, i) => ({ itemId: it.id, qty: [5, 1, 5, 2, 1, 1, 1, 2][i] || 1 })).slice(0, 8)
      };

  const orders = Array.isArray(s.orders)
    ? s.orders.map(o => ({
        id: String(o.id || "ORD-" + uid()),
        clientId: String(o.clientId || ""),
        createdAt: o.createdAt || new Date().toISOString(),
        updatedAt: o.updatedAt || null,
        modifiedByAdmin: Boolean(o.modifiedByAdmin),
        customerName: String(o.customerName || "Customer"),
        customerPhone: String(o.customerPhone || ""),
        fulfillment: o.fulfillment === "Delivery" ? "Delivery" : "Pickup",
        address: String(o.address || ""),
        notes: String(o.notes || ""),
        adminNote: String(o.adminNote || ""),
        basketName: String(o.basketName || "Basket"),
        status: ORDER_STATUSES.includes(o.status) ? o.status : "Pending",
        adminSeen: Boolean(o.adminSeen),
        lines: Array.isArray(o.lines)
          ? o.lines.map(l => ({
              itemId: String(l.itemId || ""),
              name: String(l.name || "Item"),
              unit: String(l.unit || "kg"),
              qty: Math.max(0.01, Number(l.qty) || 1),
              rate: l.rate == null || l.rate === "" || isNaN(Number(l.rate)) ? null : Math.max(0, Math.round(Number(l.rate) * 100) / 100),
              lineTotal: l.unavailable ? 0 : (l.lineTotal == null ? null : Number(l.lineTotal)),
              unavailable: Boolean(l.unavailable)
            }))
          : [],
        total: Number(o.total) || 0,
        originalTotal: o.originalTotal == null ? null : Number(o.originalTotal),
        missingRates: Number(o.missingRates) || 0,
        customerId: String(o.customerId || ""),
        phoneVerified: Boolean(o.phoneVerified),
        cancelledBy: String(o.cancelledBy || ""),
        cancelReason: String(o.cancelReason || "")
      }))
    : [];

  const customers = Array.isArray(s.customers)
    ? s.customers.map(c => ({
        id: String(c.id || "cust-" + uid()),
        name: String(c.name || "Customer"),
        phone: String(c.phone || ""),
        passwordHash: String(c.passwordHash || ""),
        phoneVerified: Boolean(c.phoneVerified),
        address: String(c.address || ""),
        createdAt: c.createdAt || new Date().toISOString()
      }))
    : [];

  const nowMs = Date.now();
  const otpChallenges = Array.isArray(s.otpChallenges)
    ? s.otpChallenges.filter(ch => ch && Number(ch.expiresAt) > nowMs)
    : [];

  const settings = Object.assign({}, def.settings, s.settings || {});
  if (!settings.adminPin || String(settings.adminPin).length < 4) settings.adminPin = "1234";
  if (!settings.nextOrderNum || isNaN(Number(settings.nextOrderNum))) settings.nextOrderNum = 1001;
  if (!settings.sessionEpoch || isNaN(Number(settings.sessionEpoch))) settings.sessionEpoch = 1;

  return { items, defaultBasket, orders, customers, otpChallenges, settings };
}

function createStorageAdapter(customFilePath) {
  const useBlob = !customFilePath && Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
  const filePath = customFilePath || (process.env.VERCEL ? "/tmp/provision-store.json" : DEFAULT_STORE_FILE);

  async function load() {
    if (useBlob) {
      const { get, put } = require("@vercel/blob");
      try {
        const res = await get(BLOB_PATHNAME, { access: "private", useCache: false });
        if (res && res.statusCode === 200 && res.stream) {
          const text = await new Response(res.stream).text();
          return normalizeStore(JSON.parse(text));
        }
      } catch (err) {
        if (err && err.name !== "BlobNotFoundError") {
          console.error("Blob read error, initializing seed if needed:", err.message);
        }
      }
      const fresh = seedStore();
      await put(BLOB_PATHNAME, JSON.stringify(fresh, null, 2), {
        access: "private",
        allowOverwrite: true,
        contentType: "application/json"
      });
      return fresh;
    }

    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    try {
      if (fs.existsSync(filePath)) {
        return normalizeStore(JSON.parse(fs.readFileSync(filePath, "utf8")));
      }
    } catch (err) {}
    const fresh = seedStore();
    fs.writeFileSync(filePath, JSON.stringify(fresh, null, 2), "utf8");
    return fresh;
  }

  async function save(store) {
    const jsonText = JSON.stringify(store, null, 2);
    if (useBlob) {
      const { put } = require("@vercel/blob");
      await put(BLOB_PATHNAME, jsonText, {
        access: "private",
        allowOverwrite: true,
        contentType: "application/json"
      });
      return;
    }
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = filePath + ".tmp";
    fs.writeFileSync(tmp, jsonText, "utf8");
    fs.renameSync(tmp, filePath);
  }

  return { load, save, isBlob: useBlob };
}

function createHandler(options = {}) {
  const storage = createStorageAdapter(options.storeFilePath);
  const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

  // In-memory SSE clients for instant single-instance push
  const publicClients = new Set();
  const adminClients = new Set();

  function sendSSE(res, event, data) {
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch (e) {}
  }

  function broadcastPublic(event, data) {
    for (const res of publicClients) sendSSE(res, event, data);
  }

  function broadcastAdmin(event, data) {
    for (const res of adminClients) sendSSE(res, event, data);
  }

  function secretForPin(pin) {
    return process.env.SESSION_SECRET || ("ps-session-secret-" + String(pin || "1234") + "-v2");
  }

  function signAdminToken(settings) {
    const exp = Date.now() + SESSION_TTL_MS;
    const epoch = Number(settings.sessionEpoch) || 1;
    const payload = `${exp}.${epoch}`;
    const sig = crypto.createHmac("sha256", secretForPin(settings.adminPin)).update(payload).digest("hex");
    return `${payload}.${sig}`;
  }

  function verifyAdminToken(tok, settings) {
    if (!tok || typeof tok !== "string") return false;
    const parts = tok.split(".");
    if (parts.length !== 3) return false;
    const [expStr, epochStr, sig] = parts;
    const exp = Number(expStr);
    const epoch = Number(epochStr);
    if (!exp || exp < Date.now()) return false;
    if (epoch !== (Number(settings.sessionEpoch) || 1)) return false;
    const expected = crypto.createHmac("sha256", secretForPin(settings.adminPin)).update(`${expStr}.${epochStr}`).digest("hex");
    if (sig.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  }

  function parseCookies(req) {
    const header = req.headers.cookie || "";
    const out = {};
    header.split(";").forEach(part => {
      const idx = part.indexOf("=");
      if (idx > -1) {
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        try {
          out[k] = decodeURIComponent(v);
        } catch (e) {
          out[k] = v;
        }
      }
    });
    return out;
  }

  function getAdminToken(req) {
    const headerToken = req.headers["x-admin-token"];
    if (headerToken) return String(headerToken);
    return parseCookies(req).ps_admin_session || null;
  }

  function isAdminReq(req, store) {
    return verifyAdminToken(getAdminToken(req), store.settings);
  }

  function cookieFlags(req) {
    const isHttps = req.headers["x-forwarded-proto"] === "https";
    return `HttpOnly; Path=/; SameSite=Lax${isHttps ? "; Secure" : ""}`;
  }

  const CUSTOMER_TTL_MS = 30 * 24 * 60 * 60 * 1000;

  function normalizePhone(raw) {
    let digits = String(raw || "").replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
    else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    return digits;
  }

  function hashPassword(password) {
    const salt = crypto.randomBytes(12).toString("hex");
    const derived = crypto.scryptSync(String(password), salt, 32).toString("hex");
    return `${salt}:${derived}`;
  }

  function verifyPassword(password, stored) {
    if (!stored || !stored.includes(":")) return false;
    const [salt, hex] = stored.split(":");
    const derived = crypto.scryptSync(String(password), salt, 32);
    const expected = Buffer.from(hex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  function customerSecret(settings) {
    return process.env.SESSION_SECRET || ("ps-cust-secret-" + String(settings.adminPin || "1234") + "-v2");
  }

  function signCustomerToken(customerId, settings) {
    const exp = Date.now() + CUSTOMER_TTL_MS;
    const payload = `${customerId}.${exp}`;
    const sig = crypto.createHmac("sha256", customerSecret(settings)).update(payload).digest("hex");
    return `${payload}.${sig}`;
  }

  function getCustomerFromReq(req, store) {
    const tok = req.headers["x-customer-token"] || parseCookies(req).ps_customer_session;
    if (!tok || typeof tok !== "string") return null;
    const parts = tok.split(".");
    if (parts.length !== 3) return null;
    const [custId, expStr, sig] = parts;
    const exp = Number(expStr);
    if (!custId || !exp || exp < Date.now()) return null;
    const expected = crypto.createHmac("sha256", customerSecret(store.settings)).update(`${custId}.${expStr}`).digest("hex");
    if (sig.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    return store.customers.find(c => c.id === custId) || null;
  }

  function publicCustomer(c) {
    if (!c) return null;
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      phoneVerified: Boolean(c.phoneVerified),
      address: c.address || ""
    };
  }

  function customerOrdersFor(store, cust, clientId) {
    return store.orders.filter(o => {
      if (cust && o.customerId && o.customerId === cust.id) return true;
      if (clientId && o.clientId === clientId) return true;
      return false;
    });
  }

  function json(res, status, payload, extraHeaders = {}) {
    const body = JSON.stringify(payload);
    res.writeHead(status, Object.assign({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }, extraHeaders));
    res.end(body);
  }

  function readBody(req) {
    if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
    return new Promise((resolve, reject) => {
      let data = "";
      let size = 0;
      req.on("data", chunk => {
        size += chunk.length;
        if (size > 2 * 1024 * 1024) {
          reject(new Error("Payload too large"));
          req.destroy();
          return;
        }
        data += chunk;
      });
      req.on("end", () => {
        if (!data) return resolve({});
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error("Invalid JSON"));
        }
      });
      req.on("error", reject);
    });
  }

  function unseenOrderCount(store) {
    return store.orders.filter(o => !o.adminSeen && o.status !== "Cancelled").length;
  }

  function publicSettings(store) {
    return {
      storeName: store.settings.storeName,
      storeSubtitle: store.settings.storeSubtitle,
      storePhone: store.settings.storePhone,
      storeAddress: store.settings.storeAddress,
      isDefaultPin: store.settings.adminPin === "1234"
    };
  }

  const MIME = {
    ".html": "text/html; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png"
  };

  async function handler(req, res) {
    const parsedUrl = new URL(req.url, "http://localhost");
    const pathname = parsedUrl.pathname;
    const method = req.method.toUpperCase();

    try {
      // Static files first (no storage read needed)
      if (method === "GET" && !pathname.startsWith("/api/")) {
        if (pathname === "/" || pathname === "/index.html") {
          const indexPath = path.join(ROOT_DIR, "index.html");
          res.writeHead(200, { "Content-Type": MIME[".html"] });
          fs.createReadStream(indexPath).pipe(res);
          return;
        }
        if (pathname === "/manifest.webmanifest") {
          const manifestPath = path.join(ROOT_DIR, "manifest.webmanifest");
          res.writeHead(200, { "Content-Type": MIME[".webmanifest"], "Cache-Control": "public, max-age=3600" });
          fs.createReadStream(manifestPath).pipe(res);
          return;
        }
        if (pathname === "/sw.js") {
          const swPath = path.join(ROOT_DIR, "sw.js");
          res.writeHead(200, {
            "Content-Type": MIME[".js"],
            "Cache-Control": "no-cache",
            "Service-Worker-Allowed": "/"
          });
          fs.createReadStream(swPath).pipe(res);
          return;
        }
        const rel = pathname.replace(/^\/+/, "");
        const resolved = path.resolve(ROOT_DIR, rel);
        if (!resolved.startsWith(ROOT_DIR) || resolved.startsWith(DATA_DIR) || resolved.includes("server.js")) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
        if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          const ext = path.extname(resolved).toLowerCase();
          res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
          fs.createReadStream(resolved).pipe(res);
          return;
        }
        res.writeHead(404);
        res.end("Not found");
        return;
      }

      const store = await storage.load();

      // --- SSE: Public events ---
      if (method === "GET" && pathname === "/api/events") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          "Connection": "keep-alive"
        });
        res.write(": connected\n\n");
        publicClients.add(res);
        req.on("close", () => publicClients.delete(res));
        return;
      }

      // --- SSE: Admin real-time order notifications ---
      if (method === "GET" && pathname === "/api/admin/events") {
        if (!isAdminReq(req, store)) return json(res, 401, { error: "Admin authentication required" });
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          "Connection": "keep-alive"
        });
        adminClients.add(res);
        sendSSE(res, "init", {
          unseenCount: unseenOrderCount(store),
          latestOrder: store.orders[0] || null
        });
        req.on("close", () => adminClients.delete(res));
        return;
      }

      // --- Bootstrap ---
      if (method === "GET" && pathname === "/api/bootstrap") {
        const admin = isAdminReq(req, store);
        const cust = getCustomerFromReq(req, store);
        const clientId = parsedUrl.searchParams.get("clientId") || "";
        const orders = admin ? store.orders : customerOrdersFor(store, cust, clientId);
        return json(res, 200, {
          role: admin ? "admin" : "buyer",
          customer: publicCustomer(cust),
          items: store.items,
          defaultBasket: store.defaultBasket,
          orders,
          unseenCount: admin ? unseenOrderCount(store) : 0,
          settings: admin ? store.settings : publicSettings(store)
        });
      }

      // --- Customer Auth & Remember Me ---
      if (method === "POST" && pathname === "/api/customer/register") {
        const body = await readBody(req);
        const name = String(body.name || "").trim();
        const phone = normalizePhone(body.phone);
        const password = String(body.password || "");
        if (!name) return json(res, 400, { error: "Full name is required" });
        if (phone.length < 10 || phone.length > 15) return json(res, 400, { error: "Enter a valid 10-digit mobile number" });
        if (password.length < 4) return json(res, 400, { error: "Password must be at least 4 characters" });
        if (store.customers.some(c => c.phone === phone)) {
          return json(res, 409, { error: "Account already exists for this mobile number. Please login." });
        }
        const cust = {
          id: "cust-" + uid(),
          name,
          phone,
          passwordHash: hashPassword(password),
          phoneVerified: false,
          address: String(body.address || "").trim(),
          createdAt: new Date().toISOString()
        };
        store.customers.push(cust);
        await storage.save(store);
        const token = signCustomerToken(cust.id, store.settings);
        return json(
          res,
          201,
          { ok: true, customer: publicCustomer(cust), orders: [] },
          { "Set-Cookie": `ps_customer_session=${encodeURIComponent(token)}; Max-Age=2592000; ${cookieFlags(req)}` }
        );
      }

      if (method === "POST" && pathname === "/api/customer/login") {
        const body = await readBody(req);
        const phone = normalizePhone(body.phone);
        const password = String(body.password || "");
        const cust = store.customers.find(c => c.phone === phone);
        if (!cust || !verifyPassword(password, cust.passwordHash)) {
          return json(res, 401, { error: "Invalid mobile number or password" });
        }
        const token = signCustomerToken(cust.id, store.settings);
        const clientId = String(body.clientId || "");
        return json(
          res,
          200,
          { ok: true, customer: publicCustomer(cust), orders: customerOrdersFor(store, cust, clientId) },
          { "Set-Cookie": `ps_customer_session=${encodeURIComponent(token)}; Max-Age=2592000; ${cookieFlags(req)}` }
        );
      }

      if (method === "POST" && pathname === "/api/customer/logout") {
        return json(
          res,
          200,
          { ok: true },
          { "Set-Cookie": `ps_customer_session=; Max-Age=0; ${cookieFlags(req)}` }
        );
      }

      // --- Mobile OTP Verification ---
      if (method === "POST" && pathname === "/api/otp/send") {
        const cust = getCustomerFromReq(req, store);
        if (!cust) return json(res, 401, { error: "Please login or create a customer account first" });
        const body = await readBody(req);
        const phone = normalizePhone(body.phone || cust.phone);
        if (phone.length < 10 || phone.length > 15) {
          return json(res, 400, { error: "Enter a valid 10-digit mobile number" });
        }
        const code = String(crypto.randomInt(100000, 999999));
        const codeHash = crypto.createHash("sha256").update(`${cust.id}:${phone}:${code}`).digest("hex");
        store.otpChallenges = store.otpChallenges.filter(ch => !(ch.customerId === cust.id && ch.phone === phone));
        store.otpChallenges.push({
          id: uid(),
          customerId: cust.id,
          phone,
          codeHash,
          attempts: 0,
          expiresAt: Date.now() + 5 * 60 * 1000
        });
        await storage.save(store);

        // Optional external SMS webhook support if configured
        let smsDelivered = false;
        if (process.env.SMS_WEBHOOK_URL) {
          try {
            await fetch(process.env.SMS_WEBHOOK_URL, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ phone, code, message: `Your EVERYDAY BASKET OTP is ${code}` })
            });
            smsDelivered = true;
          } catch (e) {}
        }

        const payload = { ok: true, phone, expiresInSeconds: 300 };
        if (!smsDelivered) payload.demoOtp = code;
        return json(res, 200, payload);
      }

      if (method === "POST" && pathname === "/api/otp/verify") {
        const cust = getCustomerFromReq(req, store);
        if (!cust) return json(res, 401, { error: "Please login or create a customer account first" });
        const body = await readBody(req);
        const phone = normalizePhone(body.phone || cust.phone);
        const code = String(body.otp || "").trim();
        if (!/^\d{6}$/.test(code)) return json(res, 400, { error: "Enter the 6-digit OTP" });

        const ch = store.otpChallenges.find(x => x.customerId === cust.id && x.phone === phone);
        if (!ch || ch.expiresAt < Date.now()) {
          return json(res, 400, { error: "OTP expired or not requested. Please resend OTP." });
        }
        if (ch.attempts >= 5) {
          return json(res, 429, { error: "Too many wrong OTP attempts. Please request a new OTP." });
        }
        const expectedHash = crypto.createHash("sha256").update(`${cust.id}:${phone}:${code}`).digest("hex");
        if (ch.codeHash !== expectedHash) {
          ch.attempts += 1;
          await storage.save(store);
          return json(res, 400, { error: "Incorrect OTP. Please try again." });
        }

        // OTP matched: mark mobile verified on customer record
        if (cust.phone !== phone) {
          const taken = store.customers.find(x => x.id !== cust.id && x.phone === phone);
          if (taken) return json(res, 409, { error: "This mobile number is registered to another account" });
          cust.phone = phone;
        }
        cust.phoneVerified = true;
        store.otpChallenges = store.otpChallenges.filter(x => x.id !== ch.id);
        await storage.save(store);
        return json(res, 200, { ok: true, customer: publicCustomer(cust) });
      }

      // --- Admin Auth ---
      if (method === "POST" && pathname === "/api/admin/login") {
        const body = await readBody(req);
        if (String(body.pin || "") !== String(store.settings.adminPin)) {
          return json(res, 401, { error: "Incorrect Admin PIN" });
        }
        const token = signAdminToken(store.settings);
        return json(
          res,
          200,
          { ok: true, role: "admin", unseenCount: unseenOrderCount(store) },
          { "Set-Cookie": `ps_admin_session=${encodeURIComponent(token)}; ${cookieFlags(req)}` }
        );
      }

      if (method === "POST" && pathname === "/api/admin/logout") {
        if (isAdminReq(req, store)) {
          store.settings.sessionEpoch = (Number(store.settings.sessionEpoch) || 1) + 1;
          await storage.save(store);
        }
        return json(
          res,
          200,
          { ok: true, role: "buyer" },
          { "Set-Cookie": `ps_admin_session=; Max-Age=0; ${cookieFlags(req)}` }
        );
      }

      // --- Items API ---
      if (method === "GET" && pathname === "/api/items") {
        return json(res, 200, { items: store.items });
      }

      if (method === "POST" && pathname === "/api/items") {
        if (!isAdminReq(req, store)) return json(res, 403, { error: "Admin access required to add items" });
        const body = await readBody(req);
        const name = String(body.name || "").trim();
        if (!name) return json(res, 400, { error: "Item name is required" });
        const dup = store.items.find(i => i.name.toLowerCase() === name.toLowerCase());
        if (dup) return json(res, 409, { error: `"${dup.name}" already exists` });
        const rawRate = body.rate;
        let rate = null;
        if (rawRate !== null && rawRate !== undefined && String(rawRate).trim() !== "") {
          const parsed = Number(rawRate);
          if (isNaN(parsed) || parsed < 0) return json(res, 400, { error: "Invalid rate" });
          rate = Math.round(parsed * 100) / 100;
        }
        const item = {
          id: uid(),
          name,
          category: CATEGORIES.includes(body.category) ? body.category : "Other",
          unit: UNITS.includes(body.unit) ? body.unit : "kg",
          rate,
          inStock: body.inStock === undefined ? true : Boolean(body.inStock)
        };
        store.items.unshift(item);
        await storage.save(store);
        broadcastPublic("catalog_updated", { items: store.items });
        return json(res, 201, { item, items: store.items });
      }

      if (pathname.startsWith("/api/items/")) {
        const id = decodeURIComponent(pathname.slice("/api/items/".length));
        if (!isAdminReq(req, store)) return json(res, 403, { error: "Admin access required" });
        const idx = store.items.findIndex(i => i.id === id);
        if (idx === -1) return json(res, 404, { error: "Item not found" });

        if (method === "PATCH") {
          const body = await readBody(req);
          const it = store.items[idx];
          if (body.name !== undefined) {
            const nextName = String(body.name).trim();
            if (!nextName) return json(res, 400, { error: "Item name cannot be empty" });
            const dup = store.items.find(x => x.id !== id && x.name.toLowerCase() === nextName.toLowerCase());
            if (dup) return json(res, 409, { error: `"${dup.name}" already exists` });
            it.name = nextName;
          }
          if (body.category !== undefined && CATEGORIES.includes(body.category)) it.category = body.category;
          if (body.unit !== undefined && UNITS.includes(body.unit)) it.unit = body.unit;
          if (body.inStock !== undefined) it.inStock = Boolean(body.inStock);
          if (body.rate !== undefined) {
            if (body.rate === null || String(body.rate).trim() === "") {
              it.rate = null;
            } else {
              const r = Number(body.rate);
              if (isNaN(r) || r < 0) return json(res, 400, { error: "Invalid rate" });
              it.rate = Math.round(r * 100) / 100;
            }
          }
          await storage.save(store);
          broadcastPublic("catalog_updated", { items: store.items });
          return json(res, 200, { item: it, items: store.items });
        }

        if (method === "DELETE") {
          store.items.splice(idx, 1);
          store.defaultBasket.lines = store.defaultBasket.lines.filter(l => l.itemId !== id);
          await storage.save(store);
          broadcastPublic("catalog_updated", { items: store.items });
          return json(res, 200, { ok: true, items: store.items });
        }
      }

      // --- Orders API ---
      if (method === "GET" && pathname === "/api/orders") {
        const admin = isAdminReq(req, store);
        const cust = getCustomerFromReq(req, store);
        const clientId = parsedUrl.searchParams.get("clientId") || "";
        const orders = admin ? store.orders : customerOrdersFor(store, cust, clientId);
        return json(res, 200, { orders, unseenCount: admin ? unseenOrderCount(store) : 0 });
      }

      if (method === "POST" && pathname === "/api/orders") {
        const cust = getCustomerFromReq(req, store);
        if (!cust) {
          return json(res, 401, { error: "Please login or create a customer account before placing an order" });
        }
        const body = await readBody(req);
        const customerName = String(body.customerName || cust.name || "").trim();
        if (!customerName) return json(res, 400, { error: "Customer name is required" });
        const phone = normalizePhone(body.customerPhone || cust.phone);
        if (!cust.phoneVerified || cust.phone !== phone) {
          return json(res, 400, { error: "Please verify your mobile number with OTP before ordering" });
        }
        const fulfillment = body.fulfillment === "Delivery" ? "Delivery" : "Pickup";
        const address = String(body.address || "").trim();
        if (fulfillment === "Delivery" && !address) {
          return json(res, 400, { error: "Delivery address is required" });
        }
        const rawLines = Array.isArray(body.lines) ? body.lines : [];
        if (!rawLines.length) return json(res, 400, { error: "Order must contain at least one item" });

        let total = 0;
        let missingRates = 0;
        const lines = [];
        for (const rl of rawLines) {
          const it = store.items.find(x => x.id === rl.itemId);
          if (!it) continue;
          const qty = Math.round(Math.max(0.01, Number(rl.qty) || 1) * 100) / 100;
          const lineTotal = it.rate == null ? null : Math.round(it.rate * qty * 100) / 100;
          if (lineTotal == null) missingRates++;
          else total += lineTotal;
          lines.push({
            itemId: it.id,
            name: it.name,
            unit: it.unit,
            qty,
            rate: it.rate,
            lineTotal,
            unavailable: false
          });
        }
        if (!lines.length) return json(res, 400, { error: "No valid store items in order" });

        if (address && address !== cust.address) cust.address = address;
        if (customerName && customerName !== cust.name) cust.name = customerName;

        const orderNum = store.settings.nextOrderNum++;
        const finalTotal = Math.round(total * 100) / 100;
        const order = {
          id: "ORD-" + orderNum,
          clientId: String(body.clientId || ""),
          customerId: cust.id,
          createdAt: new Date().toISOString(),
          updatedAt: null,
          modifiedByAdmin: false,
          customerName,
          customerPhone: phone,
          phoneVerified: true,
          fulfillment,
          address,
          notes: String(body.notes || "").trim(),
          adminNote: "",
          cancelledBy: "",
          cancelReason: "",
          basketName: String(body.basketName || "Basket"),
          status: "Pending",
          adminSeen: false,
          lines,
          total: finalTotal,
          originalTotal: finalTotal,
          missingRates
        };

        store.orders.unshift(order);
        await storage.save(store);

        broadcastAdmin("new_order", { order, unseenCount: unseenOrderCount(store) });
        broadcastPublic("order_created", { orderId: order.id, clientId: order.clientId });

        return json(res, 201, { order, customer: publicCustomer(cust) });
      }

      if (method === "POST" && pathname === "/api/orders/mark-seen") {
        if (!isAdminReq(req, store)) return json(res, 403, { error: "Admin access required" });
        store.orders.forEach(o => { o.adminSeen = true; });
        await storage.save(store);
        broadcastAdmin("orders_seen", { unseenCount: 0 });
        return json(res, 200, { ok: true, unseenCount: 0 });
      }

      if (method === "POST" && pathname.startsWith("/api/orders/") && pathname.endsWith("/cancel")) {
        const id = decodeURIComponent(pathname.slice("/api/orders/".length, -"/cancel".length));
        const body = await readBody(req);
        const cust = getCustomerFromReq(req, store);
        const clientId = String(body.clientId || "");
        const idx = store.orders.findIndex(o => o.id === id);
        if (idx === -1) return json(res, 404, { error: "Order not found" });
        const o = store.orders[idx];
        const ownsOrder = (cust && o.customerId && o.customerId === cust.id) || (clientId && o.clientId === clientId);
        if (!ownsOrder && !isAdminReq(req, store)) {
          return json(res, 403, { error: "You can only cancel your own orders" });
        }
        if (o.status === "Cancelled") {
          return json(res, 400, { error: "Order is already cancelled" });
        }
        if (o.status !== "Pending" && o.status !== "Confirmed") {
          return json(res, 400, { error: `Order cannot be cancelled once it is ${o.status}` });
        }
        o.status = "Cancelled";
        o.cancelledBy = "customer";
        o.cancelReason = String(body.reason || "Cancelled by customer").trim();
        o.updatedAt = new Date().toISOString();
        o.adminSeen = false;
        await storage.save(store);
        broadcastPublic("order_updated", { order: o });
        broadcastAdmin("order_updated", { order: o, unseenCount: unseenOrderCount(store) });
        return json(res, 200, { order: o });
      }

      if (pathname.startsWith("/api/orders/")) {
        const id = decodeURIComponent(pathname.slice("/api/orders/".length));
        if (!isAdminReq(req, store)) return json(res, 403, { error: "Admin access required" });
        const idx = store.orders.findIndex(o => o.id === id);
        if (idx === -1) return json(res, 404, { error: "Order not found" });

        if (method === "PATCH") {
          const body = await readBody(req);
          const o = store.orders[idx];
          if (body.status !== undefined) {
            if (!ORDER_STATUSES.includes(body.status)) return json(res, 400, { error: "Invalid status" });
            o.status = body.status;
          }
          if (body.adminNote !== undefined) {
            o.adminNote = String(body.adminNote || "").trim();
            o.modifiedByAdmin = true;
            o.updatedAt = new Date().toISOString();
          }
          if (Array.isArray(body.lines)) {
            if (o.originalTotal == null) o.originalTotal = o.total;
            let total = 0;
            let missingRates = 0;
            const nextLines = [];
            for (const rl of body.lines) {
              const catItem = rl.itemId ? store.items.find(x => x.id === rl.itemId) : null;
              const name = String(rl.name || (catItem && catItem.name) || "").trim();
              if (!name) continue;
              const unit = String(rl.unit || (catItem && catItem.unit) || "kg");
              const qty = Math.round(Math.max(0.01, Number(rl.qty) || 1) * 100) / 100;
              const unavailable = Boolean(rl.unavailable);
              let rate = null;
              if (rl.rate !== null && rl.rate !== undefined && String(rl.rate).trim() !== "") {
                const parsedRate = Number(rl.rate);
                if (!isNaN(parsedRate) && parsedRate >= 0) rate = Math.round(parsedRate * 100) / 100;
              } else if (catItem && catItem.rate != null && rl.rate === undefined) {
                rate = catItem.rate;
              }
              let lineTotal = null;
              if (unavailable) {
                lineTotal = 0;
              } else if (rate == null) {
                missingRates++;
              } else {
                lineTotal = Math.round(rate * qty * 100) / 100;
                total += lineTotal;
              }
              nextLines.push({
                itemId: String(rl.itemId || ""),
                name,
                unit,
                qty,
                rate,
                lineTotal,
                unavailable
              });
            }
            if (!nextLines.length) return json(res, 400, { error: "Order must keep at least one item" });
            o.lines = nextLines;
            o.total = Math.round(total * 100) / 100;
            o.missingRates = missingRates;
            o.modifiedByAdmin = true;
            o.updatedAt = new Date().toISOString();
          }

          let catalogChanged = false;
          if (Array.isArray(body.markOutOfStockIds) && body.markOutOfStockIds.length) {
            const oosSet = new Set(body.markOutOfStockIds.map(String));
            store.items.forEach(it => {
              if (oosSet.has(it.id) && it.inStock) {
                it.inStock = false;
                catalogChanged = true;
              }
            });
          }

          if (body.adminSeen !== undefined) o.adminSeen = Boolean(body.adminSeen);
          else o.adminSeen = true;
          await storage.save(store);
          if (catalogChanged) broadcastPublic("catalog_updated", { items: store.items });
          broadcastPublic("order_updated", { order: o });
          broadcastAdmin("order_updated", { order: o, unseenCount: unseenOrderCount(store) });
          return json(res, 200, {
            order: o,
            items: catalogChanged ? store.items : undefined,
            unseenCount: unseenOrderCount(store)
          });
        }

        if (method === "DELETE") {
          const removed = store.orders.splice(idx, 1)[0];
          await storage.save(store);
          broadcastPublic("order_deleted", { orderId: removed.id });
          broadcastAdmin("order_deleted", { orderId: removed.id, unseenCount: unseenOrderCount(store) });
          return json(res, 200, { ok: true, unseenCount: unseenOrderCount(store) });
        }
      }

      // --- Settings & Backup (Admin only) ---
      if (method === "PUT" && pathname === "/api/settings") {
        if (!isAdminReq(req, store)) return json(res, 403, { error: "Admin access required" });
        const body = await readBody(req);
        if (body.storeName !== undefined) store.settings.storeName = String(body.storeName).trim() || "My Provision Store";
        if (body.storeSubtitle !== undefined) store.settings.storeSubtitle = String(body.storeSubtitle).trim() || "Browse items, build baskets, and place your order.";
        if (body.storePhone !== undefined) store.settings.storePhone = String(body.storePhone).trim();
        if (body.storeAddress !== undefined) store.settings.storeAddress = String(body.storeAddress).trim();
        let headers = {};
        if (body.adminPin !== undefined) {
          const pin = String(body.adminPin).trim();
          if (pin.length < 4) return json(res, 400, { error: "Admin PIN must be at least 4 characters" });
          store.settings.adminPin = pin;
          const nextToken = signAdminToken(store.settings);
          headers["Set-Cookie"] = `ps_admin_session=${encodeURIComponent(nextToken)}; ${cookieFlags(req)}`;
        }
        await storage.save(store);
        broadcastPublic("settings_updated", { settings: publicSettings(store) });
        return json(res, 200, { settings: store.settings }, headers);
      }

      if (method === "GET" && pathname === "/api/export") {
        if (!isAdminReq(req, store)) return json(res, 403, { error: "Admin access required" });
        return json(res, 200, store, {
          "Content-Disposition": 'attachment; filename="provision-store-backup.json"'
        });
      }

      if (method === "POST" && pathname === "/api/import") {
        if (!isAdminReq(req, store)) return json(res, 403, { error: "Admin access required" });
        const body = await readBody(req);
        if (!body || !Array.isArray(body.items)) return json(res, 400, { error: "Invalid backup payload" });
        const nextStore = normalizeStore(body);
        await storage.save(nextStore);
        broadcastPublic("catalog_updated", { items: nextStore.items });
        broadcastPublic("settings_updated", { settings: publicSettings(nextStore) });
        return json(res, 200, { ok: true, unseenCount: unseenOrderCount(nextStore) });
      }

      if (method === "POST" && pathname === "/api/reset") {
        if (!isAdminReq(req, store)) return json(res, 403, { error: "Admin access required" });
        const nextStore = seedStore();
        await storage.save(nextStore);
        broadcastPublic("catalog_updated", { items: nextStore.items });
        broadcastPublic("settings_updated", { settings: publicSettings(nextStore) });
        return json(res, 200, { ok: true });
      }

      json(res, 404, { error: "Not found" });
    } catch (err) {
      if (err.message === "Invalid JSON" || err.message === "Payload too large") {
        return json(res, 400, { error: err.message });
      }
      console.error("Server error:", err);
      json(res, 500, { error: "Internal server error" });
    }
  }

  handler._heartbeat = setInterval(() => {
    for (const r of publicClients) {
      try { r.write(": ping\n\n"); } catch (e) {}
    }
    for (const r of adminClients) {
      try { r.write(": ping\n\n"); } catch (e) {}
    }
  }, 25000);
  if (handler._heartbeat.unref) handler._heartbeat.unref();

  return handler;
}

function createAppServer(storeFilePath) {
  const handler = createHandler({ storeFilePath });
  const server = http.createServer(handler);
  server.on("close", () => clearInterval(handler._heartbeat));
  return server;
}

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3000;
  const server = createAppServer();
  server.listen(PORT, () => {
    console.log(`Provision Store server running at http://localhost:${PORT}`);
  });
}

const defaultApp = createHandler();
defaultApp.createAppServer = createAppServer;
defaultApp.createHandler = createHandler;
module.exports = defaultApp;
