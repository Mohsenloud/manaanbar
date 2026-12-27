"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// server.ts
var server_exports = {};
__export(server_exports, {
  sanitizeTelegramBotToken: () => sanitizeTelegramBotToken
});
module.exports = __toCommonJS(server_exports);
var import_express2 = __toESM(require("express"), 1);
var import_http = __toESM(require("http"), 1);
var import_path8 = __toESM(require("path"), 1);
var import_dns3 = __toESM(require("dns"), 1);
var import_helmet = __toESM(require("helmet"), 1);

// server/config.ts
var import_path = __toESM(require("path"), 1);
var import_fs = __toESM(require("fs"), 1);
var PORT = Number(process.env.PORT) || 3e3;
var ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "").split(",").map((o) => o.trim()).filter(Boolean);
var DATA_DIR = process.env.DATA_DIR || import_path.default.join(process.cwd(), "data");
var DB_FILE = import_path.default.join(DATA_DIR, "database.json");
var BACKUPS_DIR = import_path.default.join(DATA_DIR, "backups");
function ensureDataDirectories() {
  if (!import_fs.default.existsSync(DATA_DIR)) {
    try {
      import_fs.default.mkdirSync(DATA_DIR, { recursive: true });
      console.log(`[Database] Created persistent data directory at: ${DATA_DIR}`);
    } catch (err) {
      console.error(`[Database] Failed to create data directory ${DATA_DIR}:`, err);
    }
  }
  if (!import_fs.default.existsSync(BACKUPS_DIR)) {
    try {
      import_fs.default.mkdirSync(BACKUPS_DIR, { recursive: true });
      console.log(`[Database] Created persistent backups directory at: ${BACKUPS_DIR}`);
    } catch (err) {
      console.error(`[Database] Failed to create backups directory ${BACKUPS_DIR}:`, err);
    }
  }
}
var INITIAL_ADMIN_PASSWORD = (process.env.INITIAL_ADMIN_PASSWORD || "").trim();
var INITIAL_USER_PASSWORD = (process.env.INITIAL_USER_PASSWORD || "").trim();
var WEAK_PASSWORDS_SET = /* @__PURE__ */ new Set([
  "1234",
  "12345",
  "123456",
  "0000",
  "1111",
  "111111",
  "000000",
  "1234567",
  "12345678",
  "abcdef",
  "password",
  "admin",
  "admin123"
]);
var MIN_STRONG_PASSWORD_LENGTH = 8;
function isWeakPasswordServer(raw) {
  const clean = normalizePersianDigitsServer(String(raw || "").trim()).toLowerCase();
  if (!clean || clean.length < MIN_STRONG_PASSWORD_LENGTH) return true;
  return WEAK_PASSWORDS_SET.has(clean);
}
function hasConfiguredAdminPassword(users) {
  if (!Array.isArray(users)) return false;
  return users.some(
    (u) => u && typeof u === "object" && u.role === "admin" && u.isActive !== false && Boolean(
      typeof u.password === "string" && u.password.trim().length > 0 || typeof u.pin === "string" && u.pin.trim().length > 0
    )
  );
}
function validateBootstrapEnvPasswords() {
  if (INITIAL_ADMIN_PASSWORD && isWeakPasswordServer(INITIAL_ADMIN_PASSWORD)) {
    throw new Error(
      `INITIAL_ADMIN_PASSWORD is too weak. Use a strong password with at least ${MIN_STRONG_PASSWORD_LENGTH} characters (common/default passwords are forbidden).`
    );
  }
  if (INITIAL_USER_PASSWORD && isWeakPasswordServer(INITIAL_USER_PASSWORD)) {
    throw new Error(
      `INITIAL_USER_PASSWORD is too weak. Use a strong password with at least ${MIN_STRONG_PASSWORD_LENGTH} characters (common/default passwords are forbidden).`
    );
  }
}
function sanitizeHostHeaderServer(rawHost) {
  const first = typeof rawHost === "string" ? rawHost.split(",")[0].trim() : "";
  if (!first || first.length > 255) return "";
  const match = first.match(
    /^(?:([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*)|(\[[0-9a-f:.]+\]))(?::(\d{1,5}))?$/i
  );
  if (!match) return "";
  if (match[3]) {
    const port = Number(match[3]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return "";
  }
  return first;
}
function sanitizeHttpProtocolServer(rawProto, fallback = "http") {
  const first = typeof rawProto === "string" ? rawProto.split(",")[0].trim().toLowerCase() : "";
  if (first === "https" || first === "http") return first;
  const fb = typeof fallback === "string" ? fallback.trim().toLowerCase() : "";
  return fb === "https" ? "https" : "http";
}
var DANGEROUS_OBJECT_KEYS_SET = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
function hasDangerousObjectKeysServer(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 5) return false;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (hasDangerousObjectKeysServer(value[i], depth + 1)) return true;
    }
    return false;
  }
  for (const key of Object.keys(value)) {
    if (DANGEROUS_OBJECT_KEYS_SET.has(key)) return true;
    if (hasDangerousObjectKeysServer(value[key], depth + 1)) return true;
  }
  return false;
}
function normalizePersianDigitsServer(input) {
  return String(input || "").replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));
}
function escapeTelegramHtml(val) {
  return String(val ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
var DEFAULT_INITIAL_DATA = {
  version: 1,
  updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
  products: [
    {
      id: "prod-1",
      code: "101",
      name: "\u0631\u0648\u063A\u0646 \u0645\u0648\u062A\u0648\u0631 \u0627\u0633\u067E\u06CC\u062F\u06CC \u06F4 \u0644\u06CC\u062A\u0631\u06CC",
      barcode: "6260123456789",
      category: "\u0631\u0648\u063A\u0646 \u0648 \u0631\u0648\u0627\u0646\u06A9\u0627\u0631",
      buyPrice: 42e4,
      purchasePrice: 42e4,
      sellPrice: 58e4,
      stock: 35,
      minStockAlert: 10,
      unit: "\u06AF\u0627\u0644\u0646",
      updatedAt: "\u06F1\u06F4\u06F0\u06F3/\u06F0\u06F6/\u06F0\u06F1",
      hasVariants: false,
      variants: []
    },
    {
      id: "prod-2",
      code: "102",
      name: "\u0641\u06CC\u0644\u062A\u0631 \u0647\u0648\u0627\u06CC \u067E\u0698\u0648 \u06F2\u06F0\u06F6 \u0648 \u06F2\u06F0\u06F7 \u0633\u0631\u06A9\u0627\u0646",
      barcode: "6260987654321",
      category: "\u0641\u06CC\u0644\u062A\u0631\u062C\u0627\u062A",
      buyPrice: 95e3,
      purchasePrice: 95e3,
      sellPrice: 145e3,
      stock: 8,
      minStockAlert: 15,
      unit: "\u0639\u062F\u062F",
      updatedAt: "\u06F1\u06F4\u06F0\u06F3/\u06F0\u06F6/\u06F0\u06F2",
      hasVariants: false,
      variants: []
    },
    {
      id: "prod-3",
      code: "103",
      name: "\u0644\u0646\u062A \u062A\u0631\u0645\u0632 \u062C\u0644\u0648 \u067E\u0631\u0627\u06CC\u062F \u067E\u0627\u0631\u0633 \u0644\u0646\u062A",
      barcode: "6260555666777",
      category: "\u0633\u06CC\u0633\u062A\u0645 \u062A\u0631\u0645\u0632",
      buyPrice: 21e4,
      purchasePrice: 21e4,
      sellPrice: 29e4,
      stock: 22,
      minStockAlert: 10,
      unit: "\u062F\u0633\u062A",
      updatedAt: "\u06F1\u06F4\u06F0\u06F3/\u06F0\u06F6/\u06F0\u06F3",
      hasVariants: false,
      variants: []
    },
    {
      id: "prod-4",
      code: "104",
      name: "\u0634\u0645\u0639 \u067E\u0627\u06CC\u0647 \u06A9\u0648\u062A\u0627\u0647 \u0628\u0648\u0634 \u0627\u0635\u0644 (\u0622\u0644\u0645\u0627\u0646)",
      barcode: "4047024123456",
      category: "\u0628\u0631\u0642\u06CC \u0648 \u0627\u0646\u0698\u06A9\u062A\u0648\u0631",
      buyPrice: 16e4,
      purchasePrice: 16e4,
      sellPrice: 24e4,
      stock: 4,
      minStockAlert: 12,
      unit: "\u0639\u062F\u062F",
      updatedAt: "\u06F1\u06F4\u06F0\u06F3/\u06F0\u06F6/\u06F0\u06F4",
      hasVariants: false,
      variants: []
    }
  ],
  customers: [
    {
      id: "cust-1",
      name: "\u0631\u0636\u0627 \u06A9\u0645\u0627\u0644\u06CC",
      phone: "\u06F0\u06F9\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9",
      address: "\u062A\u0647\u0631\u0627\u0646\u060C \u0645\u06CC\u062F\u0627\u0646 \u0634\u0648\u0634\u060C \u062E\u06CC\u0627\u0628\u0627\u0646 \u0641\u062F\u0627\u06CC\u06CC\u0627\u0646 \u0627\u0633\u0644\u0627\u0645",
      economicCode: "",
      nationalId: "",
      postalCode: "",
      totalInvoices: 3,
      totalSpent: 485e4,
      balance: -45e4,
      createdAt: "\u06F1\u06F4\u06F0\u06F3/\u06F0\u06F5/\u06F1\u06F5"
    },
    {
      id: "cust-2",
      name: "\u062A\u0639\u0645\u06CC\u0631\u06AF\u0627\u0647 \u062A\u062E\u0635\u0635\u06CC \u06A9\u0627\u0631\u0648 (\u062D\u0633\u06CC\u0646\u06CC)",
      phone: "\u06F0\u06F9\u06F3\u06F5\u06F9\u06F8\u06F7\u06F6\u06F5\u06F4\u06F3",
      address: "\u06A9\u0631\u062C\u060C \u0639\u0638\u06CC\u0645\u06CC\u0647\u060C \u0628\u0644\u0648\u0627\u0631 \u06A9\u0627\u062C\u060C \u0646\u0628\u0634 \u062E\u06CC\u0627\u0628\u0627\u0646 \u0648\u0635\u0627\u0644",
      economicCode: "",
      nationalId: "",
      postalCode: "",
      totalInvoices: 5,
      totalSpent: 124e5,
      balance: 0,
      createdAt: "\u06F1\u06F4\u06F0\u06F3/\u06F0\u06F5/\u06F2\u06F0"
    }
  ],
  invoices: [],
  movements: [],
  userMessages: [],
  exitSlipLogs: {},
  deletedInvoiceIds: [],
  tombstones: {
    invoices: [],
    products: [],
    customers: [],
    purchaseInvoices: [],
    inboundReceipts: [],
    directTransfers: [],
    savedVehicles: [],
    customerTransactions: [],
    users: [],
    categories: []
  },
  categories: [
    "\u0631\u0648\u063A\u0646 \u0648 \u0631\u0648\u0627\u0646\u06A9\u0627\u0631",
    "\u0641\u06CC\u0644\u062A\u0631\u062C\u0627\u062A",
    "\u0633\u06CC\u0633\u062A\u0645 \u062A\u0631\u0645\u0632",
    "\u0628\u0631\u0642\u06CC \u0648 \u0627\u0646\u0698\u06A9\u062A\u0648\u0631",
    "\u0644\u0648\u0627\u0632\u0645 \u0645\u0648\u062A\u0648\u0631\u06CC",
    "\u062C\u0644\u0648\u0628\u0646\u062F\u06CC \u0648 \u062A\u0639\u0644\u06CC\u0642",
    "\u0628\u062F\u0646\u0647 \u0648 \u062A\u0632\u06CC\u06CC\u0646\u0627\u062A",
    "\u0631\u0646\u06AF \u0648 \u067E\u0648\u0634\u0634\u200C\u0647\u0627\u06CC \u0635\u0646\u0639\u062A\u06CC",
    "\u0647\u0627\u0631\u062F\u0646\u0631 \u0648 \u062E\u0634\u06A9\u200C\u06A9\u0646",
    "\u062A\u06CC\u0646\u0631 \u0648 \u062D\u0644\u0627\u0644\u200C\u0647\u0627",
    "\u0686\u0633\u0628 \u0648 \u062F\u0631\u0632\u06AF\u06CC\u0631",
    "\u06A9\u0627\u0628\u0644 \u0648 \u0631\u0627\u0628\u0637"
  ],
  settings: {
    appName: "\u0645\u0627\u0641\u06CC",
    showStoreEditionBadge: true,
    storeName: "\u0628\u0627\u0632\u0631\u06AF\u0627\u0646\u06CC \u0648 \u0633\u06CC\u0633\u062A\u0645\u200C\u0647\u0627\u06CC \u062F\u06CC\u062C\u06CC\u062A\u0627\u0644 \u0633\u067E\u0647\u0631",
    tagline: "\u062A\u0648\u0632\u06CC\u0639\u200C\u06A9\u0646\u0646\u062F\u0647 \u0645\u0633\u062A\u0642\u06CC\u0645 \u06A9\u0627\u0644\u0627\u06CC \u062F\u06CC\u062C\u06CC\u062A\u0627\u0644\u060C \u062A\u062C\u0647\u06CC\u0632\u0627\u062A \u0627\u062F\u0627\u0631\u06CC \u0648 \u0634\u0628\u06A9\u0647",
    sellerName: "\u062D\u0645\u06CC\u062F\u0631\u0636\u0627 \u0633\u067E\u0647\u0631\u06CC",
    phone: "\u06F0\u06F2\u06F1-\u06F8\u06F8\u06F2\u06F2\u06F3\u06F3\u06F4\u06F4",
    mobile: "\u06F0\u06F9\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9",
    economicCode: "\u06F4\u06F1\u06F1\u06F4\u06F8\u06F7\u06F9\u06F5\u06F4\u06F3\u06F2\u06F1",
    nationalCode: "\u06F1\u06F0\u06F1\u06F0\u06F9\u06F8\u06F7\u06F6\u06F5\u06F4\u06F3",
    registrationNumber: "\u06F5\u06F4\u06F3\u06F2\u06F1\u06F0",
    address: "\u062A\u0647\u0631\u0627\u0646\u060C \u062E\u06CC\u0627\u0628\u0627\u0646 \u0648\u0644\u06CC\u0639\u0635\u0631\u060C \u062A\u0642\u0627\u0637\u0639 \u0637\u0627\u0644\u0642\u0627\u0646\u06CC\u060C \u0645\u062C\u062A\u0645\u0639 \u0646\u0648\u0631\u060C \u0648\u0627\u062D\u062F \u06F2\u06F0\u06F4",
    postalCode: "\u06F1\u06F4\u06F1\u06F5\u06F8\u06F3\u06F3\u06F6\u06F5\u06F4",
    invoiceFooterText: "\u0627\u0632 \u062E\u0631\u06CC\u062F \u0648 \u0627\u0639\u062A\u0645\u0627\u062F \u0634\u0645\u0627 \u0635\u0645\u06CC\u0645\u0627\u0646\u0647 \u0633\u067E\u0627\u0633\u06AF\u0632\u0627\u0631\u06CC\u0645. \u06A9\u0627\u0644\u0627\u0647\u0627\u06CC \u062F\u0627\u0631\u0627\u06CC \u06AF\u0627\u0631\u0627\u0646\u062A\u06CC \u062A\u0627 \u06F2\u06F4 \u0633\u0627\u0639\u062A \u067E\u0633 \u0627\u0632 \u062A\u062D\u0648\u06CC\u0644 \u062F\u0627\u0631\u0627\u06CC \u0645\u0647\u0644\u062A \u062A\u0633\u062A \u0633\u0644\u0627\u0645\u062A \u0645\u06CC\u200C\u0628\u0627\u0634\u0646\u062F.",
    currency: "\u062A\u0648\u0645\u0627\u0646",
    // کنترل اجزا و ماژول‌ها
    enableInventory: true,
    enableCustomers: true,
    enableReports: true,
    enablePurchases: true,
    enablePayments: true,
    enableProforma: true,
    enableDirectTransfers: true,
    enableUserMessaging: true,
    allowAllUsersToSendMessages: true,
    showLowStockAlerts: true,
    showHeaderClock: true,
    // رفتار فاکتورساز
    autoDeductStock: true,
    allowNegativeStock: false,
    enableItemDiscount: true,
    enableInvoiceDiscount: true,
    taxEnabled: false,
    taxPercent: 10,
    officialTaxPercent: 10,
    autoApplyOfficialTax: true,
    enableDueDate: true,
    enableInvoiceNotes: true,
    autoPrintAfterSave: false,
    // قالب‌های مجاز چاپ
    enableStandardTemplate: true,
    enableOfficialTemplate: true,
    enableThermalTemplate: true,
    enableSimpleTemplate: true,
    defaultTemplate: "standard",
    enableSimpleExitSlipTemplate: true,
    defaultExitSlipTemplate: "standard",
    // روش‌های مجاز پرداخت
    enableChequePayment: true,
    enableCashPayment: true,
    enableTransferPayment: true,
    enablePosPayment: true,
    enableCreditPayment: true,
    // شبکه اجتماعی و پیام‌رسان‌ها
    socialShareUrl: "",
    socialChannelTitle: "\u06A9\u0627\u0646\u0627\u0644 \u0647\u0645\u0627\u0647\u0646\u06AF\u06CC \u0648 \u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631\u06CC",
    telegramUsername: "",
    whatsappNumber: "",
    eitaaChannel: "",
    baleChannel: "",
    warehouses: [
      { id: "wh-1", name: "\u0627\u0646\u0628\u0627\u0631 \u0645\u0631\u06A9\u0632\u06CC", code: "WH-01", address: "\u062A\u0647\u0631\u0627\u0646\u060C \u062C\u0627\u062F\u0647 \u0645\u062E\u0635\u0648\u0635\u060C \u06A9\u06CC\u0644\u0648\u0645\u062A\u0631 \u06F1\u06F2\u060C \u0633\u0648\u0644\u0647 \u0634\u0645\u0627\u0631\u0647 \u06F4", phone: "\u06F0\u06F2\u06F1-\u06F5\u06F5\u06F4\u06F4\u06F3\u06F3\u06F2\u06F2", managerName: "\u0645\u0631\u062A\u0636\u06CC \u0627\u06A9\u0628\u0631\u06CC", isDefault: true },
      { id: "wh-2", name: "\u0627\u0646\u0628\u0627\u0631 \u0634\u0639\u0628\u0647 \u06F1", code: "WH-02", address: "\u062A\u0647\u0631\u0627\u0646\u060C \u062E\u06CC\u0627\u0628\u0627\u0646 \u0627\u0645\u06CC\u0631\u06A9\u0628\u06CC\u0631\u060C \u06A9\u0648\u0686\u0647 \u0628\u0647\u0627\u0631\u060C \u067E\u0644\u0627\u06A9 \u06F2\u06F4", phone: "\u06F0\u06F2\u06F1-\u06F3\u06F3\u06F4\u06F4\u06F5\u06F5\u06F6\u06F6", managerName: "\u0639\u0644\u06CC \u0631\u0636\u0627\u06CC\u06CC", isDefault: false },
      { id: "wh-3", name: "\u0627\u0646\u0628\u0627\u0631 \u0636\u0627\u06CC\u0639\u0627\u062A \u0648 \u0631\u0632\u0631\u0648", code: "WH-03", address: "\u062A\u0647\u0631\u0627\u0646\u060C \u0627\u0646\u062A\u0647\u0627\u06CC \u062C\u0627\u062F\u0647 \u0642\u062F\u06CC\u0645\u060C \u067E\u0644\u0627\u06A9 \u06F8", phone: "\u06F0\u06F2\u06F1-\u06F2\u06F2\u06F3\u06F3\u06F4\u06F4\u06F5\u06F5", managerName: "\u062D\u0633\u0646 \u0645\u0631\u0627\u062F\u06CC", isDefault: false }
    ],
    defaultWarehouseId: "wh-1",
    originWarehouseName: "\u0627\u0646\u0628\u0627\u0631 \u0645\u0631\u06A9\u0632\u06CC \u0633\u067E\u0647\u0631",
    originWarehouseCode: "WH-01",
    originWarehouseAddress: "\u062A\u0647\u0631\u0627\u0646\u060C \u062C\u0627\u062F\u0647 \u0645\u062E\u0635\u0648\u0635\u060C \u06A9\u06CC\u0644\u0648\u0645\u062A\u0631 \u06F1\u06F2\u060C \u062E\u06CC\u0627\u0628\u0627\u0646 \u0628\u0647\u0627\u0631\u060C \u0633\u0648\u0644\u0647 \u0634\u0645\u0627\u0631\u0647 \u06F4",
    originWarehousePhone: "\u06F0\u06F2\u06F1-\u06F5\u06F5\u06F4\u06F4\u06F3\u06F3\u06F2\u06F2",
    originWarehouseManager: "\u0645\u0631\u062A\u0636\u06CC \u0627\u06A9\u0628\u0631\u06CC (\u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631 \u0645\u0631\u06A9\u0632\u06CC)",
    telegramBotEnabled: false,
    telegramBotToken: "",
    telegramChatId: "",
    telegramSendMode: "text_only",
    telegramAutoSendInvoice: false,
    telegramAutoSendProforma: false,
    telegramAutoSendPurchaseInvoice: false,
    telegramAutoSendCustomerPayment: true,
    telegramAutoSendSupplierPayment: true,
    telegramAutoSendOnlyConfirmed: true,
    telegramAutoSendOnProformaConvert: true,
    telegramAutoSendProformaReminder: true,
    telegramAutoSendChequeReminder: true,
    telegramAutoSendExitSlip: false,
    telegramAutoSendExitSlipIssue: false,
    telegramAutoSendExitSlipConfirm: false,
    telegramAutoSendInboundReceipt: false,
    telegramAutoSendInboundReceiptIssue: false,
    telegramAutoSendInboundReceiptConfirm: false,
    telegramAutoSendCustomerDirect: true,
    telegramCaptionTemplate: "",
    aiProvider: "gemini",
    aiApiKey: "",
    aiModel: "gemini-4-hydrogen",
    aiBaseUrl: "",
    aiProfiles: [],
    activeAiProfileId: "",
    aiVoiceInboundEnabled: true,
    aiVoiceAutoMatchProducts: true,
    aiVoiceRequireAdminApproval: true,
    aiPlateOcrEnabled: true,
    aiCustomPrompt: "",
    aiVoiceAllowedChatIds: "",
    telegramWebhookSecret: ""
  },
  users: [
    {
      id: "user-1",
      username: "admin",
      fullName: "\u0645\u062F\u06CC\u0631 \u0627\u0631\u0634\u062F \u0633\u06CC\u0633\u062A\u0645",
      role: "admin",
      roleTitle: "\u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0648 \u0631\u0627\u0647\u0628\u0631 \u0633\u06CC\u0633\u062A\u0645",
      permissions: {
        canCreateInvoice: true,
        canViewInvoices: true,
        canCreatePurchaseInvoice: true,
        canViewPurchaseInvoices: true,
        canSettleInvoices: true,
        canDeleteInvoice: true,
        canManageInventory: true,
        canManageCustomers: true,
        canViewPayments: true,
        canViewReports: true,
        canViewBuyPrices: true,
        canAccessAdmin: true,
        canManageUsers: true
      },
      isActive: true,
      avatarColor: "emerald",
      phone: "\u06F0\u06F9\u06F1\u06F2\u06F0\u06F0\u06F0\u06F0\u06F0\u06F0\u06F0",
      pin: INITIAL_ADMIN_PASSWORD,
      password: INITIAL_ADMIN_PASSWORD,
      mustChangePassword: Boolean(INITIAL_ADMIN_PASSWORD),
      createdAt: "\u06F1\u06F4\u06F0\u06F3/\u06F0\u06F1/\u06F0\u06F1"
    },
    {
      id: "user-5",
      username: "supervisor1",
      fullName: "\u0631\u0636\u0627 \u06A9\u0631\u0645\u06CC",
      role: "supervisor",
      roleTitle: "\u0633\u0631\u067E\u0631\u0633\u062A \u0641\u0631\u0648\u0634 \u0648 \u0639\u0645\u0644\u06CC\u0627\u062A",
      permissions: {
        canCreateInvoice: true,
        canViewInvoices: true,
        canCreatePurchaseInvoice: true,
        canViewPurchaseInvoices: true,
        canSettleInvoices: true,
        canDeleteInvoice: true,
        canManageInventory: true,
        canManageCustomers: true,
        canViewPayments: true,
        canViewReports: true,
        canViewBuyPrices: false,
        canAccessAdmin: false,
        canManageUsers: false
      },
      isActive: true,
      avatarColor: "teal",
      phone: "\u06F0\u06F9\u06F1\u06F2\u06F3\u06F3\u06F3\u06F4\u06F4\u06F5\u06F5",
      pin: INITIAL_USER_PASSWORD,
      password: INITIAL_USER_PASSWORD,
      mustChangePassword: Boolean(INITIAL_USER_PASSWORD),
      createdAt: "\u06F1\u06F4\u06F0\u06F3/\u06F0\u06F1/\u06F0\u06F1"
    },
    {
      id: "user-2",
      username: "cashier1",
      fullName: "\u0639\u0644\u06CC \u0645\u0631\u0627\u062F\u06CC",
      role: "cashier",
      roleTitle: "\u0635\u0646\u062F\u0648\u0642\u200C\u062F\u0627\u0631 \u0648 \u0641\u0631\u0648\u0634\u0646\u062F\u0647",
      permissions: {
        canCreateInvoice: true,
        canViewInvoices: true,
        canCreatePurchaseInvoice: false,
        canViewPurchaseInvoices: false,
        canSettleInvoices: true,
        canDeleteInvoice: false,
        canManageInventory: false,
        canManageCustomers: true,
        canViewPayments: true,
        canViewReports: false,
        canViewBuyPrices: false,
        canAccessAdmin: false,
        canManageUsers: false
      },
      isActive: true,
      avatarColor: "blue",
      phone: "\u06F0\u06F9\u06F1\u06F2\u06F1\u06F1\u06F1\u06F2\u06F2\u06F3\u06F3",
      pin: INITIAL_USER_PASSWORD,
      password: INITIAL_USER_PASSWORD,
      mustChangePassword: Boolean(INITIAL_USER_PASSWORD),
      createdAt: "\u06F1\u06F4\u06F0\u06F3/\u06F0\u06F1/\u06F0\u06F1"
    },
    {
      id: "user-3",
      username: "warehouse1",
      fullName: "\u062D\u0633\u06CC\u0646 \u0627\u06A9\u0628\u0631\u06CC",
      role: "warehouse",
      roleTitle: "\u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631 (\u0641\u0642\u0637 \u0645\u0634\u0627\u0647\u062F\u0647)",
      permissions: {
        canCreateInvoice: false,
        canViewInvoices: true,
        canCreatePurchaseInvoice: false,
        canViewPurchaseInvoices: true,
        canSettleInvoices: false,
        canDeleteInvoice: false,
        canManageInventory: false,
        canManageCustomers: false,
        canViewPayments: false,
        canViewReports: false,
        canViewBuyPrices: false,
        canAccessAdmin: false,
        canManageUsers: false
      },
      isActive: true,
      avatarColor: "amber",
      phone: "\u06F0\u06F9\u06F1\u06F2\u06F5\u06F5\u06F5\u06F6\u06F6\u06F7\u06F7",
      pin: INITIAL_USER_PASSWORD,
      password: INITIAL_USER_PASSWORD,
      mustChangePassword: Boolean(INITIAL_USER_PASSWORD),
      createdAt: "\u06F1\u06F4\u06F0\u06F3/\u06F0\u06F1/\u06F0\u06F1"
    },
    {
      id: "user-4",
      username: "accountant1",
      fullName: "\u0645\u0631\u06CC\u0645 \u0627\u062D\u0645\u062F\u06CC",
      role: "accountant",
      roleTitle: "\u062D\u0633\u0627\u0628\u062F\u0627\u0631 (\u0641\u0642\u0637 \u0645\u0634\u0627\u0647\u062F\u0647)",
      permissions: {
        canCreateInvoice: false,
        canViewInvoices: true,
        canCreatePurchaseInvoice: false,
        canViewPurchaseInvoices: true,
        canSettleInvoices: false,
        canDeleteInvoice: false,
        canManageInventory: false,
        canManageCustomers: true,
        canViewPayments: true,
        canViewReports: true,
        canViewBuyPrices: true,
        canAccessAdmin: false,
        canManageUsers: false
      },
      isActive: true,
      avatarColor: "purple",
      phone: "\u06F0\u06F9\u06F1\u06F2\u06F8\u06F8\u06F8\u06F9\u06F9\u06F0\u06F0",
      pin: INITIAL_USER_PASSWORD,
      password: INITIAL_USER_PASSWORD,
      mustChangePassword: Boolean(INITIAL_USER_PASSWORD),
      createdAt: "\u06F1\u06F4\u06F0\u06F3/\u06F0\u06F1/\u06F0\u06F1"
    }
  ],
  purchaseInvoices: [],
  inboundReceipts: [],
  activityLogs: [],
  savedVehicles: [],
  customerTransactions: []
};

// server/db.ts
var import_pg = __toESM(require("pg"), 1);
var { Pool } = import_pg.default;
var pool = null;
var isConnected = false;
var dbInitialized = false;
function safeParseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function getPostgresPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString && !process.env.PGDATABASE) {
    return null;
  }
  if (!pool) {
    try {
      pool = new Pool({
        connectionString: connectionString || void 0,
        host: process.env.PGHOST || "localhost",
        port: Number(process.env.PGPORT) || 5432,
        user: process.env.PGUSER || "mana_user",
        password: process.env.PGPASSWORD || "",
        database: process.env.PGDATABASE || "mana_db",
        max: 10,
        idleTimeoutMillis: 3e4,
        connectionTimeoutMillis: 6e3
      });
      pool.on("error", (err) => {
        isConnected = false;
      });
    } catch (err) {
      pool = null;
    }
  }
  return pool;
}
async function testAndInitPostgres() {
  const currentPool = getPostgresPool();
  if (!currentPool) {
    return false;
  }
  try {
    const client = await currentPool.connect();
    try {
      const res = await client.query("SELECT current_database(), current_user, version();");
      const row = res.rows[0];
      console.log(`[PostgreSQL Connected] Database: "${row.current_database}", User: "${row.current_user}"`);
      isConnected = true;
      if (!dbInitialized) {
        await initSchema(client);
        dbInitialized = true;
      }
      return true;
    } finally {
      client.release();
    }
  } catch (err) {
    isConnected = false;
    if (pool) {
      try {
        pool.end().catch(() => {
        });
      } catch (_) {
      }
      pool = null;
    }
    console.log(`[PostgreSQL Status] Standalone database is offline or not running locally (${err.code || err.message}). App is using local file storage.`);
    return false;
  }
}
async function initSchema(client) {
  console.log("[PostgreSQL Schema] Initializing mana_db schema...");
  await client.query(`
    -- Primary application state table for high performance and zero loss
    CREATE TABLE IF NOT EXISTS system_state (
      id VARCHAR(50) PRIMARY KEY,
      data JSONB NOT NULL,
      revision INT DEFAULT 1,
      checksum VARCHAR(100),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );

    -- Standalone relational tables for direct querying, reporting and indexing
    CREATE TABLE IF NOT EXISTS warehouses (
      id VARCHAR(100) PRIMARY KEY,
      name VARCHAR(250) NOT NULL,
      code VARCHAR(100),
      phone VARCHAR(50),
      manager_name VARCHAR(150),
      address TEXT,
      is_default BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS products (
      id VARCHAR(100) PRIMARY KEY,
      name VARCHAR(300) NOT NULL,
      barcode VARCHAR(100),
      category VARCHAR(150),
      unit VARCHAR(50) DEFAULT '\u0639\u062F\u062F',
      stock NUMERIC(12, 2) DEFAULT 0,
      min_stock_alert NUMERIC(12, 2) DEFAULT 5,
      purchase_price NUMERIC(15, 2) DEFAULT 0,
      sell_price NUMERIC(15, 2) DEFAULT 0,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS customers (
      id VARCHAR(100) PRIMARY KEY,
      name VARCHAR(250) NOT NULL,
      phone VARCHAR(50),
      address TEXT,
      national_id VARCHAR(50),
      economic_code VARCHAR(50),
      postal_code VARCHAR(50),
      balance NUMERIC(15, 2) DEFAULT 0,
      total_invoices INT DEFAULT 0,
      total_spent NUMERIC(15, 2) DEFAULT 0,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id VARCHAR(100) PRIMARY KEY,
      invoice_number VARCHAR(100) NOT NULL,
      date VARCHAR(50) NOT NULL,
      customer_id VARCHAR(100),
      customer_name VARCHAR(250) NOT NULL,
      customer_phone VARCHAR(50),
      items JSONB NOT NULL,
      total_amount NUMERIC(15, 2) NOT NULL,
      discount NUMERIC(15, 2) DEFAULT 0,
      tax NUMERIC(15, 2) DEFAULT 0,
      final_amount NUMERIC(15, 2) NOT NULL,
      status VARCHAR(50) DEFAULT 'completed',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS db_backups (
      id SERIAL PRIMARY KEY,
      filename VARCHAR(255) NOT NULL,
      trigger_type VARCHAR(50) NOT NULL,
      label VARCHAR(255),
      size_bytes INT DEFAULT 0,
      checksum VARCHAR(100),
      data JSONB NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id VARCHAR(100) PRIMARY KEY,
      timestamp TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      jalali_date VARCHAR(50),
      jalali_time VARCHAR(50),
      user_name VARCHAR(150),
      user_role VARCHAR(50),
      category VARCHAR(100),
      action_type VARCHAR(100),
      action_title VARCHAR(250),
      details TEXT,
      metadata JSONB
    );

    CREATE TABLE IF NOT EXISTS deleted_tombstones (
      entity_type VARCHAR(100) NOT NULL,
      entity_id VARCHAR(150) NOT NULL,
      deleted_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (entity_type, entity_id)
    );

    -- Ensure legacy unique constraint on invoice_number does not block multiple pre-invoices/drafts
    -- and auto-heal missing columns if volume was initialized by an older init-db.sql
    DO $$ BEGIN
      ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_invoice_number_key;
      ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount NUMERIC(15, 2) DEFAULT 0;
      ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tax NUMERIC(15, 2) DEFAULT 0;
      ALTER TABLE invoices ADD COLUMN IF NOT EXISTS final_amount NUMERIC(15, 2) NOT NULL DEFAULT 0;
      ALTER TABLE invoices ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'completed';
    EXCEPTION
      WHEN undefined_table THEN NULL;
      WHEN undefined_object THEN NULL;
    END $$;

    -- Performance indexes for WHERE, JOIN, and ORDER BY queries
    CREATE INDEX IF NOT EXISTS idx_system_state_updated_at ON system_state (updated_at DESC);

    CREATE INDEX IF NOT EXISTS idx_warehouses_code ON warehouses (code);
    CREATE INDEX IF NOT EXISTS idx_warehouses_is_default ON warehouses (is_default);

    CREATE INDEX IF NOT EXISTS idx_products_barcode ON products (barcode);
    CREATE INDEX IF NOT EXISTS idx_products_category ON products (category);
    CREATE INDEX IF NOT EXISTS idx_products_name ON products (name);
    CREATE INDEX IF NOT EXISTS idx_products_stock ON products (stock);
    CREATE INDEX IF NOT EXISTS idx_products_updated_at ON products (updated_at DESC);

    CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers (phone);
    CREATE INDEX IF NOT EXISTS idx_customers_name ON customers (name);
    CREATE INDEX IF NOT EXISTS idx_customers_national_id ON customers (national_id);

    CREATE INDEX IF NOT EXISTS idx_invoices_invoice_number ON invoices (invoice_number);
    CREATE INDEX IF NOT EXISTS idx_invoices_customer_id ON invoices (customer_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_customer_phone ON invoices (customer_phone);
    CREATE INDEX IF NOT EXISTS idx_invoices_date ON invoices (date);
    CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices (status);
    CREATE INDEX IF NOT EXISTS idx_invoices_created_at ON invoices (created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_db_backups_trigger_type ON db_backups (trigger_type);
    CREATE INDEX IF NOT EXISTS idx_db_backups_created_at ON db_backups (created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_deleted_tombstones_deleted_at ON deleted_tombstones (deleted_at DESC);

    DO $$ BEGIN
      CREATE INDEX IF NOT EXISTS idx_activity_logs_timestamp ON activity_logs (timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_activity_logs_jalali_date ON activity_logs (jalali_date);
      CREATE INDEX IF NOT EXISTS idx_activity_logs_category ON activity_logs (category);
      CREATE INDEX IF NOT EXISTS idx_activity_logs_action_type ON activity_logs (action_type);
    EXCEPTION
      WHEN undefined_table THEN NULL;
      WHEN undefined_column THEN NULL;
    END $$;
  `);
  console.log("[PostgreSQL Schema] mana_db tables and indexes verified successfully.");
}
var lastPostgresSaveError = null;
function getLastPostgresSaveError() {
  return lastPostgresSaveError;
}
async function loadStateFromPostgres() {
  const currentPool = getPostgresPool();
  if (!currentPool) return null;
  let client = null;
  try {
    client = await currentPool.connect();
    isConnected = true;
    if (!dbInitialized) {
      await initSchema(client);
      dbInitialized = true;
    }
    const res = await client.query("SELECT data, revision, checksum FROM system_state WHERE id = $1", ["main_store_data"]);
    if (res.rows.length > 0 && res.rows[0].data) {
      return res.rows[0].data;
    }
    try {
      const prodCountRes = await client.query("SELECT count(*) FROM products");
      const prodCount = parseInt(prodCountRes.rows[0]?.count || "0", 10);
      if (prodCount > 0) {
        const [pRes, cRes, iRes, wRes] = await Promise.all([
          client.query("SELECT * FROM products ORDER BY id"),
          client.query("SELECT * FROM customers ORDER BY id"),
          client.query("SELECT * FROM invoices ORDER BY id"),
          client.query("SELECT * FROM warehouses ORDER BY id")
        ]);
        return {
          products: pRes.rows.map((p) => ({
            id: p.id,
            name: p.name,
            barcode: p.barcode,
            category: p.category,
            unit: p.unit,
            stock: Number(p.stock) || 0,
            minStockAlert: p.min_stock_alert !== void 0 && p.min_stock_alert !== null && p.min_stock_alert !== "" && Number.isFinite(Number(p.min_stock_alert)) ? Number(p.min_stock_alert) : 5,
            buyPrice: Number(p.purchase_price) || 0,
            sellPrice: Number(p.sell_price) || 0,
            updatedAt: p.updated_at
          })),
          customers: cRes.rows.map((c) => ({
            id: c.id,
            name: c.name,
            phone: c.phone,
            address: c.address,
            nationalId: c.national_id,
            economicCode: c.economic_code,
            postalCode: c.postal_code,
            balance: Number(c.balance) || 0,
            totalInvoices: Number(c.total_invoices) || 0,
            totalSpent: Number(c.total_spent) || 0
          })),
          invoices: iRes.rows.map((inv) => ({
            id: inv.id,
            invoiceNumber: inv.invoice_number,
            date: inv.date,
            customerId: inv.customer_id,
            customerName: inv.customer_name,
            customerPhone: inv.customer_phone,
            items: safeParseJsonArray(inv.items),
            totalAmount: Number(inv.total_amount) || 0,
            subtotal: Number(inv.total_amount) || 0,
            discount: Number(inv.discount) || 0,
            tax: Number(inv.tax) || 0,
            finalAmount: Number(inv.final_amount) || 0,
            finalTotal: Number(inv.final_amount) || 0,
            status: inv.status
          })),
          settings: {
            warehouses: wRes.rows.map((w) => ({
              id: w.id,
              name: w.name,
              code: w.code,
              phone: w.phone,
              managerName: w.manager_name,
              address: w.address,
              isDefault: w.is_default
            }))
          },
          users: [],
          _relationalFallbackMissingState: true,
          categories: ["\u0639\u0645\u0648\u0645\u06CC"],
          purchaseInvoices: [],
          inboundReceipts: [],
          movements: [],
          directTransfers: [],
          savedVehicles: [],
          customerTransactions: [],
          deletedInvoiceIds: [],
          revision: 1,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        };
      }
    } catch (fallbackErr) {
      console.warn("[PostgreSQL Load Fallback Notice]:", fallbackErr?.message || fallbackErr);
    }
  } catch (err) {
    isConnected = false;
    console.warn("[PostgreSQL Load Notice]:", err.message);
  } finally {
    if (client) {
      client.release();
    }
  }
  return null;
}
async function saveStateToPostgres(data) {
  const currentPool = getPostgresPool();
  if (!currentPool) {
    lastPostgresSaveError = "\u0627\u0633\u062A\u062E\u0631 \u06A9\u0627\u0646\u06A9\u0634\u0646\u200C\u0647\u0627\u06CC PostgreSQL \u0622\u0645\u0627\u062F\u0647 \u0646\u06CC\u0633\u062A.";
    return false;
  }
  let client = null;
  try {
    client = await currentPool.connect();
    isConnected = true;
    if (!dbInitialized) {
      await initSchema(client);
      dbInitialized = true;
    }
    await client.query("BEGIN");
    const rev = typeof data.revision === "number" ? data.revision : 1;
    await client.query(
      `INSERT INTO system_state (id, data, revision, checksum, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (id) DO UPDATE 
       SET data = $2, revision = $3, checksum = $4, updated_at = NOW()`,
      ["main_store_data", JSON.stringify(data), rev, data.checksum || ""]
    );
    if (data.tombstones && typeof data.tombstones === "object") {
      const tombstoneTypes = [];
      const tombstoneIds = [];
      for (const [entityType, ids] of Object.entries(data.tombstones)) {
        if (Array.isArray(ids)) {
          for (const entityId of ids) {
            if (typeof entityId === "string" && entityId.trim()) {
              tombstoneTypes.push(entityType);
              tombstoneIds.push(entityId.trim());
            }
          }
        }
      }
      if (tombstoneIds.length > 0) {
        try {
          await client.query(
            `INSERT INTO deleted_tombstones (entity_type, entity_id, deleted_at)
             SELECT entity_type, entity_id, NOW()
             FROM UNNEST($1::text[], $2::text[]) AS t(entity_type, entity_id)
             ON CONFLICT (entity_type, entity_id) DO NOTHING`,
            [tombstoneTypes, tombstoneIds]
          );
        } catch (tombErr) {
          console.warn("[PostgreSQL Tombstones Warning]:", tombErr?.message || tombErr);
        }
      }
    }
    if (Array.isArray(data.deletedInvoiceIds) && data.deletedInvoiceIds.length > 0) {
      await client.query(`DELETE FROM invoices WHERE id = ANY($1)`, [data.deletedInvoiceIds]);
    }
    if (data.tombstones?.invoices && Array.isArray(data.tombstones.invoices) && data.tombstones.invoices.length > 0) {
      await client.query(`DELETE FROM invoices WHERE id = ANY($1)`, [data.tombstones.invoices]);
    }
    if (data.tombstones?.products && Array.isArray(data.tombstones.products) && data.tombstones.products.length > 0) {
      await client.query(`DELETE FROM products WHERE id = ANY($1)`, [data.tombstones.products]);
    }
    if (data.tombstones?.customers && Array.isArray(data.tombstones.customers) && data.tombstones.customers.length > 0) {
      await client.query(`DELETE FROM customers WHERE id = ANY($1)`, [data.tombstones.customers]);
    }
    try {
      await client.query("SAVEPOINT relational_sync");
      const rawWarehouses = Array.isArray(data.settings?.warehouses) ? data.settings.warehouses : Array.isArray(data.warehouses) ? data.warehouses : [];
      const warehouses = Array.from(
        new Map(
          rawWarehouses.filter((w) => w && w.id).map((w) => [String(w.id), w])
        ).values()
      );
      if (warehouses.length > 0) {
        await client.query(
          `INSERT INTO warehouses (id, name, code, phone, manager_name, address, is_default, updated_at)
           SELECT t.id, t.name, t.code, t.phone, t.manager_name, t.address, t.is_default, NOW()
           FROM UNNEST(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::boolean[]
           ) AS t(id, name, code, phone, manager_name, address, is_default)
           ON CONFLICT (id) DO UPDATE
           SET name = EXCLUDED.name,
               code = EXCLUDED.code,
               phone = EXCLUDED.phone,
               manager_name = EXCLUDED.manager_name,
               address = EXCLUDED.address,
               is_default = EXCLUDED.is_default,
               updated_at = NOW()
           WHERE warehouses.name IS DISTINCT FROM EXCLUDED.name
              OR warehouses.code IS DISTINCT FROM EXCLUDED.code
              OR warehouses.phone IS DISTINCT FROM EXCLUDED.phone
              OR warehouses.manager_name IS DISTINCT FROM EXCLUDED.manager_name
              OR warehouses.address IS DISTINCT FROM EXCLUDED.address
              OR warehouses.is_default IS DISTINCT FROM EXCLUDED.is_default`,
          [
            warehouses.map((w) => String(w.id)),
            warehouses.map((w) => String(w.name || "")),
            warehouses.map((w) => String(w.code || "")),
            warehouses.map((w) => String(w.phone || "")),
            warehouses.map((w) => String(w.managerName || "")),
            warehouses.map((w) => String(w.address || "")),
            warehouses.map((w) => Boolean(w.isDefault))
          ]
        );
      }
      const rawProducts = Array.isArray(data.products) ? data.products : [];
      const products = Array.from(
        new Map(
          rawProducts.filter((p) => p && p.id).map((p) => [String(p.id), p])
        ).values()
      );
      if (products.length > 0) {
        await client.query(
          `INSERT INTO products (id, name, barcode, category, unit, stock, min_stock_alert, purchase_price, sell_price, updated_at)
           SELECT t.id, t.name, t.barcode, t.category, t.unit, t.stock, t.min_stock_alert, t.purchase_price, t.sell_price, NOW()
           FROM UNNEST(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::text[],
             $6::numeric[], $7::numeric[], $8::numeric[], $9::numeric[]
           ) AS t(id, name, barcode, category, unit, stock, min_stock_alert, purchase_price, sell_price)
           ON CONFLICT (id) DO UPDATE
           SET name = EXCLUDED.name,
               barcode = EXCLUDED.barcode,
               category = EXCLUDED.category,
               unit = EXCLUDED.unit,
               stock = EXCLUDED.stock,
               min_stock_alert = EXCLUDED.min_stock_alert,
               purchase_price = EXCLUDED.purchase_price,
               sell_price = EXCLUDED.sell_price,
               updated_at = NOW()
           WHERE products.name IS DISTINCT FROM EXCLUDED.name
              OR products.barcode IS DISTINCT FROM EXCLUDED.barcode
              OR products.category IS DISTINCT FROM EXCLUDED.category
              OR products.unit IS DISTINCT FROM EXCLUDED.unit
              OR products.stock IS DISTINCT FROM EXCLUDED.stock
              OR products.min_stock_alert IS DISTINCT FROM EXCLUDED.min_stock_alert
              OR products.purchase_price IS DISTINCT FROM EXCLUDED.purchase_price
              OR products.sell_price IS DISTINCT FROM EXCLUDED.sell_price`,
          [
            products.map((p) => String(p.id)),
            products.map((p) => String(p.name || "\u06A9\u0627\u0644\u0627\u06CC \u0628\u062F\u0648\u0646 \u0646\u0627\u0645")),
            products.map((p) => String(p.barcode || p.code || "")),
            products.map((p) => String(p.category || "")),
            products.map((p) => String(p.unit || "\u0639\u062F\u062F")),
            products.map((p) => Number(p.stock) || 0),
            products.map(
              (p) => p.minStockAlert !== void 0 && p.minStockAlert !== null && p.minStockAlert !== "" && Number.isFinite(Number(p.minStockAlert)) ? Number(p.minStockAlert) : 5
            ),
            products.map((p) => Number(p.buyPrice || p.purchasePrice) || 0),
            products.map((p) => Number(p.sellPrice) || 0)
          ]
        );
      }
      const rawCustomers = Array.isArray(data.customers) ? data.customers : [];
      const customers = Array.from(
        new Map(
          rawCustomers.filter((c) => c && c.id).map((c) => [String(c.id), c])
        ).values()
      );
      if (customers.length > 0) {
        await client.query(
          `INSERT INTO customers (id, name, phone, address, national_id, economic_code, postal_code, balance, total_invoices, total_spent)
           SELECT t.id, t.name, t.phone, t.address, t.national_id, t.economic_code, t.postal_code, t.balance, t.total_invoices, t.total_spent
           FROM UNNEST(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
             $8::numeric[], $9::int[], $10::numeric[]
           ) AS t(id, name, phone, address, national_id, economic_code, postal_code, balance, total_invoices, total_spent)
           ON CONFLICT (id) DO UPDATE
           SET name = EXCLUDED.name,
               phone = EXCLUDED.phone,
               address = EXCLUDED.address,
               national_id = EXCLUDED.national_id,
               economic_code = EXCLUDED.economic_code,
               postal_code = EXCLUDED.postal_code,
               balance = EXCLUDED.balance,
               total_invoices = EXCLUDED.total_invoices,
               total_spent = EXCLUDED.total_spent
           WHERE customers.name IS DISTINCT FROM EXCLUDED.name
              OR customers.phone IS DISTINCT FROM EXCLUDED.phone
              OR customers.address IS DISTINCT FROM EXCLUDED.address
              OR customers.national_id IS DISTINCT FROM EXCLUDED.national_id
              OR customers.economic_code IS DISTINCT FROM EXCLUDED.economic_code
              OR customers.postal_code IS DISTINCT FROM EXCLUDED.postal_code
              OR customers.balance IS DISTINCT FROM EXCLUDED.balance
              OR customers.total_invoices IS DISTINCT FROM EXCLUDED.total_invoices
              OR customers.total_spent IS DISTINCT FROM EXCLUDED.total_spent`,
          [
            customers.map((c) => String(c.id)),
            customers.map((c) => String(c.name || "\u0645\u0634\u062A\u0631\u06CC")),
            customers.map((c) => String(c.phone || "")),
            customers.map((c) => String(c.address || "")),
            customers.map((c) => String(c.nationalId || "")),
            customers.map((c) => String(c.economicCode || "")),
            customers.map((c) => String(c.postalCode || "")),
            customers.map((c) => Number(c.balance) || 0),
            customers.map((c) => Math.trunc(Number(c.totalInvoices) || 0)),
            customers.map((c) => Number(c.totalSpent) || 0)
          ]
        );
      }
      const rawInvoices = Array.isArray(data.invoices) ? data.invoices : [];
      const invoices = Array.from(
        new Map(
          rawInvoices.filter((inv) => inv && inv.id).map((inv) => [String(inv.id), inv])
        ).values()
      );
      if (invoices.length > 0) {
        await client.query(
          `INSERT INTO invoices (id, invoice_number, date, customer_id, customer_name, customer_phone, items, total_amount, discount, tax, final_amount, status)
           SELECT t.id, t.invoice_number, t.date, t.customer_id, t.customer_name, t.customer_phone, t.items::jsonb, t.total_amount, t.discount, t.tax, t.final_amount, t.status
           FROM UNNEST(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
             $8::numeric[], $9::numeric[], $10::numeric[], $11::numeric[], $12::text[]
           ) AS t(id, invoice_number, date, customer_id, customer_name, customer_phone, items, total_amount, discount, tax, final_amount, status)
           ON CONFLICT (id) DO UPDATE
           SET invoice_number = EXCLUDED.invoice_number,
               date = EXCLUDED.date,
               customer_id = EXCLUDED.customer_id,
               customer_name = EXCLUDED.customer_name,
               customer_phone = EXCLUDED.customer_phone,
               items = EXCLUDED.items,
               total_amount = EXCLUDED.total_amount,
               discount = EXCLUDED.discount,
               tax = EXCLUDED.tax,
               final_amount = EXCLUDED.final_amount,
               status = EXCLUDED.status
           WHERE invoices.invoice_number IS DISTINCT FROM EXCLUDED.invoice_number
              OR invoices.date IS DISTINCT FROM EXCLUDED.date
              OR invoices.customer_id IS DISTINCT FROM EXCLUDED.customer_id
              OR invoices.customer_name IS DISTINCT FROM EXCLUDED.customer_name
              OR invoices.customer_phone IS DISTINCT FROM EXCLUDED.customer_phone
              OR invoices.items IS DISTINCT FROM EXCLUDED.items
              OR invoices.total_amount IS DISTINCT FROM EXCLUDED.total_amount
              OR invoices.discount IS DISTINCT FROM EXCLUDED.discount
              OR invoices.tax IS DISTINCT FROM EXCLUDED.tax
              OR invoices.final_amount IS DISTINCT FROM EXCLUDED.final_amount
              OR invoices.status IS DISTINCT FROM EXCLUDED.status`,
          [
            invoices.map((inv) => String(inv.id)),
            invoices.map((inv) => String(inv.invoiceNumber || inv.id)),
            invoices.map((inv) => String(inv.date || "")),
            invoices.map((inv) => String(inv.customerId || "")),
            invoices.map((inv) => String(inv.customerName || "")),
            invoices.map((inv) => String(inv.customerPhone || "")),
            invoices.map((inv) => JSON.stringify(inv.items || [])),
            invoices.map((inv) => Number(inv.subtotal || inv.totalAmount || 0)),
            invoices.map((inv) => Number(inv.totalDiscount || inv.discount || 0)),
            invoices.map((inv) => Number(inv.taxAmount || inv.tax || 0)),
            invoices.map((inv) => Number(inv.finalTotal || inv.finalAmount || 0)),
            invoices.map((inv) => String(inv.paymentStatus || inv.status || "completed"))
          ]
        );
      }
      if (warehouses.length > 0) {
        await client.query(`DELETE FROM warehouses WHERE NOT (id = ANY($1::text[]))`, [warehouses.map((w) => String(w.id))]);
      } else {
        await client.query(`DELETE FROM warehouses`);
      }
      if (products.length > 0) {
        await client.query(`DELETE FROM products WHERE NOT (id = ANY($1::text[]))`, [products.map((p) => String(p.id))]);
      } else {
        await client.query(`DELETE FROM products`);
      }
      if (customers.length > 0) {
        await client.query(`DELETE FROM customers WHERE NOT (id = ANY($1::text[]))`, [customers.map((c) => String(c.id))]);
      } else {
        await client.query(`DELETE FROM customers`);
      }
      if (invoices.length > 0) {
        await client.query(`DELETE FROM invoices WHERE NOT (id = ANY($1::text[]))`, [invoices.map((inv) => String(inv.id))]);
      } else {
        await client.query(`DELETE FROM invoices`);
      }
      await client.query("RELEASE SAVEPOINT relational_sync");
    } catch (relationalErr) {
      console.warn("[PostgreSQL Relational Tables Sync Warning - system_state is safe]:", relationalErr.message);
      try {
        await client.query("ROLLBACK TO SAVEPOINT relational_sync");
      } catch (spErr) {
        console.warn("[PostgreSQL Savepoint Rollback Warning]:", spErr?.message || spErr);
      }
    }
    await client.query("COMMIT");
    isConnected = true;
    lastPostgresSaveError = null;
    return true;
  } catch (err) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rbErr) {
        console.warn("[PostgreSQL Rollback Warning]:", rbErr?.message || rbErr);
      }
    }
    lastPostgresSaveError = err.message || "\u062E\u0637\u0627\u06CC \u0646\u0627\u0645\u0634\u062E\u0635 \u062F\u0631 \u062B\u0628\u062A \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u062F\u0631 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 PostgreSQL";
    console.error("[PostgreSQL Save Notice Error]:", err.message);
    return false;
  } finally {
    if (client) {
      client.release();
    }
  }
}
function getPostgresStatus() {
  return {
    configured: Boolean(process.env.DATABASE_URL || process.env.PGDATABASE),
    database: process.env.PGDATABASE || "mana_db",
    host: process.env.PGHOST || "localhost",
    connected: isConnected
  };
}
async function testPostgresConnectionDetails() {
  const currentDb = process.env.PGDATABASE || "mana_db";
  const currentHost = process.env.PGHOST || "postgres";
  const currentUser = process.env.PGUSER || "mana_user";
  const startTime = Date.now();
  const currentPool = getPostgresPool();
  if (!currentPool) {
    return {
      success: false,
      connected: false,
      database: currentDb,
      host: currentHost,
      user: currentUser,
      message: "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u06A9\u0627\u0646\u06A9\u0634\u0646\u200C\u067E\u0648\u0644 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A \u06CC\u0627 \u0645\u0642\u062F\u0627\u0631\u062F\u0647\u06CC \u0627\u0648\u0644\u06CC\u0647 \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
      guide: "\u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F \u0622\u06CC\u0627 \u0645\u062A\u063A\u06CC\u0631\u0647\u0627\u06CC \u0645\u062D\u06CC\u0637\u06CC \u06CC\u0627 \u06A9\u0627\u0646\u062A\u06CC\u0646\u0631 postgres \u062F\u0631 docker-compose \u0641\u0639\u0627\u0644 \u0627\u0633\u062A \u06CC\u0627 \u062E\u06CC\u0631."
    };
  }
  let client = null;
  try {
    client = await currentPool.connect();
    const latencyMs = Date.now() - startTime;
    isConnected = true;
    const timeRes = await client.query("SELECT NOW() as now_time, version() as pg_version, current_database() as db_name");
    let tablesCount = 0;
    try {
      const tablesRes = await client.query(
        "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'"
      );
      tablesCount = parseInt(tablesRes.rows[0]?.count || "0", 10);
    } catch {
    }
    let dbSizeBytes = 0;
    try {
      const sizeRes = await client.query(`SELECT pg_database_size(current_database()) as size`);
      dbSizeBytes = parseInt(sizeRes.rows[0]?.size || "0", 10);
    } catch {
    }
    return {
      success: true,
      connected: true,
      database: timeRes.rows[0]?.db_name || currentDb,
      host: currentHost,
      user: currentUser,
      serverTime: timeRes.rows[0]?.now_time,
      version: timeRes.rows[0]?.pg_version?.split(" ")?.[0] + " " + (timeRes.rows[0]?.pg_version?.split(" ")?.[1] || ""),
      dbSizeBytes,
      tablesCount,
      latencyMs,
      message: `\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 PostgreSQL (${currentDb}) \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0631\u0642\u0631\u0627\u0631 \u0627\u0633\u062A \u0648 \u067E\u06CC\u0646\u06AF \u0633\u0631\u0648\u0631 ${latencyMs} \u0645\u06CC\u0644\u06CC\u200C\u062B\u0627\u0646\u06CC\u0647 \u0627\u0633\u062A.`
    };
  } catch (err) {
    isConnected = false;
    const latencyMs = Date.now() - startTime;
    const isLocalRefused = err.code === "ECONNREFUSED";
    return {
      success: false,
      connected: false,
      database: currentDb,
      host: currentHost,
      user: currentUser,
      latencyMs,
      message: isLocalRefused ? "\u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 PostgreSQL \u062F\u0631 \u0645\u062D\u06CC\u0637 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0627\u0628\u0631\u06CC \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A (\u0633\u06CC\u0633\u062A\u0645 \u062F\u0631 \u062D\u0627\u0644\u062A \u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u0645\u062D\u0644\u06CC \u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u062F). \u0627\u06CC\u0646 \u0642\u0627\u0628\u0644\u06CC\u062A \u067E\u0633 \u0627\u0632 \u0627\u0633\u062A\u0642\u0631\u0627\u0631 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 VPS \u0628\u0627 \u062F\u0627\u06A9\u0631 \u0641\u0639\u0627\u0644 \u062E\u0648\u0627\u0647\u062F \u0628\u0648\u062F." : `\u0639\u062F\u0645 \u0627\u0645\u06A9\u0627\u0646 \u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 PostgreSQL (${err.code || err.message})`,
      guide: "\u0631\u0648\u06CC \u0633\u0631\u0648\u0631 VPS \u0634\u062E\u0635\u06CC\u060C \u06A9\u0627\u0646\u062A\u06CC\u0646\u0631 mana_postgres_db \u0627\u0632 \u0637\u0631\u06CC\u0642 docker compose up -d \u0628\u0647 \u0635\u0648\u0631\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u062C\u0631\u0627 \u0645\u06CC\u200C\u0634\u0648\u062F."
    };
  } finally {
    if (client) {
      client.release();
    }
  }
}
function escapeSqlString(val) {
  if (val === null || val === void 0) return "NULL";
  if (typeof val === "number") return isNaN(val) ? "0" : String(val);
  if (typeof val === "boolean") return val ? "TRUE" : "FALSE";
  if (typeof val === "object") return `'${JSON.stringify(val).replace(/\0/g, "").replace(/'/g, "''")}'::jsonb`;
  return `'${String(val).replace(/\0/g, "").replace(/'/g, "''")}'`;
}
function generatePostgresSqlDump(data) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const dbName = process.env.PGDATABASE || "mana_db";
  const products = Array.isArray(data?.products) ? data.products : [];
  const customers = Array.isArray(data?.customers) ? data.customers : [];
  const invoices = Array.isArray(data?.invoices) ? data.invoices : [];
  const warehouses = Array.isArray(data?.settings?.warehouses) ? data.settings.warehouses : [];
  const lines = [];
  lines.push(`-- =========================================================`);
  lines.push(`-- PostgreSQL mana_db Complete Database Export & Dump`);
  lines.push(`-- Generated At: ${now}`);
  lines.push(`-- Target Database: ${dbName}`);
  lines.push(`-- Encoding: UTF-8`);
  lines.push(`-- Compatible with: PostgreSQL 14 / 15 / 16 / 17`);
  lines.push(`-- =========================================================
`);
  lines.push(`BEGIN;`);
  lines.push(`SET client_encoding = 'UTF8';
`);
  lines.push(`-- 1. Tables Creation`);
  lines.push(`CREATE TABLE IF NOT EXISTS system_state (
  id VARCHAR(50) PRIMARY KEY,
  data JSONB NOT NULL,
  revision INT DEFAULT 1,
  checksum VARCHAR(100),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS warehouses (
  id VARCHAR(100) PRIMARY KEY,
  name VARCHAR(250) NOT NULL,
  code VARCHAR(100),
  phone VARCHAR(50),
  manager_name VARCHAR(150),
  address TEXT,
  is_default BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
  id VARCHAR(100) PRIMARY KEY,
  name VARCHAR(300) NOT NULL,
  barcode VARCHAR(100),
  category VARCHAR(150),
  unit VARCHAR(50) DEFAULT '\u0639\u062F\u062F',
  stock NUMERIC(12, 2) DEFAULT 0,
  min_stock_alert NUMERIC(12, 2) DEFAULT 5,
  purchase_price NUMERIC(15, 2) DEFAULT 0,
  sell_price NUMERIC(15, 2) DEFAULT 0,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS customers (
  id VARCHAR(100) PRIMARY KEY,
  name VARCHAR(250) NOT NULL,
  phone VARCHAR(50),
  address TEXT,
  national_id VARCHAR(50),
  economic_code VARCHAR(50),
  postal_code VARCHAR(50),
  balance NUMERIC(15, 2) DEFAULT 0,
  total_invoices INT DEFAULT 0,
  total_spent NUMERIC(15, 2) DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS invoices (
  id VARCHAR(100) PRIMARY KEY,
  invoice_number VARCHAR(100) NOT NULL,
  date VARCHAR(50) NOT NULL,
  customer_id VARCHAR(100),
  customer_name VARCHAR(250) NOT NULL,
  customer_phone VARCHAR(50),
  items JSONB NOT NULL,
  total_amount NUMERIC(15, 2) NOT NULL,
  discount NUMERIC(15, 2) DEFAULT 0,
  tax NUMERIC(15, 2) DEFAULT 0,
  final_amount NUMERIC(15, 2) NOT NULL,
  status VARCHAR(50) DEFAULT 'completed',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS db_backups (
  id SERIAL PRIMARY KEY,
  filename VARCHAR(255) NOT NULL,
  trigger_type VARCHAR(50) NOT NULL,
  label VARCHAR(255),
  size_bytes INT DEFAULT 0,
  checksum VARCHAR(100),
  data JSONB NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS deleted_tombstones (
  entity_type VARCHAR(100) NOT NULL,
  entity_id VARCHAR(150) NOT NULL,
  deleted_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (entity_type, entity_id)
);

-- Ensure invoice_number unique constraint is removed to allow drafts/revisions without conflict
DO $$ BEGIN
  ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_invoice_number_key;
EXCEPTION
  WHEN undefined_table THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

-- Performance indexes for WHERE, JOIN, and ORDER BY queries
CREATE INDEX IF NOT EXISTS idx_system_state_updated_at ON system_state (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_warehouses_code ON warehouses (code);
CREATE INDEX IF NOT EXISTS idx_warehouses_is_default ON warehouses (is_default);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products (barcode);
CREATE INDEX IF NOT EXISTS idx_products_category ON products (category);
CREATE INDEX IF NOT EXISTS idx_products_name ON products (name);
CREATE INDEX IF NOT EXISTS idx_products_stock ON products (stock);
CREATE INDEX IF NOT EXISTS idx_products_updated_at ON products (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers (phone);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers (name);
CREATE INDEX IF NOT EXISTS idx_customers_national_id ON customers (national_id);
CREATE INDEX IF NOT EXISTS idx_invoices_invoice_number ON invoices (invoice_number);
CREATE INDEX IF NOT EXISTS idx_invoices_customer_id ON invoices (customer_id);
CREATE INDEX IF NOT EXISTS idx_invoices_customer_phone ON invoices (customer_phone);
CREATE INDEX IF NOT EXISTS idx_invoices_date ON invoices (date);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices (status);
CREATE INDEX IF NOT EXISTS idx_invoices_created_at ON invoices (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_db_backups_trigger_type ON db_backups (trigger_type);
CREATE INDEX IF NOT EXISTS idx_db_backups_created_at ON db_backups (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_deleted_tombstones_deleted_at ON deleted_tombstones (deleted_at DESC);
`);
  lines.push(`-- 2. System State (Primary Json Data)`);
  lines.push(`INSERT INTO system_state (id, data, revision, updated_at)
VALUES ('main_store_data', ${escapeSqlString(data)}, 1, CURRENT_TIMESTAMP)
ON CONFLICT (id) DO UPDATE SET
  data = EXCLUDED.data,
  revision = system_state.revision + 1,
  updated_at = CURRENT_TIMESTAMP;
`);
  if (warehouses.length > 0) {
    lines.push(`-- 3. Warehouses (${warehouses.length} records)`);
    for (const w of warehouses) {
      lines.push(`INSERT INTO warehouses (id, name, code, phone, manager_name, address, is_default, updated_at)
VALUES (${escapeSqlString(w.id)}, ${escapeSqlString(w.name)}, ${escapeSqlString(w.code)}, ${escapeSqlString(w.phone)}, ${escapeSqlString(w.managerName || w.manager_name)}, ${escapeSqlString(w.address)}, ${w.isDefault || w.is_default ? "TRUE" : "FALSE"}, CURRENT_TIMESTAMP)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  code = EXCLUDED.code,
  phone = EXCLUDED.phone,
  manager_name = EXCLUDED.manager_name,
  address = EXCLUDED.address,
  is_default = EXCLUDED.is_default,
  updated_at = CURRENT_TIMESTAMP;`);
    }
    lines.push("");
  }
  if (products.length > 0) {
    lines.push(`-- 4. Products (${products.length} records)`);
    for (const p of products) {
      const minStockVal = p.minStockAlert !== void 0 && p.minStockAlert !== null && p.minStockAlert !== "" && Number.isFinite(Number(p.minStockAlert)) ? Number(p.minStockAlert) : p.min_stock_alert !== void 0 && p.min_stock_alert !== null && p.min_stock_alert !== "" && Number.isFinite(Number(p.min_stock_alert)) ? Number(p.min_stock_alert) : 5;
      lines.push(`INSERT INTO products (id, name, barcode, category, unit, stock, min_stock_alert, purchase_price, sell_price, updated_at)
VALUES (${escapeSqlString(p.id)}, ${escapeSqlString(p.name)}, ${escapeSqlString(p.barcode || p.code)}, ${escapeSqlString(p.category)}, ${escapeSqlString(p.unit || "\u0639\u062F\u062F")}, ${Number(p.stock) || 0}, ${minStockVal}, ${Number(p.buyPrice || p.purchase_price || p.purchasePrice) || 0}, ${Number(p.sellPrice || p.sell_price) || 0}, CURRENT_TIMESTAMP)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  barcode = EXCLUDED.barcode,
  category = EXCLUDED.category,
  unit = EXCLUDED.unit,
  stock = EXCLUDED.stock,
  min_stock_alert = EXCLUDED.min_stock_alert,
  purchase_price = EXCLUDED.purchase_price,
  sell_price = EXCLUDED.sell_price,
  updated_at = CURRENT_TIMESTAMP;`);
    }
    lines.push("");
  }
  if (customers.length > 0) {
    lines.push(`-- 5. Customers (${customers.length} records)`);
    for (const c of customers) {
      lines.push(`INSERT INTO customers (id, name, phone, address, national_id, economic_code, postal_code, balance, total_invoices, total_spent)
VALUES (${escapeSqlString(c.id)}, ${escapeSqlString(c.name)}, ${escapeSqlString(c.phone)}, ${escapeSqlString(c.address)}, ${escapeSqlString(c.nationalId || c.national_id)}, ${escapeSqlString(c.economicCode || c.economic_code)}, ${escapeSqlString(c.postalCode || c.postal_code)}, ${Number(c.balance) || 0}, ${Number(c.totalInvoices || c.total_invoices) || 0}, ${Number(c.totalSpent || c.total_spent) || 0})
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  phone = EXCLUDED.phone,
  address = EXCLUDED.address,
  national_id = EXCLUDED.national_id,
  economic_code = EXCLUDED.economic_code,
  postal_code = EXCLUDED.postal_code,
  balance = EXCLUDED.balance,
  total_invoices = EXCLUDED.total_invoices,
  total_spent = EXCLUDED.total_spent;`);
    }
    lines.push("");
  }
  if (invoices.length > 0) {
    lines.push(`-- 6. Invoices (${invoices.length} records)`);
    for (const inv of invoices) {
      lines.push(`INSERT INTO invoices (id, invoice_number, date, customer_id, customer_name, customer_phone, items, total_amount, discount, tax, final_amount, status)
VALUES (${escapeSqlString(inv.id)}, ${escapeSqlString(inv.invoiceNumber || inv.invoice_number || inv.id)}, ${escapeSqlString(inv.date)}, ${escapeSqlString(inv.customerId || inv.customer_id)}, ${escapeSqlString(inv.customerName || inv.customer_name)}, ${escapeSqlString(inv.customerPhone || inv.customer_phone)}, ${escapeSqlString(inv.items || [])}, ${Number(inv.subtotal || inv.totalAmount || inv.total_amount) || 0}, ${Number(inv.totalDiscount || inv.discount) || 0}, ${Number(inv.taxAmount || inv.tax) || 0}, ${Number(inv.finalTotal || inv.finalAmount || inv.final_amount) || 0}, ${escapeSqlString(inv.paymentStatus || inv.status || "completed")})
ON CONFLICT (id) DO UPDATE SET
  invoice_number = EXCLUDED.invoice_number,
  date = EXCLUDED.date,
  customer_id = EXCLUDED.customer_id,
  customer_name = EXCLUDED.customer_name,
  customer_phone = EXCLUDED.customer_phone,
  items = EXCLUDED.items,
  total_amount = EXCLUDED.total_amount,
  discount = EXCLUDED.discount,
  tax = EXCLUDED.tax,
  final_amount = EXCLUDED.final_amount,
  status = EXCLUDED.status;`);
    }
    lines.push("");
  }
  lines.push(`COMMIT;`);
  lines.push(`-- Safe PostgreSQL Export Completed Successfully.`);
  return lines.join("\n");
}
async function executeRawSql(sqlContent) {
  const currentPool = getPostgresPool();
  if (!currentPool) {
    return { success: false, message: "\u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 PostgreSQL \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A." };
  }
  let client = null;
  try {
    client = await currentPool.connect();
    await client.query("BEGIN");
    await client.query("SET LOCAL statement_timeout = '30s'");
    await client.query(sqlContent);
    await client.query("COMMIT");
    return { success: true, message: "\u0627\u0633\u06A9\u0631\u06CC\u067E\u062A \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0631 \u0631\u0648\u06CC mana_db \u0627\u062C\u0631\u0627 \u0634\u062F." };
  } catch (err) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rbErr) {
        console.warn("[PostgreSQL SQL Rollback Warning]:", rbErr?.message || rbErr);
      }
    }
    return { success: false, message: `\u062E\u0637\u0627 \u062F\u0631 \u0627\u062C\u0631\u0627\u06CC \u0627\u0633\u06A9\u0631\u06CC\u067E\u062A SQL: ${err.message}` };
  } finally {
    if (client) {
      client.release();
    }
  }
}
async function createPostgresDbBackupRecord(label, data) {
  const currentPool = getPostgresPool();
  if (!currentPool) {
    return { success: false, message: "\u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 PostgreSQL \u0645\u062A\u0635\u0644 \u0646\u06CC\u0633\u062A." };
  }
  try {
    const filename = `pg_backup_${Date.now()}.json`;
    const dataStr = JSON.stringify(data);
    const sizeBytes = Buffer.byteLength(dataStr, "utf8");
    const res = await currentPool.query(
      `INSERT INTO db_backups (filename, trigger_type, label, size_bytes, data, created_at)
       VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
       RETURNING id, created_at`,
      [filename, "manual_admin", label || "\u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u062F\u0633\u062A\u06CC PostgreSQL", sizeBytes, data]
    );
    return {
      success: true,
      message: "\u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0645\u0633\u062A\u0642\u06CC\u0645 \u062F\u0631 \u062C\u062F\u0648\u0644 db_backups \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 mana_db \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.",
      id: res.rows[0]?.id
    };
  } catch (err) {
    return { success: false, message: `\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u0631\u06A9\u0648\u0631\u062F \u062F\u0631 db_backups: ${err.message}` };
  }
}
async function exportLiveDatabaseDump(fallbackDataGetter) {
  let liveData = null;
  let liveWarehouses = [];
  let liveProducts = [];
  let liveCustomers = [];
  let liveInvoices = [];
  const currentPool = getPostgresPool();
  if (currentPool) {
    let client = null;
    try {
      client = await currentPool.connect();
      isConnected = true;
      if (!dbInitialized) {
        await initSchema(client);
        dbInitialized = true;
      }
      await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      try {
        const res = await client.query("SELECT data FROM system_state WHERE id = $1", ["main_store_data"]);
        if (res.rows.length > 0 && res.rows[0].data) {
          liveData = res.rows[0].data;
        }
      } catch (stateErr) {
        console.warn("[PostgreSQL Live Dump State Read Warning]:", stateErr?.message || stateErr);
      }
      try {
        const [wRes, pRes, cRes, iRes] = await Promise.all([
          client.query("SELECT * FROM warehouses ORDER BY id"),
          client.query("SELECT * FROM products ORDER BY id"),
          client.query("SELECT * FROM customers ORDER BY id"),
          client.query("SELECT * FROM invoices ORDER BY id")
        ]);
        liveWarehouses = wRes.rows;
        liveProducts = pRes.rows;
        liveCustomers = cRes.rows;
        liveInvoices = iRes.rows;
      } catch (relErr) {
        console.warn("[PostgreSQL Live Dump Relational Read Warning]:", relErr?.message || relErr);
      }
      await client.query("COMMIT");
    } catch (e) {
      if (client) {
        try {
          await client.query("ROLLBACK");
        } catch (rbErr) {
          console.warn("[PostgreSQL Live Dump Rollback Warning]:", rbErr?.message || rbErr);
        }
      }
      console.warn("[PostgreSQL Live Dump Read Warning]:", e.message);
    } finally {
      if (client) {
        client.release();
      }
    }
  }
  if (!liveData && fallbackDataGetter) {
    try {
      liveData = await fallbackDataGetter();
    } catch {
    }
  }
  if (!liveData) {
    liveData = await loadStateFromPostgres();
  }
  if (!liveData || typeof liveData !== "object") {
    liveData = {};
  }
  if (liveWarehouses.length > 0 && (!Array.isArray(liveData.settings?.warehouses) || liveData.settings.warehouses.length === 0)) {
    if (!liveData.settings) liveData.settings = {};
    liveData.settings.warehouses = liveWarehouses.map((w) => ({
      id: w.id,
      name: w.name,
      code: w.code,
      phone: w.phone,
      managerName: w.manager_name,
      address: w.address,
      isDefault: w.is_default
    }));
  }
  if (liveProducts.length > 0 && (!Array.isArray(liveData.products) || liveData.products.length === 0)) {
    liveData.products = liveProducts.map((p) => ({
      id: p.id,
      name: p.name,
      barcode: p.barcode,
      category: p.category,
      unit: p.unit,
      stock: Number(p.stock) || 0,
      minStockAlert: Number(p.min_stock_alert) || 5,
      buyPrice: Number(p.purchase_price) || 0,
      sellPrice: Number(p.sell_price) || 0,
      updatedAt: p.updated_at
    }));
  }
  if (liveCustomers.length > 0 && (!Array.isArray(liveData.customers) || liveData.customers.length === 0)) {
    liveData.customers = liveCustomers.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      address: c.address,
      nationalId: c.national_id,
      economicCode: c.economic_code,
      postalCode: c.postal_code,
      balance: Number(c.balance) || 0,
      totalInvoices: Number(c.total_invoices) || 0,
      totalSpent: Number(c.total_spent) || 0
    }));
  }
  if (liveInvoices.length > 0 && (!Array.isArray(liveData.invoices) || liveData.invoices.length === 0)) {
    liveData.invoices = liveInvoices.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoice_number,
      date: inv.date,
      customerId: inv.customer_id,
      customerName: inv.customer_name,
      customerPhone: inv.customer_phone,
      items: safeParseJsonArray(inv.items),
      totalAmount: Number(inv.total_amount) || 0,
      subtotal: Number(inv.total_amount) || 0,
      discount: Number(inv.discount) || 0,
      tax: Number(inv.tax) || 0,
      finalAmount: Number(inv.final_amount) || 0,
      finalTotal: Number(inv.final_amount) || 0,
      status: inv.status
    }));
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const sql = generatePostgresSqlDump(liveData);
  const filename = `mana_db_${nowIso.replace(/[:.]/g, "-")}.sql`;
  return { sql, filename, timestamp: nowIso };
}

// server/syncEngine.ts
var import_fs2 = __toESM(require("fs"), 1);
var import_path2 = __toESM(require("path"), 1);
var import_crypto = __toESM(require("crypto"), 1);
var import_dns = __toESM(require("dns"), 1);
var import_net = __toESM(require("net"), 1);
var NODE_LOCAL_SETTING_KEYS = [
  "telegramApiUrl",
  "telegramProxyUrl",
  "aiBaseUrl",
  "aiProvider",
  "aiModel",
  "aiApiKey",
  "aiProfiles",
  "telegramBotToken",
  "telegramWebhookSecret",
  "telegramChatId"
];
var COLLECTION_DEFINITIONS = [
  { key: "invoices", title: "\u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627 \u0648 \u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627\u06CC \u0641\u0631\u0648\u0634", tombstoneKey: "invoices" },
  { key: "products", title: "\u06A9\u0627\u0644\u0627\u0647\u0627 \u0648 \u0645\u0648\u062C\u0648\u062F\u06CC \u0627\u0646\u0628\u0627\u0631", tombstoneKey: "products" },
  { key: "customers", title: "\u0645\u0634\u062A\u0631\u06CC\u0627\u0646 \u0648 \u0637\u0631\u0641\u200C\u062D\u0633\u0627\u0628\u200C\u0647\u0627", tombstoneKey: "customers" },
  { key: "customerTransactions", title: "\u062A\u0631\u0627\u06A9\u0646\u0634\u200C\u0647\u0627\u06CC \u0645\u0627\u0644\u06CC \u0648 \u062F\u0631\u06CC\u0627\u0641\u062A/\u067E\u0631\u062F\u0627\u062E\u062A", tombstoneKey: "customerTransactions" },
  { key: "purchaseInvoices", title: "\u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627\u06CC \u062E\u0631\u06CC\u062F \u0648 \u062E\u062F\u0645\u0627\u062A", tombstoneKey: "purchaseInvoices" },
  { key: "inboundReceipts", title: "\u062D\u0648\u0627\u0644\u0647\u200C\u0647\u0627\u06CC \u0648\u0631\u0648\u062F \u0628\u0647 \u0627\u0646\u0628\u0627\u0631", tombstoneKey: "inboundReceipts" },
  { key: "directTransfers", title: "\u062D\u0648\u0627\u0644\u0647\u200C\u0647\u0627\u06CC \u0627\u0646\u062A\u0642\u0627\u0644 \u0648 \u0627\u0645\u0627\u0646\u06CC", tombstoneKey: "directTransfers" },
  { key: "movements", title: "\u06A9\u0627\u0631\u062F\u06A9\u0633 \u06AF\u0631\u062F\u0634 \u06A9\u0627\u0644\u0627" },
  { key: "savedVehicles", title: "\u062E\u0648\u062F\u0631\u0648\u0647\u0627 \u0648 \u0646\u0627\u0648\u06AF\u0627\u0646 \u062D\u0645\u0644", tombstoneKey: "savedVehicles" },
  { key: "users", title: "\u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0648 \u062F\u0633\u062A\u0631\u0633\u06CC\u200C\u0647\u0627", tombstoneKey: "users" },
  { key: "userMessages", title: "\u067E\u06CC\u0627\u0645\u200C\u0647\u0627\u06CC \u062F\u0627\u062E\u0644\u06CC \u06A9\u0627\u0631\u0628\u0631\u0627\u0646" }
];
var MODULE_TO_COLLECTIONS = {
  invoices: ["invoices"],
  products: ["products"],
  customers: ["customers", "customerTransactions"],
  purchaseInvoices: ["purchaseInvoices", "inboundReceipts"],
  movements: ["movements", "directTransfers", "savedVehicles"],
  users: ["users"],
  messages: ["userMessages"]
};
var FIELD_LABELS_FA = {
  name: "\u0646\u0627\u0645",
  fullName: "\u0646\u0627\u0645 \u06A9\u0627\u0645\u0644",
  username: "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC",
  password: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631",
  pin: "\u06A9\u062F \u067E\u06CC\u0646",
  roleTitle: "\u0639\u0646\u0648\u0627\u0646 \u0634\u063A\u0644\u06CC",
  title: "\u0639\u0646\u0648\u0627\u0646",
  code: "\u06A9\u062F",
  barcode: "\u0628\u0627\u0631\u06A9\u062F",
  category: "\u062F\u0633\u062A\u0647\u200C\u0628\u0646\u062F\u06CC",
  unit: "\u0648\u0627\u062D\u062F",
  stock: "\u0645\u0648\u062C\u0648\u062F\u06CC",
  minStockAlert: "\u062D\u062F \u0647\u0634\u062F\u0627\u0631 \u0645\u0648\u062C\u0648\u062F\u06CC",
  variants: "\u062A\u0646\u0648\u0639\u200C\u0647\u0627",
  sellPrice: "\u0642\u06CC\u0645\u062A \u0641\u0631\u0648\u0634",
  buyPrice: "\u0642\u06CC\u0645\u062A \u062E\u0631\u06CC\u062F",
  purchasePrice: "\u0642\u06CC\u0645\u062A \u062E\u0631\u06CC\u062F",
  wholesalePrice: "\u0642\u06CC\u0645\u062A \u0647\u0645\u06A9\u0627\u0631",
  priceHistory: "\u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0642\u06CC\u0645\u062A",
  finalTotal: "\u0645\u0628\u0644\u063A \u0646\u0647\u0627\u06CC\u06CC",
  subtotal: "\u062C\u0645\u0639 \u0627\u0642\u0644\u0627\u0645",
  paidAmount: "\u0645\u0628\u0644\u063A \u067E\u0631\u062F\u0627\u062E\u062A\u200C\u0634\u062F\u0647",
  paymentStatus: "\u0648\u0636\u0639\u06CC\u062A \u062A\u0633\u0648\u06CC\u0647",
  paymentMethod: "\u0631\u0648\u0634 \u067E\u0631\u062F\u0627\u062E\u062A",
  items: "\u0627\u0642\u0644\u0627\u0645 \u0633\u0646\u062F",
  status: "\u0648\u0636\u0639\u06CC\u062A",
  isProforma: "\u0646\u0648\u0639 \u0633\u0646\u062F (\u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631/\u0641\u0627\u06A9\u062A\u0648\u0631)",
  phone: "\u062A\u0644\u0641\u0646",
  address: "\u0646\u0634\u0627\u0646\u06CC",
  customerName: "\u0646\u0627\u0645 \u0645\u0634\u062A\u0631\u06CC",
  supplierName: "\u0646\u0627\u0645 \u062A\u0627\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647",
  chequeNumber: "\u0634\u0645\u0627\u0631\u0647 \u0686\u06A9",
  chequeDueDate: "\u062A\u0627\u0631\u06CC\u062E \u0633\u0631\u0631\u0633\u06CC\u062F \u0686\u06A9",
  plateNumber: "\u0634\u0645\u0627\u0631\u0647 \u067E\u0644\u0627\u06A9",
  driverName: "\u0646\u0627\u0645 \u0631\u0627\u0646\u0646\u062F\u0647",
  warehouseId: "\u0627\u0646\u0628\u0627\u0631",
  amount: "\u0645\u0628\u0644\u063A",
  type: "\u0646\u0648\u0639",
  date: "\u062A\u0627\u0631\u06CC\u062E",
  notes: "\u062A\u0648\u0636\u06CC\u062D\u0627\u062A",
  isActive: "\u0648\u0636\u0639\u06CC\u062A \u0641\u0639\u0627\u0644",
  role: "\u0646\u0642\u0634 \u06A9\u0627\u0631\u0628\u0631\u06CC",
  permissions: "\u0645\u062C\u0648\u0632\u0647\u0627",
  exitSlip: "\u062D\u0648\u0627\u0644\u0647 \u062E\u0631\u0648\u062C",
  shareLink: "\u0644\u06CC\u0646\u06A9 \u0627\u0634\u062A\u0631\u0627\u06A9 \u0648\u0628",
  returnRecords: "\u0633\u0648\u0627\u0628\u0642 \u0628\u0627\u0632\u06AF\u0634\u062A"
};
function isBlockedIpv4(ip) {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}
function isBlockedIpv6(ip) {
  const lower = ip.toLowerCase().split("%")[0];
  if (lower === "::" || lower === "::1") return true;
  if (lower.startsWith("::ffff:")) {
    const mapped = lower.slice(7);
    if (mapped.includes(".")) {
      return isBlockedIpv4(mapped);
    }
    const hexParts = mapped.split(":");
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo) && hi >= 0 && hi <= 65535 && lo >= 0 && lo <= 65535) {
        const ipv4 = `${hi >> 8 & 255}.${hi & 255}.${lo >> 8 & 255}.${lo & 255}`;
        return isBlockedIpv4(ipv4);
      }
    }
    return true;
  }
  if (lower.startsWith("64:ff9b:")) {
    return true;
  }
  if (lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) {
    return true;
  }
  if (lower.startsWith("fc") || lower.startsWith("fd")) {
    return true;
  }
  if (lower.startsWith("ff")) {
    return true;
  }
  return false;
}
function isBlockedIpAddress(ip) {
  const clean = String(ip || "").trim();
  const ver = import_net.default.isIP(clean);
  if (ver === 4) return isBlockedIpv4(clean);
  if (ver === 6) return isBlockedIpv6(clean);
  return true;
}
async function validateSafePeerUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed) {
    return { valid: false, error: "\u0622\u062F\u0631\u0633 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "\u0641\u0631\u0645\u062A \u0622\u062F\u0631\u0633 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A (\u0645\u062B\u0627\u0644: https://ir.yourdomain.com)." };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { valid: false, error: "\u0641\u0642\u0637 \u067E\u0631\u0648\u062A\u06A9\u0644\u200C\u0647\u0627\u06CC http \u0648 https \u0628\u0631\u0627\u06CC \u0622\u062F\u0631\u0633 \u0633\u0631\u0648\u0631 \u0645\u062C\u0627\u0632 \u0647\u0633\u062A\u0646\u062F." };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: "\u062F\u0631\u062C \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06CC\u0627 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062F\u0627\u062E\u0644 \u0622\u062F\u0631\u0633 URL \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A." };
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname === "metadata.google.internal") {
    return { valid: false, error: "\u0622\u062F\u0631\u0633\u200C\u0647\u0627\u06CC \u0644\u0648\u06A9\u0627\u0644 \u06CC\u0627 \u062F\u0627\u062E\u0644\u06CC \u0628\u0631\u0627\u06CC \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0628\u06CC\u0646 \u062F\u0648 \u0633\u0631\u0648\u0631 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A\u0646\u062F." };
  }
  if (import_net.default.isIP(hostname) !== 0) {
    if (isBlockedIpAddress(hostname)) {
      return { valid: false, error: "\u0622\u06CC\u200C\u067E\u06CC\u200C\u0647\u0627\u06CC \u062E\u0635\u0648\u0635\u06CC\u060C \u0644\u0648\u06A9\u0627\u0644 \u06CC\u0627 \u0645\u062A\u0627\u062F\u06CC\u062A\u0627 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A\u0646\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0627\u0645\u0646\u0647 \u06CC\u0627 IP \u0639\u0645\u0648\u0645\u06CC \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." };
    }
    return { valid: true, normalizedUrl: `${parsed.protocol}//${parsed.host}` };
  }
  try {
    const records = await import_dns.default.promises.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      return { valid: false, error: "\u0646\u0627\u0645 \u062F\u0627\u0645\u0646\u0647 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0642\u0627\u0628\u0644 \u0634\u0646\u0627\u0633\u0627\u06CC\u06CC (DNS Lookup) \u0646\u06CC\u0633\u062A." };
    }
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        return { valid: false, error: "\u062F\u0627\u0645\u0646\u0647 \u0648\u0627\u0631\u062F\u0634\u062F\u0647 \u0628\u0647 \u06CC\u06A9 \u0622\u06CC\u200C\u067E\u06CC \u062F\u0627\u062E\u0644\u06CC \u06CC\u0627 \u063A\u06CC\u0631\u0645\u062C\u0627\u0632 \u0627\u0634\u0627\u0631\u0647 \u0645\u06CC\u200C\u06A9\u0646\u062F." };
      }
    }
  } catch {
    return { valid: false, error: "\u0627\u0645\u06A9\u0627\u0646 \u062A\u0631\u062C\u0645\u0647 DNS \u0628\u0631\u0627\u06CC \u062F\u0627\u0645\u0646\u0647 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F. \u0627\u062A\u0635\u0627\u0644 \u0627\u06CC\u0646\u062A\u0631\u0646\u062A \u0648 \u062F\u0627\u0645\u0646\u0647 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F." };
  }
  return { valid: true, normalizedUrl: `${parsed.protocol}//${parsed.host}` };
}
function getNodeSyncConfigPath(dataDir) {
  return import_path2.default.join(dataDir, ".server_sync_node.json");
}
function getNodeSyncBaselinePath(dataDir) {
  return import_path2.default.join(dataDir, ".server_sync_baseline.json");
}
function loadNodeSyncConfig(dataDir) {
  const defaults = {
    serverLabel: "\u0633\u0631\u0648\u0631 \u0641\u0639\u0644\u06CC",
    nodeRole: "standalone",
    peerUrl: "",
    syncSecret: "",
    autoSyncEnabled: false,
    autoSyncIntervalMinutes: 10,
    autoSyncDirection: "pull_from_peer",
    lastSyncStatus: "idle",
    splitBrainPaused: false
  };
  try {
    const filePath = getNodeSyncConfigPath(dataDir);
    if (import_fs2.default.existsSync(filePath)) {
      const raw = import_fs2.default.readFileSync(filePath, "utf-8");
      const parsed = JSON.parse(raw);
      return {
        ...defaults,
        ...parsed,
        autoSyncIntervalMinutes: Math.max(1, Math.min(1440, Number(parsed?.autoSyncIntervalMinutes) || 10))
      };
    }
  } catch (err) {
    console.warn("[ServerSync] Failed to read node sync config:", err);
  }
  return defaults;
}
function isNodeSyncStorageWritable(dataDir) {
  try {
    if (!import_fs2.default.existsSync(dataDir)) {
      import_fs2.default.mkdirSync(dataDir, { recursive: true });
    }
    import_fs2.default.accessSync(dataDir, import_fs2.default.constants.W_OK);
    const filePath = getNodeSyncConfigPath(dataDir);
    if (import_fs2.default.existsSync(filePath)) {
      import_fs2.default.accessSync(filePath, import_fs2.default.constants.W_OK);
    }
    return true;
  } catch {
    return false;
  }
}
function saveNodeSyncConfigWithError(dataDir, cfg) {
  let tmp = "";
  try {
    if (!import_fs2.default.existsSync(dataDir)) {
      import_fs2.default.mkdirSync(dataDir, { recursive: true });
    }
    const filePath = getNodeSyncConfigPath(dataDir);
    tmp = `${filePath}.tmp.${Date.now()}`;
    import_fs2.default.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { encoding: "utf-8", mode: 384 });
    import_fs2.default.renameSync(tmp, filePath);
    return { ok: true };
  } catch (err) {
    if (tmp) {
      try {
        if (import_fs2.default.existsSync(tmp)) import_fs2.default.unlinkSync(tmp);
      } catch {
      }
    }
    console.error("[ServerSync] Failed to save node sync config:", err);
    return {
      ok: false,
      code: typeof err?.code === "string" ? err.code : void 0,
      error: err?.message || "Unknown filesystem error"
    };
  }
}
function saveNodeSyncConfig(dataDir, cfg) {
  return saveNodeSyncConfigWithError(dataDir, cfg).ok;
}
function loadNodeSyncBaseline(dataDir) {
  try {
    const filePath = getNodeSyncBaselinePath(dataDir);
    if (!import_fs2.default.existsSync(filePath)) return null;
    const raw = import_fs2.default.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.businessChecksum === "string" && parsed.recordHashes && typeof parsed.recordHashes === "object") {
      return parsed;
    }
  } catch (err) {
    console.warn("[ServerSync] Failed to read node sync baseline:", err);
  }
  return null;
}
function saveNodeSyncBaseline(dataDir, db) {
  try {
    if (!import_fs2.default.existsSync(dataDir)) {
      import_fs2.default.mkdirSync(dataDir, { recursive: true });
    }
    const fp = buildBusinessFingerprint(db);
    const baseline = {
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      businessChecksum: fp.businessChecksum,
      recordHashes: fp.recordHashes,
      categoriesChecksum: fp.categoriesChecksum,
      settingsChecksum: fp.settingsChecksum,
      tombstonesChecksum: fp.tombstonesChecksum
    };
    const filePath = getNodeSyncBaselinePath(dataDir);
    const tmp = `${filePath}.tmp.${Date.now()}`;
    import_fs2.default.writeFileSync(tmp, JSON.stringify(baseline), { encoding: "utf-8", mode: 384 });
    import_fs2.default.renameSync(tmp, filePath);
    return true;
  } catch (err) {
    console.error("[ServerSync] Failed to save node sync baseline:", err);
    return false;
  }
}
function getEnvSyncSecretStatus() {
  const raw = String(process.env.SYNC_SECRET || "").trim();
  return {
    raw,
    active: raw.length >= 8,
    tooShort: raw.length > 0 && raw.length < 8
  };
}
function getEffectiveSyncSecret(cfg) {
  const envStatus = getEnvSyncSecretStatus();
  if (envStatus.active) return envStatus.raw;
  const savedSecret = String(cfg.syncSecret || "").trim();
  if (savedSecret.length >= 8) return savedSecret;
  return savedSecret || envStatus.raw;
}
function verifySyncSecretHeader(provided, expected) {
  const p = String(provided || "").trim();
  const e = String(expected || "").trim();
  if (!p || !e || e.length < 8) return false;
  const h1 = import_crypto.default.createHash("sha256").update(p).digest();
  const h2 = import_crypto.default.createHash("sha256").update(e).digest();
  return import_crypto.default.timingSafeEqual(h1, h2);
}
var defaultPinMatchCache = /* @__PURE__ */ new Map();
function isDefaultSeedPinHash(storedHash) {
  if (typeof storedHash !== "string") return false;
  if (storedHash === "1234") return true;
  if (!storedHash.startsWith("scrypt$")) return false;
  const cached = defaultPinMatchCache.get(storedHash);
  if (cached !== void 0) return cached;
  let matched = false;
  try {
    const parts = storedHash.split("$");
    if (parts.length === 3) {
      const salt = parts[1];
      const expectedHex = parts[2];
      const derived = import_crypto.default.scryptSync("1234", salt, 64);
      const expectedBuf = Buffer.from(expectedHex, "hex");
      if (derived.length === expectedBuf.length) {
        matched = import_crypto.default.timingSafeEqual(derived, expectedBuf);
      }
    }
  } catch {
    matched = false;
  }
  if (defaultPinMatchCache.size >= 500) {
    const firstKey = defaultPinMatchCache.keys().next().value;
    if (firstKey !== void 0) defaultPinMatchCache.delete(firstKey);
  }
  defaultPinMatchCache.set(storedHash, matched);
  return matched;
}
function canonicalizeRecordForDiff(collection, rec) {
  if (!rec || typeof rec !== "object") return rec;
  if (collection !== "users") return rec;
  const copy = { ...rec };
  if (isDefaultSeedPinHash(copy.password)) {
    copy.password = "__DEFAULT_SEED_PIN_1234__";
  }
  if (isDefaultSeedPinHash(copy.pin)) {
    copy.pin = "__DEFAULT_SEED_PIN_1234__";
  }
  return copy;
}
function sortKeysDeep(val) {
  if (val === null || val === void 0) return void 0;
  if (Array.isArray(val)) {
    return val.map((item) => sortKeysDeep(item));
  }
  if (typeof val === "object") {
    const out = {};
    const keys = Object.keys(val).sort();
    for (const k of keys) {
      const next = sortKeysDeep(val[k]);
      if (next !== void 0) {
        out[k] = next;
      }
    }
    return out;
  }
  return val;
}
function stableRecordSignature(record) {
  try {
    return JSON.stringify(sortKeysDeep(record));
  } catch {
    return "";
  }
}
function sha256Hex(str) {
  return import_crypto.default.createHash("sha256").update(str).digest("hex");
}
function extractBusinessSettingsForCompare(settings) {
  if (!settings || typeof settings !== "object") return {};
  const nodeLocalSet = new Set(NODE_LOCAL_SETTING_KEYS);
  const out = {};
  for (const [k, v] of Object.entries(settings)) {
    if (k === "updatedAt" || nodeLocalSet.has(k)) continue;
    out[k] = v;
  }
  return out;
}
function normalizeTombstonesForFingerprint(db) {
  const out = {};
  const ts = db?.tombstones && typeof db.tombstones === "object" ? db.tombstones : {};
  const keys = [
    "invoices",
    "products",
    "customers",
    "purchaseInvoices",
    "inboundReceipts",
    "directTransfers",
    "savedVehicles",
    "customerTransactions",
    "users",
    "categories"
  ];
  for (const k of keys) {
    const set = new Set(Array.isArray(ts[k]) ? ts[k].map(String) : []);
    if (k === "invoices" && Array.isArray(db?.deletedInvoiceIds)) {
      db.deletedInvoiceIds.forEach((id) => set.add(String(id)));
    }
    out[k] = Array.from(set).sort();
  }
  return out;
}
function buildBusinessFingerprint(db) {
  const recordHashes = {};
  for (const def of COLLECTION_DEFINITIONS) {
    const arr = Array.isArray(db?.[def.key]) ? db[def.key] : [];
    for (const item of arr) {
      if (item && item.id) {
        const canonical = canonicalizeRecordForDiff(def.key, item);
        recordHashes[`${def.key}:${String(item.id)}`] = sha256Hex(stableRecordSignature(canonical));
      }
    }
  }
  const normalizedCats = (Array.isArray(db?.categories) ? db.categories : []).map(normalizeCatKey).filter(Boolean).sort();
  const categoriesChecksum = sha256Hex(JSON.stringify(normalizedCats));
  const settingsChecksum = sha256Hex(stableRecordSignature(extractBusinessSettingsForCompare(db?.settings)));
  const tombstonesChecksum = sha256Hex(stableRecordSignature(normalizeTombstonesForFingerprint(db)));
  const sortedRecordKeys = Object.keys(recordHashes).sort();
  const recordEntries = sortedRecordKeys.map((k) => [k, recordHashes[k]]);
  const businessChecksum = sha256Hex(
    JSON.stringify({
      records: recordEntries,
      categoriesChecksum,
      settingsChecksum,
      tombstonesChecksum
    })
  );
  return {
    businessChecksum,
    recordHashes,
    categoriesChecksum,
    settingsChecksum,
    tombstonesChecksum
  };
}
function computeBusinessChecksum(db) {
  return buildBusinessFingerprint(db).businessChecksum;
}
function isFreshUntouchedSeedDb(db) {
  const emptyCollections = [
    "invoices",
    "purchaseInvoices",
    "inboundReceipts",
    "directTransfers",
    "movements",
    "customerTransactions",
    "userMessages"
  ];
  for (const key of emptyCollections) {
    if (Array.isArray(db?.[key]) && db[key].length > 0) return false;
  }
  const prodSeed = /* @__PURE__ */ new Set(["prod-1", "prod-2", "prod-3", "prod-4"]);
  const custSeed = /* @__PURE__ */ new Set(["cust-1", "cust-2"]);
  const userSeed = /* @__PURE__ */ new Set(["user-1", "user-2", "user-3", "user-4", "user-5"]);
  for (const p of Array.isArray(db?.products) ? db.products : []) {
    if (!prodSeed.has(String(p?.id))) return false;
  }
  for (const c of Array.isArray(db?.customers) ? db.customers : []) {
    if (!custSeed.has(String(c?.id))) return false;
  }
  for (const u of Array.isArray(db?.users) ? db.users : []) {
    if (!userSeed.has(String(u?.id))) return false;
  }
  return true;
}
function parseTimestampMs(raw) {
  if (!raw) return 0;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  const str = String(raw).trim();
  if (!str) return 0;
  const parsed = Date.parse(str);
  return Number.isFinite(parsed) ? parsed : 0;
}
function getRecordTimestampMs(rec) {
  if (!rec || typeof rec !== "object") return 0;
  return Math.max(
    parseTimestampMs(rec.updatedAt),
    parseTimestampMs(rec.convertedAt),
    parseTimestampMs(rec.paidDate),
    parseTimestampMs(rec.createdAt)
  );
}
function getRecordTimestampDisplay(rec) {
  if (!rec || typeof rec !== "object") return "";
  return String(rec.updatedAt || rec.convertedAt || rec.date || rec.createdAt || "");
}
function formatItemTitle(collection, rec) {
  if (!rec || typeof rec !== "object") return { title: "\u0631\u06A9\u0648\u0631\u062F \u0646\u0627\u0645\u0634\u062E\u0635" };
  switch (collection) {
    case "invoices":
      return {
        title: `${rec.isProforma ? "\u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631" : "\u0641\u0627\u06A9\u062A\u0648\u0631"} #${rec.invoiceNumber || rec.id}`,
        subtitle: rec.customerName || "\u0645\u0634\u062A\u0631\u06CC \u0639\u0645\u0648\u0645\u06CC"
      };
    case "products":
      return {
        title: rec.name || `\u06A9\u0627\u0644\u0627\u06CC ${rec.code || rec.id}`,
        subtitle: `\u06A9\u062F: ${rec.code || rec.barcode || "-"}`
      };
    case "customers":
      return {
        title: rec.name || "\u0645\u0634\u062A\u0631\u06CC \u0628\u062F\u0648\u0646 \u0646\u0627\u0645",
        subtitle: rec.phone || ""
      };
    case "customerTransactions":
      return {
        title: rec.title || (rec.type === "deposit" ? "\u0648\u0627\u0631\u06CC\u0632\u06CC \u0645\u0634\u062A\u0631\u06CC" : "\u0628\u062F\u0647\u06CC \u0645\u0634\u062A\u0631\u06CC"),
        subtitle: rec.customerName || ""
      };
    case "purchaseInvoices":
      return {
        title: `\u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F #${rec.invoiceNumber || rec.id}`,
        subtitle: rec.supplierName || ""
      };
    case "inboundReceipts":
      return {
        title: `\u0631\u0633\u06CC\u062F \u0648\u0631\u0648\u062F #${rec.receiptNumber || rec.id}`,
        subtitle: rec.supplierName || ""
      };
    case "directTransfers":
      return {
        title: `\u062D\u0648\u0627\u0644\u0647 #${rec.transferNumber || rec.id}`,
        subtitle: rec.title || rec.receiverName || ""
      };
    case "movements":
      return {
        title: rec.productName || "\u06AF\u0631\u062F\u0634 \u0627\u0646\u0628\u0627\u0631",
        subtitle: `${rec.date || ""} \xB7 ${rec.note || ""}`.trim()
      };
    case "savedVehicles":
      return {
        title: rec.plateNumber || rec.driverName || "\u062E\u0648\u062F\u0631\u0648",
        subtitle: rec.vehicleType || ""
      };
    case "users":
      return {
        title: rec.fullName || rec.username || "\u06A9\u0627\u0631\u0628\u0631",
        subtitle: rec.username ? `@${rec.username}` : ""
      };
    case "userMessages":
      return {
        title: rec.title || "\u067E\u06CC\u0627\u0645 \u062F\u0627\u062E\u0644\u06CC",
        subtitle: rec.senderName || ""
      };
    default:
      return { title: String(rec.name || rec.title || rec.id || "") };
  }
}
function formatItemSummary(collection, rec) {
  if (!rec || typeof rec !== "object") return "-";
  switch (collection) {
    case "invoices":
      return `\u0645\u0628\u0644\u063A: ${Number(rec.finalTotal || 0).toLocaleString("fa-IR")} \xB7 \u067E\u0631\u062F\u0627\u062E\u062A\u06CC: ${Number(rec.paidAmount || 0).toLocaleString("fa-IR")} \xB7 \u0627\u0642\u0644\u0627\u0645: ${Array.isArray(rec.items) ? rec.items.length : 0}`;
    case "products":
      return `\u0645\u0648\u062C\u0648\u062F\u06CC: ${Number(rec.stock || 0)} \xB7 \u0641\u0631\u0648\u0634: ${Number(rec.sellPrice || 0).toLocaleString("fa-IR")} \xB7 \u062E\u0631\u06CC\u062F: ${Number(rec.buyPrice || 0).toLocaleString("fa-IR")}`;
    case "customers":
      return `\u062A\u0644\u0641\u0646: ${rec.phone || "-"} \xB7 \u0646\u0648\u0639: ${rec.customerType === "colleague" ? "\u0647\u0645\u06A9\u0627\u0631" : "\u0639\u0627\u062F\u06CC"}`;
    case "customerTransactions":
      return `${rec.type === "deposit" ? "\u0628\u0633\u062A\u0627\u0646\u06A9\u0627\u0631/\u0648\u0627\u0631\u06CC\u0632" : "\u0628\u062F\u0647\u06A9\u0627\u0631"} \xB7 ${Number(rec.amount || 0).toLocaleString("fa-IR")} \xB7 ${rec.date || ""}`;
    case "purchaseInvoices":
      return `\u062C\u0645\u0639: ${Number(rec.finalTotal || 0).toLocaleString("fa-IR")} \xB7 \u0648\u0636\u0639\u06CC\u062A: ${rec.status || "-"}`;
    case "inboundReceipts":
      return `\u062A\u0639\u062F\u0627\u062F \u062A\u0627\u06CC\u06CC\u062F: ${Number(rec.totalReceivedQuantity || 0)} \xB7 \u0648\u0636\u0639\u06CC\u062A: ${rec.status || "-"}`;
    case "directTransfers":
      return `\u06AF\u06CC\u0631\u0646\u062F\u0647: ${rec.receiverName || "-"} \xB7 \u0648\u0636\u0639\u06CC\u062A: ${rec.status || "-"}`;
    case "movements":
      return `\u062A\u0639\u062F\u0627\u062F: ${Number(rec.quantity || 0)} \xB7 \u0645\u0627\u0646\u062F\u0647: ${Number(rec.remainingStock || 0)}`;
    case "users":
      return `\u0646\u0642\u0634: ${rec.role || "-"} \xB7 ${rec.isActive === false ? "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644" : "\u0641\u0639\u0627\u0644"}`;
    default:
      return String(rec.updatedAt || rec.createdAt || "\u062B\u0628\u062A\u200C\u0634\u062F\u0647");
  }
}
function getChangedFieldLabels(collection, localRec, remoteRec) {
  if (!localRec || !remoteRec) return [];
  const normLocal = canonicalizeRecordForDiff(collection, localRec);
  const normRemote = canonicalizeRecordForDiff(collection, remoteRec);
  const keys = /* @__PURE__ */ new Set([...Object.keys(normLocal), ...Object.keys(normRemote)]);
  const changed = [];
  for (const k of keys) {
    if (k === "updatedAt") continue;
    if (stableRecordSignature(normLocal[k]) !== stableRecordSignature(normRemote[k])) {
      changed.push(FIELD_LABELS_FA[k] || k);
    }
  }
  return changed.slice(0, 8);
}
function normalizeCatKey(c) {
  return String(c || "").replace(/[\u200B\uFEFF]/g, "").replace(/[يیى]/g, "\u06CC").replace(/[كک]/g, "\u06A9").replace(/\s+/g, " ").trim().toLowerCase();
}
function computeDbQuickCounts(db) {
  return {
    invoices: Array.isArray(db?.invoices) ? db.invoices.length : 0,
    products: Array.isArray(db?.products) ? db.products.length : 0,
    customers: Array.isArray(db?.customers) ? db.customers.length : 0,
    customerTransactions: Array.isArray(db?.customerTransactions) ? db.customerTransactions.length : 0,
    purchaseInvoices: Array.isArray(db?.purchaseInvoices) ? db.purchaseInvoices.length : 0,
    inboundReceipts: Array.isArray(db?.inboundReceipts) ? db.inboundReceipts.length : 0,
    directTransfers: Array.isArray(db?.directTransfers) ? db.directTransfers.length : 0,
    movements: Array.isArray(db?.movements) ? db.movements.length : 0,
    users: Array.isArray(db?.users) ? db.users.length : 0
  };
}
function diffDatabases(localDb, remoteDb, opts) {
  const maxPreview = opts?.maxPreviewPerCollection ?? 80;
  const localTombstones = localDb?.tombstones || {};
  const remoteTombstones = remoteDb?.tombstones || {};
  const collections = [];
  let totalOnlyLocal = 0;
  let totalOnlyRemote = 0;
  let totalConflicts = 0;
  let totalDeletions = 0;
  for (const def of COLLECTION_DEFINITIONS) {
    const localArr = Array.isArray(localDb?.[def.key]) ? localDb[def.key] : [];
    const remoteArr = Array.isArray(remoteDb?.[def.key]) ? remoteDb[def.key] : [];
    const localMap = /* @__PURE__ */ new Map();
    for (const item of localArr) {
      if (item && item.id) localMap.set(String(item.id), item);
    }
    const remoteMap = /* @__PURE__ */ new Map();
    for (const item of remoteArr) {
      if (item && item.id) remoteMap.set(String(item.id), item);
    }
    const localDelSet = new Set(
      def.tombstoneKey && Array.isArray(localTombstones[def.tombstoneKey]) ? localTombstones[def.tombstoneKey].map(String) : []
    );
    const remoteDelSet = new Set(
      def.tombstoneKey && Array.isArray(remoteTombstones[def.tombstoneKey]) ? remoteTombstones[def.tombstoneKey].map(String) : []
    );
    if (def.key === "invoices") {
      (Array.isArray(localDb?.deletedInvoiceIds) ? localDb.deletedInvoiceIds : []).forEach((id) => localDelSet.add(String(id)));
      (Array.isArray(remoteDb?.deletedInvoiceIds) ? remoteDb.deletedInvoiceIds : []).forEach((id) => remoteDelSet.add(String(id)));
    }
    const allIds = /* @__PURE__ */ new Set([...localMap.keys(), ...remoteMap.keys()]);
    let onlyLocalCount = 0;
    let onlyRemoteCount = 0;
    let conflictCount = 0;
    let deletedInLocalCount = 0;
    let deletedInRemoteCount = 0;
    let identicalCount = 0;
    const previewConflicts = [];
    const previewOthers = [];
    for (const id of allIds) {
      const l = localMap.get(id);
      const r = remoteMap.get(id);
      if (l && !r) {
        if (remoteDelSet.has(id)) {
          deletedInRemoteCount++;
          if (previewOthers.length < maxPreview) {
            const t = formatItemTitle(def.key, l);
            previewOthers.push({
              id,
              collection: def.key,
              kind: "deleted_in_remote",
              title: t.title,
              subtitle: t.subtitle,
              localSummary: formatItemSummary(def.key, l),
              remoteSummary: "\u062D\u0630\u0641\u200C\u0634\u062F\u0647 \u062F\u0631 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644"
            });
          }
        } else {
          onlyLocalCount++;
          if (previewOthers.length < maxPreview) {
            const t = formatItemTitle(def.key, l);
            previewOthers.push({
              id,
              collection: def.key,
              kind: "only_local",
              title: t.title,
              subtitle: t.subtitle,
              localSummary: formatItemSummary(def.key, l),
              localUpdatedAt: getRecordTimestampDisplay(l)
            });
          }
        }
      } else if (!l && r) {
        if (localDelSet.has(id)) {
          deletedInLocalCount++;
          if (previewOthers.length < maxPreview) {
            const t = formatItemTitle(def.key, r);
            previewOthers.push({
              id,
              collection: def.key,
              kind: "deleted_in_local",
              title: t.title,
              subtitle: t.subtitle,
              localSummary: "\u062D\u0630\u0641\u200C\u0634\u062F\u0647 \u062F\u0631 \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631",
              remoteSummary: formatItemSummary(def.key, r)
            });
          }
        } else {
          onlyRemoteCount++;
          if (previewOthers.length < maxPreview) {
            const t = formatItemTitle(def.key, r);
            previewOthers.push({
              id,
              collection: def.key,
              kind: "only_remote",
              title: t.title,
              subtitle: t.subtitle,
              remoteSummary: formatItemSummary(def.key, r),
              remoteUpdatedAt: getRecordTimestampDisplay(r)
            });
          }
        }
      } else if (l && r) {
        const canonL = canonicalizeRecordForDiff(def.key, l);
        const canonR = canonicalizeRecordForDiff(def.key, r);
        if (stableRecordSignature(canonL) === stableRecordSignature(canonR)) {
          identicalCount++;
        } else {
          conflictCount++;
          const lMs = getRecordTimestampMs(l);
          const rMs = getRecordTimestampMs(r);
          const recommendedWinner = rMs > lMs ? "remote" : "local";
          if (previewConflicts.length < maxPreview) {
            const t = formatItemTitle(def.key, l);
            previewConflicts.push({
              id,
              collection: def.key,
              kind: "conflict",
              title: t.title,
              subtitle: t.subtitle,
              localSummary: formatItemSummary(def.key, l),
              remoteSummary: formatItemSummary(def.key, r),
              localUpdatedAt: getRecordTimestampDisplay(l),
              remoteUpdatedAt: getRecordTimestampDisplay(r),
              recommendedWinner,
              changedFields: getChangedFieldLabels(def.key, l, r)
            });
          }
        }
      }
    }
    totalOnlyLocal += onlyLocalCount;
    totalOnlyRemote += onlyRemoteCount;
    totalConflicts += conflictCount;
    totalDeletions += deletedInLocalCount + deletedInRemoteCount;
    const totalCollectionDiffs = conflictCount + onlyLocalCount + onlyRemoteCount + deletedInLocalCount + deletedInRemoteCount;
    const combinedItems = [...previewConflicts, ...previewOthers].slice(0, maxPreview);
    const truncatedCount = Math.max(0, totalCollectionDiffs - combinedItems.length);
    collections.push({
      key: def.key,
      title: def.title,
      localCount: localArr.length,
      remoteCount: remoteArr.length,
      onlyLocalCount,
      onlyRemoteCount,
      conflictCount,
      deletedInLocalCount,
      deletedInRemoteCount,
      identicalCount,
      truncatedCount,
      items: combinedItems
    });
  }
  const localCats = Array.isArray(localDb?.categories) ? localDb.categories : [];
  const remoteCats = Array.isArray(remoteDb?.categories) ? remoteDb.categories : [];
  const localCatKeys = new Map(localCats.map((c) => [normalizeCatKey(c), c]));
  const remoteCatKeys = new Map(remoteCats.map((c) => [normalizeCatKey(c), c]));
  const localCatDel = new Set((Array.isArray(localTombstones.categories) ? localTombstones.categories : []).map(normalizeCatKey));
  const remoteCatDel = new Set((Array.isArray(remoteTombstones.categories) ? remoteTombstones.categories : []).map(normalizeCatKey));
  const catOnlyLocal = [];
  const catOnlyRemote = [];
  const catDeletedLocal = [];
  const catDeletedRemote = [];
  for (const [k, label] of localCatKeys.entries()) {
    if (!remoteCatKeys.has(k)) {
      if (remoteCatDel.has(k)) catDeletedRemote.push(label);
      else catOnlyLocal.push(label);
    }
  }
  for (const [k, label] of remoteCatKeys.entries()) {
    if (!localCatKeys.has(k)) {
      if (localCatDel.has(k)) catDeletedLocal.push(label);
      else catOnlyRemote.push(label);
    }
  }
  const localSettings = localDb?.settings || {};
  const remoteSettings = remoteDb?.settings || {};
  const nodeLocalSet = new Set(NODE_LOCAL_SETTING_KEYS);
  const changedSettingsKeys = [];
  const nodeLocalChangedKeys = [];
  const allSettingsKeys = /* @__PURE__ */ new Set([...Object.keys(localSettings), ...Object.keys(remoteSettings)]);
  for (const k of allSettingsKeys) {
    if (k === "updatedAt") continue;
    if (stableRecordSignature(localSettings[k]) !== stableRecordSignature(remoteSettings[k])) {
      if (nodeLocalSet.has(k)) {
        nodeLocalChangedKeys.push(k);
      } else {
        changedSettingsKeys.push(k);
      }
    }
  }
  const settingsChanged = changedSettingsKeys.length > 0;
  const hasDifferences = totalOnlyLocal > 0 || totalOnlyRemote > 0 || totalConflicts > 0 || totalDeletions > 0 || catOnlyLocal.length > 0 || catOnlyRemote.length > 0 || settingsChanged;
  return {
    comparedAt: (/* @__PURE__ */ new Date()).toISOString(),
    sourceType: opts?.sourceType || "peer",
    localMeta: {
      label: opts?.localLabel || "\u0633\u0631\u0648\u0631 \u0641\u0639\u0644\u06CC",
      revision: typeof localDb?.revision === "number" ? localDb.revision : 1,
      updatedAt: String(localDb?.updatedAt || ""),
      checksum: String(localDb?.checksum || ""),
      businessChecksum: computeBusinessChecksum(localDb),
      counts: computeDbQuickCounts(localDb)
    },
    remoteMeta: {
      label: opts?.remoteLabel || "\u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644",
      revision: typeof remoteDb?.revision === "number" ? remoteDb.revision : 1,
      updatedAt: String(remoteDb?.updatedAt || ""),
      checksum: String(remoteDb?.checksum || ""),
      businessChecksum: computeBusinessChecksum(remoteDb),
      counts: computeDbQuickCounts(remoteDb)
    },
    settingsChanged,
    settingsSummary: settingsChanged || nodeLocalChangedKeys.length > 0 ? {
      localUpdatedAt: localSettings.updatedAt,
      remoteUpdatedAt: remoteSettings.updatedAt,
      changedKeys: changedSettingsKeys.slice(0, 20),
      nodeLocalChangedKeys
    } : void 0,
    categoriesDiff: {
      onlyLocal: catOnlyLocal,
      onlyRemote: catOnlyRemote,
      deletedInLocal: catDeletedLocal,
      deletedInRemote: catDeletedRemote
    },
    totals: {
      onlyLocal: totalOnlyLocal,
      onlyRemote: totalOnlyRemote,
      conflicts: totalConflicts,
      deletions: totalDeletions,
      hasDifferences
    },
    collections
  };
}
function detectStandbyDivergence(localDb, remoteDb, baseline) {
  const localFp = buildBusinessFingerprint(localDb);
  const remoteFp = buildBusinessFingerprint(remoteDb);
  if (localFp.businessChecksum === remoteFp.businessChecksum) {
    const emptyReport = diffDatabases(localDb, remoteDb, { maxPreviewPerCollection: 10 });
    return {
      diverged: false,
      alreadyInSync: true,
      localChangesCount: 0,
      report: emptyReport
    };
  }
  const report = diffDatabases(localDb, remoteDb, { maxPreviewPerCollection: 15 });
  if (baseline) {
    let localChangesCount2 = 0;
    for (const [key, localHash] of Object.entries(localFp.recordHashes)) {
      const baseHash = baseline.recordHashes[key];
      const remoteHash = remoteFp.recordHashes[key];
      if (!baseHash) {
        if (localHash !== remoteHash) {
          localChangesCount2++;
        }
      } else if (localHash !== baseHash) {
        if (localHash !== remoteHash) {
          localChangesCount2++;
        }
      }
    }
    for (const [key, baseHash] of Object.entries(baseline.recordHashes)) {
      if (!(key in localFp.recordHashes)) {
        const remoteHash = remoteFp.recordHashes[key];
        if (remoteHash && remoteHash === baseHash) {
          localChangesCount2++;
        }
      }
    }
    if (localFp.categoriesChecksum !== baseline.categoriesChecksum && localFp.categoriesChecksum !== remoteFp.categoriesChecksum) {
      localChangesCount2++;
    }
    if (localFp.settingsChecksum !== baseline.settingsChecksum && localFp.settingsChecksum !== remoteFp.settingsChecksum) {
      localChangesCount2++;
    }
    return {
      diverged: localChangesCount2 > 0,
      alreadyInSync: false,
      localChangesCount: localChangesCount2,
      reason: localChangesCount2 > 0 ? `${localChangesCount2} \u062A\u063A\u06CC\u06CC\u0631 \u0645\u0633\u062A\u0642\u0644 \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u067E\u0633 \u0627\u0632 \u0622\u062E\u0631\u06CC\u0646 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A.` : void 0,
      report
    };
  }
  const onlyRemoteOrIdentical = report.totals.onlyLocal === 0 && report.totals.conflicts === 0;
  const freshSeed = isFreshUntouchedSeedDb(localDb);
  const diverged = !onlyRemoteOrIdentical && !freshSeed;
  const localChangesCount = diverged ? report.totals.onlyLocal + report.totals.conflicts : 0;
  return {
    diverged,
    alreadyInSync: false,
    localChangesCount,
    reason: diverged ? `\u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u062F\u0627\u0631\u0627\u06CC ${report.totals.onlyLocal} \u0631\u06A9\u0648\u0631\u062F \u0627\u062E\u062A\u0635\u0627\u0635\u06CC \u0648 ${report.totals.conflicts} \u0631\u06A9\u0648\u0631\u062F \u0645\u062A\u0641\u0627\u0648\u062A \u0628\u0627 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0627\u0633\u062A.` : void 0,
    report
  };
}
function mergeSettingsWithLocalProxyProtection(defaultSettings, localSettings, remoteSettings, preserveNodeNetworkSettings, startFromLocal) {
  const merged = {
    ...defaultSettings,
    ...startFromLocal ? localSettings || {} : {},
    ...remoteSettings || {}
  };
  if (preserveNodeNetworkSettings && localSettings && typeof localSettings === "object") {
    for (const key of NODE_LOCAL_SETTING_KEYS) {
      if (localSettings[key] !== void 0) {
        merged[key] = localSettings[key];
      }
    }
  }
  return merged;
}
function applySyncMerge(localDb, remoteDb, options, helpers) {
  const strategy = options.strategy || "smart_merge";
  const conflictPolicy = options.conflictPolicy || "newer_wins";
  const overrides = options.resolutionOverrides || {};
  const respectTombstones = options.respectTombstones !== false;
  const preserveNodeNetworkSettings = options.preserveNodeNetworkSettings !== false;
  const selectedModuleSet = Array.isArray(options.modules) && options.modules.length > 0 ? new Set(options.modules) : null;
  const isCollectionSelected = (collectionKey) => {
    if (!selectedModuleSet) return true;
    for (const [modKey, cols] of Object.entries(MODULE_TO_COLLECTIONS)) {
      if (selectedModuleSet.has(modKey) && cols.includes(collectionKey)) {
        return true;
      }
    }
    return false;
  };
  if (strategy === "mirror_remote" && !selectedModuleSet) {
    const cloned = JSON.parse(JSON.stringify(remoteDb));
    const hashedUsers = Array.isArray(cloned.users) ? helpers.ensureUsersPasswordsHashed(cloned.users).users : localDb.users || [];
    const mergedLogs = helpers.mergeActivityLogs(localDb?.activityLogs || [], cloned.activityLogs || []);
    const delInvSet = /* @__PURE__ */ new Set([
      ...Array.isArray(cloned.deletedInvoiceIds) ? cloned.deletedInvoiceIds : [],
      ...Array.isArray(cloned.tombstones?.invoices) ? cloned.tombstones.invoices : []
    ]);
    const reconciled = helpers.reconcileExitSlips(
      cloned.invoices || [],
      cloned.products || [],
      cloned.exitSlipLogs || {},
      delInvSet
    );
    return {
      ...localDb,
      ...cloned,
      users: hashedUsers,
      invoices: reconciled.invoices,
      exitSlipLogs: reconciled.exitSlipLogs,
      deletedInvoiceIds: Array.from(delInvSet),
      activityLogs: mergedLogs,
      settings: mergeSettingsWithLocalProxyProtection(
        helpers.defaultSettings,
        localDb?.settings,
        cloned.settings,
        preserveNodeNetworkSettings,
        false
      ),
      revision: Math.max(Number(localDb?.revision) || 1, Number(cloned?.revision) || 1) + 1,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  const nextDb = {
    ...localDb,
    tombstones: {
      invoices: [...localDb?.tombstones?.invoices || []],
      products: [...localDb?.tombstones?.products || []],
      customers: [...localDb?.tombstones?.customers || []],
      purchaseInvoices: [...localDb?.tombstones?.purchaseInvoices || []],
      inboundReceipts: [...localDb?.tombstones?.inboundReceipts || []],
      directTransfers: [...localDb?.tombstones?.directTransfers || []],
      savedVehicles: [...localDb?.tombstones?.savedVehicles || []],
      customerTransactions: [...localDb?.tombstones?.customerTransactions || []],
      users: [...localDb?.tombstones?.users || []],
      categories: [...localDb?.tombstones?.categories || []]
    }
  };
  for (const def of COLLECTION_DEFINITIONS) {
    const colKey = def.key;
    const localArr = Array.isArray(localDb?.[colKey]) ? localDb[colKey] : [];
    if (!isCollectionSelected(colKey)) {
      nextDb[colKey] = localArr;
      continue;
    }
    const remoteArr = Array.isArray(remoteDb?.[colKey]) ? remoteDb[colKey] : [];
    if (strategy === "mirror_remote") {
      nextDb[colKey] = JSON.parse(JSON.stringify(remoteArr));
      if (def.tombstoneKey && Array.isArray(remoteDb?.tombstones?.[def.tombstoneKey])) {
        nextDb.tombstones[def.tombstoneKey] = [...remoteDb.tombstones[def.tombstoneKey]];
      }
      if (colKey === "invoices") {
        const invDel = /* @__PURE__ */ new Set([
          ...Array.isArray(remoteDb?.tombstones?.invoices) ? remoteDb.tombstones.invoices.map(String) : [],
          ...Array.isArray(remoteDb?.deletedInvoiceIds) ? remoteDb.deletedInvoiceIds.map(String) : []
        ]);
        nextDb.tombstones.invoices = Array.from(invDel);
      }
      continue;
    }
    const localMap = /* @__PURE__ */ new Map();
    for (const item of localArr) if (item?.id) localMap.set(String(item.id), item);
    const remoteMap = /* @__PURE__ */ new Map();
    for (const item of remoteArr) if (item?.id) remoteMap.set(String(item.id), item);
    const localDel = new Set(
      def.tombstoneKey && Array.isArray(localDb?.tombstones?.[def.tombstoneKey]) ? localDb.tombstones[def.tombstoneKey].map(String) : []
    );
    const remoteDel = new Set(
      def.tombstoneKey && Array.isArray(remoteDb?.tombstones?.[def.tombstoneKey]) ? remoteDb.tombstones[def.tombstoneKey].map(String) : []
    );
    if (colKey === "invoices") {
      (Array.isArray(localDb?.deletedInvoiceIds) ? localDb.deletedInvoiceIds : []).forEach((id) => localDel.add(String(id)));
      (Array.isArray(remoteDb?.deletedInvoiceIds) ? remoteDb.deletedInvoiceIds : []).forEach((id) => remoteDel.add(String(id)));
    }
    const mergedIds = /* @__PURE__ */ new Set([...localMap.keys(), ...remoteMap.keys()]);
    const mergedList = [];
    const activeIds = /* @__PURE__ */ new Set();
    for (const id of mergedIds) {
      const l = localMap.get(id);
      const r = remoteMap.get(id);
      const override = overrides[`${colKey}:${id}`] || overrides[id];
      if (l && !r) {
        if (respectTombstones && remoteDel.has(id) && override !== "local") {
          continue;
        }
        mergedList.push(l);
        activeIds.add(id);
      } else if (!l && r) {
        if (respectTombstones && localDel.has(id) && override !== "remote") {
          continue;
        }
        mergedList.push(JSON.parse(JSON.stringify(r)));
        activeIds.add(id);
      } else if (l && r) {
        const canonL = canonicalizeRecordForDiff(colKey, l);
        const canonR = canonicalizeRecordForDiff(colKey, r);
        if (stableRecordSignature(canonL) === stableRecordSignature(canonR)) {
          mergedList.push(l);
          activeIds.add(id);
        } else {
          let winner;
          if (override === "local" || override === "remote") {
            winner = override;
          } else if (conflictPolicy === "local_wins") {
            winner = "local";
          } else if (conflictPolicy === "remote_wins") {
            winner = "remote";
          } else {
            const lMs = getRecordTimestampMs(l);
            const rMs = getRecordTimestampMs(r);
            winner = rMs > lMs ? "remote" : "local";
          }
          mergedList.push(winner === "remote" ? JSON.parse(JSON.stringify(r)) : l);
          activeIds.add(id);
        }
      }
    }
    nextDb[colKey] = mergedList;
    if (def.tombstoneKey) {
      const combinedDel = /* @__PURE__ */ new Set([...localDel, ...remoteDel]);
      for (const actId of activeIds) combinedDel.delete(actId);
      nextDb.tombstones[def.tombstoneKey] = Array.from(combinedDel).slice(-2e3);
    }
  }
  if (isCollectionSelected("products")) {
    const localCats = Array.isArray(localDb?.categories) ? localDb.categories : [];
    const remoteCats = Array.isArray(remoteDb?.categories) ? remoteDb.categories : [];
    if (strategy === "mirror_remote") {
      nextDb.categories = [...remoteCats];
    } else {
      const catDelSet = respectTombstones ? /* @__PURE__ */ new Set([
        ...(Array.isArray(localDb?.tombstones?.categories) ? localDb.tombstones.categories : []).map(normalizeCatKey),
        ...(Array.isArray(remoteDb?.tombstones?.categories) ? remoteDb.tombstones.categories : []).map(normalizeCatKey)
      ]) : /* @__PURE__ */ new Set();
      const catMap = /* @__PURE__ */ new Map();
      for (const c of [...localCats, ...remoteCats]) {
        const k = normalizeCatKey(c);
        if (!k) continue;
        if (k !== "\u0639\u0645\u0648\u0645\u06CC" && catDelSet.has(k)) continue;
        if (!catMap.has(k)) catMap.set(k, k === "\u0639\u0645\u0648\u0645\u06CC" ? "\u0639\u0645\u0648\u0645\u06CC" : String(c).trim());
      }
      if (!catMap.has("\u0639\u0645\u0648\u0645\u06CC")) catMap.set("\u0639\u0645\u0648\u0645\u06CC", "\u0639\u0645\u0648\u0645\u06CC");
      nextDb.categories = Array.from(catMap.values());
    }
  }
  if (Array.isArray(nextDb.users)) {
    nextDb.users = helpers.ensureUsersPasswordsHashed(nextDb.users).users;
    const activeAdmins = nextDb.users.filter((u) => u?.role === "admin" && u?.isActive !== false);
    if (activeAdmins.length === 0 && Array.isArray(localDb?.users)) {
      const localAdmins = localDb.users.filter((u) => u?.role === "admin" && u?.isActive !== false);
      nextDb.users = [...localAdmins, ...nextDb.users];
    }
  }
  const syncSettings = !selectedModuleSet || selectedModuleSet.has("settings");
  if (syncSettings && remoteDb?.settings && typeof remoteDb.settings === "object") {
    if (strategy === "mirror_remote") {
      nextDb.settings = mergeSettingsWithLocalProxyProtection(
        helpers.defaultSettings,
        localDb?.settings,
        remoteDb.settings,
        preserveNodeNetworkSettings,
        false
      );
    } else {
      const overrideSettings = overrides["settings:global"];
      const lMs = parseTimestampMs(localDb?.settings?.updatedAt);
      const rMs = parseTimestampMs(remoteDb?.settings?.updatedAt);
      const useRemoteSettings = overrideSettings === "remote" || overrideSettings !== "local" && (conflictPolicy === "remote_wins" || conflictPolicy === "newer_wins" && rMs > lMs);
      if (useRemoteSettings) {
        nextDb.settings = {
          ...mergeSettingsWithLocalProxyProtection(
            helpers.defaultSettings,
            localDb?.settings,
            remoteDb.settings,
            preserveNodeNetworkSettings,
            true
          ),
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        };
      }
    }
  }
  const rawExitLogs = {
    ...localDb?.exitSlipLogs || {},
    ...isCollectionSelected("invoices") ? remoteDb?.exitSlipLogs || {} : {}
  };
  const invDelSet = new Set(nextDb.tombstones?.invoices || []);
  const reconciledExit = helpers.reconcileExitSlips(
    nextDb.invoices || [],
    nextDb.products || [],
    rawExitLogs,
    invDelSet
  );
  nextDb.invoices = reconciledExit.invoices;
  nextDb.exitSlipLogs = reconciledExit.exitSlipLogs;
  nextDb.deletedInvoiceIds = Array.from(invDelSet);
  nextDb.activityLogs = helpers.mergeActivityLogs(localDb?.activityLogs || [], remoteDb?.activityLogs || []);
  nextDb.revision = Math.max(Number(localDb?.revision) || 1, Number(remoteDb?.revision) || 1) + 1;
  nextDb.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  return nextDb;
}

// server/security.ts
var import_express_rate_limit = __toESM(require("express-rate-limit"), 1);
var import_crypto4 = __toESM(require("crypto"), 1);
var import_fs3 = __toESM(require("fs"), 1);
var import_path3 = __toESM(require("path"), 1);

// server/utils/netAndDates.ts
var import_crypto2 = __toESM(require("crypto"), 1);
var import_dns2 = __toESM(require("dns"), 1);
var import_https = __toESM(require("https"), 1);
var import_net2 = __toESM(require("net"), 1);
function setNoCacheHeaders(res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.setHeader("Surrogate-Control", "no-store");
}
function getRequestClientIp(req) {
  if (!req || typeof req !== "object") return "system";
  const headers = req.headers;
  if (!headers && !req.ip && !req.socket?.remoteAddress) return "system";
  const fwd = headers?.["x-forwarded-for"];
  let ip = "";
  if (typeof fwd === "string" && fwd.trim()) {
    ip = fwd.split(",")[0].trim();
  } else if (Array.isArray(fwd) && fwd.length > 0) {
    ip = String(fwd[0]).trim();
  } else {
    ip = String(req.ip || req.socket?.remoteAddress || "").trim();
  }
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (ip === "::1") ip = "127.0.0.1";
  return ip || "\u0646\u0627\u0645\u0634\u062E\u0635";
}
function parseUserAgentSummary(req) {
  if (!req || typeof req !== "object" || !req.headers) return "\u0647\u0633\u062A\u0647 \u0633\u0631\u0648\u0631";
  const ua = String(req.headers["user-agent"] || "");
  if (!ua) return "\u0645\u0631\u0648\u0631\u06AF\u0631 \u0648\u0628";
  if (/curl|wget|node-fetch|undici|python/i.test(ua)) return "\u062F\u0631\u062E\u0648\u0627\u0633\u062A API / \u0627\u0633\u06A9\u0631\u06CC\u067E\u062A";
  let osName = "\u0646\u0627\u0645\u0634\u062E\u0635";
  let form = "\u0631\u0627\u06CC\u0627\u0646\u0647";
  if (/Android/i.test(ua)) {
    osName = "Android";
    form = "\u0645\u0648\u0628\u0627\u06CC\u0644";
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    osName = "iOS";
    form = /iPad/i.test(ua) ? "\u062A\u0628\u0644\u062A" : "\u0645\u0648\u0628\u0627\u06CC\u0644";
  } else if (/Windows/i.test(ua)) {
    osName = "Windows";
  } else if (/Mac OS X|Macintosh/i.test(ua)) {
    osName = "macOS";
  } else if (/Linux/i.test(ua)) {
    osName = "Linux";
  }
  let browser = "\u0645\u0631\u0648\u0631\u06AF\u0631";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";
  return `${browser} \u2022 ${osName} (${form})`;
}
function toPersianDigitsServer(n) {
  if (n === null || n === void 0) return "";
  const fa = ["\u06F0", "\u06F1", "\u06F2", "\u06F3", "\u06F4", "\u06F5", "\u06F6", "\u06F7", "\u06F8", "\u06F9"];
  return String(n).replace(/\d/g, (w) => fa[Number(w)]);
}
function formatPriceServer(price) {
  const num = Number(price) || 0;
  return num.toLocaleString("en-US");
}
function toEnglishDigitsServer(str) {
  if (!str) return "";
  const fa = ["\u06F0", "\u06F1", "\u06F2", "\u06F3", "\u06F4", "\u06F5", "\u06F6", "\u06F7", "\u06F8", "\u06F9"];
  const ar = ["\u0660", "\u0661", "\u0662", "\u0663", "\u0664", "\u0665", "\u0666", "\u0667", "\u0668", "\u0669"];
  let res = String(str);
  for (let i = 0; i < 10; i++) {
    res = res.replace(new RegExp(fa[i], "g"), String(i)).replace(new RegExp(ar[i], "g"), String(i));
  }
  return res;
}
function gregorianToJalaliServer(gy, gm, gd) {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = gy <= 1600 ? 0 : 979;
  const adjGy = gy - (gy <= 1600 ? 621 : 1600);
  const gy2 = gm > 2 ? adjGy + 1 : adjGy;
  let days = 365 * adjGy + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) - 80 + gd + g_d_m[gm - 1];
  jy += 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  jy += Math.floor((days - 1) / 365);
  if (days > 0) {
    days = (days - 1) % 365;
  }
  let jm;
  let jd;
  if (days < 186) {
    jm = 1 + Math.floor(days / 31);
    jd = 1 + days % 31;
  } else {
    jm = 7 + Math.floor((days - 186) / 30);
    jd = 1 + (days - 186) % 30;
  }
  return [jy, jm, jd];
}
function jalaliToGregorianServer(jy, jm, jd) {
  let gy, gm, gd, days;
  jy += 1595;
  days = -355668 + 365 * jy + Math.floor(jy / 33) * 8 + Math.floor((jy % 33 + 3) / 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  gd = days + 1;
  const sal_a = [0, 31, gy % 4 === 0 && gy % 100 !== 0 || gy % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  for (gm = 0; gm < 13 && gd > sal_a[gm]; gm++) gd -= sal_a[gm];
  return [gy, gm, gd];
}
function getTehranJalaliDateTime(date = /* @__PURE__ */ new Date()) {
  const pad = (n) => n < 10 ? `0${n}` : `${n}`;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Tehran",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    }).formatToParts(date);
    const getPart = (t) => Number(parts.find((p) => p.type === t)?.value || 0);
    const gy = getPart("year") || date.getFullYear();
    const gm = getPart("month") || date.getMonth() + 1;
    const gd = getPart("day") || date.getDate();
    const hh = getPart("hour") % 24;
    const mm = getPart("minute");
    const ss = getPart("second");
    const [jy, jm, jd] = gregorianToJalaliServer(gy, gm, gd);
    const dateOnly = `${jy}/${pad(jm)}/${pad(jd)}`;
    const time = `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
    return { dateOnly, time, timestamp: `${dateOnly} - ${time}`, createdAtMs: date.getTime() };
  } catch {
    const [jy, jm, jd] = gregorianToJalaliServer(date.getFullYear(), date.getMonth() + 1, date.getDate());
    const dateOnly = `${jy}/${pad(jm)}/${pad(jd)}`;
    const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    return { dateOnly, time, timestamp: `${dateOnly} - ${time}`, createdAtMs: date.getTime() };
  }
}
function normalizeJalaliDateServer(raw) {
  if (!raw) return "";
  const clean = toEnglishDigitsServer(String(raw)).replace(/[^\d/]/g, "").trim();
  const parts = clean.split("/").map(Number);
  if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
    let jy = parts[0];
    if (jy < 100) jy += 1400;
    const pad = (n) => n < 10 ? `0${n}` : `${n}`;
    return `${jy}/${pad(parts[1])}/${pad(parts[2])}`;
  }
  return clean;
}
function calculateInvoiceDaysAgeServer(inv) {
  const now = /* @__PURE__ */ new Date();
  if (inv.date) {
    try {
      const clean = toEnglishDigitsServer(inv.date).replace(/[^\d/]/g, "").trim();
      const parts = clean.split("/").map(Number);
      if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
        let jy = parts[0];
        if (jy < 100) jy += 1400;
        const [gy, gm, gd] = jalaliToGregorianServer(jy, parts[1], parts[2]);
        const d = new Date(gy, gm - 1, gd);
        const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const invMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        const diffDays = Math.round((todayMidnight - invMidnight) / (1e3 * 60 * 60 * 24));
        if (diffDays >= 0) return diffDays;
      }
    } catch {
    }
  }
  if (inv.createdAt) {
    const c = new Date(inv.createdAt);
    if (!isNaN(c.getTime())) {
      const diffMs = now.getTime() - c.getTime();
      return Math.max(0, Math.round(diffMs / (1e3 * 60 * 60 * 24)));
    }
  }
  return 0;
}
function calculateDaysUntilJalaliDueServer(dueDateRaw, todayJalaliOverride) {
  const normDue = normalizeJalaliDateServer(dueDateRaw);
  if (!normDue) return null;
  const dueParts = normDue.split("/").map(Number);
  if (dueParts.length !== 3 || !dueParts[0] || !dueParts[1] || !dueParts[2]) return null;
  const todayStr = todayJalaliOverride || getTehranJalaliDateTime().dateOnly;
  const todayParts = normalizeJalaliDateServer(todayStr).split("/").map(Number);
  if (todayParts.length !== 3 || !todayParts[0] || !todayParts[1] || !todayParts[2]) return null;
  try {
    const [dgy, dgm, dgd] = jalaliToGregorianServer(dueParts[0], dueParts[1], dueParts[2]);
    const [tgy, tgm, tgd] = jalaliToGregorianServer(todayParts[0], todayParts[1], todayParts[2]);
    const dueUtc = Date.UTC(dgy, dgm - 1, dgd);
    const todayUtc = Date.UTC(tgy, tgm - 1, tgd);
    if (!Number.isFinite(dueUtc) || !Number.isFinite(todayUtc)) return null;
    return Math.round((dueUtc - todayUtc) / (1e3 * 60 * 60 * 24));
  } catch {
    return null;
  }
}
function isServiceItemServer(item, products) {
  if (!item) return false;
  if (item.isService === true || item.itemType === "service") return true;
  if (typeof item.id === "string" && (item.id.startsWith("service-") || item.id.startsWith("pur-srv-"))) {
    return true;
  }
  const rawCode = String(item.productCode || item.code || "").trim().toUpperCase();
  if (rawCode.startsWith("SRV")) return true;
  if (item.productId === "" || item.productId === void 0 || item.productId === null || typeof item.productId === "string" && (item.productId.startsWith("service-") || item.productId.startsWith("srv-"))) {
    return true;
  }
  if (Array.isArray(products) && products.length > 0 && item.productId) {
    const prod = products.find(
      (p) => p?.id === item.productId || p?.code && item.productCode && String(p.code).trim() === String(item.productCode).trim()
    );
    if (prod) {
      if (prod.isService === true || prod.type === "service") return true;
      const cat = String(prod.category || "").trim().toLowerCase();
      if (cat === "\u062E\u062F\u0645\u0627\u062A" || cat.includes("\u062E\u062F\u0645\u0627\u062A") || cat === "service" || cat === "services") {
        return true;
      }
    }
  }
  return false;
}
function hasPhysicalGoodsServer(invoice, products) {
  if (!invoice || !Array.isArray(invoice.items) || invoice.items.length === 0) return false;
  return invoice.items.some((it) => !isServiceItemServer(it, products));
}
function extractExitSeqServer(raw) {
  if (!raw) return 0;
  const normalized = normalizePersianDigitsServer(String(raw)).trim();
  const matches = normalized.match(/\d+/g);
  if (!matches || matches.length === 0) return 0;
  const lastNum = parseInt(matches[matches.length - 1], 10);
  return Number.isFinite(lastNum) && lastNum < 9999999 ? lastNum : 0;
}
function reconcileServerExitSlips(rawInvoices, rawProducts, rawExitLogs, deletedIds) {
  const invoicesList = Array.isArray(rawInvoices) ? rawInvoices : [];
  const productsList = Array.isArray(rawProducts) ? rawProducts : [];
  const nextLogs = rawExitLogs && typeof rawExitLogs === "object" && !Array.isArray(rawExitLogs) ? { ...rawExitLogs } : {};
  let maxSeq = 1e3;
  for (const log of Object.values(nextLogs)) {
    const seq = extractExitSeqServer(log?.slipNumber);
    if (seq > maxSeq) maxSeq = seq;
  }
  for (const inv of invoicesList) {
    const seq = extractExitSeqServer(inv?.exitSlip?.slipNumber);
    if (seq > maxSeq) maxSeq = seq;
  }
  if (maxSeq === 1e3) {
    for (const inv of invoicesList) {
      if (inv && !inv.isProforma && (!deletedIds || !deletedIds.has(inv.id)) && hasPhysicalGoodsServer(inv, productsList)) {
        const seq = extractExitSeqServer(inv.invoiceNumber);
        if (seq > maxSeq) maxSeq = seq;
      }
    }
  }
  const activePhysicalIds = /* @__PURE__ */ new Set();
  const nextInvoices = invoicesList.map((inv) => {
    if (!inv || !inv.id) return inv;
    const isDeleted = Boolean(deletedIds && deletedIds.has(inv.id));
    if (isDeleted || inv.isProforma || !hasPhysicalGoodsServer(inv, productsList)) {
      if (nextLogs[inv.id]) {
        delete nextLogs[inv.id];
      }
      if (inv.exitSlip) {
        const { exitSlip: _removed, ...restInv } = inv;
        return restInv;
      }
      return inv;
    }
    activePhysicalIds.add(inv.id);
    const existingLog = nextLogs[inv.id] && typeof nextLogs[inv.id] === "object" ? nextLogs[inv.id] : null;
    const invSlip = inv.exitSlip && typeof inv.exitSlip === "object" ? inv.exitSlip : null;
    let slipNumber = existingLog?.slipNumber || invSlip?.slipNumber || "";
    if (!slipNumber) {
      maxSeq += 1;
      slipNumber = `EXT-${maxSeq}`;
    }
    const mergedSlip = {
      ...invSlip || {},
      ...existingLog || {},
      invoiceId: inv.id,
      slipNumber,
      printCount: existingLog?.printCount ?? invSlip?.printCount ?? 0,
      history: Array.isArray(existingLog?.history) ? existingLog.history : Array.isArray(invSlip?.history) ? invSlip.history : []
    };
    nextLogs[inv.id] = mergedSlip;
    return {
      ...inv,
      exitSlip: mergedSlip
    };
  });
  for (const logInvId of Object.keys(nextLogs)) {
    if (!activePhysicalIds.has(logInvId)) {
      delete nextLogs[logInvId];
    }
  }
  return { invoices: nextInvoices, exitSlipLogs: nextLogs };
}
function sanitizeTelegramBotToken(rawToken) {
  if (!rawToken) return "";
  let token = String(rawToken).trim();
  token = token.replace(/[\u200B-\u200D\uFEFF\u0000-\u001F]/g, "").trim();
  const persianDigits = "\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669";
  token = token.replace(/[۰-۹٠-٩]/g, (ch) => {
    const idx = persianDigits.indexOf(ch);
    return idx !== -1 ? String(idx % 10) : ch;
  });
  token = token.replace(/^["'`]+|["'`]+$/g, "").trim();
  token = token.replace(/^https?:\/\/[^/]+\/bot/i, "");
  token = token.replace(/\/.*$/, "").trim();
  if (/^bot\d+:/i.test(token)) {
    token = token.replace(/^bot/i, "");
  }
  return token.trim();
}
function isPrivateOrMetadataIp(rawIp) {
  const cleaned = String(rawIp || "").trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (!cleaned) return true;
  let ipv4Candidate = cleaned;
  if (cleaned.startsWith("::ffff:")) {
    const mapped = cleaned.slice(7);
    if (mapped.includes(".")) {
      ipv4Candidate = mapped;
    } else {
      const hexParts = mapped.split(":");
      if (hexParts.length !== 2) return true;
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isFinite(hi) || !Number.isFinite(lo) || hi < 0 || hi > 65535 || lo < 0 || lo > 65535) {
        return true;
      }
      ipv4Candidate = `${hi >> 8 & 255}.${hi & 255}.${lo >> 8 & 255}.${lo & 255}`;
    }
  }
  if (ipv4Candidate === "0.0.0.0" || ipv4Candidate === "::1" || ipv4Candidate === "::") {
    return true;
  }
  if (ipv4Candidate.startsWith("64:ff9b:") || ipv4Candidate.startsWith("fe8") || ipv4Candidate.startsWith("fe9") || ipv4Candidate.startsWith("fea") || ipv4Candidate.startsWith("feb") || ipv4Candidate.startsWith("fc") || ipv4Candidate.startsWith("fd") || ipv4Candidate.startsWith("ff")) {
    return true;
  }
  const v4 = ipv4Candidate.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const octets = [Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4])];
    if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return true;
    const [a, b] = octets;
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  return import_net2.default.isIP(ipv4Candidate) !== 6;
}
function isPrivateOrMetadataHost(rawHostname) {
  const host = String(rawHostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  const ipv4Mapped = host.startsWith("::ffff:") ? host.slice(7) : host;
  if (ipv4Mapped === "localhost" || ipv4Mapped.endsWith(".localhost") || ipv4Mapped === "metadata.google.internal" || ipv4Mapped === "metadata" || ipv4Mapped.endsWith(".internal") || ipv4Mapped.endsWith(".local")) {
    return true;
  }
  if (import_net2.default.isIP(host) !== 0 || import_net2.default.isIP(ipv4Mapped) !== 0) {
    return isPrivateOrMetadataIp(host);
  }
  if (/^(\d+|0x[0-9a-f]+)(\.(\d+|0x[0-9a-f]+))*$/i.test(ipv4Mapped)) {
    return true;
  }
  return false;
}
function assertSafeOutboundUrl(rawUrl, opts) {
  const trimmed = String(rawUrl || "").trim();
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("\u0622\u062F\u0631\u0633 URL \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
  }
  const allowedProtocols = opts?.allowLocalProxy ? ["http:", "https:", "socks:", "socks4:", "socks4a:", "socks5:", "socks5h:"] : ["http:", "https:"];
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new Error(`\u067E\u0631\u0648\u062A\u06A9\u0644 ${parsed.protocol} \u0628\u0631\u0627\u06CC \u0627\u0631\u062A\u0628\u0627\u0637 \u062E\u0631\u0648\u062C\u06CC \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.`);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const mappedHost = host.startsWith("::ffff:") ? host.slice(7) : host;
  if (mappedHost === "metadata.google.internal" || mappedHost === "metadata" || mappedHost.startsWith("169.254.")) {
    throw new Error("\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0622\u062F\u0631\u0633\u200C\u0647\u0627\u06CC \u0645\u062A\u0627\u062F\u06CC\u062A\u0627\u06CC \u0634\u0628\u06A9\u0647 \u0645\u0633\u062F\u0648\u062F \u0627\u0633\u062A.");
  }
  if (!opts?.allowLocalProxy && process.env.ALLOW_PRIVATE_API_URLS !== "true" && isPrivateOrMetadataHost(host)) {
    throw new Error("\u0622\u062F\u0631\u0633\u200C\u0647\u0627\u06CC \u0634\u0628\u06A9\u0647 \u062F\u0627\u062E\u0644\u06CC \u06CC\u0627 \u0644\u0648\u06A9\u0627\u0644 \u0628\u0631\u0627\u06CC API \u062E\u0631\u0648\u062C\u06CC \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A\u0646\u062F.");
  }
  return trimmed;
}
async function assertSafeOutboundUrlResolved(rawUrl, opts) {
  const safeUrl = assertSafeOutboundUrl(rawUrl, opts);
  if (opts?.allowLocalProxy || process.env.ALLOW_PRIVATE_API_URLS === "true") {
    return safeUrl;
  }
  const parsed = new URL(safeUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const isLiteralIp = import_net2.default.isIP(host) !== 0;
  if (!isLiteralIp) {
    let records;
    try {
      records = await import_dns2.default.promises.lookup(host, { all: true });
    } catch {
      throw new Error("\u0627\u0645\u06A9\u0627\u0646 \u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC \u0622\u062F\u0631\u0633 \u062F\u0627\u0645\u0646\u0647 \u0645\u0642\u0635\u062F \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.");
    }
    if (!records || records.length === 0) {
      throw new Error("\u0627\u0645\u06A9\u0627\u0646 \u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC \u0622\u062F\u0631\u0633 \u062F\u0627\u0645\u0646\u0647 \u0645\u0642\u0635\u062F \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.");
    }
    for (const rec of records) {
      if (isPrivateOrMetadataIp(rec.address)) {
        throw new Error("\u062F\u0627\u0645\u0646\u0647 \u0645\u0642\u0635\u062F \u0628\u0647 \u0622\u062F\u0631\u0633 \u0634\u0628\u06A9\u0647 \u062F\u0627\u062E\u0644\u06CC \u06CC\u0627 \u0645\u0633\u062F\u0648\u062F\u0634\u062F\u0647 \u0627\u0634\u0627\u0631\u0647 \u062F\u0627\u0631\u062F.");
      }
    }
  }
  return safeUrl;
}
async function getTelegramDispatcher(proxyUrl) {
  const proxy = (proxyUrl || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY || process.env.TELEGRAM_PROXY_URL || "").trim();
  if (!proxy) return void 0;
  try {
    const safeProxy = assertSafeOutboundUrl(proxy, { allowLocalProxy: true });
    const undiciMod = await import("undici");
    const ProxyAgentClass = undiciMod.ProxyAgent || undiciMod.default?.ProxyAgent;
    if (ProxyAgentClass) {
      return new ProxyAgentClass(safeProxy);
    }
    return void 0;
  } catch (err) {
    console.warn("[Telegram API] Failed to initialize ProxyAgent for proxy:", proxy, err);
    return void 0;
  }
}
async function serializeFormDataForHttps(formData) {
  const boundary = `----ManaBotForm${import_crypto2.default.randomBytes(12).toString("hex")}`;
  const chunks = [];
  const escapeDisposition = (v) => v.replace(/["\r\n]/g, "_");
  for (const [key, value] of formData.entries()) {
    chunks.push(Buffer.from(`--${boundary}\r
`, "utf-8"));
    if (typeof value === "string") {
      chunks.push(Buffer.from(`Content-Disposition: form-data; name="${escapeDisposition(key)}"\r
\r
`, "utf-8"));
      chunks.push(Buffer.from(value, "utf-8"));
      chunks.push(Buffer.from("\r\n", "utf-8"));
    } else {
      const fileObj = value;
      const fname = escapeDisposition(fileObj.name || "file.bin");
      const mime = fileObj.type || "application/octet-stream";
      const arrBuf = await fileObj.arrayBuffer();
      chunks.push(
        Buffer.from(
          `Content-Disposition: form-data; name="${escapeDisposition(key)}"; filename="${fname}"\r
Content-Type: ${mime}\r
\r
`,
          "utf-8"
        )
      );
      chunks.push(Buffer.from(arrBuf));
      chunks.push(Buffer.from("\r\n", "utf-8"));
    }
  }
  chunks.push(Buffer.from(`--${boundary}--\r
`, "utf-8"));
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(chunks)
  };
}
function formatTelegramErrorMessage(status, rawDesc) {
  const desc = String(rawDesc || "").trim();
  const lower = desc.toLowerCase();
  if (status === 401 || lower.includes("unauthorized")) {
    return "\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A (\u06A9\u062F \u06F4\u06F0\u06F1). \u0644\u0637\u0641\u0627\u064B \u062A\u0648\u06A9\u0646 \u0631\u0627 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0628\u0631\u0631\u0633\u06CC \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F.";
  }
  if (lower.includes("chat not found")) {
    return "\u0634\u0646\u0627\u0633\u0647 \u0686\u062A \u06CC\u0627 \u06A9\u0627\u0646\u0627\u0644 \u062A\u0644\u06AF\u0631\u0627\u0645 (Chat ID) \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0645\u0637\u0645\u0626\u0646 \u0634\u0648\u06CC\u062F \u0631\u0628\u0627\u062A \u0628\u0647 \u06AF\u0631\u0648\u0647/\u06A9\u0627\u0646\u0627\u0644 \u0627\u0636\u0627\u0641\u0647 \u0634\u062F\u0647 \u0648 Chat ID \u0635\u062D\u06CC\u062D \u0627\u0633\u062A.";
  }
  if (lower.includes("bot was kicked") || lower.includes("bot is not a member")) {
    return "\u0631\u0628\u0627\u062A \u0627\u0632 \u06AF\u0631\u0648\u0647 \u06CC\u0627 \u06A9\u0627\u0646\u0627\u0644 \u062A\u0644\u06AF\u0631\u0627\u0645 \u062D\u0630\u0641 \u0634\u062F\u0647 \u0627\u0633\u062A \u06CC\u0627 \u0639\u0636\u0648 \u0622\u0646 \u0646\u06CC\u0633\u062A.";
  }
  if (lower.includes("not enough rights") || lower.includes("have no rights")) {
    return "\u0631\u0628\u0627\u062A \u062F\u0633\u062A\u0631\u0633\u06CC \u0627\u0631\u0633\u0627\u0644 \u0641\u0627\u06CC\u0644/\u067E\u06CC\u0627\u0645 \u062F\u0631 \u0627\u06CC\u0646 \u06A9\u0627\u0646\u0627\u0644 \u06CC\u0627 \u06AF\u0631\u0648\u0647 \u0631\u0627 \u0646\u062F\u0627\u0631\u062F (\u0644\u0637\u0641\u0627\u064B \u0631\u0628\u0627\u062A \u0631\u0627 \u0627\u062F\u0645\u06CC\u0646 \u06A9\u0646\u06CC\u062F).";
  }
  if (status === 413 || lower.includes("file is too big") || lower.includes("request entity too large")) {
    return "\u062D\u062C\u0645 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u06CC\u0634\u062A\u0631 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u062A\u0644\u06AF\u0631\u0627\u0645 (\u06F5\u06F0 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A) \u0627\u0633\u062A.";
  }
  if (lower.includes("too many requests")) {
    return "\u062A\u0639\u062F\u0627\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A\u061B \u0644\u0637\u0641\u0627\u064B \u0686\u0646\u062F \u062B\u0627\u0646\u06CC\u0647 \u062F\u06CC\u06AF\u0631 \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F.";
  }
  return desc || "\u0627\u0631\u0633\u0627\u0644 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0628\u0627 \u062E\u0637\u0627 \u0645\u0648\u0627\u062C\u0647 \u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0631\u0628\u0627\u062A \u0648 \u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0686\u062A \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F.";
}
function httpsTelegramFallback(urlStr, options) {
  return new Promise((resolve, reject) => {
    try {
      const parsed = new URL(urlStr);
      const payloadBuf = options.rawBody ? options.rawBody : options.body ? Buffer.from(JSON.stringify(options.body), "utf-8") : void 0;
      const headers = {
        Host: parsed.host,
        Accept: "application/json",
        Connection: "close"
      };
      if (payloadBuf) {
        headers["Content-Type"] = options.contentType || "application/json";
        headers["Content-Length"] = String(payloadBuf.length);
      }
      const reqOptions = {
        protocol: parsed.protocol,
        hostname: options.directIp || parsed.hostname,
        port: parsed.port || 443,
        path: parsed.pathname + parsed.search,
        method: options.method,
        headers,
        family: 4,
        servername: parsed.hostname,
        timeout: options.timeoutMs
      };
      const req = import_https.default.request(reqOptions, (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        res.on("end", () => {
          try {
            const rawText = Buffer.concat(chunks).toString("utf-8");
            const data = JSON.parse(rawText);
            const status = res.statusCode || 500;
            resolve({ ok: status >= 200 && status < 300, status, data });
          } catch (parseErr) {
            reject(parseErr);
          }
        });
      });
      req.on("timeout", () => {
        req.destroy(new Error("Telegram HTTPS fallback timeout"));
      });
      req.on("error", (err) => {
        reject(err);
      });
      if (payloadBuf) {
        req.write(payloadBuf);
      }
      req.end();
    } catch (err) {
      reject(err);
    }
  });
}
function downloadBufferWithHttpsFallback(targetUrl, maxBytes, label, directIp) {
  return new Promise((resolve, reject) => {
    try {
      const parsed = new URL(targetUrl);
      const req = import_https.default.request(
        {
          protocol: parsed.protocol,
          hostname: directIp || parsed.hostname,
          port: parsed.port || 443,
          path: parsed.pathname + parsed.search,
          method: "GET",
          headers: {
            Host: parsed.host,
            Connection: "close"
          },
          family: 4,
          servername: parsed.hostname,
          timeout: 3e4
        },
        (resp) => {
          const chunks = [];
          let totalLen = 0;
          resp.on("data", (chunk) => {
            const b = Buffer.from(chunk);
            totalLen += b.length;
            if (totalLen > maxBytes + 1024) {
              req.destroy(new Error(`\u062D\u062C\u0645 ${label} \u0628\u06CC\u0634 \u0627\u0632 ${Math.round(maxBytes / (1024 * 1024))} \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A \u0627\u0633\u062A.`));
              return;
            }
            chunks.push(b);
          });
          resp.on("end", () => {
            const status = resp.statusCode || 500;
            resolve({
              ok: status >= 200 && status < 300,
              status,
              buffer: Buffer.concat(chunks)
            });
          });
        }
      );
      req.on("timeout", () => req.destroy(new Error(`\u062F\u0627\u0646\u0644\u0648\u062F ${label} \u0627\u0632 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0645\u0646\u0642\u0636\u06CC \u0634\u062F (Timeout).`)));
      req.on("error", reject);
      req.end();
    } catch (e) {
      reject(e);
    }
  });
}

// server/audit.ts
var import_crypto3 = __toESM(require("crypto"), 1);
var MAX_ACTIVITY_LOGS = 2e3;
function inferActivitySeverityServer(actionType, category) {
  const act = String(actionType || "").toLowerCase();
  const cat = String(category || "").toLowerCase();
  if (act.includes("delete") || act.includes("restore") || act.includes("clear_logs") || act.includes("import_sql") || act.includes("lockout") || act.includes("recovery_reset") || act.includes("return")) {
    return "critical";
  }
  if (act.includes("failed_login") || act.includes("edit") || act.includes("update") || act.includes("adjust") || act.includes("recovery_request") || act.includes("share_link") || act.includes("prune") || cat === "settings" || cat === "users") {
    return "warning";
  }
  return "info";
}
function isLegacyDemoSeedLog(log) {
  if (!log || typeof log !== "object") return false;
  const id = String(log.id || "");
  if (!["log-1", "log-2", "log-3", "log-4"].includes(id)) return false;
  const details = String(log.details || "");
  return details.includes("\u0634\u0645\u0627\u0631\u0647 INV-1001 \u0628\u0631\u0627\u06CC \u0645\u0634\u062A\u0631\u06CC \u0634\u0631\u06A9\u062A \u0641\u0646\u0627\u0648\u0631\u0627\u0646") || details.includes("REC-1001 \u0645\u0631\u0628\u0648\u0637 \u0628\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F PUR-1001") || details.includes("\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0645\u062F\u06CC\u0631 \u0627\u0631\u0634\u062F") || details.includes("\u06A9\u0633\u0631 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0645\u0648\u062C\u0648\u062F\u06CC \u0627\u0646\u0628\u0627\u0631 \u0647\u0646\u06AF\u0627\u0645 \u0635\u062F\u0648\u0631 \u0641\u0627\u06A9\u062A\u0648\u0631");
}
function normalizeLogMetadata(rawMeta) {
  if (!rawMeta || typeof rawMeta !== "object" || Array.isArray(rawMeta)) return void 0;
  const cleaned = {};
  let count = 0;
  for (const [k, v] of Object.entries(rawMeta)) {
    if (count >= 16) break;
    const key = String(k || "").trim().slice(0, 60);
    if (!key) continue;
    if (v === null) {
      cleaned[key] = null;
      count++;
    } else if (typeof v === "string") {
      cleaned[key] = v.slice(0, 300);
      count++;
    } else if (typeof v === "number" || typeof v === "boolean") {
      cleaned[key] = v;
      count++;
    }
  }
  return count > 0 ? cleaned : void 0;
}
function computeLogSortMs(log) {
  if (typeof log?.createdAtMs === "number" && Number.isFinite(log.createdAtMs) && log.createdAtMs > 0) {
    return log.createdAtMs;
  }
  const idMatch = String(log?.id || "").match(/^log-(\d{12,15})(?:-|$)/);
  if (idMatch) {
    return Number(idMatch[1]);
  }
  const ts = normalizePersianDigitsServer(String(log?.timestamp || log?.dateOnly || ""));
  const match = ts.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\D+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (match) {
    const [gy, gm, gd] = jalaliToGregorianServer(Number(match[1]), Number(match[2]), Number(match[3]));
    const hh = Number(match[4] || 0);
    const mm = Number(match[5] || 0);
    const ss = Number(match[6] || 0);
    return Date.UTC(gy, gm - 1, gd, hh, mm, ss) - 3.5 * 3600 * 1e3;
  }
  return 0;
}
function mergeActivityLogs(existingArr, incomingArr, maxItems = MAX_ACTIVITY_LOGS) {
  const map = /* @__PURE__ */ new Map();
  const addItems = (arr) => {
    if (!Array.isArray(arr)) return;
    for (const raw of arr) {
      if (!raw || typeof raw !== "object" || !raw.id || isLegacyDemoSeedLog(raw)) continue;
      const id = String(raw.id);
      const prev = map.get(id);
      const normalized = {
        ...raw,
        id,
        severity: raw.severity || inferActivitySeverityServer(raw.actionType, raw.category),
        ...typeof raw.createdAtMs === "number" && Number.isFinite(raw.createdAtMs) ? { createdAtMs: raw.createdAtMs } : {}
      };
      if (!prev) {
        map.set(id, normalized);
      } else if (prev.source === "server") {
        map.set(id, { ...prev });
      } else {
        map.set(id, {
          ...prev,
          ...normalized,
          ipAddress: prev.ipAddress || normalized.ipAddress,
          source: normalized.source === "server" ? "server" : normalized.source || prev.source,
          createdAtMs: prev.createdAtMs || normalized.createdAtMs
        });
      }
    }
  };
  addItems(existingArr);
  addItems(incomingArr);
  return Array.from(map.values()).sort((a, b) => computeLogSortMs(b) - computeLogSortMs(a)).slice(0, maxItems);
}
function buildServerLogEntry(req, params) {
  const dt = getTehranJalaliDateTime();
  return {
    id: `log-${dt.createdAtMs}-${import_crypto3.default.randomBytes(3).toString("hex")}`,
    userId: params.userId || "system",
    userName: params.userName || "\u0633\u06CC\u0633\u062A\u0645",
    userRole: params.userRole || "system",
    userRoleTitle: params.userRoleTitle,
    category: params.category,
    actionType: params.actionType,
    actionTitle: String(params.actionTitle || "").slice(0, 140),
    details: String(params.details || "").slice(0, 800),
    timestamp: dt.timestamp,
    dateOnly: dt.dateOnly,
    createdAtMs: dt.createdAtMs,
    severity: params.severity || inferActivitySeverityServer(params.actionType, params.category),
    source: params.source || "server",
    ipAddress: getRequestClientIp(req),
    deviceInfo: params.deviceInfo || parseUserAgentSummary(req),
    ...params.entityType ? { entityType: params.entityType } : {},
    ...params.entityId ? { entityId: params.entityId } : {},
    ...params.entityLabel ? { entityLabel: params.entityLabel } : {},
    ...params.metadata ? { metadata: normalizeLogMetadata(params.metadata) } : {}
  };
}
function appendLogToDbObject(dbObj, req, params) {
  const entry = buildServerLogEntry(req, params);
  dbObj.activityLogs = mergeActivityLogs([entry], dbObj.activityLogs);
  return entry;
}

// server/security.ts
var apiGeneralLimiter = (0, import_express_rate_limit.default)({
  windowMs: 60 * 1e3,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    message: "\u062A\u0639\u062F\u0627\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u06A9\u0645\u06CC \u0635\u0628\u0631 \u06A9\u0631\u062F\u0647 \u0648 \u0645\u062C\u062F\u062F\u0627\u064B \u062A\u0644\u0627\u0634 \u0646\u0645\u0627\u06CC\u06CC\u062F."
  }
});
var dbWriteLimiter = (0, import_express_rate_limit.default)({
  windowMs: 60 * 1e3,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    message: "\u0646\u0631\u062E \u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0641\u0631\u0627\u062A\u0631 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0686\u0646\u062F \u0644\u062D\u0638\u0647 \u0635\u0628\u0631 \u0646\u0645\u0627\u06CC\u06CC\u062F."
  }
});
var activityLogWriteLimiter = (0, import_express_rate_limit.default)({
  windowMs: 60 * 1e3,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    message: "\u062A\u0639\u062F\u0627\u062F \u062B\u0628\u062A \u06AF\u0632\u0627\u0631\u0634 \u0631\u0648\u06CC\u062F\u0627\u062F \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u06CC\u06A9 \u062F\u0642\u06CC\u0642\u0647 \u0635\u0628\u0631 \u0646\u0645\u0627\u06CC\u06CC\u062F."
  }
});
var telegramWebhookLimiter = (0, import_express_rate_limit.default)({
  windowMs: 60 * 1e3,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: { ok: false }
});
var authLoginLimiter = (0, import_express_rate_limit.default)({
  windowMs: 60 * 1e3,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    message: "\u062A\u0639\u062F\u0627\u062F \u062A\u0644\u0627\u0634\u200C\u0647\u0627\u06CC \u0648\u0631\u0648\u062F \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u06CC\u06A9 \u062F\u0642\u06CC\u0642\u0647 \u0635\u0628\u0631 \u0646\u0645\u0627\u06CC\u06CC\u062F."
  }
});
var publicInvoiceFetchLimiter = (0, import_express_rate_limit.default)({
  windowMs: 60 * 1e3,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    code: "RATE_LIMITED",
    message: "\u062A\u0639\u062F\u0627\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u0645\u0634\u0627\u0647\u062F\u0647 \u0644\u06CC\u0646\u06A9 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u06CC\u06A9 \u062F\u0642\u06CC\u0642\u0647 \u0635\u0628\u0631 \u0646\u0645\u0627\u06CC\u06CC\u062F."
  }
});
var publicInvoicePinLimiter = (0, import_express_rate_limit.default)({
  windowMs: 5 * 60 * 1e3,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  keyGenerator: (req) => `${req.ip || "unknown"}:${String(req.params?.token || "")}`,
  message: {
    success: false,
    code: "PIN_RATE_LIMITED",
    pinRequired: true,
    message: "\u062A\u0639\u062F\u0627\u062F \u062A\u0644\u0627\u0634\u200C\u0647\u0627\u06CC \u0627\u0634\u062A\u0628\u0627\u0647 \u0628\u0631\u0627\u06CC \u0648\u0627\u0631\u062F \u06A9\u0631\u062F\u0646 \u067E\u06CC\u0646\u200C\u06A9\u062F \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u06F5 \u062F\u0642\u06CC\u0642\u0647 \u062F\u06CC\u06AF\u0631 \u0645\u062C\u062F\u062F\u0627\u064B \u062A\u0644\u0627\u0634 \u0646\u0645\u0627\u06CC\u06CC\u062F."
  }
});
var SESSION_COOKIE_NAME = "mana_session";
var SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1e3;
var SESSION_SECRET_FILE = import_path3.default.join(DATA_DIR, ".session_secret");
function loadOrCreateSessionSecret() {
  const envSecret = (process.env.SESSION_SECRET || "").trim();
  if (envSecret.length >= 16) return envSecret;
  try {
    if (import_fs3.default.existsSync(SESSION_SECRET_FILE)) {
      const existing = import_fs3.default.readFileSync(SESSION_SECRET_FILE, "utf-8").trim();
      if (existing.length >= 32) return existing;
    }
    const generated = import_crypto4.default.randomBytes(32).toString("hex");
    import_fs3.default.writeFileSync(SESSION_SECRET_FILE, generated, { encoding: "utf-8", mode: 384 });
    return generated;
  } catch {
    return import_crypto4.default.randomBytes(32).toString("hex");
  }
}
var SESSION_SECRET = loadOrCreateSessionSecret();
function isHashedSecret(val) {
  return typeof val === "string" && val.startsWith("scrypt$") && val.split("$").length === 3;
}
function hashSecret(plain) {
  const clean = String(plain || "").trim();
  if (!clean) return "";
  if (isHashedSecret(clean)) return clean;
  const salt = import_crypto4.default.randomBytes(16).toString("hex");
  const derived = import_crypto4.default.scryptSync(clean, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}
function verifySecret(plain, stored) {
  const candidate = String(plain || "").trim();
  const target = String(stored || "").trim();
  if (!candidate || !target) return false;
  if (isHashedSecret(target)) {
    const parts = target.split("$");
    const salt = parts[1];
    const hashHex = parts[2];
    if (!salt || !hashHex) return false;
    try {
      const derived = import_crypto4.default.scryptSync(candidate, salt, 64);
      const storedBuf = Buffer.from(hashHex, "hex");
      if (derived.length !== storedBuf.length) return false;
      return import_crypto4.default.timingSafeEqual(derived, storedBuf);
    } catch {
      return false;
    }
  }
  const candBuf = Buffer.from(candidate, "utf-8");
  const targetBuf = Buffer.from(target, "utf-8");
  if (candBuf.length !== targetBuf.length) return false;
  return import_crypto4.default.timingSafeEqual(candBuf, targetBuf);
}
function ensureUsersPasswordsHashed(users) {
  if (!Array.isArray(users)) return { users: [], changed: false };
  let changed = false;
  const updated = users.map((u) => {
    if (!u || typeof u !== "object") return u;
    const clone = { ...u };
    const rawPass = typeof clone.password === "string" ? clone.password.trim() : "";
    const rawPin = typeof clone.pin === "string" ? clone.pin.trim() : "";
    if (rawPass && !isHashedSecret(rawPass)) {
      clone.password = hashSecret(rawPass);
      changed = true;
    } else if (!rawPass && rawPin) {
      clone.password = isHashedSecret(rawPin) ? rawPin : hashSecret(rawPin);
      changed = true;
    }
    if (rawPin && !isHashedSecret(rawPin)) {
      clone.pin = rawPin === rawPass && clone.password ? clone.password : hashSecret(rawPin);
      changed = true;
    }
    return clone;
  });
  return { users: updated, changed };
}
var DEFAULT_ROLE_PERMISSIONS_SERVER = {
  admin: {
    canCreateInvoice: true,
    canViewInvoices: true,
    canCreatePurchaseInvoice: true,
    canViewPurchaseInvoices: true,
    canSettleInvoices: true,
    canDeleteInvoice: true,
    canManageInventory: true,
    canManageCustomers: true,
    canViewPayments: true,
    canViewReports: true,
    canViewBuyPrices: true,
    canAccessAdmin: true,
    canManageUsers: true
  },
  supervisor: {
    canCreateInvoice: true,
    canViewInvoices: true,
    canCreatePurchaseInvoice: true,
    canViewPurchaseInvoices: true,
    canSettleInvoices: true,
    canDeleteInvoice: true,
    canManageInventory: true,
    canManageCustomers: true,
    canViewPayments: true,
    canViewReports: true,
    canViewBuyPrices: false,
    canAccessAdmin: false,
    canManageUsers: false
  },
  cashier: {
    canCreateInvoice: true,
    canViewInvoices: true,
    canCreatePurchaseInvoice: false,
    canViewPurchaseInvoices: false,
    canSettleInvoices: true,
    canDeleteInvoice: false,
    canManageInventory: false,
    canManageCustomers: true,
    canViewPayments: true,
    canViewReports: false,
    canViewBuyPrices: false,
    canAccessAdmin: false,
    canManageUsers: false
  },
  warehouse: {
    canCreateInvoice: false,
    canViewInvoices: false,
    canCreatePurchaseInvoice: false,
    canViewPurchaseInvoices: false,
    canSettleInvoices: false,
    canDeleteInvoice: false,
    canManageInventory: false,
    canManageCustomers: false,
    canViewPayments: false,
    canViewReports: false,
    canViewBuyPrices: false,
    canAccessAdmin: false,
    canManageUsers: false
  },
  accountant: {
    canCreateInvoice: false,
    canViewInvoices: true,
    canCreatePurchaseInvoice: false,
    canViewPurchaseInvoices: true,
    canSettleInvoices: false,
    canDeleteInvoice: false,
    canManageInventory: false,
    canManageCustomers: true,
    canViewPayments: true,
    canViewReports: true,
    canViewBuyPrices: true,
    canAccessAdmin: false,
    canManageUsers: false
  },
  custom: {
    canCreateInvoice: true,
    canViewInvoices: true,
    canCreatePurchaseInvoice: false,
    canViewPurchaseInvoices: true,
    canSettleInvoices: true,
    canDeleteInvoice: false,
    canManageInventory: false,
    canManageCustomers: false,
    canViewPayments: false,
    canViewReports: false,
    canViewBuyPrices: false,
    canAccessAdmin: false,
    canManageUsers: false
  }
};
function normalizeUserPermissionsServer(role, perms) {
  const safeRole = String(role || "custom");
  const defaults = DEFAULT_ROLE_PERMISSIONS_SERVER[safeRole] || DEFAULT_ROLE_PERMISSIONS_SERVER.custom;
  if (safeRole === "admin") {
    return { ...DEFAULT_ROLE_PERMISSIONS_SERVER.admin };
  }
  if (safeRole === "warehouse") {
    return { ...DEFAULT_ROLE_PERMISSIONS_SERVER.warehouse };
  }
  const p = perms && typeof perms === "object" ? perms : {};
  const isStrictAccountant = safeRole === "accountant";
  const isRestrictedFromBuyPrices = safeRole === "cashier";
  return {
    canCreateInvoice: isStrictAccountant ? false : Boolean(p.canCreateInvoice ?? defaults.canCreateInvoice),
    canViewInvoices: Boolean(p.canViewInvoices ?? defaults.canViewInvoices),
    canCreatePurchaseInvoice: isStrictAccountant ? false : Boolean(p.canCreatePurchaseInvoice ?? defaults.canCreatePurchaseInvoice),
    canViewPurchaseInvoices: Boolean(
      p.canViewPurchaseInvoices ?? defaults.canViewPurchaseInvoices ?? (p.canViewInvoices || p.canManageInventory)
    ),
    canSettleInvoices: isStrictAccountant ? false : Boolean(p.canSettleInvoices ?? defaults.canSettleInvoices ?? (p.canCreateInvoice || p.canViewReports)),
    canDeleteInvoice: isStrictAccountant ? false : Boolean(p.canDeleteInvoice ?? defaults.canDeleteInvoice),
    canManageInventory: isStrictAccountant ? false : Boolean(p.canManageInventory ?? defaults.canManageInventory),
    canManageCustomers: Boolean(p.canManageCustomers ?? defaults.canManageCustomers),
    canViewPayments: Boolean(
      p.canViewPayments ?? defaults.canViewPayments ?? (p.canManageCustomers || p.canViewReports || p.canSettleInvoices)
    ),
    canViewReports: Boolean(p.canViewReports ?? defaults.canViewReports),
    canViewBuyPrices: isRestrictedFromBuyPrices ? false : isStrictAccountant ? true : Boolean(p.canViewBuyPrices ?? defaults.canViewBuyPrices),
    canAccessAdmin: isStrictAccountant ? false : Boolean(p.canAccessAdmin ?? defaults.canAccessAdmin),
    canManageUsers: isStrictAccountant ? false : Boolean(p.canManageUsers ?? defaults.canManageUsers)
  };
}
function verifyUserPasswordServer(user, rawPassword) {
  const raw = String(rawPassword || "").trim();
  if (!user || !raw) return false;
  const normalized = normalizePersianDigitsServer(raw);
  const storedPass = user.password || user.pin;
  if (!storedPass) return false;
  if (verifySecret(raw, storedPass) || normalized !== raw && verifySecret(normalized, storedPass)) {
    return true;
  }
  if (user.pin && user.pin !== storedPass) {
    if (verifySecret(raw, user.pin) || normalized !== raw && verifySecret(normalized, user.pin)) {
      return true;
    }
  }
  return false;
}
function getSharePinEncryptionKey() {
  return import_crypto4.default.createHash("sha256").update(`${SESSION_SECRET}:share-pin-v1`).digest();
}
function encryptSharePinServer(plainPin) {
  const clean = String(plainPin || "").trim();
  if (!clean) return void 0;
  const iv = import_crypto4.default.randomBytes(12);
  const cipher = import_crypto4.default.createCipheriv("aes-256-gcm", getSharePinEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `encv1$${iv.toString("hex")}$${tag.toString("hex")}$${enc.toString("hex")}`;
}
function decryptSharePinServer(stored) {
  if (!stored || typeof stored !== "string" || !stored.startsWith("encv1$")) return void 0;
  const parts = stored.split("$");
  if (parts.length !== 4) return void 0;
  try {
    const iv = Buffer.from(parts[1], "hex");
    const tag = Buffer.from(parts[2], "hex");
    const enc = Buffer.from(parts[3], "hex");
    const decipher = import_crypto4.default.createDecipheriv("aes-256-gcm", getSharePinEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
  } catch {
    return void 0;
  }
}
function sealShareLinkServer(link, prevLink) {
  if (!link || typeof link !== "object") return link;
  const { pinHash: _ph, pinCodeEncrypted: _pce, pinCode: incomingRawPin, ...rest } = link;
  const result = { ...rest };
  if (incomingRawPin !== void 0) {
    const cleanPin = String(incomingRawPin || "").trim();
    if (cleanPin) {
      result.pinHash = hashSecret(cleanPin);
      result.pinCodeEncrypted = encryptSharePinServer(cleanPin);
      return result;
    }
    if (!result.pinRequired) {
      result.pinRequired = false;
      return result;
    }
  }
  if (prevLink && typeof prevLink === "object" && (!link.token || prevLink.token === link.token)) {
    if (prevLink.pinHash && prevLink.pinCodeEncrypted) {
      result.pinHash = prevLink.pinHash;
      result.pinCodeEncrypted = prevLink.pinCodeEncrypted;
      return result;
    } else if (typeof prevLink.pinCode === "string" && prevLink.pinCode.trim()) {
      const legacyPin = prevLink.pinCode.trim();
      result.pinHash = hashSecret(legacyPin);
      result.pinCodeEncrypted = encryptSharePinServer(legacyPin);
      return result;
    }
  }
  if (incomingRawPin !== void 0 && !String(incomingRawPin || "").trim()) {
    result.pinRequired = false;
  }
  return result;
}
function sanitizeShareLinkForClient(link, canViewPin) {
  if (!link || typeof link !== "object") return link;
  const { pinHash: _ph, pinCodeEncrypted, pinCode: legacyPin, ...safe } = link;
  if (canViewPin) {
    const recovered = decryptSharePinServer(pinCodeEncrypted) || (typeof legacyPin === "string" && legacyPin.trim() ? legacyPin.trim() : void 0);
    if (recovered) {
      return { ...safe, pinCode: recovered };
    }
  }
  return safe;
}
function computeSessionFingerprint(user) {
  const material = `${String(user?.password || "")}::${String(user?.pin || "")}`;
  return import_crypto4.default.createHmac("sha256", SESSION_SECRET).update(material).digest("hex").slice(0, 16);
}
function sanitizeUserForClient(u) {
  if (!u || typeof u !== "object") return u;
  const { password, pin, ...safe } = u;
  const normalizedPerms = normalizeUserPermissionsServer(safe.role, safe.permissions);
  return {
    ...safe,
    permissions: normalizedPerms,
    hasPassword: Boolean(password || pin),
    mustChangePassword: Boolean(safe.mustChangePassword)
  };
}
function isAdminUser(user) {
  return Boolean(user && (user.role === "admin" || user.permissions?.canAccessAdmin === true));
}
function isReadOnlyRoleUser(user) {
  return Boolean(user && user.role === "accountant");
}
function getSafeUserRoleTitleServer(u) {
  if (u?.roleTitle && String(u.roleTitle).trim()) return String(u.roleTitle).trim();
  switch (u?.role) {
    case "admin":
      return "\u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0633\u06CC\u0633\u062A\u0645";
    case "supervisor":
      return "\u0633\u0631\u067E\u0631\u0633\u062A \u0641\u0631\u0648\u0634 \u0648 \u0639\u0645\u0644\u06CC\u0627\u062A";
    case "cashier":
      return "\u0635\u0646\u062F\u0648\u0642\u200C\u062F\u0627\u0631 \u0648 \u0641\u0631\u0648\u0634\u0646\u062F\u0647";
    case "warehouse":
      return "\u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631";
    case "accountant":
      return "\u062D\u0633\u0627\u0628\u062F\u0627\u0631";
    default:
      return "\u06A9\u0627\u0631\u0628\u0631 \u0633\u06CC\u0633\u062A\u0645";
  }
}
function canUserSendMessagesServer(userOrAuth, settings) {
  if (!userOrAuth) return false;
  if (settings?.enableUserMessaging === false) return false;
  if (isAdminUser(userOrAuth) || userOrAuth.role === "supervisor" || userOrAuth.permissions?.canManageUsers) {
    return true;
  }
  return settings?.allowAllUsersToSendMessages !== false;
}
function buildSafeMessageRecipients(allUsers, authUser, settings) {
  if (!authUser || settings?.enableUserMessaging === false) return [];
  if (!canUserSendMessagesServer(authUser, settings)) return [];
  return (Array.isArray(allUsers) ? allUsers : []).filter((u) => u && u.id && u.isActive !== false && u.id !== authUser.userId).map((u) => ({
    id: String(u.id),
    fullName: String(u.fullName || u.name || "\u06A9\u0627\u0631\u0628\u0631"),
    role: String(u.role || "custom"),
    roleTitle: getSafeUserRoleTitleServer(u),
    avatarColor: u.avatarColor || "emerald",
    isActive: true
  }));
}
function filterUserMessagesForClient(rawMessages, userId, settings) {
  if (!userId || !Array.isArray(rawMessages) || settings?.enableUserMessaging === false) return [];
  return rawMessages.filter((m) => {
    if (!m || !m.id) return false;
    const deletedFor = Array.isArray(m.deletedFor) ? m.deletedFor : [];
    if (deletedFor.includes(userId)) return false;
    if (m.senderId === userId) return true;
    if (m.recipientType === "all") return true;
    return Array.isArray(m.recipientIds) && m.recipientIds.includes(userId);
  }).sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""))).slice(0, 300);
}
function sanitizeDbForClient(data, authUser) {
  if (!data || typeof data !== "object") return data;
  const isAdmin = isAdminUser(authUser);
  const isWarehouse = authUser?.role === "warehouse";
  const canManageUsers = isAdmin || Boolean(authUser?.permissions?.canManageUsers);
  const canViewLogs = isAdmin || canManageUsers;
  const canViewBuyPrices = !isWarehouse && (isAdmin || Boolean(authUser?.permissions?.canViewBuyPrices));
  const canManageShareLinks = !isWarehouse && (isAdmin || Boolean(authUser?.permissions?.canCreateInvoice) || Boolean(authUser?.permissions?.canManageCustomers));
  const canViewPurchases = isAdmin || Boolean(authUser?.permissions?.canViewPurchaseInvoices) || Boolean(authUser?.permissions?.canCreatePurchaseInvoice);
  const allUsers = Array.isArray(data.users) ? data.users : [];
  const safeUsers = canManageUsers ? allUsers.map(sanitizeUserForClient) : allUsers.filter((u) => u?.id === authUser?.userId).map(sanitizeUserForClient);
  let safeSettings = data.settings;
  if (safeSettings && typeof safeSettings === "object") {
    const hasTelegramToken = Boolean(
      sanitizeTelegramBotToken(safeSettings.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN)
    );
    const hasTelegramWebhookSecret = Boolean(String(safeSettings.telegramWebhookSecret || "").trim());
    const hasTelegramProxyUrl = Boolean(String(safeSettings.telegramProxyUrl || process.env.TELEGRAM_PROXY_URL || "").trim());
    const hasAiKey = Boolean(String(safeSettings.aiApiKey || process.env.GEMINI_API_KEY || "").trim());
    if (!isAdmin) {
      safeSettings = {
        ...safeSettings,
        telegramBotToken: "",
        telegramBotTokenConfigured: hasTelegramToken,
        telegramWebhookSecret: "",
        telegramWebhookSecretConfigured: hasTelegramWebhookSecret,
        telegramProxyUrl: "",
        telegramProxyUrlConfigured: hasTelegramProxyUrl,
        aiApiKey: "",
        aiApiKeyConfigured: hasAiKey,
        aiProfiles: Array.isArray(safeSettings.aiProfiles) ? safeSettings.aiProfiles.map(
          (p) => p && typeof p === "object" ? { ...p, apiKey: "" } : p
        ) : [],
        ...isWarehouse ? {
          economicCode: "",
          nationalCode: "",
          registrationNumber: "",
          telegramChatId: "",
          aiVoiceAllowedChatIds: ""
        } : {}
      };
    } else {
      safeSettings = {
        ...safeSettings,
        telegramBotTokenConfigured: hasTelegramToken,
        telegramWebhookSecretConfigured: hasTelegramWebhookSecret,
        telegramProxyUrlConfigured: hasTelegramProxyUrl,
        aiApiKeyConfigured: hasAiKey
      };
    }
  }
  const deletedInvIds = /* @__PURE__ */ new Set([
    ...Array.isArray(data.deletedInvoiceIds) ? data.deletedInvoiceIds : [],
    ...Array.isArray(data.tombstones?.invoices) ? data.tombstones.invoices : []
  ]);
  const reconciled = reconcileServerExitSlips(
    data.invoices,
    data.products,
    data.exitSlipLogs,
    deletedInvIds
  );
  const safeProducts = canViewBuyPrices && !isWarehouse ? data.products : (Array.isArray(data.products) ? data.products : []).map((prod) => {
    if (!prod || typeof prod !== "object") return prod;
    return {
      ...prod,
      buyPrice: 0,
      purchasePrice: 0,
      ...isWarehouse ? { sellPrice: 0 } : {},
      priceHistory: [],
      ...Array.isArray(prod.variants) ? {
        variants: prod.variants.map(
          (v) => v && typeof v === "object" ? { ...v, buyPrice: 0, ...isWarehouse ? { sellPrice: 0 } : {} } : v
        )
      } : {}
    };
  });
  const safeInvoices = (Array.isArray(reconciled.invoices) ? reconciled.invoices : []).map((inv) => {
    if (!inv || typeof inv !== "object") return inv;
    const sanitizedItems = !Array.isArray(inv.items) ? inv.items : isWarehouse ? inv.items.map(
      (it) => it && typeof it === "object" ? {
        ...it,
        buyPrice: 0,
        unitPrice: 0,
        price: 0,
        sellPrice: 0,
        discount: 0,
        total: 0,
        tax: 0,
        vatAmount: 0
      } : it
    ) : canViewBuyPrices ? inv.items : inv.items.map(
      (it) => it && typeof it === "object" ? { ...it, buyPrice: 0 } : it
    );
    if (isWarehouse) {
      return {
        ...inv,
        subtotal: 0,
        totalDiscount: 0,
        taxAmount: 0,
        shippingCost: 0,
        finalTotal: 0,
        paidAmount: 0,
        discount: 0,
        tax: 0,
        vatAmount: 0,
        vatPercent: 0,
        taxRate: 0,
        payments: [],
        paymentHistory: [],
        paymentMethod: void 0,
        paymentStatus: void 0,
        notes: "",
        transferDescription: "",
        customerPhone: "",
        customerAddress: "",
        customerNationalId: "",
        customerEconomicCode: "",
        customerPostalCode: "",
        chequeNumber: "",
        chequeDueDate: "",
        chequeName: "",
        chequeDetails: void 0,
        ...sanitizedItems ? { items: sanitizedItems } : {},
        ...inv.shareLink ? { shareLink: void 0 } : {}
      };
    }
    return {
      ...inv,
      ...sanitizedItems ? { items: sanitizedItems } : {},
      ...inv.shareLink ? { shareLink: sanitizeShareLinkForClient(inv.shareLink, canManageShareLinks) } : {}
    };
  });
  const safeCustomers = isWarehouse ? (Array.isArray(data.customers) ? data.customers : []).map((c) => {
    if (!c || typeof c !== "object") return c;
    return {
      id: c.id,
      name: c.name,
      code: c.code || "",
      phone: "",
      mobile: "",
      nationalId: "",
      economicCode: "",
      postalCode: "",
      address: "",
      balance: 0,
      debt: 0,
      creditLimit: 0,
      createdAt: c.createdAt || ""
    };
  }) : (Array.isArray(data.customers) ? data.customers : []).map((c) => {
    if (!c || typeof c !== "object" || !c.shareLink) return c;
    return {
      ...c,
      shareLink: sanitizeShareLinkForClient(c.shareLink, canManageShareLinks)
    };
  });
  const safeCustomerTransactions = isWarehouse ? [] : Array.isArray(data.customerTransactions) ? data.customerTransactions : [];
  const safeInboundReceipts = canViewBuyPrices ? data.inboundReceipts : (Array.isArray(data.inboundReceipts) ? data.inboundReceipts : []).map((r) => {
    if (!r || typeof r !== "object" || !Array.isArray(r.items)) return r;
    return {
      ...r,
      items: r.items.map(
        (it) => it && typeof it === "object" ? { ...it, buyPrice: 0, ...isWarehouse ? { total: 0, unitPrice: 0, sellPrice: 0 } : {} } : it
      )
    };
  });
  const safePurchaseInvoices = !canViewPurchases ? [] : canViewBuyPrices ? data.purchaseInvoices : (Array.isArray(data.purchaseInvoices) ? data.purchaseInvoices : []).map((pi) => {
    if (!pi || typeof pi !== "object") return pi;
    return {
      ...pi,
      subtotal: 0,
      totalDiscount: 0,
      taxAmount: 0,
      shippingCost: 0,
      finalTotal: 0,
      paidAmount: 0,
      items: Array.isArray(pi.items) ? pi.items.map(
        (it) => it && typeof it === "object" ? { ...it, buyPrice: 0, discount: 0, total: 0 } : it
      ) : pi.items
    };
  });
  const sanitizedMessages = filterUserMessagesForClient(
    data.userMessages,
    authUser?.userId,
    data.settings
  );
  const safeRecipients = buildSafeMessageRecipients(allUsers, authUser, data.settings);
  return {
    ...data,
    products: safeProducts,
    invoices: safeInvoices,
    customers: safeCustomers,
    customerTransactions: safeCustomerTransactions,
    inboundReceipts: safeInboundReceipts,
    purchaseInvoices: safePurchaseInvoices,
    exitSlipLogs: reconciled.exitSlipLogs,
    users: safeUsers,
    userMessages: sanitizedMessages,
    messageRecipients: safeRecipients,
    activityLogs: canViewLogs ? mergeActivityLogs(data.activityLogs, []) : [],
    ...safeSettings ? { settings: safeSettings } : {}
  };
}
function signSessionToken(user) {
  const payload = {
    userId: String(user.id || ""),
    username: String(user.username || ""),
    role: String(user.role || "cashier"),
    permissions: normalizeUserPermissionsServer(String(user.role || "cashier"), user.permissions),
    pwSig: computeSessionFingerprint(user),
    exp: Date.now() + SESSION_TTL_MS
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = import_crypto4.default.createHmac("sha256", SESSION_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}
function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = import_crypto4.default.createHmac("sha256", SESSION_SECRET).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig, "utf-8");
  const expBuf = Buffer.from(expectedSig, "utf-8");
  if (sigBuf.length !== expBuf.length || !import_crypto4.default.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8"));
    if (!parsed || !parsed.userId || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}
function extractAuthToken(req) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  return null;
}
function setSessionCookie(req, res, token) {
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  const isSecure = Boolean(req.secure || forwardedProto === "https");
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    isSecure ? "SameSite=None" : "SameSite=Lax",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1e3)}`
  ];
  if (isSecure) {
    attrs.push("Secure");
    attrs.push("Partitioned");
  }
  res.setHeader("Set-Cookie", attrs.join("; "));
}
function clearSessionCookie(res, req) {
  const forwardedProto = req ? String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase() : "";
  const isSecure = Boolean(req && (req.secure || forwardedProto === "https"));
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    isSecure ? "SameSite=None" : "SameSite=Lax",
    "Max-Age=0"
  ];
  if (isSecure) {
    attrs.push("Secure");
    attrs.push("Partitioned");
  }
  res.setHeader("Set-Cookie", attrs.join("; "));
}
var loginAttemptsMap = /* @__PURE__ */ new Map();
var MAX_LOGIN_ATTEMPTS = 5;
var LOCKOUT_DURATION_MS = 60 * 1e3;
function getLoginAttemptKey(req, username) {
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  return `${ip}:${username.trim().toLowerCase()}`;
}
function checkLoginLockout(key) {
  const rec = loginAttemptsMap.get(key);
  if (!rec) return 0;
  if (rec.lockedUntil > Date.now()) {
    return Math.ceil((rec.lockedUntil - Date.now()) / 1e3);
  }
  if (rec.lockedUntil > 0 && rec.lockedUntil <= Date.now()) {
    loginAttemptsMap.delete(key);
  }
  return 0;
}
function recordFailedLoginAttempt(key) {
  const now = Date.now();
  const rec = loginAttemptsMap.get(key) || { count: 0, lockedUntil: 0, updatedAt: now };
  rec.count += 1;
  rec.updatedAt = now;
  if (rec.count >= MAX_LOGIN_ATTEMPTS) {
    rec.lockedUntil = now + LOCKOUT_DURATION_MS;
    loginAttemptsMap.set(key, rec);
    return { attemptsLeft: 0, lockedSeconds: Math.ceil(LOCKOUT_DURATION_MS / 1e3) };
  }
  loginAttemptsMap.set(key, rec);
  return { attemptsLeft: MAX_LOGIN_ATTEMPTS - rec.count, lockedSeconds: 0 };
}
function clearLoginAttempts(key) {
  loginAttemptsMap.delete(key);
}

// server/persistence.ts
var import_crypto5 = __toESM(require("crypto"), 1);
var import_fs4 = __toESM(require("fs"), 1);
var import_path4 = __toESM(require("path"), 1);
function computeChecksum(obj) {
  try {
    const jsonStr = typeof obj === "string" ? obj : JSON.stringify(obj);
    return import_crypto5.default.createHash("sha256").update(jsonStr).digest("hex");
  } catch {
    return "";
  }
}
function validateDatabaseSchema(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { valid: false, error: "\u0642\u0627\u0644\u0628 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0627\u0631\u0633\u0627\u0644\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A. \u0633\u0627\u062E\u062A\u0627\u0631 \u0628\u0627\u06CC\u062F \u06CC\u06A9 \u0634\u06CC\u0621 JSON \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0628\u0627\u0634\u062F." };
  }
  const arrayKeys = [
    "products",
    "customers",
    "invoices",
    "movements",
    "users",
    "purchaseInvoices",
    "inboundReceipts",
    "activityLogs",
    "directTransfers",
    "savedVehicles",
    "customerTransactions",
    "categories",
    "userMessages",
    "deletedInvoiceIds"
  ];
  for (const key of arrayKeys) {
    if (data[key] !== void 0 && !Array.isArray(data[key])) {
      return { valid: false, error: `\u0628\u062E\u0634 ${key} \u0628\u0627\u06CC\u062F \u0628\u0647 \u0635\u0648\u0631\u062A \u0622\u0631\u0627\u06CC\u0647 \u0628\u0627\u0634\u062F.` };
    }
  }
  if (data.settings !== void 0 && (typeof data.settings !== "object" || Array.isArray(data.settings))) {
    return { valid: false, error: "\u0628\u062E\u0634 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0633\u06CC\u0633\u062A\u0645 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." };
  }
  if (data.tombstones !== void 0 && (typeof data.tombstones !== "object" || Array.isArray(data.tombstones))) {
    return { valid: false, error: "\u0628\u062E\u0634 \u0631\u0647\u06AF\u06CC\u0631\u06CC \u062D\u0630\u0641\u06CC\u0627\u062A (tombstones) \u0628\u0627\u06CC\u062F \u06CC\u06A9 \u0634\u06CC\u0621 \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F." };
  }
  if (data.exitSlipLogs !== void 0 && (typeof data.exitSlipLogs !== "object" || Array.isArray(data.exitSlipLogs))) {
    return { valid: false, error: "\u0628\u062E\u0634 \u0631\u0647\u06AF\u06CC\u0631\u06CC \u0628\u0631\u06AF\u0647\u200C\u0647\u0627\u06CC \u062E\u0631\u0648\u062C (exitSlipLogs) \u0628\u0627\u06CC\u062F \u06CC\u06A9 \u0634\u06CC\u0621 \u0645\u0639\u062A\u0628\u0631 \u0628\u0627\u0634\u062F." };
  }
  return { valid: true };
}
var lastAutoBackupTime = 0;
function computeBackupStats(d) {
  const src = d?.data && typeof d.data === "object" ? d.data : d || {};
  return {
    productsCount: Array.isArray(src.products) ? src.products.length : 0,
    invoicesCount: Array.isArray(src.invoices) ? src.invoices.length : 0,
    customersCount: Array.isArray(src.customers) ? src.customers.length : 0,
    purchaseInvoicesCount: Array.isArray(src.purchaseInvoices) ? src.purchaseInvoices.length : 0,
    inboundReceiptsCount: Array.isArray(src.inboundReceipts) ? src.inboundReceipts.length : 0,
    movementsCount: Array.isArray(src.movements) ? src.movements.length : 0,
    customerTransactionsCount: Array.isArray(src.customerTransactions) ? src.customerTransactions.length : 0,
    directTransfersCount: Array.isArray(src.directTransfers) ? src.directTransfers.length : 0,
    usersCount: Array.isArray(src.users) ? src.users.length : 0
  };
}
var SENSITIVE_SETTING_KEYS_TO_PRESERVE = [
  "telegramBotToken",
  "telegramWebhookSecret",
  "telegramProxyUrl",
  "telegramApiUrl",
  "aiApiKey"
];
function reconcileRestoredUsers(currentUsersRaw, incomingUsersRaw) {
  const currentUsers = Array.isArray(currentUsersRaw) ? currentUsersRaw.filter((u) => u && typeof u === "object") : [];
  const incomingUsers = Array.isArray(incomingUsersRaw) ? incomingUsersRaw.filter((u) => u && typeof u === "object") : [];
  if (incomingUsers.length === 0) {
    return {
      users: currentUsers.length > 0 ? currentUsers : DEFAULT_INITIAL_DATA.users,
      credentialsPreservedCount: currentUsers.length,
      preservedAdminFallback: currentUsers.length > 0,
      usersWithoutPasswordCount: 0
    };
  }
  const byId = /* @__PURE__ */ new Map();
  const byUsername = /* @__PURE__ */ new Map();
  for (const cu of currentUsers) {
    const id = String(cu?.id || "").trim();
    const uname = String(cu?.username || "").trim().toLowerCase();
    if (id) byId.set(id, cu);
    if (uname) byUsername.set(uname, cu);
  }
  let credentialsPreservedCount = 0;
  let usersWithoutPasswordCount = 0;
  const mergedUsers = incomingUsers.map((u) => {
    const { hasPassword: _hp, ...cleanUser } = u;
    const id = String(cleanUser?.id || "").trim();
    const uname = String(cleanUser?.username || "").trim().toLowerCase();
    const prev = id && byId.get(id) || uname && byUsername.get(uname) || null;
    const incomingPass = typeof cleanUser.password === "string" ? cleanUser.password.trim() : "";
    const incomingPin = typeof cleanUser.pin === "string" ? cleanUser.pin.trim() : "";
    const prevPass = typeof prev?.password === "string" ? prev.password.trim() : "";
    const prevPin = typeof prev?.pin === "string" ? prev.pin.trim() : "";
    let nextPassword = "";
    let nextPin = "";
    if (incomingPass || incomingPin) {
      nextPassword = incomingPass ? isHashedSecret(incomingPass) ? incomingPass : hashSecret(incomingPass) : isHashedSecret(incomingPin) ? incomingPin : hashSecret(incomingPin);
      nextPin = incomingPin ? isHashedSecret(incomingPin) ? incomingPin : hashSecret(incomingPin) : nextPassword;
    } else if (prevPass || prevPin) {
      nextPassword = prevPass ? isHashedSecret(prevPass) ? prevPass : hashSecret(prevPass) : isHashedSecret(prevPin) ? prevPin : hashSecret(prevPin);
      nextPin = prevPin ? isHashedSecret(prevPin) ? prevPin : hashSecret(prevPin) : nextPassword;
      credentialsPreservedCount += 1;
    } else {
      usersWithoutPasswordCount += 1;
    }
    const role = String(cleanUser.role || "cashier");
    const normalizedPerms = normalizeUserPermissionsServer(role, cleanUser.permissions);
    return {
      ...cleanUser,
      role,
      permissions: normalizedPerms,
      ...nextPassword ? { password: nextPassword } : {},
      ...nextPin ? { pin: nextPin } : {}
    };
  });
  const hasLoginableActiveAdmin = mergedUsers.some(
    (u) => u?.role === "admin" && u?.isActive !== false && Boolean(u?.password || u?.pin)
  );
  let preservedAdminFallback = false;
  if (!hasLoginableActiveAdmin) {
    const existingAdmins = currentUsers.filter(
      (u) => u?.role === "admin" && u?.isActive !== false && Boolean(u?.password || u?.pin)
    );
    if (existingAdmins.length > 0) {
      const existingIds = new Set(mergedUsers.map((u) => String(u?.id || "").trim()).filter(Boolean));
      const existingUnames = new Set(mergedUsers.map((u) => String(u?.username || "").trim().toLowerCase()).filter(Boolean));
      for (const admin of existingAdmins) {
        const aid = String(admin?.id || "").trim();
        const auname = String(admin?.username || "").trim().toLowerCase();
        if (!existingIds.has(aid) && !existingUnames.has(auname)) {
          mergedUsers.push(admin);
          existingIds.add(aid);
          existingUnames.add(auname);
          preservedAdminFallback = true;
        }
      }
      const stillNoActiveAdmin = !mergedUsers.some(
        (u) => u?.role === "admin" && u?.isActive !== false && Boolean(u?.password || u?.pin)
      );
      if (stillNoActiveAdmin) {
        const firstExistingAdmin = existingAdmins[0];
        const matchIdx = mergedUsers.findIndex(
          (u) => String(u?.id || "").trim() === String(firstExistingAdmin?.id || "").trim() || String(u?.username || "").trim().toLowerCase() === String(firstExistingAdmin?.username || "").trim().toLowerCase()
        );
        if (matchIdx >= 0) {
          mergedUsers[matchIdx] = {
            ...mergedUsers[matchIdx],
            role: "admin",
            isActive: true,
            permissions: normalizeUserPermissionsServer("admin", mergedUsers[matchIdx].permissions),
            password: mergedUsers[matchIdx].password || firstExistingAdmin.password,
            pin: mergedUsers[matchIdx].pin || firstExistingAdmin.pin
          };
          preservedAdminFallback = true;
        }
      }
    }
  }
  return {
    users: mergedUsers,
    credentialsPreservedCount,
    preservedAdminFallback,
    usersWithoutPasswordCount
  };
}
function reconcileRestoredSettings(currentSettings, incomingSettings, isSelective) {
  const prev = currentSettings && typeof currentSettings === "object" ? currentSettings : {};
  const next = incomingSettings && typeof incomingSettings === "object" ? incomingSettings : {};
  const merged = {
    ...DEFAULT_INITIAL_DATA.settings,
    ...isSelective ? prev : {},
    ...next
  };
  const secretsPreservedKeys = [];
  for (const key of SENSITIVE_SETTING_KEYS_TO_PRESERVE) {
    const incomingVal = String(next[key] ?? "").trim();
    const prevVal = String(prev[key] ?? "").trim();
    if (!incomingVal && prevVal) {
      merged[key] = prevVal;
      secretsPreservedKeys.push(key);
    }
  }
  const prevProfiles = Array.isArray(prev.aiProfiles) ? prev.aiProfiles : [];
  const nextProfiles = Array.isArray(next.aiProfiles) ? next.aiProfiles : null;
  if (nextProfiles && nextProfiles.length > 0) {
    const prevKeyById = /* @__PURE__ */ new Map();
    for (const p of prevProfiles) {
      if (p?.id && p?.apiKey) prevKeyById.set(String(p.id), String(p.apiKey));
    }
    merged.aiProfiles = nextProfiles.map((p) => {
      if (!p || typeof p !== "object") return p;
      const incomingProfKey = String(p.apiKey || "").trim();
      const preservedProfKey = !incomingProfKey && p.id ? prevKeyById.get(String(p.id)) : "";
      return preservedProfKey ? { ...p, apiKey: preservedProfKey } : p;
    });
  } else if (isSelective && prevProfiles.length > 0) {
    merged.aiProfiles = prevProfiles;
  }
  merged.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  return { settings: merged, secretsPreservedKeys };
}
function prepareRestoredDatabaseStateWithMeta(currentDb, targetData, selectedModules) {
  const isSelective = Array.isArray(selectedModules) && selectedModules.length > 0;
  const modSet = new Set(selectedModules || []);
  const base = isSelective ? { ...currentDb } : { ...DEFAULT_INITIAL_DATA, ...targetData };
  let credentialsPreservedCount = 0;
  let preservedAdminFallback = false;
  let usersWithoutPasswordCount = 0;
  let secretsPreservedKeys = [];
  if (isSelective) {
    if (modSet.has("products")) {
      base.products = Array.isArray(targetData.products) ? targetData.products : [];
      if (Array.isArray(targetData.categories)) base.categories = targetData.categories;
    }
    if (modSet.has("invoices")) {
      base.invoices = Array.isArray(targetData.invoices) ? targetData.invoices : [];
      if (targetData.exitSlipLogs && typeof targetData.exitSlipLogs === "object") {
        base.exitSlipLogs = targetData.exitSlipLogs;
      }
    }
    if (modSet.has("purchaseInvoices")) {
      base.purchaseInvoices = Array.isArray(targetData.purchaseInvoices) ? targetData.purchaseInvoices : [];
      base.inboundReceipts = Array.isArray(targetData.inboundReceipts) ? targetData.inboundReceipts : [];
    }
    if (modSet.has("customers")) {
      base.customers = Array.isArray(targetData.customers) ? targetData.customers : [];
      base.customerTransactions = Array.isArray(targetData.customerTransactions) ? targetData.customerTransactions : [];
    }
    if (modSet.has("movements")) {
      base.movements = Array.isArray(targetData.movements) ? targetData.movements : [];
      base.directTransfers = Array.isArray(targetData.directTransfers) ? targetData.directTransfers : [];
      base.savedVehicles = Array.isArray(targetData.savedVehicles) ? targetData.savedVehicles : [];
    }
    if (modSet.has("users") && Array.isArray(targetData.users) && targetData.users.length > 0) {
      const reconciled = reconcileRestoredUsers(currentDb?.users, targetData.users);
      base.users = reconciled.users;
      credentialsPreservedCount = reconciled.credentialsPreservedCount;
      preservedAdminFallback = reconciled.preservedAdminFallback;
      usersWithoutPasswordCount = reconciled.usersWithoutPasswordCount;
    }
    if (modSet.has("settings") && targetData.settings && typeof targetData.settings === "object") {
      const reconciledSettings = reconcileRestoredSettings(currentDb?.settings, targetData.settings, true);
      base.settings = reconciledSettings.settings;
      secretsPreservedKeys = reconciledSettings.secretsPreservedKeys;
    }
  } else {
    const reconciled = reconcileRestoredUsers(currentDb?.users, targetData?.users);
    base.users = reconciled.users;
    credentialsPreservedCount = reconciled.credentialsPreservedCount;
    preservedAdminFallback = reconciled.preservedAdminFallback;
    usersWithoutPasswordCount = reconciled.usersWithoutPasswordCount;
    if (targetData.settings && typeof targetData.settings === "object") {
      const reconciledSettings = reconcileRestoredSettings(currentDb?.settings, targetData.settings, false);
      base.settings = reconciledSettings.settings;
      secretsPreservedKeys = reconciledSettings.secretsPreservedKeys;
    } else if (currentDb?.settings && typeof currentDb.settings === "object") {
      const reconciledSettings = reconcileRestoredSettings(currentDb?.settings, {}, false);
      base.settings = reconciledSettings.settings;
      secretsPreservedKeys = reconciledSettings.secretsPreservedKeys;
    }
  }
  const activeProductIds = new Set((base.products || []).map((x) => String(x?.id || "")).filter(Boolean));
  const activeInvoiceIds = new Set((base.invoices || []).map((x) => String(x?.id || "")).filter(Boolean));
  const activeCustomerIds = new Set((base.customers || []).map((x) => String(x?.id || "")).filter(Boolean));
  const activePurchaseIds = new Set((base.purchaseInvoices || []).map((x) => String(x?.id || "")).filter(Boolean));
  const activeInboundIds = new Set((base.inboundReceipts || []).map((x) => String(x?.id || "")).filter(Boolean));
  const activeTransferIds = new Set((base.directTransfers || []).map((x) => String(x?.id || "")).filter(Boolean));
  const activeVehicleIds = new Set((base.savedVehicles || []).map((x) => String(x?.id || "")).filter(Boolean));
  const activeTxnIds = new Set((base.customerTransactions || []).map((x) => String(x?.id || "")).filter(Boolean));
  const activeUserIds = new Set((base.users || []).map((x) => String(x?.id || "")).filter(Boolean));
  const normCatKey = (c) => String(c || "").replace(/[\u200B\uFEFF]/g, "").replace(/[يیى]/g, "\u06CC").replace(/[كک]/g, "\u06A9").replace(/\s+/g, " ").trim().toLowerCase();
  const activeCats = new Set((base.categories || []).map((c) => normCatKey(c)).filter(Boolean));
  const rawTombstones = isSelective ? currentDb?.tombstones || {} : targetData?.tombstones || {};
  const filterTomb = (arr, activeSet) => Array.isArray(arr) ? arr.filter((id) => typeof id === "string" && !activeSet.has(id.trim())) : [];
  const cleanTombstones = {
    invoices: filterTomb(rawTombstones.invoices, activeInvoiceIds),
    products: filterTomb(rawTombstones.products, activeProductIds),
    customers: filterTomb(rawTombstones.customers, activeCustomerIds),
    purchaseInvoices: filterTomb(rawTombstones.purchaseInvoices, activePurchaseIds),
    inboundReceipts: filterTomb(rawTombstones.inboundReceipts, activeInboundIds),
    directTransfers: filterTomb(rawTombstones.directTransfers, activeTransferIds),
    savedVehicles: filterTomb(rawTombstones.savedVehicles, activeVehicleIds),
    customerTransactions: filterTomb(rawTombstones.customerTransactions, activeTxnIds),
    users: filterTomb(rawTombstones.users, activeUserIds),
    categories: Array.isArray(rawTombstones.categories) ? rawTombstones.categories.filter((c) => {
      const k = normCatKey(c);
      return Boolean(k) && k !== "\u0639\u0645\u0648\u0645\u06CC" && !activeCats.has(k);
    }) : []
  };
  base.tombstones = cleanTombstones;
  base.deletedInvoiceIds = cleanTombstones.invoices;
  const currentRev = typeof currentDb?.revision === "number" ? currentDb.revision : 1;
  const targetRev = typeof targetData?.revision === "number" ? targetData.revision : 1;
  base.revision = Math.max(currentRev, targetRev) + 5;
  base.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  return {
    state: base,
    credentialsPreservedCount,
    preservedAdminFallback,
    secretsPreservedKeys,
    usersWithoutPasswordCount
  };
}
function resolveSafeBackupPath(rawFilename) {
  if (!rawFilename || typeof rawFilename !== "string") return null;
  const safeFilename = import_path4.default.basename(rawFilename.trim());
  if (!safeFilename || !safeFilename.endsWith(".json") || /[\/\\<>:"|?*\x00-\x1f]/.test(safeFilename)) {
    return null;
  }
  const baseDir = import_path4.default.resolve(BACKUPS_DIR);
  const resolved = import_path4.default.resolve(baseDir, safeFilename);
  if (!resolved.startsWith(baseDir + import_path4.default.sep)) {
    return null;
  }
  return { safeFilename, filePath: resolved };
}
function pruneOldBackups(maxKeep = 30) {
  try {
    if (!import_fs4.default.existsSync(BACKUPS_DIR)) return;
    const files = import_fs4.default.readdirSync(BACKUPS_DIR).filter((f) => f.endsWith(".json")).sort((a, b) => b.localeCompare(a));
    if (files.length > maxKeep) {
      const toDelete = files.slice(maxKeep);
      for (const f of toDelete) {
        try {
          import_fs4.default.unlinkSync(import_path4.default.join(BACKUPS_DIR, f));
          console.log(`[Backup Retention] Pruned old backup: ${f}`);
        } catch {
        }
      }
    }
  } catch (err) {
    console.error("[Backup Retention] Error pruning old backups:", err);
  }
}
function createBackup(trigger = "auto", label = "\u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0633\u06CC\u0633\u062A\u0645", dataToSave) {
  try {
    if (!import_fs4.default.existsSync(BACKUPS_DIR)) {
      import_fs4.default.mkdirSync(BACKUPS_DIR, { recursive: true });
    }
    const currentData = dataToSave && typeof dataToSave === "object" && Array.isArray(dataToSave.products) ? dataToSave : readDatabaseRaw();
    const timestamp = /* @__PURE__ */ new Date();
    const pad = (n) => n.toString().padStart(2, "0");
    const timeStr = `${timestamp.getFullYear()}-${pad(timestamp.getMonth() + 1)}-${pad(timestamp.getDate())}_${pad(timestamp.getHours())}-${pad(timestamp.getMinutes())}-${pad(timestamp.getSeconds())}`;
    const filename = `backup_${timeStr}_${trigger}.json`;
    const targetPath = import_path4.default.join(BACKUPS_DIR, filename);
    const dataChecksum = computeChecksum(currentData);
    const backupEnvelope = {
      backupVersion: 1,
      createdAt: timestamp.toISOString(),
      trigger,
      label,
      checksum: dataChecksum,
      stats: computeBackupStats(currentData),
      data: currentData
    };
    const tempFile = `${targetPath}.tmp.${Date.now()}`;
    import_fs4.default.writeFileSync(tempFile, JSON.stringify(backupEnvelope, null, 2), "utf-8");
    import_fs4.default.renameSync(tempFile, targetPath);
    lastAutoBackupTime = Date.now();
    pruneOldBackups(30);
    if (getPostgresStatus().connected) {
      createPostgresDbBackupRecord(label, currentData).catch(() => {
      });
    }
    console.log(`[Backup Engine] Successfully created ${trigger} backup: ${filename} (${label})`);
    return { success: true, filename };
  } catch (err) {
    console.error("[Backup Engine] Failed to create backup:", err);
    return { success: false, error: err.message };
  }
}
function getBackupsList() {
  try {
    if (!import_fs4.default.existsSync(BACKUPS_DIR)) return [];
    const files = import_fs4.default.readdirSync(BACKUPS_DIR).filter((f) => f.endsWith(".json")).sort((a, b) => b.localeCompare(a));
    const list = [];
    for (const f of files) {
      try {
        const fullPath = import_path4.default.join(BACKUPS_DIR, f);
        const stat = import_fs4.default.statSync(fullPath);
        const content = import_fs4.default.readFileSync(fullPath, "utf-8");
        const parsed = JSON.parse(content);
        const isEnvelope = parsed.backupVersion && parsed.data;
        const trigger = isEnvelope ? parsed.trigger : "manual";
        const label = isEnvelope ? parsed.label : "\u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0633\u0631\u0648\u0631";
        const createdAt = isEnvelope ? parsed.createdAt : stat.mtime.toISOString();
        const checksum = isEnvelope ? parsed.checksum : computeChecksum(content);
        const computedStats = computeBackupStats(parsed);
        const stats = isEnvelope && parsed.stats ? { ...computedStats, ...parsed.stats } : computedStats;
        list.push({
          filename: f,
          createdAt,
          trigger,
          label,
          sizeBytes: stat.size,
          checksum,
          stats
        });
      } catch (err) {
        console.warn(`[Backup Engine] Skipped invalid backup file ${f}:`, err);
      }
    }
    return list;
  } catch (err) {
    console.error("[Backup Engine] Error listing backups:", err);
    return [];
  }
}
function restoreFromLatestBackup() {
  try {
    if (!import_fs4.default.existsSync(BACKUPS_DIR)) return null;
    const files = import_fs4.default.readdirSync(BACKUPS_DIR).filter((f) => f.endsWith(".json")).sort((a, b) => b.localeCompare(a));
    for (const file of files) {
      try {
        const filePath = import_path4.default.join(BACKUPS_DIR, file);
        const content = import_fs4.default.readFileSync(filePath, "utf-8");
        const parsed = JSON.parse(content);
        const actualData = parsed.data || parsed;
        if (actualData && Array.isArray(actualData.products)) {
          console.log(`[Database Auto-Recovery] Restoring healthy snapshot from: ${file}`);
          writeDatabase(actualData, false);
          return actualData;
        }
      } catch (e) {
        console.warn(`[Database Auto-Recovery] Candidate ${file} unreadable, trying next:`, e);
      }
    }
  } catch (err) {
    console.error("[Database Auto-Recovery] Error during backup search:", err);
  }
  return null;
}
function readDatabaseRaw() {
  if (import_fs4.default.existsSync(DB_FILE)) {
    try {
      const raw = import_fs4.default.readFileSync(DB_FILE, "utf-8");
      if (raw && raw.trim().length > 0) {
        const parsed = JSON.parse(raw);
        return {
          ...DEFAULT_INITIAL_DATA,
          ...parsed,
          settings: {
            ...DEFAULT_INITIAL_DATA.settings,
            ...parsed.settings || {},
            warehouses: Array.isArray(parsed.settings?.warehouses) && parsed.settings.warehouses.length > 0 ? parsed.settings.warehouses : DEFAULT_INITIAL_DATA.settings.warehouses
          }
        };
      }
    } catch {
    }
  }
  return JSON.parse(JSON.stringify(DEFAULT_INITIAL_DATA));
}
function readDatabase() {
  try {
    if (import_fs4.default.existsSync(DB_FILE)) {
      const raw = import_fs4.default.readFileSync(DB_FILE, "utf-8");
      if (raw && raw.trim().length > 0) {
        const parsed = JSON.parse(raw);
        return {
          ...DEFAULT_INITIAL_DATA,
          ...parsed,
          settings: {
            ...DEFAULT_INITIAL_DATA.settings,
            ...parsed.settings || {},
            warehouses: Array.isArray(parsed.settings?.warehouses) && parsed.settings.warehouses.length > 0 ? parsed.settings.warehouses : DEFAULT_INITIAL_DATA.settings.warehouses
          }
        };
      }
    }
  } catch (err) {
    console.error("[Database Integrity ALERT] Corrupted database.json detected! Initiating automatic recovery...", err);
    try {
      const corruptArchive = import_path4.default.join(DATA_DIR, `database.corrupt.${Date.now()}.json`);
      import_fs4.default.copyFileSync(DB_FILE, corruptArchive);
      console.log(`[Database Integrity] Corrupted file preserved at: ${corruptArchive}`);
    } catch {
    }
    const recovered = restoreFromLatestBackup();
    if (recovered) {
      return recovered;
    }
  }
  const freshInitial = JSON.parse(JSON.stringify(DEFAULT_INITIAL_DATA));
  writeDatabase(freshInitial, false);
  return freshInitial;
}
var convergedDbCache = null;
var CONVERGED_CACHE_TTL_MS = 2e3;
function getDbFileMtimeMs() {
  try {
    if (import_fs4.default.existsSync(DB_FILE)) {
      return import_fs4.default.statSync(DB_FILE).mtimeMs;
    }
  } catch {
  }
  return 0;
}
async function getDbFileMtimeMsAsync() {
  try {
    const stat = await import_fs4.default.promises.stat(DB_FILE);
    return stat.mtimeMs;
  } catch {
    return 0;
  }
}
function updateConvergedDbCache(data, source, knownMtimeMs) {
  if (!data || typeof data !== "object") return;
  convergedDbCache = {
    data,
    source,
    loadedAt: Date.now(),
    fileMtimeMs: knownMtimeMs !== void 0 ? knownMtimeMs : getDbFileMtimeMs()
  };
}
function prepareDatabasePayload(data, autoIncrementRev = false) {
  const currentRev = typeof data.revision === "number" ? data.revision : 1;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const { checksum: _prevChecksum, ...payloadWithoutChecksum } = data;
  const payload = {
    ...payloadWithoutChecksum,
    revision: autoIncrementRev ? currentRev + 1 : currentRev,
    updatedAt: data.updatedAt || nowIso
  };
  const canonicalForHash = JSON.stringify(payload);
  payload.checksum = import_crypto5.default.createHash("sha256").update(canonicalForHash).digest("hex");
  data.checksum = payload.checksum;
  data.revision = payload.revision;
  return payload;
}
function scheduleDeferredAutoSnapshot(allowAutoSnapshot, payload) {
  if (allowAutoSnapshot && (Date.now() - lastAutoBackupTime > 4 * 60 * 60 * 1e3 || lastAutoBackupTime === 0)) {
    lastAutoBackupTime = Date.now();
    setImmediate(() => {
      try {
        createBackup("auto", "\u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u200C\u06AF\u06CC\u0631\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u062F\u0648\u0631\u0647\u200C\u0627\u06CC \u0633\u06CC\u0633\u062A\u0645", payload);
      } catch (snapErr) {
        console.warn("[Database] Deferred auto-snapshot error:", snapErr);
      }
    });
  }
}
function writeDatabase(data, allowAutoSnapshot = true, autoIncrementRev = false) {
  try {
    const payload = prepareDatabasePayload(data, autoIncrementRev);
    const finalJson = JSON.stringify(payload, null, 2);
    const tempFile = `${DB_FILE}.tmp.${Date.now()}.${Math.random().toString(36).substring(2, 7)}`;
    import_fs4.default.writeFileSync(tempFile, finalJson, "utf-8");
    import_fs4.default.renameSync(tempFile, DB_FILE);
    updateConvergedDbCache(payload, "local-file");
    scheduleDeferredAutoSnapshot(allowAutoSnapshot, payload);
    return true;
  } catch (err) {
    console.error("[Database] Failed to write database file:", err);
    return false;
  }
}
async function writeDatabaseAsync(data, allowAutoSnapshot = true, autoIncrementRev = false) {
  try {
    const payload = prepareDatabasePayload(data, autoIncrementRev);
    const finalJson = JSON.stringify(payload, null, 2);
    const tempFile = `${DB_FILE}.tmp.${Date.now()}.${Math.random().toString(36).substring(2, 7)}`;
    await import_fs4.default.promises.writeFile(tempFile, finalJson, "utf-8");
    await import_fs4.default.promises.rename(tempFile, DB_FILE);
    const mtimeMs = await getDbFileMtimeMsAsync();
    updateConvergedDbCache(payload, "local-file", mtimeMs);
    scheduleDeferredAutoSnapshot(allowAutoSnapshot, payload);
    return true;
  } catch (err) {
    console.error("[Database] Failed to write database file (async):", err);
    return false;
  }
}
function mergeCollectionById(currentArr, incomingArr, delSet) {
  const map = /* @__PURE__ */ new Map();
  for (const item of Array.isArray(currentArr) ? currentArr : []) {
    if (item && item.id && !delSet.has(item.id)) {
      map.set(item.id, item);
    }
  }
  for (const item of Array.isArray(incomingArr) ? incomingArr : []) {
    if (item && item.id && !delSet.has(item.id)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}
var dbWriteQueue = Promise.resolve();
var activeWriteQueueCount = 0;
function enqueueDbWrite(task) {
  const runTask = async () => {
    activeWriteQueueCount++;
    try {
      return await task();
    } finally {
      activeWriteQueueCount = Math.max(0, activeWriteQueueCount - 1);
    }
  };
  const next = dbWriteQueue.then(runTask, runTask);
  dbWriteQueue = next.catch(() => {
  });
  return next;
}
function waitForPendingDbWrites() {
  return dbWriteQueue.catch(() => {
  });
}
async function getLatestConvergedDatabase(forceFresh = false) {
  if (!forceFresh && activeWriteQueueCount === 0 && convergedDbCache) {
    const age = Date.now() - convergedDbCache.loadedAt;
    const currentMtime = await getDbFileMtimeMsAsync();
    if (age < CONVERGED_CACHE_TTL_MS && currentMtime === convergedDbCache.fileMtimeMs) {
      return { data: convergedDbCache.data, source: convergedDbCache.source };
    }
  }
  const localData = readDatabase();
  const localRev = typeof localData?.revision === "number" ? localData.revision : 1;
  const localUpdated = localData?.updatedAt ? new Date(localData.updatedAt).getTime() : 0;
  let pgData = null;
  if (getPostgresStatus().connected) {
    try {
      pgData = await loadStateFromPostgres();
    } catch (e) {
      console.warn("[Postgres Read Warning]:", e.message);
    }
  }
  const hasBusinessRecords = (candidate) => {
    if (!candidate || typeof candidate !== "object") return false;
    return Array.isArray(candidate.products) && candidate.products.length > 0 || Array.isArray(candidate.invoices) && candidate.invoices.length > 0 || Array.isArray(candidate.customers) && candidate.customers.length > 0 || Array.isArray(candidate.purchaseInvoices) && candidate.purchaseInvoices.length > 0 || Array.isArray(candidate.inboundReceipts) && candidate.inboundReceipts.length > 0;
  };
  let resolved = {
    data: localData,
    source: "local-file"
  };
  if (pgData && typeof pgData === "object") {
    const pgRev = typeof pgData.revision === "number" ? pgData.revision : 1;
    const pgUpdated = pgData.updatedAt ? new Date(pgData.updatedAt).getTime() : 0;
    const pgHasEntities = hasBusinessRecords(pgData);
    const localHasEntities = hasBusinessRecords(localData);
    if (!pgHasEntities && pgRev <= 1 && localHasEntities) {
      resolved = { data: localData, source: "local-file" };
    } else if (!localHasEntities && localRev <= 1 && pgHasEntities) {
      resolved = { data: pgData, source: "postgresql" };
    } else if (localRev > pgRev || localRev === pgRev && localUpdated > pgUpdated) {
      resolved = { data: localData, source: "local-file" };
    } else {
      resolved = { data: pgData, source: "postgresql" };
    }
  }
  updateConvergedDbCache(resolved.data, resolved.source);
  return resolved;
}
async function getRequestConvergedDatabase(req) {
  const cached = req._convergedDb;
  if (cached && cached.data) return cached;
  const fresh = await getLatestConvergedDatabase();
  req._convergedDb = fresh;
  return fresh;
}
async function recordServerActivityLog(req, params) {
  try {
    return await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const updatedDb = { ...currentDb };
      const entry = appendLogToDbObject(updatedDb, req, params);
      updatedDb.revision = (typeof currentDb.revision === "number" ? currentDb.revision : 1) + 1;
      updatedDb.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      await writeDatabaseAsync(updatedDb, true, false);
      if (getPostgresStatus().connected) {
        try {
          await saveStateToPostgres(updatedDb);
        } catch (pgErr) {
          console.warn("[Postgres Audit Log Sync Notice]:", pgErr?.message);
        }
      }
      return entry;
    });
  } catch (err) {
    console.warn("[Audit Log Record Error]:", err?.message);
    return null;
  }
}

// server/services/telegramService.ts
async function callTelegramApi(endpoint, options = {}) {
  const { data: dbData } = await getLatestConvergedDatabase();
  const serverSettings = dbData?.settings || {};
  const cleanToken = sanitizeTelegramBotToken(
    options.token || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN
  );
  if (!cleanToken) {
    throw new Error("\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
  }
  const rawBaseUrl = (options.apiUrl || serverSettings?.telegramApiUrl || process.env.TELEGRAM_API_URL || "https://api.telegram.org").trim().replace(/\/+$/, "");
  const baseUrl = (await assertSafeOutboundUrlResolved(rawBaseUrl, { allowLocalProxy: false })).replace(/\/+$/, "");
  const proxyUrl = (options.proxyUrl || serverSettings?.telegramProxyUrl || "").trim();
  const dispatcher = await getTelegramDispatcher(proxyUrl);
  const timeoutMs = options.timeoutMs || (options.formData ? 6e4 : 15e3);
  const httpMethod = options.method || (options.body || options.formData ? "POST" : "GET");
  const url = `${baseUrl}/bot${cleanToken}/${endpoint.replace(/^\/+/, "")}`;
  const buildFetchOptions = (customDispatcher) => {
    const opts = {
      method: httpMethod,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs)
    };
    if (customDispatcher) {
      opts.dispatcher = customDispatcher;
    }
    if (options.formData) {
      opts.body = options.formData;
    } else if (options.body) {
      opts.headers = { "Content-Type": "application/json" };
      opts.body = JSON.stringify(options.body);
    }
    return opts;
  };
  try {
    const response = await fetch(url, buildFetchOptions(dispatcher));
    const data = await response.json().catch(() => ({ ok: false, description: `HTTP ${response.status}` }));
    return { ok: response.ok, status: response.status, data };
  } catch (err) {
    if (proxyUrl && /(127\.0\.0\.1|localhost)/i.test(proxyUrl)) {
      try {
        const dockerHostProxy = proxyUrl.replace(/(127\.0\.0\.1|localhost)/i, "host.docker.internal");
        const dockerDispatcher = await getTelegramDispatcher(dockerHostProxy);
        if (dockerDispatcher) {
          const retryRes = await fetch(url, buildFetchOptions(dockerDispatcher));
          const retryData = await retryRes.json().catch(() => ({ ok: false, description: `HTTP ${retryRes.status}` }));
          return { ok: retryRes.ok, status: retryRes.status, data: retryData };
        }
      } catch {
      }
    }
    if (!proxyUrl && baseUrl.startsWith("https://")) {
      let serializedMultipart = null;
      if (options.formData instanceof FormData) {
        try {
          serializedMultipart = await serializeFormDataForHttps(options.formData);
        } catch {
          serializedMultipart = null;
        }
      }
      const canFallback = !options.formData || Boolean(serializedMultipart);
      if (canFallback) {
        try {
          return await httpsTelegramFallback(url, {
            method: httpMethod,
            body: serializedMultipart ? void 0 : options.body,
            rawBody: serializedMultipart?.body,
            contentType: serializedMultipart?.contentType,
            timeoutMs
          });
        } catch {
          if (baseUrl.includes("api.telegram.org")) {
            try {
              return await httpsTelegramFallback(url, {
                method: httpMethod,
                body: serializedMultipart ? void 0 : options.body,
                rawBody: serializedMultipart?.body,
                contentType: serializedMultipart?.contentType,
                timeoutMs,
                directIp: "149.154.167.220"
              });
            } catch {
            }
          }
        }
      }
    }
    const causeCode = err?.cause?.code || err?.cause?.message || "";
    const isNetworkError = err?.name === "TimeoutError" || err?.message?.includes("timeout") || err?.message?.includes("fetch failed") || causeCode === "ETIMEDOUT" || causeCode === "ECONNREFUSED" || causeCode === "ENOTFOUND" || causeCode === "UND_ERR_CONNECT_TIMEOUT";
    if (isNetworkError) {
      const detailedMsg = [
        "\u0639\u062F\u0645 \u0628\u0631\u0642\u0631\u0627\u0631\u06CC \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u062A\u0644\u06AF\u0631\u0627\u0645 (fetch failed).",
        "\u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u0633\u062A\u0642\u06CC\u0645 \u0633\u0631\u0648\u0631 \u0628\u0647 \u062F\u0627\u0645\u0646\u0647 api.telegram.org \u0628\u0647 \u062F\u0644\u06CC\u0644 \u0641\u06CC\u0644\u062A\u0631\u06CC\u0646\u06AF \u062F\u06CC\u062A\u0627\u0633\u0646\u062A\u0631 \u06CC\u0627 \u062A\u0627\u06CC\u0645\u200C\u0627\u0648\u062A \u0645\u0633\u062F\u0648\u062F \u0627\u0633\u062A.",
        "\u0631\u0627\u0647\u06A9\u0627\u0631 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC: \u062F\u0631 \u0628\u062E\u0634 \xAB\u062A\u0646\u0638\u06CC\u0645\u0627\u062A > \u062A\u0644\u06AF\u0631\u0627\u0645\xBB\u060C \u0627\u0632 \xAB\u0631\u06CC\u0648\u0631\u0633 \u067E\u0631\u0648\u06A9\u0633\u06CC\xBB (\u0645\u0627\u0646\u0646\u062F Cloudflare Worker) \u06CC\u0627 \xAB\u067E\u0631\u0648\u06A9\u0633\u06CC \u0645\u062D\u0644\u06CC \u0633\u06CC\u0633\u062A\u0645\xBB \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F."
      ].join(" ");
      throw new Error(detailedMsg);
    }
    throw err;
  }
}
function resolveAuthorizedTelegramChatIdServer(dbData, serverSettings, callerIsAdmin, requestedChatId) {
  const cleanRequested = String(requestedChatId || "").trim();
  const defaultChatId = String(serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || "").trim();
  if (callerIsAdmin) {
    return cleanRequested || defaultChatId;
  }
  if (!cleanRequested || cleanRequested === defaultChatId) {
    return defaultChatId;
  }
  const knownChats = /* @__PURE__ */ new Set();
  if (defaultChatId) knownChats.add(defaultChatId);
  (Array.isArray(dbData?.customers) ? dbData.customers : []).forEach((c) => {
    const id = String(c?.telegramChatId || "").trim();
    if (id) knownChats.add(id);
  });
  (Array.isArray(dbData?.invoices) ? dbData.invoices : []).forEach((inv) => {
    const id = String(inv?.telegramChatId || "").trim();
    if (id) knownChats.add(id);
  });
  (Array.isArray(dbData?.purchaseInvoices) ? dbData.purchaseInvoices : []).forEach((p) => {
    const id = String(p?.telegramChatId || "").trim();
    if (id) knownChats.add(id);
  });
  return knownChats.has(cleanRequested) ? cleanRequested : defaultChatId;
}
function canUserSendTelegram(authUser) {
  if (!authUser) return false;
  if (isAdminUser(authUser)) return true;
  if (isReadOnlyRoleUser(authUser)) return false;
  const p = authUser.permissions;
  if (!p) return false;
  return Boolean(
    p.canCreateInvoice || p.canSettleInvoices || p.canManageCustomers || p.canManageInventory || p.canCreatePurchaseInvoice
  );
}
async function checkAndSendServerProformaReminders(overrides) {
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = dbData?.settings || {};
    const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
    const isManualTest = Boolean(overrides?.botToken && overrides?.chatId);
    const isEnabled = isManualTest || Boolean(serverSettings?.telegramBotEnabled) && serverSettings?.telegramAutoSendProformaReminder !== false;
    const botToken = sanitizeTelegramBotToken(overrides?.botToken || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || "");
    const defaultChatId = (overrides?.chatId || serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || "").trim();
    if (!isEnabled || !botToken || !defaultChatId) {
      return {
        checkedCount: 0,
        dueCount: 0,
        sentCount: 0,
        sentInvoiceNumbers: [],
        errors: [!isEnabled ? "\u0642\u0627\u0628\u0644\u06CC\u062A \u0627\u0631\u0633\u0627\u0644 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0647\u0634\u062F\u0627\u0631 \u062A\u0644\u06AF\u0631\u0627\u0645 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A" : "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0646\u0627\u0642\u0635 \u0627\u0633\u062A (\u062A\u0648\u06A9\u0646 \u06CC\u0627 \u0634\u0646\u0627\u0633\u0647 \u0686\u062A \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A)"]
      };
    }
    const activeProformas = invoices.filter(
      (inv) => (inv.isProforma === true || inv.isProforma === "true") && !inv.convertedAt && !inv.isDeleted && inv.deleted !== true
    );
    const sentInvoiceNumbers = [];
    const sentUpdates = [];
    const errors = [];
    let dueCount = 0;
    for (const inv of activeProformas) {
      const days = calculateInvoiceDaysAgeServer(inv);
      if (days >= 7) {
        dueCount++;
        if (!inv.proformaReminderSentAt || isManualTest) {
          const targetChatId = defaultChatId;
          const store = serverSettings.storeName || "\u0633\u0627\u0645\u0627\u0646\u0647 \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC \u0648 \u0628\u0627\u0632\u0631\u06AF\u0627\u0646\u06CC";
          const currency = serverSettings.currency || "\u062A\u0648\u0645\u0627\u0646";
          const usersList = Array.isArray(dbData?.users) ? dbData.users : [];
          const matchedCreator = usersList.find(
            (u) => inv.createdById && u?.id === inv.createdById || inv.createdByUsername && String(u?.username || "").toLowerCase() === String(inv.createdByUsername).toLowerCase()
          );
          const creatorName = String(
            inv.createdByName || matchedCreator?.fullName || matchedCreator?.name || matchedCreator?.username || ""
          ).trim();
          const itemsSummary = [];
          if (Array.isArray(inv.items) && inv.items.length > 0) {
            itemsSummary.push(`\u{1F4E6} <b>\u0627\u0642\u0644\u0627\u0645 \u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631 (${toPersianDigitsServer(inv.items.length)} \u0642\u0644\u0645):</b>`);
            inv.items.slice(0, 10).forEach((item, idx) => {
              const num = toPersianDigitsServer(idx + 1);
              const name = escapeTelegramHtml(item.productName || item.name || "\u06A9\u0627\u0644\u0627\u06CC \u0628\u062F\u0648\u0646 \u0639\u0646\u0648\u0627\u0646");
              const qty = toPersianDigitsServer(item.quantity);
              const unit = item.unit ? ` ${escapeTelegramHtml(item.unit)}` : "";
              itemsSummary.push(`  \u25AB\uFE0F ${num}. ${name}: ${qty}${unit}`);
            });
            if (inv.items.length > 10) {
              itemsSummary.push(`  \u25AB\uFE0F <i>... \u0648 ${toPersianDigitsServer(inv.items.length - 10)} \u0642\u0644\u0645 \u062F\u06CC\u06AF\u0631</i>`);
            }
          }
          const messageLines = [
            `\u26A0\uFE0F <b>\u0647\u0634\u062F\u0627\u0631 \u067E\u06CC\u06AF\u06CC\u0631\u06CC \u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631 (\u06AF\u0630\u0634\u062A ${toPersianDigitsServer(days)} \u0631\u0648\u0632)</b>`,
            `\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`,
            `\u{1F4CB} <b>\u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631 \u0634\u0645\u0627\u0631\u0647:</b> <code>#${escapeTelegramHtml(toPersianDigitsServer(inv.invoiceNumber))}</code>`,
            `\u{1F464} <b>\u0645\u0634\u062A\u0631\u06CC / \u0637\u0631\u0641 \u062D\u0633\u0627\u0628:</b> <b>${escapeTelegramHtml(inv.customerName)}</b>`,
            inv.customerPhone ? `\u{1F4DE} <b>\u0634\u0645\u0627\u0631\u0647 \u062A\u0645\u0627\u0633:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(inv.customerPhone))}</code>` : "",
            creatorName ? `\u{1F468}\u200D\u{1F4BC} <b>\u062B\u0628\u062A\u200C\u06A9\u0646\u0646\u062F\u0647 \u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631:</b> <b>${escapeTelegramHtml(creatorName)}</b>` : "",
            `\u{1F4C5} <b>\u062A\u0627\u0631\u06CC\u062E \u0635\u062F\u0648\u0631:</b> ${escapeTelegramHtml(toPersianDigitsServer(inv.date))} (<b>${toPersianDigitsServer(days)} \u0631\u0648\u0632 \u06AF\u0630\u0634\u062A\u0647</b>)`,
            `\u{1F4B0} <b>\u0645\u0628\u0644\u063A \u06A9\u0644:</b> <b>${toPersianDigitsServer(formatPriceServer(inv.finalTotal))} ${escapeTelegramHtml(currency)}</b>`,
            ...itemsSummary.length > 0 ? itemsSummary : [`\u{1F4E6} \u062A\u0639\u062F\u0627\u062F \u0627\u0642\u0644\u0627\u0645: ${toPersianDigitsServer(inv.items?.length || 0)} \u0642\u0644\u0645`],
            `\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`,
            `\u{1F514} <b>\u0627\u0642\u062F\u0627\u0645 \u0644\u0627\u0632\u0645:</b>`,
            `\u0628\u06CC\u0634 \u0627\u0632 \u06F7 \u0631\u0648\u0632 \u0627\u0632 \u0635\u062F\u0648\u0631 \u0627\u06CC\u0646 \u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631 \u0633\u067E\u0631\u06CC \u0634\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u062C\u0647\u062A \u067E\u06CC\u06AF\u06CC\u0631\u06CC \u0633\u0641\u0627\u0631\u0634 \u0628\u0627 \u062E\u0631\u06CC\u062F\u0627\u0631 \u062A\u0645\u0627\u0633 \u062D\u0627\u0635\u0644 \u0646\u0645\u0648\u062F\u0647 \u062A\u0627 \u062F\u0631 \u0635\u0648\u0631\u062A \u062A\u0627\u06CC\u06CC\u062F \u0646\u0647\u0627\u06CC\u06CC\u060C \u0628\u0647 <b>\u0641\u0627\u06A9\u062A\u0648\u0631 \u0641\u0631\u0648\u0634</b> \u062A\u0628\u062F\u06CC\u0644 \u0634\u0648\u062F.`,
            store ? `\u{1F3EA} <i>${escapeTelegramHtml(store)}</i>` : ""
          ].filter(Boolean);
          const messageText = messageLines.join("\n");
          try {
            const { ok, data } = await callTelegramApi("sendMessage", {
              token: botToken,
              body: {
                chat_id: targetChatId,
                text: messageText,
                parse_mode: "HTML"
              }
            });
            if (ok && data.ok) {
              sentUpdates.push({
                invoiceId: inv.id,
                invoiceNumber: inv.invoiceNumber,
                sentAt: (/* @__PURE__ */ new Date()).toISOString()
              });
              sentInvoiceNumbers.push(inv.invoiceNumber);
              console.log(`[Proforma Reminder] Sent 7-day follow-up alert for proforma #${inv.invoiceNumber} (${days} days) to Telegram (${targetChatId}).`);
            } else {
              errors.push(`\u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631 #${inv.invoiceNumber}: ${data.description || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u0633\u0627\u0644"}`);
            }
          } catch (err) {
            errors.push(`\u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631 #${inv.invoiceNumber}: ${err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u062A\u0644\u06AF\u0631\u0627\u0645"}`);
          }
        }
      }
    }
    if (sentUpdates.length > 0) {
      await enqueueDbWrite(async () => {
        const { data: latestDb } = await getLatestConvergedDatabase(true);
        const currentInvoices = Array.isArray(latestDb?.invoices) ? [...latestDb.invoices] : [];
        let anyUpdated = false;
        for (const upd of sentUpdates) {
          const idx = currentInvoices.findIndex(
            (inv) => inv && !inv.isDeleted && inv.deleted !== true && (upd.invoiceId && inv.id === upd.invoiceId || !upd.invoiceId && upd.invoiceNumber && inv.invoiceNumber === upd.invoiceNumber)
          );
          if (idx >= 0) {
            currentInvoices[idx] = {
              ...currentInvoices[idx],
              proformaReminderSentAt: upd.sentAt
            };
            anyUpdated = true;
          }
        }
        if (!anyUpdated) return;
        const nextDb = {
          ...latestDb,
          invoices: currentInvoices,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        await writeDatabaseAsync(nextDb, true, true);
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(nextDb);
          } catch (pgErr) {
            console.warn("[Postgres Proforma Reminder Sync Notice]:", pgErr?.message);
          }
        }
      });
    }
    return {
      checkedCount: activeProformas.length,
      dueCount,
      sentCount: sentInvoiceNumbers.length,
      sentInvoiceNumbers,
      errors
    };
  } catch (err) {
    console.error("[Proforma Reminder] Error running check:", err);
    return {
      checkedCount: 0,
      dueCount: 0,
      sentCount: 0,
      sentInvoiceNumbers: [],
      errors: [err?.message || "\u062E\u0637\u0627\u06CC \u0633\u0631\u0648\u0631"]
    };
  }
}
async function checkAndSendCustomerFollowUpReminders(overrides) {
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = dbData?.settings || {};
    const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];
    const isManualForce = Boolean(overrides?.forceSend);
    const isEnabled = isManualForce || Boolean(serverSettings?.telegramBotEnabled);
    const botToken = sanitizeTelegramBotToken(overrides?.botToken || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || "");
    const targetChatId = (overrides?.chatId || serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || "").trim();
    if (!isEnabled || !botToken || !targetChatId) {
      return {
        checkedCount: 0,
        dueCount: 0,
        sentCount: 0,
        sentCustomerNames: [],
        errors: [
          !isEnabled ? "\u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0633\u06CC\u0633\u062A\u0645 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A." : "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0646\u0627\u0642\u0635 \u0627\u0633\u062A (\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u06CC\u0627 \u0634\u0646\u0627\u0633\u0647 \u0686\u062A \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A)."
        ]
      };
    }
    const todayJalali = getTehranJalaliDateTime().dateOnly;
    const sentCustomerNames = [];
    const sentUpdates = [];
    const errors = [];
    let dueCount = 0;
    const targetCustomers = overrides?.customerId ? customers.filter((c) => c.id === overrides.customerId) : customers;
    for (const cust of targetCustomers) {
      const followUps = Array.isArray(cust.followUps) ? cust.followUps : [];
      let targetNote = overrides?.noteId ? followUps.find((fn) => fn.id === overrides.noteId) : followUps.find(
        (fn) => !fn.isCompleted && fn.nextFollowUpDate && normalizeJalaliDateServer(fn.nextFollowUpDate) <= todayJalali
      );
      const custDueDate = normalizeJalaliDateServer(
        targetNote?.nextFollowUpDate || cust.nextFollowUpDate
      );
      if (!custDueDate && !isManualForce) {
        continue;
      }
      const isDue = isManualForce || Boolean(custDueDate) && custDueDate <= todayJalali;
      if (!isDue) {
        continue;
      }
      dueCount++;
      const alreadySentForNote = Boolean(targetNote?.telegramReminderSentAt);
      const alreadySentForCustomerDate = Boolean(custDueDate) && normalizeJalaliDateServer(cust.lastTelegramReminderForDate) === custDueDate;
      if (!isManualForce && (alreadySentForNote || alreadySentForCustomerDate)) {
        continue;
      }
      if (!targetNote && followUps.length > 0) {
        targetNote = followUps[0];
      }
      const store = serverSettings.storeName || "\u0633\u0627\u0645\u0627\u0646\u0647 \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC \u0648 \u0628\u0627\u0632\u0631\u06AF\u0627\u0646\u06CC";
      const noteText = targetNote?.note || cust.notes || "\u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u062A\u0645\u0627\u0633 \u0648 \u067E\u06CC\u06AF\u06CC\u0631\u06CC \u0648\u0636\u0639\u06CC\u062A \u0633\u0641\u0627\u0631\u0634 \u0645\u0634\u062A\u0631\u06CC";
      const noteDate = targetNote?.date || cust.createdAt || todayJalali;
      const createdBy = targetNote?.createdBy || "\u0645\u062F\u06CC\u0631\u06CC\u062A";
      const dueLabel = custDueDate || todayJalali;
      const isTodayDue = dueLabel === todayJalali;
      const messageLines = [
        `\u{1F514} <b>\u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u062A\u0645\u0627\u0633 \u0628\u0627 \u0645\u0634\u062A\u0631\u06CC (\u0645\u0648\u0639\u062F \u067E\u06CC\u06AF\u06CC\u0631\u06CC \u0645\u0630\u0627\u06A9\u0631\u0647)</b>`,
        `\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`,
        `\u{1F464} <b>\u0646\u0627\u0645 \u0645\u0634\u062A\u0631\u06CC / \u0637\u0631\u0641\u200C\u062D\u0633\u0627\u0628:</b> <b>${escapeTelegramHtml(cust.name)}</b>${cust.customerType === "colleague" ? " (\u0647\u0645\u06A9\u0627\u0631 / \u0639\u0645\u062F\u0647)" : ""}`,
        cust.phone ? `\u{1F4DE} <b>\u0634\u0645\u0627\u0631\u0647 \u062A\u0645\u0627\u0633:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(cust.phone))}</code>` : "",
        `\u{1F4C5} <b>\u062A\u0627\u0631\u06CC\u062E \u06CC\u0627\u062F\u0622\u0648\u0631 \u062A\u0645\u0627\u0633:</b> <b>${escapeTelegramHtml(toPersianDigitsServer(dueLabel))}</b>${isTodayDue ? " (\u0645\u0648\u0639\u062F \u0627\u0645\u0631\u0648\u0632)" : ""}`,
        `\u{1F4DD} <b>\u0645\u062A\u0646 \u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u0645\u0630\u0627\u06A9\u0631\u0647:</b>`,
        `<i>\xAB${escapeTelegramHtml(noteText)}\xBB</i>`,
        `\u{1F5D3}\uFE0F <b>\u062A\u0627\u0631\u06CC\u062E \u062B\u0628\u062A \u0645\u0630\u0627\u06A9\u0631\u0647:</b> ${escapeTelegramHtml(toPersianDigitsServer(noteDate))}`,
        createdBy ? `\u{1F468}\u200D\u{1F4BC} <b>\u062B\u0628\u062A\u200C\u06A9\u0646\u0646\u062F\u0647:</b> ${escapeTelegramHtml(createdBy)}` : "",
        `\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`,
        `\u{1F4CC} <b>\u0627\u0642\u062F\u0627\u0645 \u0644\u0627\u0632\u0645:</b> \u0632\u0645\u0627\u0646 \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u062A\u0645\u0627\u0633 \u0628\u0627 <b>${escapeTelegramHtml(cust.name)}</b> \u0641\u0631\u0627 \u0631\u0633\u06CC\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u062C\u0647\u062A \u067E\u06CC\u06AF\u06CC\u0631\u06CC \u0645\u0630\u0627\u06A9\u0631\u0627\u062A \u0648 \u0647\u0645\u0627\u0647\u0646\u06AF\u06CC \u0633\u0641\u0627\u0631\u0634 \u0628\u0627 \u0645\u0634\u062A\u0631\u06CC \u062A\u0645\u0627\u0633 \u062D\u0627\u0635\u0644 \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F.`,
        store ? `\u{1F3EA} <i>${escapeTelegramHtml(store)}</i>` : ""
      ].filter(Boolean);
      const messageText = messageLines.join("\n");
      try {
        const { ok, data } = await callTelegramApi("sendMessage", {
          token: botToken,
          body: {
            chat_id: targetChatId,
            text: messageText,
            parse_mode: "HTML"
          }
        });
        if (ok && data.ok) {
          sentUpdates.push({
            customerId: cust.id,
            customerName: cust.name,
            noteId: targetNote?.id,
            noteIndex: targetNote ? followUps.indexOf(targetNote) : -1,
            custDueDate: custDueDate || void 0,
            sentAt: (/* @__PURE__ */ new Date()).toISOString()
          });
          sentCustomerNames.push(cust.name);
          console.log(`[Follow-Up Reminder] Sent Telegram call reminder for customer "${cust.name}" (due: ${dueLabel}).`);
        } else {
          errors.push(`\u0645\u0634\u062A\u0631\u06CC \xAB${cust.name}\xBB: ${data.description || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u0633\u0627\u0644 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645"}`);
        }
      } catch (err) {
        errors.push(`\u0645\u0634\u062A\u0631\u06CC \xAB${cust.name}\xBB: ${err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u062A\u0644\u06AF\u0631\u0627\u0645"}`);
      }
    }
    if (sentUpdates.length > 0) {
      await enqueueDbWrite(async () => {
        const { data: latestDb } = await getLatestConvergedDatabase(true);
        const currentCustomers = Array.isArray(latestDb?.customers) ? [...latestDb.customers] : [];
        let anyUpdated = false;
        for (const upd of sentUpdates) {
          const custIdx = currentCustomers.findIndex(
            (c) => c && (upd.customerId && c.id === upd.customerId || !upd.customerId && upd.customerName && c.name === upd.customerName)
          );
          if (custIdx < 0) continue;
          const existingCust = currentCustomers[custIdx];
          const updatedCust = { ...existingCust };
          if (upd.custDueDate) {
            updatedCust.lastTelegramReminderForDate = upd.custDueDate;
          }
          if (Array.isArray(existingCust.followUps) && (upd.noteId || upd.noteIndex >= 0)) {
            updatedCust.followUps = existingCust.followUps.map((fn, idx) => {
              const matches = upd.noteId ? fn?.id === upd.noteId : idx === upd.noteIndex;
              return matches && fn ? { ...fn, telegramReminderSentAt: upd.sentAt } : fn;
            });
          }
          currentCustomers[custIdx] = updatedCust;
          anyUpdated = true;
        }
        if (!anyUpdated) return;
        const nextDb = {
          ...latestDb,
          customers: currentCustomers,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        await writeDatabaseAsync(nextDb, true, true);
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(nextDb);
          } catch (pgErr) {
            console.warn("[Postgres Follow-Up Reminder Sync Notice]:", pgErr?.message);
          }
        }
      });
    }
    return {
      checkedCount: targetCustomers.length,
      dueCount,
      sentCount: sentCustomerNames.length,
      sentCustomerNames,
      errors
    };
  } catch (err) {
    console.error("[Follow-Up Reminder] Error running check:", err);
    return {
      checkedCount: 0,
      dueCount: 0,
      sentCount: 0,
      sentCustomerNames: [],
      errors: [err?.message || "\u062E\u0637\u0627\u06CC \u0633\u0631\u0648\u0631 \u062F\u0631 \u0628\u0631\u0631\u0633\u06CC \u06CC\u0627\u062F\u0622\u0648\u0631\u0647\u0627\u06CC \u062A\u0645\u0627\u0633"]
    };
  }
}
var chequeReminderDebounceTimer = null;
var isChequeReminderCheckRunning = false;
function scheduleServerChequeReminderCheck() {
  if (chequeReminderDebounceTimer) {
    clearTimeout(chequeReminderDebounceTimer);
  }
  chequeReminderDebounceTimer = setTimeout(() => {
    chequeReminderDebounceTimer = null;
    checkAndSendServerChequeReminders().catch(
      (e) => console.warn("[Cheque Reminder] Debounced check error:", e)
    );
  }, 2500);
}
function collectActiveChequesForReminder(dbData, todayJalali) {
  const candidates = [];
  const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
  const purchases = Array.isArray(dbData?.purchaseInvoices) ? dbData.purchaseInvoices : [];
  const transactions = Array.isArray(dbData?.customerTransactions) ? dbData.customerTransactions : [];
  const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];
  const usersList = Array.isArray(dbData?.users) ? dbData.users : [];
  const userMap = /* @__PURE__ */ new Map();
  usersList.forEach((u) => {
    if (u?.id) userMap.set(u.id, u);
  });
  const resolveRecordRegistrar = (rec) => {
    const direct = String(rec?.createdByName || rec?.recordedBy || "").trim();
    if (direct) return direct;
    const matched = rec?.createdById ? userMap.get(rec.createdById) : null;
    return String(matched?.fullName || matched?.name || matched?.username || "").trim();
  };
  const customerMap = /* @__PURE__ */ new Map();
  customers.forEach((c) => {
    if (c?.id) customerMap.set(c.id, c);
  });
  const invoiceChequeKeys = /* @__PURE__ */ new Set();
  for (const inv of invoices) {
    if (!inv || inv.isProforma === true || inv.isProforma === "true") continue;
    if (inv.isDeleted || inv.deleted === true) continue;
    if (inv.paymentStatus === "unpaid") continue;
    if (inv.paymentMethod !== "cheque" && !inv.chequeNumber) continue;
    const dueDate = normalizeJalaliDateServer(inv.chequeDueDate);
    const daysRemaining = calculateDaysUntilJalaliDueServer(dueDate, todayJalali);
    if (!dueDate || daysRemaining === null) continue;
    const chequeNumber = String(inv.chequeNumber || "").trim();
    const cust = inv.customerId ? customerMap.get(inv.customerId) : null;
    if (inv.id) {
      invoiceChequeKeys.add(`${inv.id}::${dueDate}::${toEnglishDigitsServer(chequeNumber)}`);
    }
    candidates.push({
      kind: "invoice",
      direction: "receivable",
      record: inv,
      chequeNumber,
      dueDate,
      daysRemaining,
      amount: Number(inv.paidAmount) > 0 ? Number(inv.paidAmount) : Number(inv.finalTotal) || 0,
      counterpartyName: inv.customerName || cust?.name || "\u0645\u0634\u062A\u0631\u06CC",
      counterpartyPhone: inv.customerPhone || cust?.phone || "",
      accountHolder: inv.chequeName || "",
      sourceLabel: `\u0641\u0627\u06A9\u062A\u0648\u0631 \u0641\u0631\u0648\u0634 #${inv.invoiceNumber || inv.id}`,
      registrarName: resolveRecordRegistrar(inv),
      notes: inv.notes || ""
    });
  }
  for (const pur of purchases) {
    if (!pur || pur.isDeleted || pur.deleted === true) continue;
    if (pur.paymentStatus === "unpaid") continue;
    if (pur.paymentMethod !== "cheque" && !pur.chequeNumber) continue;
    const dueDate = normalizeJalaliDateServer(pur.chequeDueDate);
    const daysRemaining = calculateDaysUntilJalaliDueServer(dueDate, todayJalali);
    if (!dueDate || daysRemaining === null) continue;
    candidates.push({
      kind: "purchase",
      direction: "payable",
      record: pur,
      chequeNumber: String(pur.chequeNumber || "").trim(),
      dueDate,
      daysRemaining,
      amount: Number(pur.paidAmount) > 0 ? Number(pur.paidAmount) : Number(pur.finalTotal) || 0,
      counterpartyName: pur.supplierName || "\u062A\u0627\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647",
      counterpartyPhone: pur.supplierPhone || "",
      accountHolder: pur.chequeName || "",
      sourceLabel: `\u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F #${pur.invoiceNumber || pur.id}`,
      registrarName: resolveRecordRegistrar(pur),
      notes: pur.notes || ""
    });
  }
  for (const tx of transactions) {
    if (!tx || tx.isDeleted || tx.deleted === true) continue;
    if (tx.paymentMethod !== "cheque" && !tx.chequeDueDate) continue;
    const dueDate = normalizeJalaliDateServer(tx.chequeDueDate);
    const daysRemaining = calculateDaysUntilJalaliDueServer(dueDate, todayJalali);
    if (!dueDate || daysRemaining === null) continue;
    const chequeNumber = String(tx.trackingNumber || tx.chequeNumber || "").trim();
    if (tx.invoiceId && invoiceChequeKeys.has(`${tx.invoiceId}::${dueDate}::${toEnglishDigitsServer(chequeNumber)}`)) {
      continue;
    }
    const cust = tx.customerId ? customerMap.get(tx.customerId) : null;
    const isPayable = tx.type === "debt";
    candidates.push({
      kind: "transaction",
      direction: isPayable ? "payable" : "receivable",
      record: tx,
      chequeNumber,
      dueDate,
      daysRemaining,
      amount: Number(tx.amount) || 0,
      counterpartyName: tx.customerName || cust?.name || "\u0637\u0631\u0641 \u062D\u0633\u0627\u0628",
      counterpartyPhone: cust?.phone || "",
      accountHolder: tx.bankName || "",
      sourceLabel: tx.title || (isPayable ? "\u0686\u06A9 \u067E\u0631\u062F\u0627\u062E\u062A\u06CC \u062F\u0641\u062A\u0631 \u062D\u0633\u0627\u0628" : "\u0686\u06A9 \u062F\u0631\u06CC\u0627\u0641\u062A\u06CC \u062F\u0641\u062A\u0631 \u062D\u0633\u0627\u0628"),
      registrarName: resolveRecordRegistrar(tx),
      notes: tx.notes || ""
    });
  }
  return candidates;
}
async function checkAndSendServerChequeReminders(overrides) {
  if (isChequeReminderCheckRunning) {
    return {
      checkedCount: 0,
      upcomingCount: 0,
      receivableDueCount: 0,
      payableDueCount: 0,
      sentCount: 0,
      sentCheques: [],
      errors: []
    };
  }
  isChequeReminderCheckRunning = true;
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = dbData?.settings || {};
    const isManualForce = Boolean(overrides?.forceSend);
    const isManualCheck = Boolean(overrides?.botToken && overrides?.chatId) || isManualForce;
    const isEnabled = isManualCheck || Boolean(serverSettings?.telegramBotEnabled) && serverSettings?.telegramAutoSendChequeReminder !== false;
    const botToken = sanitizeTelegramBotToken(
      overrides?.botToken || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || ""
    );
    const targetChatId = String(
      overrides?.chatId || serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || ""
    ).trim();
    if (!isEnabled || !botToken || !targetChatId) {
      return {
        checkedCount: 0,
        upcomingCount: 0,
        receivableDueCount: 0,
        payableDueCount: 0,
        sentCount: 0,
        sentCheques: [],
        errors: [
          !isEnabled ? "\u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0686\u06A9 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A." : "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0646\u0627\u0642\u0635 \u0627\u0633\u062A (\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u06CC\u0627 \u0634\u0646\u0627\u0633\u0647 \u0686\u062A \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A)."
        ]
      };
    }
    const todayJalali = getTehranJalaliDateTime().dateOnly;
    const allCheques = collectActiveChequesForReminder(dbData, todayJalali);
    const upcomingCheques = allCheques.filter((c) => c.daysRemaining >= 0 && c.daysRemaining <= 7);
    const receivableDueCount = upcomingCheques.filter((c) => c.direction === "receivable").length;
    const payableDueCount = upcomingCheques.filter((c) => c.direction === "payable").length;
    const sentCheques = [];
    const sentUpdates = [];
    const errors = [];
    const store = serverSettings.storeName || "\u0633\u0627\u0645\u0627\u0646\u0647 \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC \u0648 \u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631\u06CC";
    const currency = serverSettings.currency || "\u062A\u0648\u0645\u0627\u0646";
    for (const item of upcomingCheques) {
      const alreadySentForDate = normalizeJalaliDateServer(item.record?.chequeReminderSentForDate);
      if (!isManualForce && alreadySentForDate === item.dueDate) {
        continue;
      }
      const isPayable = item.direction === "payable";
      const directionBadge = isPayable ? "\u{1F4E4} \u0686\u06A9 \u067E\u0631\u062F\u0627\u062E\u062A\u06CC (\u062A\u0639\u0647\u062F \u0645\u0627\u0644\u06CC)" : "\u{1F4E5} \u0686\u06A9 \u062F\u0631\u06CC\u0627\u0641\u062A\u06CC (\u0648\u0635\u0648\u0644\u06CC)";
      const headerLine = isPayable ? `\u{1F534} <b>\u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u0633\u0631\u0631\u0633\u06CC\u062F \u0686\u06A9 \u067E\u0631\u062F\u0627\u062E\u062A\u06CC</b>` : `\u{1F7E2} <b>\u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u0633\u0631\u0631\u0633\u06CC\u062F \u0686\u06A9 \u062F\u0631\u06CC\u0627\u0641\u062A\u06CC</b>`;
      const countdownLabel = item.daysRemaining === 0 ? "\u0645\u0648\u0639\u062F \u0633\u0631\u0631\u0633\u06CC\u062F \u0627\u0645\u0631\u0648\u0632 \u0627\u0633\u062A!" : item.daysRemaining === 7 ? "\u062F\u0642\u06CC\u0642\u0627\u064B \u06F7 \u0631\u0648\u0632 (\u06CC\u06A9 \u0647\u0641\u062A\u0647) \u062A\u0627 \u0633\u0631\u0631\u0633\u06CC\u062F" : `${toPersianDigitsServer(item.daysRemaining)} \u0631\u0648\u0632 \u0645\u0627\u0646\u062F\u0647 \u062A\u0627 \u0633\u0631\u0631\u0633\u06CC\u062F`;
      const actionHint = isPayable ? "\u0644\u0637\u0641\u0627\u064B \u062C\u0647\u062A \u062A\u0627\u0645\u06CC\u0646 \u0645\u0648\u062C\u0648\u062F\u06CC \u062D\u0633\u0627\u0628 \u0628\u0627\u0646\u06A9\u06CC \u0648 \u062C\u0644\u0648\u06AF\u06CC\u0631\u06CC \u0627\u0632 \u0628\u0631\u06AF\u0634\u062A \u0686\u06A9 \u0627\u0642\u062F\u0627\u0645 \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F." : "\u0644\u0637\u0641\u0627\u064B \u062C\u0647\u062A \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u0628\u0647 \u0635\u0627\u062F\u0631\u06A9\u0646\u0646\u062F\u0647 \u0648 \u067E\u06CC\u06AF\u06CC\u0631\u06CC \u0648\u0635\u0648\u0644 \u0686\u06A9 \u062F\u0631 \u0645\u0648\u0639\u062F \u0645\u0642\u0631\u0631 \u0627\u0642\u062F\u0627\u0645 \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F.";
      const messageLines = [
        headerLine,
        `\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`,
        `\u{1F3F7}\uFE0F <b>\u0646\u0648\u0639 \u0686\u06A9:</b> ${directionBadge}`,
        `\u23F3 <b>\u0648\u0636\u0639\u06CC\u062A \u0645\u0648\u0639\u062F:</b> <b>${countdownLabel}</b>`,
        `\u{1F4C5} <b>\u062A\u0627\u0631\u06CC\u062E \u0633\u0631\u0631\u0633\u06CC\u062F:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(item.dueDate))}</code>`,
        item.chequeNumber ? `\u{1F9FE} <b>\u0634\u0645\u0627\u0631\u0647 \u0686\u06A9 / \u0635\u06CC\u0627\u062F:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(item.chequeNumber))}</code>` : "",
        `\u{1F4B0} <b>\u0645\u0628\u0644\u063A \u0686\u06A9:</b> <b>${toPersianDigitsServer(formatPriceServer(item.amount))} ${escapeTelegramHtml(currency)}</b>`,
        `\u{1F464} <b>${isPayable ? "\u062F\u0631 \u0648\u062C\u0647 / \u062A\u0627\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647" : "\u0635\u0627\u062F\u0631\u06A9\u0646\u0646\u062F\u0647 / \u0645\u0634\u062A\u0631\u06CC"}:</b> <b>${escapeTelegramHtml(item.counterpartyName)}</b>`,
        item.counterpartyPhone ? `\u{1F4DE} <b>\u062A\u0644\u0641\u0646:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(item.counterpartyPhone))}</code>` : "",
        item.accountHolder ? `\u{1F3E6} <b>\u0628\u0627\u0646\u06A9 / \u0635\u0627\u062D\u0628 \u062D\u0633\u0627\u0628:</b> ${escapeTelegramHtml(item.accountHolder)}` : "",
        `\u{1F4C4} <b>\u0645\u0633\u062A\u0646\u062F \u062B\u0628\u062A:</b> ${escapeTelegramHtml(item.sourceLabel)}`,
        item.registrarName ? `\u{1F468}\u200D\u{1F4BC} <b>\u062B\u0628\u062A\u200C\u06A9\u0646\u0646\u062F\u0647:</b> <b>${escapeTelegramHtml(item.registrarName)}</b>` : "",
        item.notes ? `\u{1F4DD} <b>\u062A\u0648\u0636\u06CC\u062D\u0627\u062A:</b> <i>${escapeTelegramHtml(item.notes)}</i>` : "",
        `\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501`,
        `\u{1F514} <b>\u062A\u0648\u0635\u06CC\u0647:</b> ${actionHint}`,
        store ? `\u{1F3EA} <i>${escapeTelegramHtml(store)}</i>` : ""
      ].filter(Boolean);
      try {
        const { ok, data } = await callTelegramApi("sendMessage", {
          token: botToken,
          body: {
            chat_id: targetChatId,
            text: messageLines.join("\n"),
            parse_mode: "HTML"
          }
        });
        if (ok && data.ok) {
          sentUpdates.push({
            kind: item.kind,
            recordId: item.record?.id,
            invoiceNumber: item.record?.invoiceNumber,
            chequeNumber: item.chequeNumber,
            dueDate: item.dueDate,
            sentAt: (/* @__PURE__ */ new Date()).toISOString()
          });
          sentCheques.push({
            direction: item.direction,
            chequeNumber: item.chequeNumber || "\u0628\u062F\u0648\u0646 \u0634\u0645\u0627\u0631\u0647",
            dueDate: item.dueDate,
            counterparty: item.counterpartyName
          });
          console.log(
            `[Cheque Reminder] Sent 7-day alert for ${item.direction} cheque (${item.chequeNumber || item.sourceLabel}, due ${item.dueDate}) to Telegram.`
          );
        } else {
          errors.push(
            `\u0686\u06A9 ${item.chequeNumber || item.counterpartyName}: ${data.description || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u0633\u0627\u0644 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645"}`
          );
        }
      } catch (err) {
        errors.push(
          `\u0686\u06A9 ${item.chequeNumber || item.counterpartyName}: ${err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u062A\u0644\u06AF\u0631\u0627\u0645"}`
        );
      }
    }
    if (sentUpdates.length > 0) {
      await enqueueDbWrite(async () => {
        const { data: latestDb } = await getLatestConvergedDatabase(true);
        const nextDb = {
          ...latestDb,
          invoices: Array.isArray(latestDb?.invoices) ? [...latestDb.invoices] : [],
          purchaseInvoices: Array.isArray(latestDb?.purchaseInvoices) ? [...latestDb.purchaseInvoices] : [],
          customerTransactions: Array.isArray(latestDb?.customerTransactions) ? [...latestDb.customerTransactions] : []
        };
        for (const upd of sentUpdates) {
          const collectionKey = upd.kind === "invoice" ? "invoices" : upd.kind === "purchase" ? "purchaseInvoices" : "customerTransactions";
          const list = nextDb[collectionKey];
          const idx = list.findIndex((rec) => {
            if (!rec || rec.isDeleted || rec.deleted === true) return false;
            if (upd.recordId) return rec.id === upd.recordId;
            if (upd.kind === "transaction") {
              return normalizeJalaliDateServer(rec.chequeDueDate) === upd.dueDate && String(rec.trackingNumber || rec.chequeNumber || "").trim() === upd.chequeNumber;
            }
            return rec.invoiceNumber === upd.invoiceNumber && normalizeJalaliDateServer(rec.chequeDueDate) === upd.dueDate;
          });
          if (idx >= 0) {
            list[idx] = {
              ...list[idx],
              chequeReminderSentAt: upd.sentAt,
              chequeReminderSentForDate: upd.dueDate
            };
          }
        }
        appendLogToDbObject(nextDb, void 0, {
          actionType: "cheque_telegram_reminder_sent",
          actionTitle: "\u0627\u0631\u0633\u0627\u0644 \u062E\u0648\u062F\u06A9\u0627\u0631 \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u0633\u0631\u0631\u0633\u06CC\u062F \u0686\u06A9 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645",
          details: `\u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u06CC\u06A9 \u0647\u0641\u062A\u0647 \u0642\u0628\u0644 \u0628\u0631\u0627\u06CC ${toPersianDigitsServer(sentCheques.length)} \u0641\u0642\u0631\u0647 \u0686\u06A9 (${sentCheques.map((c) => `${c.direction === "payable" ? "\u067E\u0631\u062F\u0627\u062E\u062A\u06CC" : "\u062F\u0631\u06CC\u0627\u0641\u062A\u06CC"} ${c.counterparty} - \u0633\u0631\u0631\u0633\u06CC\u062F ${c.dueDate}`).join("\u060C ")}) \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F.`,
          category: "system",
          severity: "info",
          entityType: "cheque",
          entityLabel: `${toPersianDigitsServer(sentCheques.length)} \u0686\u06A9`,
          metadata: {
            sentCount: sentCheques.length,
            receivableDueCount,
            payableDueCount
          }
        });
        nextDb.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        await writeDatabaseAsync(nextDb, true, true);
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(nextDb);
          } catch (pgErr) {
            console.warn("[Postgres Cheque Reminder Sync Notice]:", pgErr?.message);
          }
        }
      });
    }
    return {
      checkedCount: allCheques.length,
      upcomingCount: upcomingCheques.length,
      receivableDueCount,
      payableDueCount,
      sentCount: sentCheques.length,
      sentCheques,
      errors
    };
  } catch (err) {
    console.error("[Cheque Reminder] Error running check:", err);
    return {
      checkedCount: 0,
      upcomingCount: 0,
      receivableDueCount: 0,
      payableDueCount: 0,
      sentCount: 0,
      sentCheques: [],
      errors: [err?.message || "\u062E\u0637\u0627\u06CC \u0633\u0631\u0648\u0631 \u062F\u0631 \u0628\u0631\u0631\u0633\u06CC \u0633\u0631\u0631\u0633\u06CC\u062F \u0686\u06A9\u200C\u0647\u0627"]
    };
  } finally {
    isChequeReminderCheckRunning = false;
  }
}
function startTelegramReminderSchedulers() {
  const proformaStartupTimer = setTimeout(() => {
    checkAndSendServerProformaReminders().catch((e) => console.warn("[Proforma Reminder] Initial check error:", e));
  }, 1e4);
  proformaStartupTimer.unref();
  const proformaInterval = setInterval(() => {
    checkAndSendServerProformaReminders().catch((e) => console.warn("[Proforma Reminder] Interval check error:", e));
  }, 30 * 60 * 1e3);
  proformaInterval.unref();
  const followUpStartupTimer = setTimeout(() => {
    checkAndSendCustomerFollowUpReminders().catch((e) => console.warn("[Follow-Up Reminder] Initial check error:", e));
  }, 12e3);
  followUpStartupTimer.unref();
  const followUpInterval = setInterval(() => {
    checkAndSendCustomerFollowUpReminders().catch((e) => console.warn("[Follow-Up Reminder] Interval check error:", e));
  }, 15 * 60 * 1e3);
  followUpInterval.unref();
  const chequeStartupTimer = setTimeout(() => {
    checkAndSendServerChequeReminders().catch((e) => console.warn("[Cheque Reminder] Initial check error:", e));
  }, 15e3);
  chequeStartupTimer.unref();
  const chequeInterval = setInterval(() => {
    checkAndSendServerChequeReminders().catch((e) => console.warn("[Cheque Reminder] Interval check error:", e));
  }, 30 * 60 * 1e3);
  chequeInterval.unref();
  return () => {
    clearTimeout(proformaStartupTimer);
    clearInterval(proformaInterval);
    clearTimeout(followUpStartupTimer);
    clearInterval(followUpInterval);
    if (chequeReminderDebounceTimer) {
      clearTimeout(chequeReminderDebounceTimer);
      chequeReminderDebounceTimer = null;
    }
    clearTimeout(chequeStartupTimer);
    clearInterval(chequeInterval);
  };
}

// server/routes/systemRoutes.ts
var import_express = __toESM(require("express"), 1);
var import_fs5 = __toESM(require("fs"), 1);
function registerHealthRoute(app2, deps) {
  app2.get("/api/health", async (_req, res) => {
    let dbStats = { exists: false, sizeBytes: 0 };
    try {
      const stat = await import_fs5.default.promises.stat(deps.dbFile);
      dbStats = { exists: true, sizeBytes: stat.size };
    } catch {
      dbStats = { exists: false, sizeBytes: 0 };
    }
    let backupsTotal = 0;
    try {
      const files = await import_fs5.default.promises.readdir(deps.backupsDir);
      backupsTotal = files.filter((f) => f.endsWith(".json")).length;
    } catch {
      backupsTotal = 0;
    }
    res.status(200).json({
      ok: true,
      status: "ok",
      mode: process.env.NODE_ENV || "development",
      timestamp: Date.now(),
      serverTime: (/* @__PURE__ */ new Date()).toISOString(),
      database: dbStats,
      postgres: deps.getPostgresStatus(),
      backups: {
        total: backupsTotal,
        autoBackupIntervalHours: 4
      }
    });
  });
}
function registerDatabaseDiagnosticRoutes(app2, deps) {
  app2.get("/api/database/status", deps.requireAdmin, async (_req, res) => {
    try {
      const diag = await deps.testPostgresConnectionDetails();
      let localFileStats = { exists: false, sizeBytes: 0, path: deps.dbFile };
      try {
        const s = await import_fs5.default.promises.stat(deps.dbFile);
        localFileStats = { exists: true, sizeBytes: s.size, path: deps.dbFile };
      } catch {
        localFileStats = { exists: false, sizeBytes: 0, path: deps.dbFile };
      }
      const backups = deps.getBackupsList();
      res.json({
        success: true,
        postgres: diag,
        localFile: localFileStats,
        backupsCount: backups.length,
        serverTime: (/* @__PURE__ */ new Date()).toISOString()
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/database/test", deps.requireAdmin, async (_req, res) => {
    try {
      const result = await deps.testPostgresConnectionDetails();
      res.json(result);
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
}
function registerDatabaseMaintenanceRoutes(app2, deps) {
  app2.post("/api/database/force-sync", deps.requireAdmin, async (_req, res) => {
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const dataToSync = dbData || await loadStateFromPostgres() || readDatabase();
      const pgStatus = getPostgresStatus();
      if (!pgStatus.connected) {
        const test = await deps.testPostgresConnectionDetails();
        if (!test.connected) {
          return res.status(503).json({
            success: false,
            message: "\u0627\u0645\u06A9\u0627\u0646 \u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 PostgreSQL \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u0631\u0648\u0634\u0646 \u0628\u0648\u062F\u0646 \u06A9\u0627\u0646\u062A\u06CC\u0646\u0631 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0627\u0637\u0645\u06CC\u0646\u0627\u0646 \u062D\u0627\u0635\u0644 \u06A9\u0646\u06CC\u062F.",
            details: test
          });
        }
      }
      const saved = await saveStateToPostgres(dataToSync);
      if (saved) {
        return res.json({
          success: true,
          message: "\u06A9\u0644\u06CC\u0647 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0633\u06CC\u0633\u062A\u0645 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062F\u0631 \u062C\u062F\u0627\u0648\u0644 \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 PostgreSQL (mana_db) \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0648 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F."
        });
      }
      const errDetail = getLastPostgresSaveError();
      return res.status(500).json({
        success: false,
        message: errDetail ? `\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u062F\u0631 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 PostgreSQL: ${errDetail}` : "\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u062F\u0631 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 PostgreSQL. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u0627\u062A\u0635\u0627\u0644 \u06A9\u0627\u0646\u062A\u06CC\u0646\u0631 \u0627\u0637\u0645\u06CC\u0646\u0627\u0646 \u062D\u0627\u0635\u0644 \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F."
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
  const handleSecureDatabaseDump = async (_req, res) => {
    try {
      setNoCacheHeaders(res);
      const dump = await exportLiveDatabaseDump(async () => {
        const { data } = await getLatestConvergedDatabase();
        return data || readDatabase();
      });
      res.setHeader("Content-Type", "application/sql; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${dump.filename}"`);
      res.send(dump.sql);
    } catch (err) {
      console.error("[Database Dump Error]:", err);
      res.status(500).json({ success: false, message: `\u062E\u0637\u0627 \u062F\u0631 \u062A\u0647\u06CC\u0647 \u062E\u0631\u0648\u062C\u06CC \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633: ${err.message}` });
    }
  };
  app2.get("/api/database/dump-sql", deps.requireAdmin, handleSecureDatabaseDump);
  app2.all("/api/database/export-sql", deps.requireAdmin, handleSecureDatabaseDump);
  app2.post(
    "/api/database/import-sql",
    deps.requireAdmin,
    import_express.default.text({ type: ["application/sql", "text/plain"], limit: "50mb" }),
    async (req, res) => {
      try {
        if (String(req.headers["x-confirm-sql-import"] || "").toLowerCase() !== "true") {
          return res.status(400).json({
            success: false,
            message: "\u0628\u0631\u0627\u06CC \u0627\u062C\u0631\u0627\u06CC \u0641\u0627\u06CC\u0644 SQL \u062A\u0627\u06CC\u06CC\u062F \u0635\u0631\u06CC\u062D \u0645\u062F\u06CC\u0631 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A."
          });
        }
        const rawSql = typeof req.body === "string" ? req.body : req.body?.sql;
        if (!rawSql || typeof rawSql !== "string" || rawSql.trim().length === 0) {
          return res.status(400).json({ success: false, message: "\u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0627\u06CC\u0644 SQL \u0627\u0631\u0633\u0627\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
        }
        const strippedSqlForScan = rawSql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\r\n]*/g, " ");
        const forbiddenSqlPatterns = [
          { pattern: /\bALTER\s+SYSTEM\b/i, label: "ALTER SYSTEM" },
          { pattern: /\b(?:CREATE|ALTER|DROP)\s+(?:ROLE|USER)\b/i, label: "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0646\u0642\u0634 \u06CC\u0627 \u06A9\u0627\u0631\u0628\u0631 \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647" },
          { pattern: /\b(?:CREATE|ALTER|DROP)\s+DATABASE\b/i, label: "\u0627\u06CC\u062C\u0627\u062F\u060C \u062A\u063A\u06CC\u06CC\u0631 \u06CC\u0627 \u062D\u0630\u0641 \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647" },
          { pattern: /\b(?:CREATE|ALTER|DROP)\s+SCHEMA\b/i, label: "\u062A\u063A\u06CC\u06CC\u0631 \u0633\u0627\u062E\u062A\u0627\u0631 Schema \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647" },
          { pattern: /\b(?:CREATE|ALTER)\s+(?:EXTENSION|FUNCTION|PROCEDURE)\b/i, label: "\u0627\u06CC\u062C\u0627\u062F \u0627\u0641\u0632\u0648\u0646\u0647 \u06CC\u0627 \u062A\u0627\u0628\u0639 \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647" },
          { pattern: /\b(?:CREATE|ALTER|DROP)\s+(?:EVENT\s+)?TRIGGER\b/i, label: "\u0627\u06CC\u062C\u0627\u062F \u06CC\u0627 \u062A\u063A\u06CC\u06CC\u0631 Trigger \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647" },
          { pattern: /\bSECURITY\s+DEFINER\b/i, label: "SECURITY DEFINER" },
          { pattern: /\bDO\s+(?:\$\$|\$[a-zA-Z0-9_]*\$|')/i, label: "\u0628\u0644\u0648\u06A9 \u0627\u062C\u0631\u0627\u06CC\u06CC PL/pgSQL (DO)" },
          { pattern: /\b(?:EXECUTE|PREPARE|DEALLOCATE|CALL|LOAD)\b/i, label: "\u062F\u0633\u062A\u0648\u0631 \u0627\u062C\u0631\u0627\u06CC\u06CC \u067E\u0648\u06CC\u0627 (EXECUTE/PREPARE/CALL/LOAD)" },
          { pattern: /\b(?:GRANT|REVOKE)\b/i, label: "\u062A\u063A\u06CC\u06CC\u0631 \u0645\u062C\u0648\u0632\u0647\u0627\u06CC \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647" },
          { pattern: /\bSET\s+(?:ROLE|SESSION\s+AUTHORIZATION|(?:LOCAL\s+|SESSION\s+)?search_path)\b/i, label: "\u062A\u063A\u06CC\u06CC\u0631 \u0646\u0642\u0634 \u06CC\u0627 \u0645\u0633\u06CC\u0631 \u062C\u0633\u062A\u062C\u0648\u06CC \u0646\u0634\u0633\u062A \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647" },
          { pattern: /\b(?:INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP)\b[\s\S]*?\bpg_(?:catalog|proc|authid|roles|shadow|class|extension)\b/i, label: "\u062F\u0633\u062A\u06A9\u0627\u0631\u06CC \u062C\u062F\u0627\u0648\u0644 \u0633\u06CC\u0633\u062A\u0645\u06CC PostgreSQL" },
          { pattern: /\bCOPY\b[\s\S]*?\b(?:PROGRAM|FROM\s+['"])/i, label: "COPY PROGRAM / FILE" },
          { pattern: /\bpg_execute_server_program\b/i, label: "pg_execute_server_program" },
          { pattern: /\bpg_read_(?:server_|binary_)?file\b/i, label: "pg_read_file" },
          { pattern: /\bpg_write_file\b/i, label: "pg_write_file" },
          { pattern: /\bpg_(?:ls_dir|stat_file)\b/i, label: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0641\u0627\u06CC\u0644\u200C\u0633\u06CC\u0633\u062A\u0645 \u0633\u0631\u0648\u0631" },
          { pattern: /\bdblink\b/i, label: "dblink" },
          { pattern: /\blo_import\b|\blo_export\b/i, label: "lo_import / lo_export" },
          { pattern: /(^|\n)\s*\\!/, label: "\u062F\u0633\u062A\u0648\u0631 \u0633\u06CC\u0633\u062A\u0645\u06CC psql" }
        ];
        for (const rule of forbiddenSqlPatterns) {
          if (rule.pattern.test(strippedSqlForScan) || rule.pattern.test(rawSql)) {
            return res.status(400).json({
              success: false,
              message: `\u0639\u0645\u0644\u06CC\u0627\u062A \u0645\u0633\u062F\u0648\u062F \u0634\u062F: \u0641\u0627\u06CC\u0644 SQL \u062D\u0627\u0648\u06CC \u062F\u0633\u062A\u0648\u0631 \u063A\u06CC\u0631\u0645\u062C\u0627\u0632 (${rule.label}) \u0627\u0633\u062A.`
            });
          }
        }
        const pgStatus = getPostgresStatus();
        if (!pgStatus.connected) {
          return res.status(503).json({
            success: false,
            message: "\u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 PostgreSQL \u0645\u062A\u0635\u0644 \u0646\u06CC\u0633\u062A. \u0628\u0631\u0627\u06CC \u0627\u062C\u0631\u0627\u06CC \u062F\u0633\u062A\u0648\u0631\u0627\u062A SQL \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0628\u0627\u06CC\u062F \u0641\u0639\u0627\u0644 \u0628\u0627\u0634\u062F."
          });
        }
        const freshData = await enqueueDbWrite(async () => {
          const execResult = await executeRawSql(rawSql);
          if (!execResult.success) {
            const err = new Error(execResult.message || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u062C\u0631\u0627\u06CC \u0627\u0633\u06A9\u0631\u06CC\u067E\u062A SQL");
            err.execResult = execResult;
            throw err;
          }
          const reloaded = await loadStateFromPostgres();
          if (reloaded) {
            await writeDatabaseAsync(reloaded, true, false);
          }
          return reloaded;
        }).catch((err) => {
          if (err?.execResult) {
            res.status(500).json(err.execResult);
            return void 0;
          }
          throw err;
        });
        if (res.headersSent) return;
        const authUser = req.authUser;
        const liveUsers = freshData?.users || [];
        const actor = liveUsers.find((u) => u.id === authUser?.userId);
        await recordServerActivityLog(req, {
          userId: authUser?.userId || "admin",
          userName: actor?.fullName || authUser?.username || "\u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645",
          userRole: actor?.role || authUser?.role || "admin",
          userRoleTitle: actor?.roleTitle,
          category: "system",
          actionType: "import_sql",
          actionTitle: "\u0627\u062C\u0631\u0627\u06CC \u0627\u0633\u06A9\u0631\u06CC\u067E\u062A \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC SQL",
          details: `\u0627\u062C\u0631\u0627\u06CC \u0645\u0633\u062A\u0642\u06CC\u0645 \u0641\u0627\u06CC\u0644 SQL \u0631\u0648\u06CC \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 PostgreSQL \u062A\u0648\u0633\u0637 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 (${actor?.fullName || authUser?.username || "admin"})`,
          severity: "critical"
        });
        res.json({
          success: true,
          message: "\u0641\u0627\u06CC\u0644 \u0627\u0633\u06A9\u0631\u06CC\u067E\u062A SQL \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062F\u0631 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 mana_db \u0627\u062C\u0631\u0627 \u0648 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0634\u062F."
        });
      } catch (err) {
        res.status(500).json({ success: false, message: err.message });
      }
    }
  );
  app2.post("/api/database/snapshot", deps.requireAdmin, async (req, res) => {
    try {
      const label = req.body?.label || "\u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0645\u0633\u062A\u0642\u06CC\u0645 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633";
      let data = await loadStateFromPostgres();
      if (!data) {
        data = readDatabase();
      }
      const snapResult = await createPostgresDbBackupRecord(label, data);
      res.json(snapResult);
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
}

// server/routes/authRoutes.ts
var import_crypto6 = __toESM(require("crypto"), 1);
var ADMIN_RECOVERY_TTL_MS = 5 * 60 * 1e3;
var ADMIN_RECOVERY_COOLDOWN_MS = 60 * 1e3;
var ADMIN_RECOVERY_MAX_ATTEMPTS = 5;
var authGuardMiddleware = async (req, res, next) => {
  try {
    if (req.method === "OPTIONS") return next();
    const p = req.path;
    if (p === "/health" || p === "/auth/bootstrap" || p === "/auth/setup-admin" || p === "/auth/login" || p === "/auth/logout" || p === "/auth/recovery/request-telegram" || p === "/auth/recovery/confirm-telegram" || p === "/telegram/webhook" || p.startsWith("/peer-sync/") || p.startsWith("/public/invoice/")) {
      return next();
    }
    const hasBearerToken = typeof req.headers.authorization === "string" && req.headers.authorization.startsWith("Bearer ") && req.headers.authorization.slice(7).trim().length > 0;
    const methodUpper = req.method.toUpperCase();
    if (!hasBearerToken && !["GET", "HEAD", "OPTIONS"].includes(methodUpper)) {
      const originHeader = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
      const refererHeader = typeof req.headers.referer === "string" ? req.headers.referer.trim() : "";
      const sourceOrigin = originHeader || (() => {
        if (!refererHeader) return "";
        try {
          return new URL(refererHeader).origin;
        } catch {
          return "";
        }
      })();
      if (sourceOrigin) {
        const host = sanitizeHostHeaderServer(req.headers.host);
        const forwardedHost = sanitizeHostHeaderServer(req.headers["x-forwarded-host"]);
        const matchesHost = Boolean(
          host && (sourceOrigin === `https://${host}` || sourceOrigin === `http://${host}`) || forwardedHost && (sourceOrigin === `https://${forwardedHost}` || sourceOrigin === `http://${forwardedHost}`) || ALLOWED_ORIGINS.includes(sourceOrigin)
        );
        if (!matchesHost) {
          return res.status(403).json({
            success: false,
            code: "CSRF_ORIGIN_MISMATCH",
            message: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u063A\u06CC\u06CC\u0631 \u062F\u0627\u062F\u0647 \u0627\u0632 \u0645\u0628\u062F\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0645\u0633\u062F\u0648\u062F \u0634\u062F."
          });
        }
      } else {
        const xrw = String(req.headers["x-requested-with"] || "").trim();
        if (!xrw) {
          return res.status(403).json({
            success: false,
            code: "CSRF_HEADER_REQUIRED",
            message: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u063A\u06CC\u06CC\u0631 \u062F\u0627\u062F\u0647 \u0641\u0627\u0642\u062F \u0647\u062F\u0631 \u0627\u0645\u0646\u06CC\u062A\u06CC \u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A."
          });
        }
      }
    }
    const token = extractAuthToken(req);
    const payload = verifySessionToken(token);
    if (!payload) {
      return res.status(401).json({
        success: false,
        code: "UNAUTHORIZED",
        message: "\u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A \u06CC\u0627 \u0645\u0646\u0642\u0636\u06CC \u0634\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0645\u062C\u062F\u062F\u0627\u064B \u0648\u0627\u0631\u062F \u0633\u06CC\u0633\u062A\u0645 \u0634\u0648\u06CC\u062F."
      });
    }
    const converged = await getLatestConvergedDatabase();
    req._convergedDb = converged;
    const { data: dbData } = converged;
    const usersList = Array.isArray(dbData?.users) && dbData.users.length > 0 ? dbData.users : DEFAULT_INITIAL_DATA.users;
    const liveUser = usersList.find((u) => u?.id === payload.userId);
    if (!liveUser || liveUser.isActive === false) {
      clearSessionCookie(res, req);
      return res.status(401).json({
        success: false,
        code: "UNAUTHORIZED",
        message: "\u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u06CC\u0627 \u062D\u0630\u0641 \u0634\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0645\u062C\u062F\u062F\u0627\u064B \u0648\u0627\u0631\u062F \u0633\u06CC\u0633\u062A\u0645 \u0634\u0648\u06CC\u062F."
      });
    }
    if (payload.pwSig && payload.pwSig !== computeSessionFingerprint(liveUser)) {
      clearSessionCookie(res, req);
      return res.status(401).json({
        success: false,
        code: "SESSION_REVOKED",
        message: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A \u0648 \u0646\u0634\u0633\u062A \u0642\u0628\u0644\u06CC \u0645\u0646\u0642\u0636\u06CC \u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0645\u062C\u062F\u062F\u0627\u064B \u0648\u0627\u0631\u062F \u0634\u0648\u06CC\u062F."
      });
    }
    if (liveUser.mustChangePassword === true && !["GET", "HEAD", "OPTIONS"].includes(methodUpper) && p !== "/auth/change-password" && p !== "/auth/logout" && p !== "/auth/switch-user") {
      return res.status(403).json({
        success: false,
        code: "PASSWORD_CHANGE_REQUIRED",
        message: "\u067E\u06CC\u0634 \u0627\u0632 \u0627\u0646\u062C\u0627\u0645 \u0647\u0631 \u0639\u0645\u0644\u06CC\u0627\u062A\u06CC\u060C \u0627\u0628\u062A\u062F\u0627 \u0628\u0627\u06CC\u062F \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0627\u0648\u0644\u06CC\u0647 \u062E\u0648\u062F \u0631\u0627 \u062A\u063A\u06CC\u06CC\u0631 \u062F\u0647\u06CC\u062F."
      });
    }
    req.authUser = {
      ...payload,
      username: String(liveUser.username || payload.username),
      role: String(liveUser.role || payload.role),
      permissions: normalizeUserPermissionsServer(liveUser.role, liveUser.permissions)
    };
    next();
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
var readOnlyAccountantGuard = async (req, res, next) => {
  try {
    const method = req.method.toUpperCase();
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
      return next();
    }
    const p = req.path;
    if (p === "/auth/login" || p === "/auth/logout" || p === "/auth/change-password" || p === "/auth/switch-user" || p === "/auth/recovery/request-telegram" || p === "/auth/recovery/confirm-telegram" || p === "/telegram/webhook" || p.startsWith("/peer-sync/") || p.startsWith("/messages") || p.startsWith("/public/invoice/")) {
      return next();
    }
    const authUser = req.authUser;
    if (!authUser) return next();
    if (isReadOnlyRoleUser(authUser)) {
      return res.status(403).json({
        success: false,
        code: "READ_ONLY_ACCOUNTANT",
        message: "\u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0628\u0627 \u0633\u0637\u062D \u062F\u0633\u062A\u0631\u0633\u06CC \u062D\u0633\u0627\u0628\u062F\u0627\u0631 \u0641\u0642\u0637 \u0645\u062C\u0627\u0632 \u0628\u0647 \u0645\u0634\u0627\u0647\u062F\u0647 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0627\u0633\u062A \u0648 \u0627\u0645\u06A9\u0627\u0646 \u062B\u0628\u062A\u060C \u0648\u06CC\u0631\u0627\u06CC\u0634 \u06CC\u0627 \u062D\u0630\u0641 \u0646\u062F\u0627\u0631\u062F."
      });
    }
    return next();
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
var requireAdmin = async (req, res, next) => {
  try {
    const authUser = req.authUser;
    if (!authUser) {
      return res.status(401).json({ success: false, message: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
    }
    if (!isAdminUser(authUser)) {
      return res.status(403).json({
        success: false,
        message: "\u0627\u06CC\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A \u0645\u0646\u062D\u0635\u0631\u0627\u064B \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A."
      });
    }
    next();
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
var requireAdminOrInventory = async (req, res, next) => {
  try {
    const authUser = req.authUser;
    if (!authUser) {
      return res.status(401).json({ success: false, message: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
    }
    if (!isAdminUser(authUser) && !authUser.permissions?.canManageInventory) {
      return res.status(403).json({
        success: false,
        message: "\u0627\u06CC\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u06CC\u0627 \u0645\u0633\u0626\u0648\u0644 \u0627\u0646\u0628\u0627\u0631 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A."
      });
    }
    next();
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
function registerPublicAuthRoutes(app2, deps) {
  const adminRecoveryCodesMap = /* @__PURE__ */ new Map();
  const authCleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of adminRecoveryCodesMap.entries()) {
      if (now > v.expiresAt) {
        adminRecoveryCodesMap.delete(k);
      }
    }
    for (const [k, v] of loginAttemptsMap.entries()) {
      if (v.lockedUntil > 0 && now > v.lockedUntil || now - v.updatedAt > 15 * 60 * 1e3) {
        loginAttemptsMap.delete(k);
      }
    }
  }, 5 * 60 * 1e3);
  authCleanupTimer.unref();
  app2.get("/api/auth/bootstrap", async (_req, res) => {
    try {
      setNoCacheHeaders(res);
      const { data } = await getLatestConvergedDatabase();
      const s = data?.settings || {};
      const tgToken = sanitizeTelegramBotToken(s.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);
      const tgChatId = String(s.telegramChatId || process.env.TELEGRAM_CHAT_ID || "").trim();
      const usersList = Array.isArray(data?.users) && data.users.length > 0 ? data.users : DEFAULT_INITIAL_DATA.users;
      const needsInitialSetup = !hasConfiguredAdminPassword(usersList) && !INITIAL_ADMIN_PASSWORD;
      res.json({
        success: true,
        requiresAuth: true,
        needsInitialSetup,
        branding: {
          appName: s.appName || DEFAULT_INITIAL_DATA.settings.appName,
          storeName: s.storeName || DEFAULT_INITIAL_DATA.settings.storeName,
          tagline: s.tagline || DEFAULT_INITIAL_DATA.settings.tagline,
          showStoreEditionBadge: s.showStoreEditionBadge !== false
        },
        recovery: {
          telegramEnabled: Boolean(tgToken && tgChatId)
        }
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/auth/setup-admin", authLoginLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      if (INITIAL_ADMIN_PASSWORD) {
        return res.status(403).json({
          success: false,
          code: "SETUP_ALREADY_CONFIGURED",
          message: "\u0631\u0645\u0632 \u0627\u0648\u0644\u06CC\u0647 \u0645\u062F\u06CC\u0631 \u0627\u0632 \u0637\u0631\u06CC\u0642 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0633\u0631\u0648\u0631 \u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC \u0634\u062F\u0647 \u0627\u0633\u062A."
        });
      }
      const rawUsername = String(req.body?.username || "admin").trim().toLowerCase();
      const rawFullName = String(req.body?.fullName || "\u0645\u062F\u06CC\u0631 \u0627\u0631\u0634\u062F \u0633\u06CC\u0633\u062A\u0645").trim().slice(0, 80);
      const rawPassword = String(req.body?.password || "").trim();
      if (!/^[a-z0-9._-]{3,32}$/.test(rawUsername)) {
        return res.status(400).json({
          success: false,
          message: "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u06F3 \u062A\u0627 \u06F3\u06F2 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0648 \u0634\u0627\u0645\u0644 \u062D\u0631\u0648\u0641 \u0627\u0646\u06AF\u0644\u06CC\u0633\u06CC\u060C \u0639\u062F\u062F \u06CC\u0627 . _ - \u0628\u0627\u0634\u062F."
        });
      }
      if (isWeakPasswordServer(rawPassword)) {
        return res.status(400).json({
          success: false,
          message: `\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 ${toPersianDigitsServer(MIN_STRONG_PASSWORD_LENGTH)} \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F \u0648 \u0627\u0632 \u0631\u0645\u0632\u0647\u0627\u06CC \u0633\u0627\u062F\u0647 \u06CC\u0627 \u067E\u06CC\u0634\u200C\u0641\u0631\u0636 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0646\u0634\u0648\u062F.`
        });
      }
      const newHash = hashSecret(rawPassword);
      let createdAdmin = null;
      let alreadyClaimed = false;
      await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const users = Array.isArray(currentDb.users) && currentDb.users.length > 0 ? [...currentDb.users] : [...DEFAULT_INITIAL_DATA.users].map((u) => ({ ...u }));
        if (hasConfiguredAdminPassword(users)) {
          alreadyClaimed = true;
          return;
        }
        const adminIdx = users.findIndex((u) => u?.role === "admin" && u?.isActive !== false);
        if (adminIdx >= 0) {
          createdAdmin = {
            ...users[adminIdx],
            username: rawUsername,
            fullName: rawFullName || users[adminIdx].fullName || "\u0645\u062F\u06CC\u0631 \u0627\u0631\u0634\u062F \u0633\u06CC\u0633\u062A\u0645",
            name: rawFullName || users[adminIdx].fullName || "\u0645\u062F\u06CC\u0631 \u0627\u0631\u0634\u062F \u0633\u06CC\u0633\u062A\u0645",
            password: newHash,
            pin: newHash,
            mustChangePassword: false,
            isActive: true,
            permissions: normalizeUserPermissionsServer("admin", users[adminIdx].permissions)
          };
          users[adminIdx] = createdAdmin;
        } else {
          createdAdmin = {
            id: `user-${import_crypto6.default.randomUUID().slice(0, 8)}`,
            username: rawUsername,
            fullName: rawFullName || "\u0645\u062F\u06CC\u0631 \u0627\u0631\u0634\u062F \u0633\u06CC\u0633\u062A\u0645",
            name: rawFullName || "\u0645\u062F\u06CC\u0631 \u0627\u0631\u0634\u062F \u0633\u06CC\u0633\u062A\u0645",
            role: "admin",
            roleTitle: "\u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0648 \u0631\u0627\u0647\u0628\u0631 \u0633\u06CC\u0633\u062A\u0645",
            permissions: normalizeUserPermissionsServer("admin", null),
            isActive: true,
            avatarColor: "emerald",
            password: newHash,
            pin: newHash,
            mustChangePassword: false,
            createdAt: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)
          };
          users.unshift(createdAdmin);
        }
        const nextRev = (typeof currentDb.revision === "number" ? currentDb.revision : 1) + 1;
        const nextDb = {
          ...currentDb,
          users,
          revision: nextRev,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
          lastUpdated: Date.now()
        };
        appendLogToDbObject(nextDb, req, {
          userId: createdAdmin.id,
          userName: createdAdmin.fullName,
          userRole: createdAdmin.role,
          userRoleTitle: createdAdmin.roleTitle || "\u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645",
          category: "auth",
          actionType: "initial_admin_setup",
          actionTitle: "\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0627\u0648\u0644\u06CC\u0647 \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645",
          details: `\u0627\u06CC\u062C\u0627\u062F \u0648 \u062B\u0628\u062A \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0627\u0645\u0646 \u0627\u0648\u0644\u06CC\u0647 \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \xAB${createdAdmin.fullName}\xBB (${rawUsername})`,
          severity: "critical",
          entityType: "user",
          entityId: createdAdmin.id,
          entityLabel: rawUsername
        });
        await writeDatabaseAsync(nextDb, false, false);
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(nextDb).catch(() => {
          });
        }
      });
      if (alreadyClaimed || !createdAdmin) {
        return res.status(403).json({
          success: false,
          code: "SETUP_ALREADY_COMPLETED",
          message: "\u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0642\u0628\u0644\u0627\u064B \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0634\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0628\u0627 \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0648 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0648\u0627\u0631\u062F \u0634\u0648\u06CC\u062F."
        });
      }
      const token = signSessionToken(createdAdmin);
      setSessionCookie(req, res, token);
      console.log(`[Security] Initial admin account claimed via first-run setup: ${createdAdmin.username}`);
      return res.json({
        success: true,
        token,
        user: sanitizeUserForClient(createdAdmin),
        message: "\u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0634\u062F."
      });
    } catch (err) {
      return res.status(500).json({
        success: false,
        message: err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0627\u0648\u0644\u06CC\u0647 \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631."
      });
    }
  });
  app2.post("/api/auth/recovery/request-telegram", authLoginLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const rawUsername = String(req.body?.username || "admin").trim().toLowerCase();
      if (!rawUsername) {
        return res.status(400).json({ success: false, message: "\u0644\u0637\u0641\u0627\u064B \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0627\u062F\u0645\u06CC\u0646 \u0631\u0627 \u0648\u0627\u0631\u062F \u0646\u0645\u0627\u06CC\u06CC\u062F." });
      }
      const { data: dbData } = await getLatestConvergedDatabase();
      const serverSettings = dbData?.settings || {};
      const botToken = sanitizeTelegramBotToken(
        serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN
      );
      const adminChatId = String(
        serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || ""
      ).trim();
      if (!botToken || !adminChatId) {
        return res.status(400).json({
          success: false,
          message: "\u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u06CC\u0627 \u0634\u0646\u0627\u0633\u0647 \u0686\u062A \u0645\u062F\u06CC\u0631 \u062F\u0631 \u0633\u06CC\u0633\u062A\u0645 \u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u0637\u0631\u06CC\u0642 \u062A\u0631\u0645\u06CC\u0646\u0627\u0644 \u0633\u0631\u0648\u0631 (./reset-admin.sh) \u0627\u0642\u062F\u0627\u0645 \u06A9\u0646\u06CC\u062F."
        });
      }
      const usersList = Array.isArray(dbData?.users) && dbData.users.length > 0 ? dbData.users : DEFAULT_INITIAL_DATA.users;
      const targetAdmin = usersList.find(
        (u) => String(u?.username || "").trim().toLowerCase() === rawUsername && isAdminUser(u)
      );
      const genericSuccessResponse = {
        success: true,
        expiresInSeconds: Math.floor(ADMIN_RECOVERY_TTL_MS / 1e3),
        message: "\u062F\u0631 \u0635\u0648\u0631\u062A \u0645\u0639\u062A\u0628\u0631 \u0628\u0648\u062F\u0646 \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u062F\u06CC\u0631\u060C \u06A9\u062F \u062A\u0623\u06CC\u06CC\u062F \u06F6 \u0631\u0642\u0645\u06CC \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F."
      };
      if (!targetAdmin) {
        return res.json(genericSuccessResponse);
      }
      const existing = adminRecoveryCodesMap.get(rawUsername);
      const now = Date.now();
      if (existing && now - existing.lastSentAt < ADMIN_RECOVERY_COOLDOWN_MS) {
        return res.json(genericSuccessResponse);
      }
      const otpCode = String(import_crypto6.default.randomInt(1e5, 1e6));
      const storeName = escapeTelegramHtml(
        serverSettings?.storeName || serverSettings?.appName || "\u0633\u0627\u0645\u0627\u0646\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0648 \u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631\u06CC"
      );
      const safeUser = escapeTelegramHtml(targetAdmin.username || rawUsername);
      const tgMessage = [
        `\u{1F510} <b>\u06A9\u062F \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645</b>`,
        `\u{1F3EA} \u0633\u0627\u0645\u0627\u0646\u0647: <b>${storeName}</b>`,
        `\u{1F464} \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC: <code>${safeUser}</code>`,
        ``,
        `\u{1F511} \u06A9\u062F \u062A\u0623\u06CC\u06CC\u062F \u06F6 \u0631\u0642\u0645\u06CC \u0634\u0645\u0627:`,
        `<code>${otpCode}</code>`,
        ``,
        `\u23F1 \u0627\u0639\u062A\u0628\u0627\u0631 \u0627\u06CC\u0646 \u06A9\u062F <b>\u06F5 \u062F\u0642\u06CC\u0642\u0647</b> \u0627\u0633\u062A \u0648 \u0641\u0642\u0637 \u06CC\u06A9 \u0628\u0627\u0631 \u0642\u0627\u0628\u0644 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0645\u06CC\u200C\u0628\u0627\u0634\u062F.`,
        `\u26A0\uFE0F \u0627\u06AF\u0631 \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u0648\u0633\u0637 \u0634\u0645\u0627 \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F\u0647\u060C \u0627\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u0631\u0627 \u0646\u0627\u062F\u06CC\u062F\u0647 \u0628\u06AF\u06CC\u0631\u06CC\u062F.`
      ].join("\n");
      const tgResult = await deps.callTelegramApi("sendMessage", {
        token: botToken,
        body: {
          chat_id: adminChatId,
          text: tgMessage,
          parse_mode: "HTML"
        }
      });
      if (!tgResult.ok || tgResult.data?.ok === false) {
        return res.status(502).json({
          success: false,
          message: "\u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0628\u0627 \u062E\u0637\u0627 \u0645\u0648\u0627\u062C\u0647 \u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u062A\u0635\u0627\u0644 \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0631\u062F\u0647 \u06CC\u0627 \u0627\u0632 \u062F\u0633\u062A\u0648\u0631 ./reset-admin.sh \u062F\u0631 \u062A\u0631\u0645\u06CC\u0646\u0627\u0644 VPS \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F."
        });
      }
      if (adminRecoveryCodesMap.size >= 200 && !adminRecoveryCodesMap.has(rawUsername)) {
        for (const [k, v] of adminRecoveryCodesMap.entries()) {
          if (now > v.expiresAt) adminRecoveryCodesMap.delete(k);
        }
        if (adminRecoveryCodesMap.size >= 200) {
          const oldestKey = adminRecoveryCodesMap.keys().next().value;
          if (oldestKey) adminRecoveryCodesMap.delete(oldestKey);
        }
      }
      adminRecoveryCodesMap.set(rawUsername, {
        codeHash: hashSecret(otpCode),
        expiresAt: now + ADMIN_RECOVERY_TTL_MS,
        attempts: 0,
        lastSentAt: now
      });
      await recordServerActivityLog(req, {
        userId: targetAdmin.id,
        userName: targetAdmin.fullName || targetAdmin.username,
        userRole: targetAdmin.role,
        userRoleTitle: targetAdmin.roleTitle || "\u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645",
        category: "auth",
        actionType: "password_recovery_request",
        actionTitle: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06A9\u062F \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0631\u0645\u0632 \u0645\u062F\u06CC\u0631",
        details: `\u0627\u0631\u0633\u0627\u0644 \u06A9\u062F \u062A\u0623\u06CC\u06CC\u062F \u06F6 \u0631\u0642\u0645\u06CC \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0628\u0631\u0627\u06CC \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \xAB${rawUsername}\xBB \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645`,
        severity: "warning",
        entityType: "user",
        entityId: targetAdmin.id,
        entityLabel: targetAdmin.username
      });
      return res.json(genericSuccessResponse);
    } catch (err) {
      return res.status(500).json({
        success: false,
        message: err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u0633\u0627\u0644 \u06A9\u062F \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645."
      });
    }
  });
  app2.post("/api/auth/recovery/confirm-telegram", authLoginLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const rawUsername = String(req.body?.username || "admin").trim().toLowerCase();
      const rawCode = normalizePersianDigitsServer(String(req.body?.code || "")).replace(/\s+/g, "");
      const rawNewPassword = String(req.body?.newPassword || "").trim();
      if (!rawUsername || !rawCode || !rawNewPassword) {
        return res.status(400).json({
          success: false,
          message: "\u0644\u0637\u0641\u0627\u064B \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC\u060C \u06A9\u062F \u062A\u0623\u06CC\u06CC\u062F \u06F6 \u0631\u0642\u0645\u06CC \u0648 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062C\u062F\u06CC\u062F \u0631\u0627 \u06A9\u0627\u0645\u0644 \u0648\u0627\u0631\u062F \u0646\u0645\u0627\u06CC\u06CC\u062F."
        });
      }
      if (rawNewPassword.length < 6) {
        return res.status(400).json({
          success: false,
          message: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062C\u062F\u06CC\u062F \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F6 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F."
        });
      }
      if (WEAK_PASSWORDS_SET.has(normalizePersianDigitsServer(rawNewPassword).toLowerCase())) {
        return res.status(400).json({
          success: false,
          message: "\u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0627\u0632 \u0631\u0645\u0632\u0647\u0627\u06CC \u0633\u0627\u062F\u0647 \u0648 \u067E\u06CC\u0634\u200C\u0641\u0631\u0636 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0631\u0645\u0632 \u0642\u0648\u06CC\u062A\u0631\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F."
        });
      }
      const record = adminRecoveryCodesMap.get(rawUsername);
      if (!record || Date.now() > record.expiresAt) {
        adminRecoveryCodesMap.delete(rawUsername);
        return res.status(400).json({
          success: false,
          message: "\u06A9\u062F \u062A\u0623\u06CC\u06CC\u062F \u0645\u0646\u0642\u0636\u06CC \u0634\u062F\u0647 \u06CC\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0645\u062C\u062F\u062F\u0627\u064B \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0631\u0633\u0627\u0644 \u06A9\u062F \u062F\u0647\u06CC\u062F."
        });
      }
      if (!verifySecret(rawCode, record.codeHash)) {
        record.attempts += 1;
        if (record.attempts >= ADMIN_RECOVERY_MAX_ATTEMPTS) {
          adminRecoveryCodesMap.delete(rawUsername);
          return res.status(429).json({
            success: false,
            message: "\u062A\u0639\u062F\u0627\u062F \u062A\u0644\u0627\u0634\u200C\u0647\u0627\u06CC \u0627\u0634\u062A\u0628\u0627\u0647 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0634\u062F. \u06A9\u062F \u0642\u0628\u0644\u06CC \u0628\u0627\u0637\u0644 \u06AF\u0631\u062F\u06CC\u062F\u061B \u0644\u0637\u0641\u0627\u064B \u06A9\u062F \u062C\u062F\u06CC\u062F \u062F\u0631\u06CC\u0627\u0641\u062A \u06A9\u0646\u06CC\u062F."
          });
        }
        adminRecoveryCodesMap.set(rawUsername, record);
        return res.status(401).json({
          success: false,
          message: `\u06A9\u062F \u062A\u0623\u06CC\u06CC\u062F \u0627\u0634\u062A\u0628\u0627\u0647 \u0627\u0633\u062A. (${toPersianDigitsServer(ADMIN_RECOVERY_MAX_ATTEMPTS - record.attempts)} \u062A\u0644\u0627\u0634 \u0628\u0627\u0642\u06CC\u200C\u0645\u0627\u0646\u062F\u0647)`
        });
      }
      adminRecoveryCodesMap.delete(rawUsername);
      const newHash = hashSecret(rawNewPassword);
      let updatedAdminName = rawUsername;
      await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const users = Array.isArray(currentDb.users) && currentDb.users.length > 0 ? [...currentDb.users] : [...DEFAULT_INITIAL_DATA.users];
        const idx = users.findIndex(
          (u) => String(u?.username || "").trim().toLowerCase() === rawUsername && isAdminUser(u)
        );
        if (idx === -1) {
          throw new Error("\u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \u0628\u0627 \u0627\u06CC\u0646 \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
        }
        updatedAdminName = users[idx].fullName || users[idx].username;
        users[idx] = {
          ...users[idx],
          password: newHash,
          pin: newHash,
          isActive: true
        };
        const nextRev = (typeof currentDb.revision === "number" ? currentDb.revision : 1) + 1;
        const nowIso = (/* @__PURE__ */ new Date()).toISOString();
        const nextDb = {
          ...currentDb,
          users,
          revision: nextRev,
          updatedAt: nowIso,
          lastUpdated: Date.now()
        };
        appendLogToDbObject(nextDb, req, {
          userId: users[idx].id,
          userName: updatedAdminName,
          userRole: users[idx].role,
          userRoleTitle: users[idx].roleTitle || "\u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645",
          category: "auth",
          actionType: "password_recovery_reset",
          actionTitle: "\u0628\u0627\u0632\u0646\u0634\u0627\u0646\u06CC \u0631\u0645\u0632 \u0645\u062F\u06CC\u0631 \u0627\u0632 \u0637\u0631\u06CC\u0642 \u062A\u0644\u06AF\u0631\u0627\u0645",
          details: `\u062A\u063A\u06CC\u06CC\u0631 \u0648 \u0628\u0627\u0632\u0646\u0634\u0627\u0646\u06CC \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \xAB${updatedAdminName}\xBB (${rawUsername}) \u0628\u0627 \u062A\u0623\u06CC\u06CC\u062F \u06A9\u062F \u062A\u0644\u06AF\u0631\u0627\u0645`,
          severity: "critical",
          entityType: "user",
          entityId: users[idx].id,
          entityLabel: rawUsername
        });
        await writeDatabaseAsync(nextDb, false, false);
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(nextDb);
        }
      });
      for (const key of Array.from(loginAttemptsMap.keys())) {
        if (key.endsWith(`:${rawUsername}`)) {
          loginAttemptsMap.delete(key);
        }
      }
      console.log(`[Security Recovery] Admin password reset via Telegram OTP for user: ${rawUsername} (${updatedAdminName})`);
      return res.json({
        success: true,
        message: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0645\u062F\u06CC\u0631 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0627\u0632\u0646\u0634\u0627\u0646\u06CC \u0634\u062F. \u0627\u06A9\u0646\u0648\u0646 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u0628\u0627 \u0631\u0645\u0632 \u062C\u062F\u06CC\u062F \u0648\u0627\u0631\u062F \u0634\u0648\u06CC\u062F."
      });
    } catch (err) {
      return res.status(500).json({
        success: false,
        message: err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062C\u062F\u06CC\u062F."
      });
    }
  });
  app2.post("/api/auth/login", authLoginLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const rawUsername = String(req.body?.username || "").trim().toLowerCase();
      const rawPassword = String(req.body?.password || "").trim();
      if (!rawUsername || !rawPassword) {
        return res.status(400).json({
          success: false,
          message: "\u0644\u0637\u0641\u0627\u064B \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0648 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0631\u0627 \u0648\u0627\u0631\u062F \u0646\u0645\u0627\u06CC\u06CC\u062F."
        });
      }
      const attemptKey = getLoginAttemptKey(req, rawUsername);
      const lockedSeconds = checkLoginLockout(attemptKey);
      if (lockedSeconds > 0) {
        return res.status(429).json({
          success: false,
          retryAfterSeconds: lockedSeconds,
          message: `\u0628\u0647 \u062F\u0644\u06CC\u0644 \u06F5 \u062A\u0644\u0627\u0634 \u0646\u0627\u0645\u0648\u0641\u0642 \u067E\u06CC\u0627\u067E\u06CC\u060C \u062F\u0633\u062A\u0631\u0633\u06CC \u0648\u0631\u0648\u062F \u0628\u0647 \u0645\u062F\u062A ${toPersianDigitsServer(lockedSeconds)} \u062B\u0627\u0646\u06CC\u0647 \u0645\u0633\u062F\u0648\u062F \u0627\u0633\u062A.`
        });
      }
      const { data: dbData } = await getLatestConvergedDatabase();
      const usersList = Array.isArray(dbData?.users) && dbData.users.length > 0 ? dbData.users : DEFAULT_INITIAL_DATA.users;
      const matchedUser = usersList.find(
        (u) => String(u?.username || "").trim().toLowerCase() === rawUsername
      );
      if (!matchedUser) {
        const fail = recordFailedLoginAttempt(attemptKey);
        await recordServerActivityLog(req, {
          userId: "unknown",
          userName: `\u06A9\u0627\u0631\u0628\u0631 \u0646\u0627\u0634\u0646\u0627\u0633 (${rawUsername})`,
          userRole: "unknown",
          category: "auth",
          actionType: fail.lockedSeconds > 0 ? "failed_login_lockout" : "failed_login",
          actionTitle: fail.lockedSeconds > 0 ? "\u0645\u0633\u062F\u0648\u062F\u0633\u0627\u0632\u06CC \u0645\u0648\u0642\u062A \u0648\u0631\u0648\u062F \u0628\u0647 \u0633\u0627\u0645\u0627\u0646\u0647" : "\u062A\u0644\u0627\u0634 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0631\u0627\u06CC \u0648\u0631\u0648\u062F",
          details: fail.lockedSeconds > 0 ? `\u0645\u0633\u062F\u0648\u062F\u0633\u0627\u0632\u06CC \u06F6\u06F0 \u062B\u0627\u0646\u06CC\u0647\u200C\u0627\u06CC \u0628\u0647 \u062F\u0644\u06CC\u0644 \u06F5 \u062A\u0644\u0627\u0634 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0627 \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \xAB${rawUsername}\xBB` : `\u062A\u0644\u0627\u0634 \u0646\u0627\u0645\u0648\u0641\u0642 \u0648\u0631\u0648\u062F \u0628\u0627 \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06CC\u0627\u0641\u062A\u200C\u0646\u0634\u062F\u0647 \xAB${rawUsername}\xBB (${toPersianDigitsServer(fail.attemptsLeft)} \u062A\u0644\u0627\u0634 \u0628\u0627\u0642\u06CC\u200C\u0645\u0627\u0646\u062F\u0647)`,
          severity: fail.lockedSeconds > 0 ? "critical" : "warning"
        });
        return res.status(fail.lockedSeconds > 0 ? 429 : 401).json({
          success: false,
          attemptsLeft: fail.attemptsLeft,
          retryAfterSeconds: fail.lockedSeconds,
          message: fail.lockedSeconds > 0 ? "\u0628\u0647 \u062F\u0644\u06CC\u0644 \u06F5 \u062A\u0644\u0627\u0634 \u0646\u0627\u0645\u0648\u0641\u0642 \u067E\u06CC\u0627\u067E\u06CC\u060C \u062F\u0633\u062A\u0631\u0633\u06CC \u0648\u0631\u0648\u062F \u0645\u0648\u0642\u062A\u0627\u064B \u0628\u0647 \u0645\u062F\u062A \u06F6\u06F0 \u062B\u0627\u0646\u06CC\u0647 \u0645\u0633\u062F\u0648\u062F \u06AF\u0631\u062F\u06CC\u062F." : `\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06CC\u0627 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0627\u0634\u062A\u0628\u0627\u0647 \u0627\u0633\u062A. (${toPersianDigitsServer(fail.attemptsLeft)} \u062A\u0644\u0627\u0634 \u0628\u0627\u0642\u06CC\u200C\u0645\u0627\u0646\u062F\u0647)`
        });
      }
      if (matchedUser.isActive === false) {
        await recordServerActivityLog(req, {
          userId: matchedUser.id,
          userName: matchedUser.fullName || matchedUser.username,
          userRole: matchedUser.role,
          userRoleTitle: matchedUser.roleTitle,
          category: "auth",
          actionType: "failed_login",
          actionTitle: "\u062A\u0644\u0627\u0634 \u0648\u0631\u0648\u062F \u0628\u0647 \u062D\u0633\u0627\u0628 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644",
          details: `\u062C\u0644\u0648\u06AF\u06CC\u0631\u06CC \u0627\u0632 \u0648\u0631\u0648\u062F \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \xAB${matchedUser.fullName || matchedUser.username}\xBB (${matchedUser.username})`,
          severity: "warning"
        });
        return res.status(403).json({
          success: false,
          message: "\u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0628\u0627 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u062A\u0645\u0627\u0633 \u0628\u06AF\u06CC\u0631\u06CC\u062F."
        });
      }
      const isPasswordMatch = verifyUserPasswordServer(matchedUser, rawPassword);
      if (!isPasswordMatch) {
        const fail = recordFailedLoginAttempt(attemptKey);
        await recordServerActivityLog(req, {
          userId: matchedUser.id,
          userName: matchedUser.fullName || matchedUser.username,
          userRole: matchedUser.role,
          userRoleTitle: matchedUser.roleTitle,
          category: "auth",
          actionType: fail.lockedSeconds > 0 ? "failed_login_lockout" : "failed_login",
          actionTitle: fail.lockedSeconds > 0 ? "\u0642\u0641\u0644 \u0634\u062F\u0646 \u0648\u0631\u0648\u062F \u0628\u0647 \u062F\u0644\u06CC\u0644 \u0631\u0645\u0632 \u0627\u0634\u062A\u0628\u0627\u0647" : "\u0648\u0631\u0648\u062F \u0646\u0627\u0645\u0648\u0641\u0642 (\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0646\u0627\u062F\u0631\u0633\u062A)",
          details: fail.lockedSeconds > 0 ? `\u0645\u0633\u062F\u0648\u062F\u0633\u0627\u0632\u06CC \u0645\u0648\u0642\u062A \u0648\u0631\u0648\u062F \u062D\u0633\u0627\u0628 \xAB${matchedUser.fullName || matchedUser.username}\xBB (${matchedUser.username}) \u067E\u0633 \u0627\u0632 \u06F5 \u0628\u0627\u0631 \u0631\u0645\u0632 \u0627\u0634\u062A\u0628\u0627\u0647` : `\u0648\u0627\u0631\u062F \u06A9\u0631\u062F\u0646 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0627\u0634\u062A\u0628\u0627\u0647 \u0628\u0631\u0627\u06CC \xAB${matchedUser.fullName || matchedUser.username}\xBB (${toPersianDigitsServer(fail.attemptsLeft)} \u062A\u0644\u0627\u0634 \u0628\u0627\u0642\u06CC\u200C\u0645\u0627\u0646\u062F\u0647)`,
          severity: fail.lockedSeconds > 0 ? "critical" : "warning"
        });
        return res.status(fail.lockedSeconds > 0 ? 429 : 401).json({
          success: false,
          attemptsLeft: fail.attemptsLeft,
          retryAfterSeconds: fail.lockedSeconds,
          message: fail.lockedSeconds > 0 ? "\u0628\u0647 \u062F\u0644\u06CC\u0644 \u06F5 \u062A\u0644\u0627\u0634 \u0646\u0627\u0645\u0648\u0641\u0642 \u067E\u06CC\u0627\u067E\u06CC\u060C \u062F\u0633\u062A\u0631\u0633\u06CC \u0648\u0631\u0648\u062F \u0645\u0648\u0642\u062A\u0627\u064B \u0628\u0647 \u0645\u062F\u062A \u06F6\u06F0 \u062B\u0627\u0646\u06CC\u0647 \u0645\u0633\u062F\u0648\u062F \u06AF\u0631\u062F\u06CC\u062F." : `\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06CC\u0627 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0627\u0634\u062A\u0628\u0627\u0647 \u0627\u0633\u062A. (${toPersianDigitsServer(fail.attemptsLeft)} \u062A\u0644\u0627\u0634 \u0628\u0627\u0642\u06CC\u200C\u0645\u0627\u0646\u062F\u0647)`
        });
      }
      clearLoginAttempts(attemptKey);
      await enqueueDbWrite(async () => {
        const { data: latestDb } = await getLatestConvergedDatabase(true);
        const hashedResult = !isHashedSecret(matchedUser.password) ? ensureUsersPasswordsHashed(latestDb.users || []) : { changed: false, users: latestDb.users };
        if (hashedResult.changed) {
          latestDb.users = hashedResult.users;
        }
        appendLogToDbObject(latestDb, req, {
          userId: matchedUser.id,
          userName: matchedUser.fullName || matchedUser.username,
          userRole: matchedUser.role,
          userRoleTitle: matchedUser.roleTitle,
          category: "auth",
          actionType: "login",
          actionTitle: "\u0648\u0631\u0648\u062F \u0645\u0648\u0641\u0642 \u0628\u0647 \u0633\u0627\u0645\u0627\u0646\u0647",
          details: `\u0648\u0631\u0648\u062F \u0645\u0648\u0641\u0642 \u06A9\u0627\u0631\u0628\u0631 \xAB${matchedUser.fullName || matchedUser.username}\xBB (${matchedUser.username}) \u0628\u0627 \u0646\u0642\u0634 ${matchedUser.roleTitle || matchedUser.role}`,
          severity: "info",
          entityType: "user",
          entityId: matchedUser.id,
          entityLabel: matchedUser.username
        });
        if (hashedResult.changed) {
          latestDb.revision = (typeof latestDb.revision === "number" ? latestDb.revision : 1) + 1;
        }
        latestDb.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        await writeDatabaseAsync(latestDb, true, false);
        if (getPostgresStatus().connected) {
          saveStateToPostgres(latestDb).catch(() => {
          });
        }
      }).catch(() => {
      });
      const token = signSessionToken(matchedUser);
      setSessionCookie(req, res, token);
      return res.json({
        success: true,
        token,
        user: sanitizeUserForClient(matchedUser)
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/auth/logout", async (req, res) => {
    setNoCacheHeaders(res);
    try {
      const token = extractAuthToken(req);
      const payload = verifySessionToken(token);
      if (payload) {
        const { data: dbData } = await getLatestConvergedDatabase();
        const liveUser = (dbData?.users || []).find((u) => u.id === payload.userId);
        await recordServerActivityLog(req, {
          userId: payload.userId,
          userName: liveUser?.fullName || payload.username,
          userRole: liveUser?.role || payload.role,
          userRoleTitle: liveUser?.roleTitle,
          category: "auth",
          actionType: "logout",
          actionTitle: "\u062E\u0631\u0648\u062C \u0627\u0632 \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC",
          details: `\u062E\u0631\u0648\u062C \u06A9\u0627\u0631\u0628\u0631 \xAB${liveUser?.fullName || payload.username}\xBB (${payload.username}) \u0627\u0632 \u0633\u0627\u0645\u0627\u0646\u0647`,
          severity: "info",
          entityType: "user",
          entityId: payload.userId,
          entityLabel: payload.username
        });
      }
    } catch {
    }
    const authHeader = req.headers.authorization;
    const bearerToken = typeof authHeader === "string" && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME] || "";
    if (!bearerToken || !cookieToken || bearerToken === cookieToken) {
      clearSessionCookie(res, req);
    }
    res.json({ success: true });
  });
  return {
    stopAuthCleanupTimer: () => clearInterval(authCleanupTimer)
  };
}
function registerAuthenticatedAuthRoutes(app2) {
  app2.get("/api/auth/me", async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = req.authUser;
      const { data: dbData } = await getRequestConvergedDatabase(req);
      const liveUser = (dbData?.users || []).find((u) => u.id === authUser.userId);
      if (!liveUser || liveUser.isActive === false) {
        clearSessionCookie(res, req);
        return res.status(401).json({
          success: false,
          code: "UNAUTHORIZED",
          message: "\u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u06CC\u0627 \u062D\u0630\u0641 \u0634\u062F\u0647 \u0627\u0633\u062A."
        });
      }
      const refreshedToken = signSessionToken(liveUser);
      setSessionCookie(req, res, refreshedToken);
      return res.json({
        success: true,
        token: refreshedToken,
        user: sanitizeUserForClient(liveUser)
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/auth/switch-user", authLoginLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = req.authUser;
      const { targetUserId, username, password, directAdminSwitch } = req.body || {};
      const { data: dbData } = await getLatestConvergedDatabase();
      const usersList = Array.isArray(dbData?.users) ? dbData.users : DEFAULT_INITIAL_DATA.users;
      const callerUser = usersList.find((u) => u.id === authUser.userId);
      const callerIsAdmin = Boolean(callerUser && callerUser.isActive !== false && callerUser.role === "admin");
      let targetUser = null;
      if (targetUserId) {
        targetUser = usersList.find((u) => u.id === targetUserId);
      } else if (username) {
        const cleanU = String(username).trim().toLowerCase();
        targetUser = usersList.find((u) => String(u?.username || "").trim().toLowerCase() === cleanU);
      }
      if (!targetUser) {
        return res.status(401).json({ success: false, message: "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06CC\u0627 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0627\u0634\u062A\u0628\u0627\u0647 \u0627\u0633\u062A." });
      }
      if (targetUser.isActive === false) {
        return res.status(403).json({ success: false, message: "\u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A." });
      }
      if (directAdminSwitch === true) {
        if (!callerIsAdmin) {
          return res.status(403).json({ success: false, message: "\u0641\u0642\u0637 \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0645\u062C\u0627\u0632 \u0628\u0647 \u062A\u063A\u06CC\u06CC\u0631 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0646\u0634\u0633\u062A \u0627\u0633\u062A." });
        }
      } else {
        const rawPass = String(password || "").trim();
        const attemptKey = getLoginAttemptKey(req, targetUser.username || String(targetUserId || "switch"));
        const lockedSeconds = checkLoginLockout(attemptKey);
        if (lockedSeconds > 0) {
          return res.status(429).json({
            success: false,
            retryAfterSeconds: lockedSeconds,
            message: `\u0628\u0647 \u062F\u0644\u06CC\u0644 \u062A\u0644\u0627\u0634\u200C\u0647\u0627\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u067E\u06CC\u0627\u067E\u06CC\u060C \u0648\u0631\u0648\u062F \u0628\u0647 \u0645\u062F\u062A ${toPersianDigitsServer(lockedSeconds)} \u062B\u0627\u0646\u06CC\u0647 \u0642\u0641\u0644 \u0627\u0633\u062A.`
          });
        }
        const matchesTarget = verifyUserPasswordServer(targetUser, rawPass);
        const matchesCallerAdmin = callerIsAdmin && callerUser ? verifyUserPasswordServer(callerUser, rawPass) : false;
        if (!matchesTarget && !matchesCallerAdmin) {
          const fail = recordFailedLoginAttempt(attemptKey);
          await recordServerActivityLog(req, {
            userId: targetUser.id,
            userName: targetUser.fullName || targetUser.username,
            userRole: targetUser.role,
            userRoleTitle: targetUser.roleTitle,
            category: "auth",
            actionType: fail.lockedSeconds > 0 ? "failed_login_lockout" : "failed_login",
            actionTitle: fail.lockedSeconds > 0 ? "\u0642\u0641\u0644 \u0645\u0648\u0642\u062A \u062A\u0639\u0648\u06CC\u0636 \u06A9\u0627\u0631\u0628\u0631" : "\u062A\u0644\u0627\u0634 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0631\u0627\u06CC \u062A\u0639\u0648\u06CC\u0636 \u06A9\u0627\u0631\u0628\u0631",
            details: `\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0627\u0634\u062A\u0628\u0627\u0647 \u0647\u0646\u06AF\u0627\u0645 \u062A\u0639\u0648\u06CC\u0636 \u0646\u0634\u0633\u062A \u0628\u0647 \u06A9\u0627\u0631\u0628\u0631 \xAB${targetUser.fullName || targetUser.username}\xBB \u062A\u0648\u0633\u0637 \xAB${callerUser?.fullName || authUser.username}\xBB`,
            severity: fail.lockedSeconds > 0 ? "critical" : "warning"
          });
          return res.status(fail.lockedSeconds > 0 ? 429 : 401).json({
            success: false,
            attemptsLeft: fail.attemptsLeft,
            retryAfterSeconds: fail.lockedSeconds,
            message: fail.lockedSeconds > 0 ? "\u0628\u0647 \u062F\u0644\u06CC\u0644 \u06F5 \u062A\u0644\u0627\u0634 \u0646\u0627\u0645\u0648\u0641\u0642 \u067E\u06CC\u0627\u067E\u06CC\u060C \u0648\u0631\u0648\u062F \u0628\u0647 \u0645\u062F\u062A \u06F6\u06F0 \u062B\u0627\u0646\u06CC\u0647 \u0642\u0641\u0644 \u06AF\u0631\u062F\u06CC\u062F." : `\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0648\u0627\u0631\u062F \u0634\u062F\u0647 \u0646\u0627\u062F\u0631\u0633\u062A \u0627\u0633\u062A. (${toPersianDigitsServer(fail.attemptsLeft)} \u062A\u0644\u0627\u0634 \u0628\u0627\u0642\u06CC\u200C\u0645\u0627\u0646\u062F\u0647)`
          });
        }
        clearLoginAttempts(attemptKey);
      }
      await recordServerActivityLog(req, {
        userId: targetUser.id,
        userName: targetUser.fullName || targetUser.username,
        userRole: targetUser.role,
        userRoleTitle: targetUser.roleTitle,
        category: "auth",
        actionType: "switch_user",
        actionTitle: directAdminSwitch ? "\u062A\u063A\u06CC\u06CC\u0631 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631 \u062A\u0648\u0633\u0637 \u0645\u062F\u06CC\u0631" : "\u0648\u0631\u0648\u062F / \u062A\u0639\u0648\u06CC\u0636 \u0646\u0634\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u06CC",
        details: `\u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0627\u0631\u0628\u0631 \u0641\u0639\u0627\u0644 \u0627\u0632 \xAB${callerUser?.fullName || authUser.username}\xBB \u0628\u0647 \xAB${targetUser.fullName || targetUser.username}\xBB (${targetUser.roleTitle || targetUser.role})`,
        severity: directAdminSwitch ? "warning" : "info",
        entityType: "user",
        entityId: targetUser.id,
        entityLabel: targetUser.username
      });
      const token = signSessionToken(targetUser);
      setSessionCookie(req, res, token);
      return res.json({
        success: true,
        token,
        user: sanitizeUserForClient(targetUser)
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/auth/change-password", authLoginLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = req.authUser;
      const currentPassword = String(req.body?.currentPassword || "").trim();
      const newPassword = String(req.body?.newPassword || "").trim();
      if (!currentPassword || !newPassword) {
        return res.status(400).json({
          success: false,
          message: "\u0644\u0637\u0641\u0627\u064B \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0641\u0639\u0644\u06CC \u0648 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062C\u062F\u06CC\u062F \u0631\u0627 \u0648\u0627\u0631\u062F \u0646\u0645\u0627\u06CC\u06CC\u062F."
        });
      }
      if (isWeakPasswordServer(newPassword)) {
        return res.status(400).json({
          success: false,
          message: `\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062C\u062F\u06CC\u062F \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 ${toPersianDigitsServer(MIN_STRONG_PASSWORD_LENGTH)} \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F \u0648 \u0627\u0632 \u0631\u0645\u0632\u0647\u0627\u06CC \u0633\u0627\u062F\u0647 \u06CC\u0627 \u067E\u06CC\u0634\u200C\u0641\u0631\u0636 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0646\u0634\u0648\u062F.`
        });
      }
      if (normalizePersianDigitsServer(currentPassword) === normalizePersianDigitsServer(newPassword)) {
        return res.status(400).json({
          success: false,
          message: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062C\u062F\u06CC\u062F \u0628\u0627\u06CC\u062F \u0628\u0627 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0641\u0639\u0644\u06CC \u0645\u062A\u0641\u0627\u0648\u062A \u0628\u0627\u0634\u062F."
        });
      }
      let updatedUser = null;
      let statusError = null;
      await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const users = Array.isArray(currentDb.users) ? [...currentDb.users] : [];
        const idx = users.findIndex((u) => u?.id === authUser.userId);
        if (idx === -1 || users[idx].isActive === false) {
          statusError = { status: 401, message: "\u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06CC\u0627\u0641\u062A \u0646\u0634\u062F \u06CC\u0627 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A." };
          return;
        }
        if (!verifyUserPasswordServer(users[idx], currentPassword)) {
          statusError = { status: 401, message: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0641\u0639\u0644\u06CC \u0627\u0634\u062A\u0628\u0627\u0647 \u0627\u0633\u062A." };
          return;
        }
        const newHash = hashSecret(newPassword);
        updatedUser = {
          ...users[idx],
          password: newHash,
          pin: newHash,
          mustChangePassword: false
        };
        users[idx] = updatedUser;
        const nextRev = (typeof currentDb.revision === "number" ? currentDb.revision : 1) + 1;
        const nextDb = {
          ...currentDb,
          users,
          revision: nextRev,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
          lastUpdated: Date.now()
        };
        appendLogToDbObject(nextDb, req, {
          userId: updatedUser.id,
          userName: updatedUser.fullName || updatedUser.username,
          userRole: updatedUser.role,
          userRoleTitle: updatedUser.roleTitle || "\u06A9\u0627\u0631\u0628\u0631 \u0633\u06CC\u0633\u062A\u0645",
          category: "auth",
          actionType: "password_changed",
          actionTitle: "\u062A\u063A\u06CC\u06CC\u0631 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062A\u0648\u0633\u0637 \u06A9\u0627\u0631\u0628\u0631",
          details: `\u062A\u063A\u06CC\u06CC\u0631 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062D\u0633\u0627\u0628 \xAB${updatedUser.fullName || updatedUser.username}\xBB (${updatedUser.username})`,
          severity: "info",
          entityType: "user",
          entityId: updatedUser.id,
          entityLabel: updatedUser.username
        });
        await writeDatabaseAsync(nextDb, false, false);
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(nextDb).catch(() => {
          });
        }
      });
      if (statusError) {
        return res.status(statusError.status).json({
          success: false,
          message: statusError.message
        });
      }
      const freshToken = signSessionToken(updatedUser);
      setSessionCookie(req, res, freshToken);
      return res.json({
        success: true,
        token: freshToken,
        user: sanitizeUserForClient(updatedUser),
        message: "\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0634\u0645\u0627 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062A\u063A\u06CC\u06CC\u0631 \u06CC\u0627\u0641\u062A."
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });
}

// server/routes/dbSync/activityLogRoutes.ts
var import_crypto7 = __toESM(require("crypto"), 1);
function registerActivityLogRoutes(app2, requireAdmin2) {
  app2.get("/api/activity-logs", async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = req.authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      }
      const { data: dbData } = await getLatestConvergedDatabase();
      const liveUser = (dbData?.users || []).find((u) => u.id === authUser.userId);
      const canViewLogs = liveUser && liveUser.isActive !== false && (isAdminUser(liveUser) || Boolean(liveUser.permissions?.canManageUsers));
      if (!canViewLogs) {
        return res.status(403).json({
          success: false,
          message: "\u0641\u0642\u0637 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u06CC\u0627 \u0645\u0633\u0626\u0648\u0644 \u0645\u062F\u06CC\u0631\u06CC\u062A \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0645\u062C\u0627\u0632 \u0628\u0647 \u0645\u0634\u0627\u0647\u062F\u0647 \u0644\u0627\u06AF\u200C\u0647\u0627\u06CC \u0645\u0645\u06CC\u0632\u06CC \u0627\u0633\u062A."
        });
      }
      const logs = mergeActivityLogs(dbData?.activityLogs, []);
      res.json({
        success: true,
        logs,
        total: logs.length,
        serverTime: (/* @__PURE__ */ new Date()).toISOString()
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/activity-logs", activityLogWriteLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = req.authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      }
      const body = req.body || {};
      const category = String(body.category || "").trim();
      const actionType = String(body.actionType || "").trim();
      const actionTitle = String(body.actionTitle || "").trim();
      const details = String(body.details || "").trim();
      if (!category || !actionType || !actionTitle) {
        return res.status(400).json({ success: false, message: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0631\u0648\u06CC\u062F\u0627\u062F \u0646\u0627\u0642\u0635 \u0627\u0633\u062A." });
      }
      const savedLog = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const liveUser = (currentDb?.users || []).find((u) => u.id === authUser.userId);
        if (!liveUser || liveUser.isActive === false) {
          throw new Error("\u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
        }
        const dt = getTehranJalaliDateTime();
        const serverSeverity = inferActivitySeverityServer(actionType, category);
        const entry = {
          id: `log-${dt.createdAtMs}-${import_crypto7.default.randomBytes(4).toString("hex")}`,
          userId: liveUser.id,
          userName: liveUser.fullName || liveUser.username,
          userRole: liveUser.role,
          userRoleTitle: liveUser.roleTitle,
          category: category.slice(0, 40),
          actionType: actionType.slice(0, 80),
          actionTitle: actionTitle.slice(0, 140),
          details: details.slice(0, 1e3),
          timestamp: dt.timestamp,
          dateOnly: dt.dateOnly,
          createdAtMs: dt.createdAtMs,
          severity: serverSeverity,
          source: "client",
          ipAddress: getRequestClientIp(req),
          deviceInfo: typeof body.deviceInfo === "string" && body.deviceInfo.trim() ? body.deviceInfo.trim().slice(0, 120) : parseUserAgentSummary(req),
          ...typeof body.entityType === "string" && body.entityType.trim() ? { entityType: body.entityType.trim().slice(0, 40) } : {},
          ...typeof body.entityId === "string" && body.entityId.trim() ? { entityId: body.entityId.trim().slice(0, 80) } : {},
          ...typeof body.entityLabel === "string" && body.entityLabel.trim() ? { entityLabel: body.entityLabel.trim().slice(0, 120) } : {},
          ...normalizeLogMetadata(body.metadata) ? { metadata: normalizeLogMetadata(body.metadata) } : {}
        };
        const updatedDb = { ...currentDb };
        updatedDb.activityLogs = mergeActivityLogs([entry], currentDb.activityLogs);
        updatedDb.revision = (typeof currentDb.revision === "number" ? currentDb.revision : 1) + 1;
        updatedDb.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        await writeDatabaseAsync(updatedDb, true, false);
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(updatedDb);
          } catch (pgErr) {
            console.warn("[Postgres Activity Log Sync Notice]:", pgErr?.message);
          }
        }
        return entry;
      });
      res.json({ success: true, log: savedLog });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.delete("/api/activity-logs", requireAdmin2, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = req.authUser;
      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const prevCount = Array.isArray(currentDb.activityLogs) ? currentDb.activityLogs.length : 0;
        const liveUser = (currentDb?.users || []).find((u) => u.id === authUser.userId);
        const updatedDb = { ...currentDb, activityLogs: [] };
        const clearEntry = appendLogToDbObject(updatedDb, req, {
          userId: authUser.userId,
          userName: liveUser?.fullName || authUser.username,
          userRole: liveUser?.role || authUser.role,
          userRoleTitle: liveUser?.roleTitle,
          category: "system",
          actionType: "clear_logs",
          actionTitle: "\u067E\u0627\u06A9\u0633\u0627\u0632\u06CC \u0622\u0631\u0634\u06CC\u0648 \u0644\u0627\u06AF\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644\u06CC\u062A",
          details: `\u067E\u0627\u06A9\u0633\u0627\u0632\u06CC \u06A9\u0627\u0645\u0644 ${toPersianDigitsServer(prevCount)} \u0631\u06A9\u0648\u0631\u062F \u0644\u0627\u06AF \u0633\u06CC\u0633\u062A\u0645 \u062A\u0648\u0633\u0637 \u0645\u062F\u06CC\u0631 \xAB${liveUser?.fullName || authUser.username}\xBB`,
          severity: "critical",
          metadata: { clearedCount: prevCount }
        });
        updatedDb.revision = (typeof currentDb.revision === "number" ? currentDb.revision : 1) + 1;
        updatedDb.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        await writeDatabaseAsync(updatedDb, true, false);
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(updatedDb);
          } catch (pgErr) {
            console.warn("[Postgres Clear Logs Notice]:", pgErr?.message);
          }
        }
        return { logs: updatedDb.activityLogs, auditEntry: clearEntry };
      });
      res.json({
        success: true,
        logs: result.logs,
        message: "\u0622\u0631\u0634\u06CC\u0648 \u0644\u0627\u06AF\u200C\u0647\u0627\u06CC \u0642\u0628\u0644\u06CC \u0628\u0627 \u062B\u0628\u062A \u0631\u06A9\u0648\u0631\u062F \u0645\u0645\u06CC\u0632\u06CC \u062C\u062F\u06CC\u062F \u067E\u0627\u06A9\u0633\u0627\u0632\u06CC \u0634\u062F."
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
}

// server/routes/dbSync/messageRoutes.ts
var import_crypto8 = __toESM(require("crypto"), 1);
function registerMessageRoutes(app2) {
  app2.get("/api/messages", async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = req.authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      }
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      if (settings.enableUserMessaging === false) {
        return res.json({
          success: true,
          enabled: false,
          canSend: false,
          messages: [],
          recipients: [],
          unreadCount: 0
        });
      }
      const messages = filterUserMessagesForClient(dbData?.userMessages, authUser.userId, settings);
      const recipients = buildSafeMessageRecipients(dbData?.users || [], authUser, settings);
      const canSend = canUserSendMessagesServer(authUser, settings);
      const unreadCount = messages.filter(
        (m) => m.senderId !== authUser.userId && (!m.readBy || !m.readBy[authUser.userId])
      ).length;
      return res.json({
        success: true,
        enabled: true,
        canSend,
        messages,
        recipients,
        unreadCount
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/messages", dbWriteLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = req.authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      }
      const { title, body, recipientType, recipientIds, priority, showOnLogin, replyToMessageId } = req.body || {};
      const cleanBody = String(body || "").trim();
      const cleanTitle = String(title || "").trim();
      if (!cleanBody) {
        return res.status(400).json({ success: false, message: "\u0645\u062A\u0646 \u067E\u06CC\u0627\u0645 \u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u062E\u0627\u0644\u06CC \u0628\u0627\u0634\u062F." });
      }
      if (cleanBody.length > 4e3) {
        return res.status(400).json({ success: false, message: "\u0637\u0648\u0644 \u0645\u062A\u0646 \u067E\u06CC\u0627\u0645 \u0646\u0628\u0627\u06CC\u062F \u0628\u06CC\u0634\u062A\u0631 \u0627\u0632 \u06F4\u06F0\u06F0\u06F0 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F." });
      }
      if (cleanTitle.length > 160) {
        return res.status(400).json({ success: false, message: "\u0645\u0648\u0636\u0648\u0639 \u067E\u06CC\u0627\u0645 \u0646\u0628\u0627\u06CC\u062F \u0628\u06CC\u0634\u062A\u0631 \u0627\u0632 \u06F1\u06F6\u06F0 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F." });
      }
      const mode = recipientType === "all" ? "all" : "specific";
      const safePriority = priority === "urgent" ? "urgent" : priority === "important" ? "important" : "normal";
      const shouldShowOnLogin = showOnLogin !== false;
      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const settings = currentDb?.settings || {};
        if (settings.enableUserMessaging === false) {
          const err = new Error("\u0645\u0627\u0698\u0648\u0644 \u067E\u06CC\u0627\u0645\u200C\u0631\u0633\u0627\u0646 \u062F\u0627\u062E\u0644\u06CC \u062A\u0648\u0633\u0637 \u0645\u062F\u06CC\u0631 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A.");
          err.statusCode = 403;
          throw err;
        }
        const usersList = Array.isArray(currentDb?.users) ? currentDb.users : [];
        const senderUser = usersList.find((u) => u?.id === authUser.userId);
        if (!canUserSendMessagesServer(senderUser || authUser, settings)) {
          const err = new Error("\u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645 \u062C\u062F\u06CC\u062F \u062F\u0631 \u062D\u0627\u0644 \u062D\u0627\u0636\u0631 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631\u0627\u0646 \u0648 \u0633\u0631\u067E\u0631\u0633\u062A\u0627\u0646 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A.");
          err.statusCode = 403;
          throw err;
        }
        const activeUsers = usersList.filter((u) => u && u.id && u.isActive !== false);
        let finalRecipientIds = [];
        let finalRecipientNames = [];
        if (mode === "all") {
          const otherActive = activeUsers.filter((u) => u.id !== authUser.userId);
          if (otherActive.length === 0) {
            const err = new Error("\u0647\u06CC\u0686 \u06A9\u0627\u0631\u0628\u0631 \u0641\u0639\u0627\u0644 \u062F\u06CC\u06AF\u0631\u06CC \u0628\u0631\u0627\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A \u067E\u06CC\u0627\u0645 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
            err.statusCode = 400;
            throw err;
          }
          finalRecipientIds = otherActive.map((u) => String(u.id));
          finalRecipientNames = ["\u0647\u0645\u0647 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0633\u06CC\u0633\u062A\u0645"];
        } else {
          const requestedIds = Array.isArray(recipientIds) ? Array.from(new Set(recipientIds.map((id) => String(id || "").trim()).filter(Boolean))) : [];
          const validTargets = activeUsers.filter(
            (u) => u.id !== authUser.userId && requestedIds.includes(String(u.id))
          );
          if (validTargets.length === 0) {
            const err = new Error("\u0644\u0637\u0641\u0627\u064B \u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u06A9\u0627\u0631\u0628\u0631 \u0641\u0639\u0627\u0644 \u0631\u0627 \u0628\u0647\u200C\u0639\u0646\u0648\u0627\u0646 \u06AF\u06CC\u0631\u0646\u062F\u0647 \u067E\u06CC\u0627\u0645 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.");
            err.statusCode = 400;
            throw err;
          }
          finalRecipientIds = validTargets.map((u) => String(u.id));
          finalRecipientNames = validTargets.map((u) => String(u.fullName || u.name || "\u06A9\u0627\u0631\u0628\u0631"));
        }
        const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
        let replyToTitle;
        if (replyToMessageId) {
          const parentMsg = existingMessages.find((m) => m?.id === replyToMessageId);
          if (parentMsg) {
            replyToTitle = String(parentMsg.title || parentMsg.body || "").slice(0, 80);
          }
        }
        const now = /* @__PURE__ */ new Date();
        const dt = getTehranJalaliDateTime(now);
        const newMessage = {
          id: `msg-${Date.now()}-${import_crypto8.default.randomBytes(3).toString("hex")}`,
          senderId: authUser.userId,
          senderName: String(senderUser?.fullName || senderUser?.name || authUser.username || "\u06A9\u0627\u0631\u0628\u0631"),
          senderRoleTitle: getSafeUserRoleTitleServer(senderUser || authUser),
          senderAvatarColor: senderUser?.avatarColor || "emerald",
          recipientType: mode,
          recipientIds: finalRecipientIds,
          recipientNames: finalRecipientNames,
          title: cleanTitle || (mode === "all" ? "\u0627\u0637\u0644\u0627\u0639\u06CC\u0647 \u0639\u0645\u0648\u0645\u06CC" : "\u067E\u06CC\u0627\u0645 \u062C\u062F\u06CC\u062F"),
          body: cleanBody,
          priority: safePriority,
          showOnLogin: shouldShowOnLogin,
          readBy: {},
          readByJalali: {},
          deletedFor: [],
          ...replyToMessageId ? { replyToMessageId: String(replyToMessageId), replyToTitle } : {},
          createdAt: now.toISOString(),
          jalaliDate: dt.dateOnly,
          jalaliTime: dt.time.slice(0, 5)
        };
        const nextMessages = [newMessage, ...existingMessages].slice(0, 500);
        currentDb.userMessages = nextMessages;
        appendLogToDbObject(currentDb, req, {
          userId: authUser.userId,
          userName: newMessage.senderName,
          userRole: senderUser?.role || authUser.role,
          userRoleTitle: newMessage.senderRoleTitle,
          category: "users",
          actionType: "send_user_message",
          actionTitle: mode === "all" ? "\u0627\u0631\u0633\u0627\u0644 \u0627\u0637\u0644\u0627\u0639\u06CC\u0647 \u0647\u0645\u06AF\u0627\u0646\u06CC \u0628\u0647 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646" : "\u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645 \u062F\u0627\u062E\u0644\u06CC \u0628\u0647 \u06A9\u0627\u0631\u0628\u0631",
          details: `\u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645 \xAB${newMessage.title}\xBB \u0628\u0647 ${finalRecipientNames.join("\u060C ")}`,
          severity: safePriority === "urgent" ? "warning" : "info",
          entityType: "user_message",
          entityId: newMessage.id,
          entityLabel: newMessage.title
        });
        currentDb.revision = (typeof currentDb.revision === "number" ? currentDb.revision : 1) + 1;
        currentDb.updatedAt = now.toISOString();
        const successLocal = await writeDatabaseAsync(currentDb, true, false);
        let pgSaved = false;
        if (getPostgresStatus().connected) {
          try {
            pgSaved = await saveStateToPostgres(currentDb);
          } catch {
          }
        }
        if (!successLocal && !pgSaved) {
          throw new Error("\u062E\u0637\u0627 \u062F\u0631 \u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u067E\u06CC\u0627\u0645 \u062F\u0631 \u0633\u0631\u0648\u0631.");
        }
        return {
          message: newMessage,
          messages: filterUserMessagesForClient(currentDb.userMessages, authUser.userId, settings)
        };
      });
      return res.json({
        success: true,
        messageData: result.message,
        messages: result.messages
      });
    } catch (err) {
      const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
      return res.status(status).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/messages/read-all", async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = req.authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      }
      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
        const now = /* @__PURE__ */ new Date();
        const dt = getTehranJalaliDateTime(now);
        const jalaliStamp = `${dt.dateOnly} - ${dt.time.slice(0, 5)}`;
        let changed = false;
        currentDb.userMessages = existingMessages.map((m) => {
          if (!m || m.senderId === authUser.userId) return m;
          const isRecipient = m.recipientType === "all" || Array.isArray(m.recipientIds) && m.recipientIds.includes(authUser.userId);
          if (!isRecipient) return m;
          if (m.readBy && m.readBy[authUser.userId]) return m;
          changed = true;
          return {
            ...m,
            readBy: { ...m.readBy || {}, [authUser.userId]: now.toISOString() },
            readByJalali: { ...m.readByJalali || {}, [authUser.userId]: jalaliStamp }
          };
        });
        if (changed) {
          currentDb.revision = (typeof currentDb.revision === "number" ? currentDb.revision : 1) + 1;
          currentDb.updatedAt = now.toISOString();
          await writeDatabaseAsync(currentDb, true, false);
          if (getPostgresStatus().connected) {
            saveStateToPostgres(currentDb).catch(() => {
            });
          }
        }
        return filterUserMessagesForClient(currentDb.userMessages, authUser.userId, currentDb.settings);
      });
      return res.json({ success: true, messages: result });
    } catch (err) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/messages/:id/read", async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = req.authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      }
      const targetId = String(req.params.id || "").trim();
      if (!targetId) {
        return res.status(400).json({ success: false, message: "\u0634\u0646\u0627\u0633\u0647 \u067E\u06CC\u0627\u0645 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      }
      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
        const now = /* @__PURE__ */ new Date();
        const dt = getTehranJalaliDateTime(now);
        const jalaliStamp = `${dt.dateOnly} - ${dt.time.slice(0, 5)}`;
        let found = false;
        let changed = false;
        currentDb.userMessages = existingMessages.map((m) => {
          if (!m || m.id !== targetId) return m;
          const isRecipient = m.recipientType === "all" || Array.isArray(m.recipientIds) && m.recipientIds.includes(authUser.userId);
          if (!isRecipient && m.senderId !== authUser.userId) return m;
          found = true;
          if (m.senderId === authUser.userId || m.readBy && m.readBy[authUser.userId]) return m;
          changed = true;
          return {
            ...m,
            readBy: { ...m.readBy || {}, [authUser.userId]: now.toISOString() },
            readByJalali: { ...m.readByJalali || {}, [authUser.userId]: jalaliStamp }
          };
        });
        if (!found) {
          const err = new Error("\u067E\u06CC\u0627\u0645 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
          err.statusCode = 404;
          throw err;
        }
        if (changed) {
          currentDb.revision = (typeof currentDb.revision === "number" ? currentDb.revision : 1) + 1;
          currentDb.updatedAt = now.toISOString();
          await writeDatabaseAsync(currentDb, true, false);
          if (getPostgresStatus().connected) {
            saveStateToPostgres(currentDb).catch(() => {
            });
          }
        }
        return filterUserMessagesForClient(currentDb.userMessages, authUser.userId, currentDb.settings);
      });
      return res.json({ success: true, messages: result });
    } catch (err) {
      const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
      return res.status(status).json({ success: false, message: err.message });
    }
  });
  app2.delete("/api/messages/:id", async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = req.authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      }
      const targetId = String(req.params.id || "").trim();
      const deleteAllScope = req.query?.scope === "all";
      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
        const targetMsg = existingMessages.find((m) => m?.id === targetId);
        if (!targetMsg) {
          const err = new Error("\u067E\u06CC\u0627\u0645 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
          err.statusCode = 404;
          throw err;
        }
        const isOwnerOrAdmin = isAdminUser(authUser) || targetMsg.senderId === authUser.userId;
        const isRecipient = targetMsg.recipientType === "all" || Array.isArray(targetMsg.recipientIds) && targetMsg.recipientIds.includes(authUser.userId);
        if (!isOwnerOrAdmin && !isRecipient) {
          const err = new Error("\u0634\u0645\u0627 \u0645\u062C\u0627\u0632 \u0628\u0647 \u062D\u0630\u0641 \u0627\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u0646\u06CC\u0633\u062A\u06CC\u062F.");
          err.statusCode = 403;
          throw err;
        }
        if (deleteAllScope && isOwnerOrAdmin) {
          currentDb.userMessages = existingMessages.filter((m) => m?.id !== targetId);
        } else {
          currentDb.userMessages = existingMessages.map((m) => {
            if (!m || m.id !== targetId) return m;
            const prevDel = Array.isArray(m.deletedFor) ? m.deletedFor : [];
            if (prevDel.includes(authUser.userId)) return m;
            return { ...m, deletedFor: [...prevDel, authUser.userId] };
          });
        }
        currentDb.revision = (typeof currentDb.revision === "number" ? currentDb.revision : 1) + 1;
        currentDb.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        await writeDatabaseAsync(currentDb, true, false);
        if (getPostgresStatus().connected) {
          saveStateToPostgres(currentDb).catch(() => {
          });
        }
        return filterUserMessagesForClient(currentDb.userMessages, authUser.userId, currentDb.settings);
      });
      return res.json({ success: true, messages: result });
    } catch (err) {
      const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
      return res.status(status).json({ success: false, message: err.message });
    }
  });
}

// server/routes/dbSync/deleteItemRoute.ts
function registerDeleteItemRoute(app2) {
  app2.post("/api/db/delete-item", dbWriteLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = req.authUser;
      if (isReadOnlyRoleUser(authUser) || authUser?.role === "warehouse") {
        const isWarehouse = authUser?.role === "warehouse";
        return res.status(403).json({
          success: false,
          code: isWarehouse ? "FORBIDDEN_DELETE_WAREHOUSE" : "READ_ONLY_ACCOUNTANT",
          message: isWarehouse ? "\u06A9\u0627\u0631\u0628\u0631 \u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631 \u0645\u062C\u0627\u0632 \u0628\u0647 \u062D\u0630\u0641 \u0622\u06CC\u062A\u0645\u200C\u0647\u0627 \u0646\u06CC\u0633\u062A." : "\u06A9\u0627\u0631\u0628\u0631 \u062D\u0633\u0627\u0628\u062F\u0627\u0631 \u0641\u0642\u0637 \u0645\u062C\u0627\u0632 \u0628\u0647 \u0645\u0634\u0627\u0647\u062F\u0647 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0627\u0633\u062A \u0648 \u0627\u0645\u06A9\u0627\u0646 \u062D\u0630\u0641 \u0622\u06CC\u062A\u0645\u200C\u0647\u0627 \u0631\u0627 \u0646\u062F\u0627\u0631\u062F."
        });
      }
      const { type, id } = req.body;
      if (!type || !id || typeof id !== "string") {
        return res.status(400).json({ success: false, message: "\u0646\u0648\u0639 \u0645\u0648\u062C\u0648\u062F\u06CC\u062A \u0648 \u0634\u0646\u0627\u0633\u0647 \u0628\u0631\u0627\u06CC \u062D\u0630\u0641 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      }
      const callerIsAdmin = isAdminUser(authUser);
      const callerCanManageUsers = callerIsAdmin || Boolean(authUser?.permissions?.canManageUsers);
      const callerCanDeleteInvoice = callerIsAdmin || Boolean(authUser?.permissions?.canDeleteInvoice);
      const callerCanManageInventory = callerIsAdmin || Boolean(authUser?.permissions?.canManageInventory);
      const callerCanManageCustomers = callerIsAdmin || Boolean(authUser?.permissions?.canManageCustomers);
      const callerCanSettle = callerIsAdmin || Boolean(authUser?.permissions?.canSettleInvoices);
      const callerCanCreatePurchase = callerIsAdmin || Boolean(authUser?.permissions?.canCreatePurchaseInvoice);
      if (type === "user" && !callerCanManageUsers) {
        return res.status(403).json({ success: false, message: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062D\u0630\u0641 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
      }
      if (type === "invoice" && !callerCanDeleteInvoice) {
        return res.status(403).json({ success: false, message: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062D\u0630\u0641 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
      }
      if ((type === "product" || type === "inboundReceipt" || type === "directTransfer" || type === "category") && !callerCanManageInventory) {
        return res.status(403).json({ success: false, message: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062D\u0630\u0641 \u0627\u0642\u0644\u0627\u0645 \u0627\u0646\u0628\u0627\u0631 \u06CC\u0627 \u062F\u0633\u062A\u0647\u200C\u0628\u0646\u062F\u06CC \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
      }
      if (type === "purchaseInvoice" && !callerCanDeleteInvoice && !callerCanCreatePurchase) {
        return res.status(403).json({ success: false, message: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062D\u0630\u0641 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
      }
      if (type === "customer" && !callerCanManageCustomers) {
        return res.status(403).json({ success: false, message: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062D\u0630\u0641 \u0645\u0634\u062A\u0631\u06CC\u0627\u0646 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
      }
      if (type === "customerTransaction" && !callerCanManageCustomers && !callerCanSettle) {
        return res.status(403).json({ success: false, message: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062D\u0630\u0641 \u0627\u0633\u0646\u0627\u062F \u0645\u0627\u0644\u06CC \u0645\u0634\u062A\u0631\u06CC \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
      }
      if (type === "savedVehicle" && !callerCanManageInventory && !authUser?.permissions?.canCreateInvoice) {
        return res.status(403).json({ success: false, message: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062D\u0630\u0641 \u062E\u0648\u062F\u0631\u0648\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
      }
      const allowedTypes = /* @__PURE__ */ new Set([
        "customerTransaction",
        "invoice",
        "product",
        "customer",
        "purchaseInvoice",
        "inboundReceipt",
        "directTransfer",
        "savedVehicle",
        "user",
        "category"
      ]);
      if (!allowedTypes.has(type)) {
        return res.status(400).json({ success: false, message: "\u0646\u0648\u0639 \u0645\u0648\u062C\u0648\u062F\u06CC\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      }
      const cleanId = id.trim();
      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        if (type === "user") {
          if (cleanId === authUser?.userId) {
            const err = new Error("\u0627\u0645\u06A9\u0627\u0646 \u062D\u0630\u0641 \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0641\u0639\u0627\u0644 \u062E\u0648\u062F\u062A\u0627\u0646 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.");
            err.statusCode = 400;
            throw err;
          }
          const currentUsers = Array.isArray(currentDb.users) ? currentDb.users : [];
          const targetUser = currentUsers.find((u) => u?.id === cleanId);
          if (targetUser && !callerIsAdmin && isAdminUser(targetUser)) {
            const err = new Error("\u0641\u0642\u0637 \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0645\u062C\u0627\u0632 \u0628\u0647 \u062D\u0630\u0641 \u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0627\u0633\u062A.");
            err.statusCode = 403;
            throw err;
          }
          if (targetUser && targetUser.role === "admin" && targetUser.isActive !== false) {
            const remainingActiveAdmins = currentUsers.filter(
              (u) => u?.id !== cleanId && u?.role === "admin" && u?.isActive !== false
            );
            if (remainingActiveAdmins.length < 1) {
              const err = new Error("\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u06A9\u0627\u0631\u0628\u0631 \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0641\u0639\u0627\u0644 \u0628\u0627\u06CC\u062F \u062F\u0631 \u0633\u0627\u0645\u0627\u0646\u0647 \u0628\u0627\u0642\u06CC \u0628\u0645\u0627\u0646\u062F.");
              err.statusCode = 400;
              throw err;
            }
          }
        }
        const currentRev = typeof currentDb.revision === "number" ? currentDb.revision : 1;
        const nowIso = (/* @__PURE__ */ new Date()).toISOString();
        const tombstones = {
          invoices: [...currentDb.tombstones?.invoices || currentDb.deletedInvoiceIds || []],
          products: [...currentDb.tombstones?.products || []],
          customers: [...currentDb.tombstones?.customers || []],
          purchaseInvoices: [...currentDb.tombstones?.purchaseInvoices || []],
          inboundReceipts: [...currentDb.tombstones?.inboundReceipts || []],
          directTransfers: [...currentDb.tombstones?.directTransfers || []],
          savedVehicles: [...currentDb.tombstones?.savedVehicles || []],
          customerTransactions: [...currentDb.tombstones?.customerTransactions || []],
          users: [...currentDb.tombstones?.users || []],
          categories: [...currentDb.tombstones?.categories || []]
        };
        const updatedDb = { ...currentDb };
        switch (type) {
          case "customerTransaction":
            if (!tombstones.customerTransactions.includes(cleanId)) tombstones.customerTransactions.push(cleanId);
            updatedDb.customerTransactions = (currentDb.customerTransactions || []).filter((t) => t.id !== cleanId);
            break;
          case "invoice":
            if (!tombstones.invoices.includes(cleanId)) tombstones.invoices.push(cleanId);
            updatedDb.invoices = (currentDb.invoices || []).filter((i) => i.id !== cleanId);
            if (updatedDb.exitSlipLogs && updatedDb.exitSlipLogs[cleanId]) {
              const logs = { ...updatedDb.exitSlipLogs };
              delete logs[cleanId];
              updatedDb.exitSlipLogs = logs;
            }
            break;
          case "product":
            if (!tombstones.products.includes(cleanId)) tombstones.products.push(cleanId);
            updatedDb.products = (currentDb.products || []).filter((p) => p.id !== cleanId);
            break;
          case "customer":
            if (!tombstones.customers.includes(cleanId)) tombstones.customers.push(cleanId);
            updatedDb.customers = (currentDb.customers || []).filter((c) => c.id !== cleanId);
            break;
          case "purchaseInvoice":
            if (!tombstones.purchaseInvoices.includes(cleanId)) tombstones.purchaseInvoices.push(cleanId);
            updatedDb.purchaseInvoices = (currentDb.purchaseInvoices || []).filter((p) => p.id !== cleanId);
            break;
          case "inboundReceipt":
            if (!tombstones.inboundReceipts.includes(cleanId)) tombstones.inboundReceipts.push(cleanId);
            updatedDb.inboundReceipts = (currentDb.inboundReceipts || []).filter((r) => r.id !== cleanId);
            break;
          case "directTransfer":
            if (!tombstones.directTransfers.includes(cleanId)) tombstones.directTransfers.push(cleanId);
            updatedDb.directTransfers = (currentDb.directTransfers || []).filter((t) => t.id !== cleanId);
            break;
          case "savedVehicle":
            if (!tombstones.savedVehicles.includes(cleanId)) tombstones.savedVehicles.push(cleanId);
            updatedDb.savedVehicles = (currentDb.savedVehicles || []).filter((v) => v.id !== cleanId);
            break;
          case "user":
            if (!tombstones.users.includes(cleanId)) tombstones.users.push(cleanId);
            updatedDb.users = (currentDb.users || []).filter((u) => u.id !== cleanId);
            break;
          case "category": {
            const cleanCat = cleanId.replace(/[\u200B\uFEFF]/g, "").replace(/[يیى]/g, "\u06CC").replace(/[كک]/g, "\u06A9").replace(/\s+/g, " ").trim();
            const cleanCatKey = cleanCat.toLowerCase();
            if (cleanCatKey && cleanCatKey !== "\u0639\u0645\u0648\u0645\u06CC") {
              if (!tombstones.categories.some((c) => c.trim().toLowerCase() === cleanCatKey)) {
                tombstones.categories.push(cleanCat);
              }
              updatedDb.categories = (currentDb.categories || []).filter(
                (c) => String(c || "").replace(/[\u200B\uFEFF]/g, "").replace(/[يیى]/g, "\u06CC").replace(/[كک]/g, "\u06A9").replace(/\s+/g, " ").trim().toLowerCase() !== cleanCatKey
              );
            }
            break;
          }
        }
        updatedDb.tombstones = tombstones;
        updatedDb.deletedInvoiceIds = tombstones.invoices;
        updatedDb.revision = currentRev + 1;
        updatedDb.updatedAt = nowIso;
        const successLocal = await writeDatabaseAsync(updatedDb, true, false);
        let pgSaved = false;
        if (getPostgresStatus().connected) {
          try {
            pgSaved = await saveStateToPostgres(updatedDb);
          } catch (err) {
            console.warn("[Postgres Delete Item Warning]:", err.message);
          }
        }
        return {
          success: true,
          revision: updatedDb.revision,
          checksum: updatedDb.checksum,
          type,
          deletedId: cleanId,
          storage: { local: successLocal, postgresql: pgSaved },
          message: `\u0645\u0648\u0631\u062F \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u0628\u0627 \u0634\u0646\u0627\u0633\u0647 ${cleanId} \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062F\u0631 \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 \u0633\u0631\u0627\u0633\u0631\u06CC \u062D\u0630\u0641 \u0634\u062F.`
        };
      });
      res.json(result);
    } catch (error) {
      const status = typeof error?.statusCode === "number" ? error.statusCode : 500;
      res.status(status).json({ success: false, message: error.message });
    }
  });
}

// server/routes/dbSyncRoutes.ts
function registerDbSyncRoutes(app2, deps) {
  app2.get("/api/db", async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const { data, source } = await getRequestConvergedDatabase(req);
      const authUser = req.authUser;
      const knownRev = Number(req.query.knownRev || 0);
      const knownChecksum = String(req.query.knownChecksum || "").trim();
      const currentRev = typeof data?.revision === "number" ? data.revision : 1;
      const currentChecksum = String(data?.checksum || "").trim();
      if (knownRev > 0 && knownRev === currentRev && knownChecksum && knownChecksum === currentChecksum) {
        return res.json({
          success: true,
          unchanged: true,
          revision: currentRev,
          checksum: currentChecksum,
          source,
          database: "mana_db",
          serverTime: (/* @__PURE__ */ new Date()).toISOString()
        });
      }
      res.json({
        success: true,
        data: sanitizeDbForClient(data, authUser),
        source,
        database: "mana_db",
        serverTime: (/* @__PURE__ */ new Date()).toISOString()
      });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  });
  app2.post("/api/db", dbWriteLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const incomingData = req.body;
      const authUser = req.authUser;
      if (isReadOnlyRoleUser(authUser)) {
        return res.status(403).json({
          success: false,
          code: "READ_ONLY_ACCOUNTANT",
          message: "\u06A9\u0627\u0631\u0628\u0631 \u062D\u0633\u0627\u0628\u062F\u0627\u0631 \u0641\u0642\u0637 \u0645\u062C\u0627\u0632 \u0628\u0647 \u0645\u0634\u0627\u0647\u062F\u0647 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0627\u0633\u062A \u0648 \u0627\u0645\u06A9\u0627\u0646 \u062A\u063A\u06CC\u06CC\u0631 \u062F\u0627\u062F\u0647\u200C\u0647\u0627 \u0631\u0627 \u0646\u062F\u0627\u0631\u062F."
        });
      }
      const callerIsAdmin = isAdminUser(authUser);
      const callerCanManageUsers = callerIsAdmin || Boolean(authUser?.permissions?.canManageUsers);
      const validation = validateDatabaseSchema(incomingData);
      if (!validation.valid) {
        return res.status(400).json({ success: false, message: validation.error });
      }
      if (hasDangerousObjectKeysServer(incomingData)) {
        console.warn("[Security Alert] Blocked suspicious prototype-pollution key in /api/db payload");
        return res.status(403).json({ success: false, message: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u063A\u06CC\u0631\u0645\u062C\u0627\u0632 \u0634\u0646\u0627\u0633\u0627\u06CC\u06CC \u0648 \u0645\u0633\u062F\u0648\u062F \u0634\u062F." });
      }
      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const currentRev = typeof currentDb.revision === "number" ? currentDb.revision : 1;
        const nowIso = (/* @__PURE__ */ new Date()).toISOString();
        const isStaleRevision = typeof incomingData.baseRevision === "number" && incomingData.baseRevision > 0 && incomingData.baseRevision < currentRev;
        let mergedSettings = currentDb.settings;
        if (incomingData.settings && typeof incomingData.settings === "object") {
          if (callerIsAdmin) {
            mergedSettings = {
              ...currentDb.settings || {},
              ...incomingData.settings,
              updatedAt: incomingData.settings.updatedAt || nowIso
            };
            if (Array.isArray(incomingData.settings.warehouses)) {
              mergedSettings.warehouses = incomingData.settings.warehouses;
            }
          } else if (authUser?.permissions?.canManageInventory) {
            const whPatch = {};
            const safeWarehouseKeys = [
              "warehouses",
              "defaultWarehouseId",
              "originWarehouseName",
              "originWarehouseCode",
              "originWarehouseAddress",
              "originWarehousePhone",
              "originWarehouseManager",
              "exitSlipPrintLayout"
            ];
            for (const k of safeWarehouseKeys) {
              if (Object.prototype.hasOwnProperty.call(incomingData.settings, k)) {
                whPatch[k] = incomingData.settings[k];
              }
            }
            if (Object.keys(whPatch).length > 0) {
              mergedSettings = {
                ...currentDb.settings || {},
                ...whPatch,
                updatedAt: nowIso
              };
            }
          }
        }
        const prevTombstones = currentDb.tombstones || {};
        const incomingTombstones = incomingData.tombstones || {};
        const mergeTombstoneList = (entityKey, extraIds = []) => {
          const set = /* @__PURE__ */ new Set();
          const existing = Array.isArray(prevTombstones[entityKey]) ? prevTombstones[entityKey] : [];
          const incoming = Array.isArray(incomingTombstones[entityKey]) ? incomingTombstones[entityKey] : [];
          existing.forEach((id) => {
            if (typeof id === "string" && id.trim()) set.add(id.trim());
          });
          incoming.forEach((id) => {
            if (typeof id === "string" && id.trim()) set.add(id.trim());
          });
          extraIds.forEach((id) => {
            if (typeof id === "string" && id.trim()) set.add(id.trim());
          });
          return Array.from(set).slice(-2e3);
        };
        const extraDeletedInvoiceIds = Array.isArray(incomingData.deletedInvoiceIds) ? incomingData.deletedInvoiceIds : [];
        const currentLegacyDeleted = Array.isArray(currentDb.deletedInvoiceIds) ? currentDb.deletedInvoiceIds : [];
        const findAddedIds = (entityKey, extraIds = []) => {
          const prevSet = new Set(
            (Array.isArray(prevTombstones[entityKey]) ? prevTombstones[entityKey] : []).map(
              (x) => String(x || "").trim()
            )
          );
          const incoming = Array.isArray(incomingTombstones[entityKey]) ? incomingTombstones[entityKey] : [];
          const added = [];
          for (const rawId of [...incoming, ...extraIds]) {
            const clean = String(rawId || "").trim();
            if (clean && !prevSet.has(clean)) added.push(clean);
          }
          return added;
        };
        const callerIsWarehouse = authUser?.role === "warehouse";
        const canDeleteInv = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canDeleteInvoice));
        const canManageInv = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canManageInventory));
        const canCreatePurch = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canCreatePurchaseInvoice));
        const canManageCust = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canManageCustomers));
        const canSettleInv = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canSettleInvoices));
        if (callerIsWarehouse) {
          const warehouseBlockedDeletes = findAddedIds("invoices", extraDeletedInvoiceIds).length > 0 || findAddedIds("products").length > 0 || findAddedIds("inboundReceipts").length > 0 || findAddedIds("directTransfers").length > 0 || findAddedIds("categories").length > 0 || findAddedIds("purchaseInvoices").length > 0 || findAddedIds("customers").length > 0 || findAddedIds("customerTransactions").length > 0 || findAddedIds("savedVehicles").length > 0 || findAddedIds("users").length > 0;
          if (warehouseBlockedDeletes) {
            const err = new Error("\u06A9\u0627\u0631\u0628\u0631 \u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631 \u0641\u0642\u0637 \u0645\u062C\u0627\u0632 \u0628\u0647 \u062B\u0628\u062A \u0648\u0631\u0648\u062F \u0648 \u062E\u0631\u0648\u062C \u062D\u0648\u0627\u0644\u0647\u200C\u0647\u0627 \u0627\u0633\u062A \u0648 \u0627\u0645\u06A9\u0627\u0646 \u062D\u0630\u0641 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0631\u0627 \u0646\u062F\u0627\u0631\u062F.");
            err.statusCode = 403;
            throw err;
          }
        }
        if (!canDeleteInv && findAddedIds("invoices", extraDeletedInvoiceIds).length > 0) {
          const err = new Error("\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062D\u0630\u0641 \u06CC\u0627 \u0627\u0628\u0637\u0627\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627\u06CC \u0641\u0631\u0648\u0634 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F.");
          err.statusCode = 403;
          throw err;
        }
        if (!canManageInv && (findAddedIds("products").length > 0 || findAddedIds("inboundReceipts").length > 0 || findAddedIds("directTransfers").length > 0 || findAddedIds("categories").length > 0)) {
          const err = new Error("\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062D\u0630\u0641 \u0627\u0642\u0644\u0627\u0645 \u0627\u0646\u0628\u0627\u0631\u060C \u062F\u0633\u062A\u0647\u200C\u0628\u0646\u062F\u06CC\u200C\u0647\u0627 \u06CC\u0627 \u062D\u0648\u0627\u0644\u0647\u200C\u0647\u0627 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F.");
          err.statusCode = 403;
          throw err;
        }
        if (!canDeleteInv && !canCreatePurch && findAddedIds("purchaseInvoices").length > 0) {
          const err = new Error("\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062D\u0630\u0641 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F.");
          err.statusCode = 403;
          throw err;
        }
        if (!canManageCust && findAddedIds("customers").length > 0) {
          const err = new Error("\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062D\u0630\u0641 \u0645\u0634\u062A\u0631\u06CC\u0627\u0646 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F.");
          err.statusCode = 403;
          throw err;
        }
        if (!canManageCust && !canSettleInv && findAddedIds("customerTransactions").length > 0) {
          const err = new Error("\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062D\u0630\u0641 \u062A\u0631\u0627\u06A9\u0646\u0634\u200C\u0647\u0627\u06CC \u0645\u0627\u0644\u06CC \u0645\u0634\u062A\u0631\u06CC \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F.");
          err.statusCode = 403;
          throw err;
        }
        if (!callerCanManageUsers && findAddedIds("users").length > 0) {
          const err = new Error("\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062D\u0630\u0641 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F.");
          err.statusCode = 403;
          throw err;
        }
        const normalizeServerCategory = (val) => String(val || "").replace(/[\u200B\uFEFF]/g, "").replace(/[يیى]/g, "\u06CC").replace(/[كک]/g, "\u06A9").replace(/\s+/g, " ").trim();
        const normalizeServerCategoryKey = (val) => normalizeServerCategory(val).toLowerCase();
        const revivedCatSet = new Set(
          canManageInv && Array.isArray(incomingData.reviveCategories) ? incomingData.reviveCategories.map((c) => normalizeServerCategoryKey(c)).filter(Boolean) : []
        );
        const copyPrevTombstones = (entityKey) => Array.isArray(prevTombstones[entityKey]) ? prevTombstones[entityKey].map(String) : [];
        const combinedTombstones = callerIsWarehouse ? {
          invoices: mergeTombstoneList("invoices", [...currentLegacyDeleted]).filter(
            (id) => copyPrevTombstones("invoices").includes(id) || currentLegacyDeleted.includes(id)
          ),
          products: copyPrevTombstones("products"),
          customers: copyPrevTombstones("customers"),
          purchaseInvoices: copyPrevTombstones("purchaseInvoices"),
          inboundReceipts: copyPrevTombstones("inboundReceipts"),
          directTransfers: copyPrevTombstones("directTransfers"),
          savedVehicles: copyPrevTombstones("savedVehicles"),
          customerTransactions: copyPrevTombstones("customerTransactions"),
          users: copyPrevTombstones("users"),
          categories: copyPrevTombstones("categories")
        } : {
          invoices: mergeTombstoneList("invoices", [...extraDeletedInvoiceIds, ...currentLegacyDeleted]),
          products: mergeTombstoneList("products"),
          customers: mergeTombstoneList("customers"),
          purchaseInvoices: mergeTombstoneList("purchaseInvoices"),
          inboundReceipts: mergeTombstoneList("inboundReceipts"),
          directTransfers: mergeTombstoneList("directTransfers"),
          savedVehicles: mergeTombstoneList("savedVehicles"),
          customerTransactions: mergeTombstoneList("customerTransactions"),
          users: callerCanManageUsers ? mergeTombstoneList("users") : copyPrevTombstones("users"),
          categories: canManageInv ? mergeTombstoneList("categories").filter((c) => {
            const k = normalizeServerCategoryKey(c);
            return Boolean(k) && k !== "\u0639\u0645\u0648\u0645\u06CC" && !revivedCatSet.has(k);
          }) : copyPrevTombstones("categories")
        };
        const invoiceDelSet = new Set(combinedTombstones.invoices);
        const productDelSet = new Set(combinedTombstones.products);
        const customerDelSet = new Set(combinedTombstones.customers);
        const purchaseDelSet = new Set(combinedTombstones.purchaseInvoices);
        const inboundDelSet = new Set(combinedTombstones.inboundReceipts);
        const transferDelSet = new Set(combinedTombstones.directTransfers);
        const vehicleDelSet = new Set(combinedTombstones.savedVehicles);
        const transactionDelSet = new Set(combinedTombstones.customerTransactions || []);
        const userDelSet = new Set(combinedTombstones.users);
        const categoryDelSet = new Set(
          combinedTombstones.categories.map((c) => normalizeServerCategoryKey(c)).filter((k) => Boolean(k) && k !== "\u0639\u0645\u0648\u0645\u06CC")
        );
        const resolveCollection = (currentArr, incomingArr, delSet) => {
          if (!Array.isArray(incomingArr)) {
            return (Array.isArray(currentArr) ? currentArr : []).filter((item) => !delSet.has(item?.id));
          }
          if (isStaleRevision) {
            return mergeCollectionById(currentArr, incomingArr, delSet);
          }
          return incomingArr.filter((item) => !delSet.has(item?.id));
        };
        const preserveReminderMarkers = (prevArr, resolvedArr) => {
          const prevMap = /* @__PURE__ */ new Map();
          (Array.isArray(prevArr) ? prevArr : []).forEach((item) => {
            if (item?.id) prevMap.set(item.id, item);
          });
          return resolvedArr.map((item) => {
            const prev = item?.id ? prevMap.get(item.id) : null;
            if (!prev) return item;
            const next = { ...item };
            if (!next.proformaReminderSentAt && prev.proformaReminderSentAt) {
              next.proformaReminderSentAt = prev.proformaReminderSentAt;
            }
            const prevDueNorm = normalizeJalaliDateServer(prev.chequeDueDate);
            const nextDueNorm = normalizeJalaliDateServer(next.chequeDueDate);
            if (prev.chequeReminderSentForDate && prevDueNorm && nextDueNorm === prevDueNorm && !next.chequeReminderSentForDate) {
              next.chequeReminderSentForDate = prev.chequeReminderSentForDate;
              if (prev.chequeReminderSentAt) {
                next.chequeReminderSentAt = prev.chequeReminderSentAt;
              }
            }
            return next;
          });
        };
        const callerCanViewBuyPrices = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canViewBuyPrices));
        const canCreateSalesInv = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canCreateInvoice));
        const canViewPurch = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canViewPurchaseInvoices) || canCreatePurch);
        const canFullWriteSalesInvoices = canCreateSalesInv || canDeleteInv;
        const canSettleSalesInvoicesOnly = !canFullWriteSalesInvoices && canSettleInv;
        const canManageProductCatalog = callerIsAdmin || canManageInv || canCreatePurch;
        const canAdjustProductStockOnly = !canManageProductCatalog && (canCreateSalesInv || callerIsWarehouse);
        const canWriteCustomers = callerIsAdmin || canManageCust;
        const canFullWritePurchases = callerIsAdmin || canCreatePurch;
        const canSyncPurchaseStatusOnly = !canFullWritePurchases && (canManageInv || callerIsWarehouse);
        const canSettlePurchasesOnly = !canFullWritePurchases && canSettleInv && canViewPurch && callerCanViewBuyPrices;
        const canWriteInboundReceipts = callerIsAdmin || canManageInv || canCreatePurch || callerIsWarehouse;
        const canWriteVehicles = callerIsAdmin || canManageInv || canCreatePurch || canCreateSalesInv || callerIsWarehouse;
        const canWriteMovements = callerIsAdmin || canManageInv || canCreatePurch || canCreateSalesInv || canDeleteInv || callerIsWarehouse;
        const currentProductsList = Array.isArray(currentDb.products) ? currentDb.products : [];
        const currentProductsById = /* @__PURE__ */ new Map();
        currentProductsList.forEach((p) => {
          if (p?.id) currentProductsById.set(p.id, p);
        });
        const currentInvoicesList = Array.isArray(currentDb.invoices) ? currentDb.invoices : [];
        const currentInvoicesById = /* @__PURE__ */ new Map();
        currentInvoicesList.forEach((inv) => {
          if (inv?.id) currentInvoicesById.set(inv.id, inv);
        });
        const currentPurchasesList = Array.isArray(currentDb.purchaseInvoices) ? currentDb.purchaseInvoices : [];
        const currentPurchasesById = /* @__PURE__ */ new Map();
        currentPurchasesList.forEach((p) => {
          if (p?.id) currentPurchasesById.set(p.id, p);
        });
        const currentInboundList = Array.isArray(currentDb.inboundReceipts) ? currentDb.inboundReceipts : [];
        const currentInboundById = /* @__PURE__ */ new Map();
        currentInboundList.forEach((r) => {
          if (r?.id) currentInboundById.set(r.id, r);
        });
        const lookupServerBuyPrice = (productId, variantId) => {
          if (!productId) return 0;
          const prod = currentProductsById.get(productId);
          if (!prod) return 0;
          if (variantId && Array.isArray(prod.variants)) {
            const v = prod.variants.find((vr) => vr?.id === variantId);
            if (v && Number(v.buyPrice) > 0) return Number(v.buyPrice);
          }
          return Math.max(0, Number(prod.buyPrice ?? prod.purchasePrice) || 0);
        };
        let finalProducts;
        if (canManageProductCatalog) {
          const resolvedProducts = resolveCollection(currentProductsList, incomingData.products, productDelSet);
          finalProducts = callerCanViewBuyPrices ? resolvedProducts : resolvedProducts.map((prod) => {
            if (!prod || typeof prod !== "object") return prod;
            const prevProd = prod.id ? currentProductsById.get(prod.id) : null;
            const prevVarMap = /* @__PURE__ */ new Map();
            if (prevProd && Array.isArray(prevProd.variants)) {
              prevProd.variants.forEach((v) => {
                if (v?.id) prevVarMap.set(v.id, v);
              });
            }
            const nextVariants = Array.isArray(prod.variants) ? prod.variants.map((v) => {
              if (!v || typeof v !== "object") return v;
              const pv = v.id ? prevVarMap.get(v.id) : null;
              return {
                ...v,
                buyPrice: pv ? Math.max(0, Number(pv.buyPrice) || 0) : 0
              };
            }) : prod.variants;
            return {
              ...prod,
              buyPrice: prevProd ? Math.max(0, Number(prevProd.buyPrice ?? prevProd.purchasePrice) || 0) : 0,
              purchasePrice: prevProd ? Math.max(0, Number(prevProd.purchasePrice ?? prevProd.buyPrice) || 0) : 0,
              priceHistory: prevProd && Array.isArray(prevProd.priceHistory) ? prevProd.priceHistory : [],
              ...nextVariants !== void 0 ? { variants: nextVariants } : {}
            };
          });
        } else if (canAdjustProductStockOnly && Array.isArray(incomingData.products)) {
          const allowNegativeStock = Boolean(currentDb.settings?.allowNegativeStock);
          const incomingProdById = /* @__PURE__ */ new Map();
          incomingData.products.forEach((p) => {
            if (p?.id) incomingProdById.set(p.id, p);
          });
          finalProducts = currentProductsList.map((prevProd) => {
            const incProd = prevProd?.id ? incomingProdById.get(prevProd.id) : null;
            if (!incProd) return prevProd;
            const hasVars = Boolean(prevProd.hasVariants && Array.isArray(prevProd.variants) && prevProd.variants.length > 0);
            if (hasVars && Array.isArray(incProd.variants)) {
              const incVarById = /* @__PURE__ */ new Map();
              incProd.variants.forEach((v) => {
                if (v?.id) incVarById.set(v.id, v);
              });
              const nextVariants = prevProd.variants.map((pv) => {
                const iv = pv?.id ? incVarById.get(pv.id) : null;
                if (!iv || iv.stock === void 0) return pv;
                const parsedStock2 = Number(iv.stock);
                if (!Number.isFinite(parsedStock2) || !allowNegativeStock && parsedStock2 < 0) {
                  const err = new Error("\u0645\u0642\u062F\u0627\u0631 \u0645\u0648\u062C\u0648\u062F\u06CC \u06A9\u0627\u0644\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A \u06CC\u0627 \u0628\u0627 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0639\u062F\u0645 \u0641\u0631\u0648\u0634 \u0645\u0646\u0641\u06CC \u0645\u063A\u0627\u06CC\u0631\u062A \u062F\u0627\u0631\u062F.");
                  err.statusCode = 400;
                  throw err;
                }
                return { ...pv, stock: parsedStock2 };
              });
              const totalStock = nextVariants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
              return {
                ...prevProd,
                variants: nextVariants,
                stock: totalStock,
                updatedAt: typeof incProd.updatedAt === "string" ? incProd.updatedAt.slice(0, 60) : prevProd.updatedAt
              };
            }
            if (incProd.stock === void 0) return prevProd;
            const parsedStock = Number(incProd.stock);
            if (!Number.isFinite(parsedStock) || !allowNegativeStock && parsedStock < 0) {
              const err = new Error("\u0645\u0642\u062F\u0627\u0631 \u0645\u0648\u062C\u0648\u062F\u06CC \u06A9\u0627\u0644\u0627 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A \u06CC\u0627 \u0628\u0627 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0639\u062F\u0645 \u0641\u0631\u0648\u0634 \u0645\u0646\u0641\u06CC \u0645\u063A\u0627\u06CC\u0631\u062A \u062F\u0627\u0631\u062F.");
              err.statusCode = 400;
              throw err;
            }
            if (parsedStock === Number(prevProd.stock)) {
              return prevProd;
            }
            return {
              ...prevProd,
              stock: parsedStock,
              updatedAt: typeof incProd.updatedAt === "string" ? incProd.updatedAt.slice(0, 60) : prevProd.updatedAt
            };
          });
        } else {
          finalProducts = currentProductsList;
        }
        const callerCanManageShareLinks = callerIsAdmin || canCreateSalesInv || canManageCust;
        let finalInvoices;
        if (canFullWriteSalesInvoices) {
          const resolvedInvoices = preserveReminderMarkers(
            currentInvoicesList,
            resolveCollection(currentInvoicesList, incomingData.invoices, invoiceDelSet)
          );
          finalInvoices = resolvedInvoices.map((inv) => {
            if (!inv || typeof inv !== "object") return inv;
            const prevInv = inv.id ? currentInvoicesById.get(inv.id) : null;
            let nextInv = inv;
            if (!callerCanViewBuyPrices && Array.isArray(inv.items)) {
              const prevItemsById = /* @__PURE__ */ new Map();
              if (prevInv && Array.isArray(prevInv.items)) {
                prevInv.items.forEach((it) => {
                  if (it?.id) prevItemsById.set(it.id, it);
                });
              }
              nextInv = {
                ...inv,
                items: inv.items.map((it) => {
                  if (!it || typeof it !== "object") return it;
                  const prevIt = it.id ? prevItemsById.get(it.id) : null;
                  const serverBuy = prevIt && Number(prevIt.buyPrice) > 0 ? Number(prevIt.buyPrice) : lookupServerBuyPrice(it.productId, it.variantId);
                  return { ...it, buyPrice: serverBuy };
                })
              };
            }
            if (callerCanManageShareLinks && nextInv.shareLink) {
              nextInv = { ...nextInv, shareLink: sealShareLinkServer(nextInv.shareLink, prevInv?.shareLink) };
            } else if (prevInv?.shareLink) {
              nextInv = { ...nextInv, shareLink: prevInv.shareLink };
            }
            return nextInv;
          });
        } else if (canSettleSalesInvoicesOnly && Array.isArray(incomingData.invoices)) {
          const incomingInvById = /* @__PURE__ */ new Map();
          incomingData.invoices.forEach((inv) => {
            if (inv?.id) incomingInvById.set(inv.id, inv);
          });
          finalInvoices = currentInvoicesList.map((prevInv) => {
            const incInv = prevInv?.id ? incomingInvById.get(prevInv.id) : null;
            if (!incInv) return prevInv;
            const maxTotal = Math.max(0, Number(prevInv.finalTotal) || 0);
            let nextPaidAmount = prevInv.paidAmount;
            if (incInv.paidAmount !== void 0) {
              const parsedPaid = Number(incInv.paidAmount);
              if (!Number.isFinite(parsedPaid) || parsedPaid < 0 || parsedPaid > maxTotal + 0.01) {
                const err = new Error("\u0645\u0628\u0644\u063A \u067E\u0631\u062F\u0627\u062E\u062A\u06CC \u0628\u0627\u06CC\u062F \u0639\u062F\u062F\u06CC \u0645\u0639\u062A\u0628\u0631 \u0628\u06CC\u0646 \u0635\u0641\u0631 \u062A\u0627 \u062C\u0645\u0639 \u06A9\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0628\u0627\u0634\u062F.");
                err.statusCode = 400;
                throw err;
              }
              nextPaidAmount = Math.min(parsedPaid, maxTotal);
            }
            let nextPaymentHistory = prevInv.paymentHistory;
            if (Array.isArray(incInv.paymentHistory)) {
              let sumHistory = 0;
              const sanitizedHistory = incInv.paymentHistory.filter((r) => r && typeof r === "object").slice(0, 200).map((r, idx) => {
                const amt = Number(r.amount);
                if (!Number.isFinite(amt) || amt < 0 || amt > maxTotal + 0.01) {
                  const err = new Error("\u0645\u0628\u0644\u063A \u06CC\u06A9\u06CC \u0627\u0632 \u062F\u0631\u06CC\u0627\u0641\u062A\u06CC\u200C\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
                  err.statusCode = 400;
                  throw err;
                }
                sumHistory += amt;
                return {
                  id: String(r.id || `pay-${prevInv.id}-${idx}`).slice(0, 120),
                  amount: amt,
                  date: String(r.date || prevInv.date || "").slice(0, 30),
                  paymentMethod: r.paymentMethod,
                  chequeNumber: r.chequeNumber ? String(r.chequeNumber).slice(0, 80) : void 0,
                  chequeDueDate: r.chequeDueDate ? String(r.chequeDueDate).slice(0, 30) : void 0,
                  chequeName: r.chequeName ? String(r.chequeName).slice(0, 120) : void 0,
                  trackingNumber: r.trackingNumber ? String(r.trackingNumber).slice(0, 100) : void 0,
                  notes: r.notes ? String(r.notes).slice(0, 500) : void 0,
                  recordedBy: r.recordedBy ? String(r.recordedBy).slice(0, 120) : void 0,
                  createdAt: String(r.createdAt || (/* @__PURE__ */ new Date()).toISOString()).slice(0, 60)
                };
              });
              if (sumHistory > maxTotal + 0.01) {
                const err = new Error("\u062C\u0645\u0639 \u062F\u0631\u06CC\u0627\u0641\u062A\u06CC\u200C\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0627\u0632 \u0645\u0628\u0644\u063A \u06A9\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0628\u06CC\u0634\u062A\u0631 \u0628\u0627\u0634\u062F.");
                err.statusCode = 400;
                throw err;
              }
              nextPaymentHistory = sanitizedHistory;
            }
            const dueChanged = incInv.paymentMethod === "cheque" && normalizeJalaliDateServer(incInv.chequeDueDate) !== normalizeJalaliDateServer(prevInv.chequeDueDate);
            return {
              ...prevInv,
              paymentStatus: incInv.paymentStatus ?? prevInv.paymentStatus,
              paidAmount: nextPaidAmount,
              paidDate: incInv.paidDate !== void 0 ? incInv.paidDate : prevInv.paidDate,
              paymentHistory: nextPaymentHistory,
              paymentMethod: incInv.paymentMethod ?? prevInv.paymentMethod,
              chequeNumber: incInv.chequeNumber !== void 0 ? incInv.chequeNumber : prevInv.chequeNumber,
              chequeDueDate: incInv.chequeDueDate !== void 0 ? incInv.chequeDueDate : prevInv.chequeDueDate,
              chequeName: incInv.chequeName !== void 0 ? incInv.chequeName : prevInv.chequeName,
              transferDescription: incInv.transferDescription !== void 0 ? incInv.transferDescription : prevInv.transferDescription,
              chequeReminderSentAt: dueChanged ? void 0 : prevInv.chequeReminderSentAt,
              chequeReminderSentForDate: dueChanged ? void 0 : prevInv.chequeReminderSentForDate,
              updatedAt: incInv.updatedAt || prevInv.updatedAt
            };
          });
        } else if (callerIsWarehouse && Array.isArray(incomingData.invoices)) {
          const incomingInvById = /* @__PURE__ */ new Map();
          incomingData.invoices.forEach((inv) => {
            if (inv?.id) incomingInvById.set(inv.id, inv);
          });
          const allowedExitFields = [
            "printCount",
            "lastPrintedAt",
            "lastPrintedBy",
            "history",
            "isDelivered",
            "deliveryStatus",
            "deliveryBatches",
            "deliveredAt",
            "deliveredBy",
            "receiverName",
            "receiverPhone",
            "vehicleInfo",
            "deliveryNotes"
          ];
          finalInvoices = currentInvoicesList.map((prevInv) => {
            if (!prevInv || typeof prevInv !== "object" || prevInv.isProforma) return prevInv;
            const incInv = prevInv.id ? incomingInvById.get(prevInv.id) : null;
            if (!incInv || !incInv.exitSlip || typeof incInv.exitSlip !== "object") return prevInv;
            const prevExit = prevInv.exitSlip && typeof prevInv.exitSlip === "object" ? prevInv.exitSlip : {};
            const nextExit = { ...prevExit };
            for (const field of allowedExitFields) {
              if (Object.prototype.hasOwnProperty.call(incInv.exitSlip, field) && incInv.exitSlip[field] !== void 0) {
                nextExit[field] = incInv.exitSlip[field];
              }
            }
            nextExit.invoiceId = prevInv.id;
            if (prevExit.slipNumber) {
              nextExit.slipNumber = prevExit.slipNumber;
            }
            return {
              ...prevInv,
              exitSlip: nextExit
            };
          });
        } else {
          finalInvoices = currentInvoicesList;
        }
        const currentCustomersList = Array.isArray(currentDb.customers) ? currentDb.customers : [];
        const currentCustomersById = /* @__PURE__ */ new Map();
        currentCustomersList.forEach((c) => {
          if (c?.id) currentCustomersById.set(c.id, c);
        });
        const finalCustomers = canWriteCustomers ? resolveCollection(currentCustomersList, incomingData.customers, customerDelSet).map((c) => {
          if (!c || typeof c !== "object") return c;
          const prevC = c.id ? currentCustomersById.get(c.id) : null;
          if (callerCanManageShareLinks && c.shareLink) {
            return { ...c, shareLink: sealShareLinkServer(c.shareLink, prevC?.shareLink) };
          }
          if (prevC?.shareLink) {
            return { ...c, shareLink: prevC.shareLink };
          }
          return c;
        }) : currentCustomersList;
        let finalPurchases;
        if (canFullWritePurchases) {
          const resolvedPurchases = preserveReminderMarkers(
            currentPurchasesList,
            resolveCollection(currentPurchasesList, incomingData.purchaseInvoices, purchaseDelSet)
          );
          finalPurchases = callerCanViewBuyPrices ? resolvedPurchases : resolvedPurchases.map((pi) => {
            if (!pi || typeof pi !== "object") return pi;
            const prevPi = pi.id ? currentPurchasesById.get(pi.id) : null;
            if (!prevPi) return pi;
            const prevPiItems = Array.isArray(prevPi.items) ? prevPi.items : [];
            const prevPiItemsById = /* @__PURE__ */ new Map();
            prevPiItems.forEach((it) => {
              if (it?.id) prevPiItemsById.set(it.id, it);
            });
            let itemsChanged = !Array.isArray(pi.items) || pi.items.length !== prevPiItems.length;
            const nextItems = Array.isArray(pi.items) ? pi.items.map((it) => {
              if (!it || typeof it !== "object") return it;
              const prevIt = it?.id ? prevPiItemsById.get(it.id) : null;
              if (prevIt) {
                const nextQty2 = Number(it.quantity) || 0;
                const prevQty = Number(prevIt.quantity) || 0;
                const unitBuy = Number(prevIt.buyPrice) || 0;
                const disc = Number(prevIt.discount) || 0;
                if (nextQty2 !== prevQty) itemsChanged = true;
                const lineTotal2 = nextQty2 === prevQty ? prevIt.total ?? Math.max(0, nextQty2 * unitBuy - disc) : Math.max(0, nextQty2 * unitBuy - disc);
                return { ...it, buyPrice: prevIt.buyPrice, discount: prevIt.discount, total: lineTotal2 };
              }
              itemsChanged = true;
              const serverBuy = it.isService ? 0 : lookupServerBuyPrice(it.productId, it.variantId);
              const nextQty = Number(it.quantity) || 0;
              const lineTotal = Math.max(0, nextQty * serverBuy);
              return { ...it, buyPrice: serverBuy, discount: 0, total: lineTotal };
            }) : pi.items;
            const recomputedSubtotal = itemsChanged && Array.isArray(nextItems) ? nextItems.reduce((sum, it) => sum + (Number(it?.total) || 0), 0) : prevPi.subtotal ?? pi.subtotal;
            const totalDiscount = prevPi.totalDiscount ?? pi.totalDiscount ?? 0;
            const taxAmount = prevPi.taxAmount ?? pi.taxAmount ?? 0;
            const shippingCost = prevPi.shippingCost ?? pi.shippingCost ?? 0;
            const recomputedFinalTotal = itemsChanged ? Math.max(0, recomputedSubtotal - Number(totalDiscount || 0) + Number(taxAmount || 0) + Number(shippingCost || 0)) : prevPi.finalTotal ?? pi.finalTotal;
            return {
              ...pi,
              subtotal: recomputedSubtotal,
              totalDiscount,
              taxAmount,
              shippingCost,
              finalTotal: recomputedFinalTotal,
              paidAmount: prevPi.paidAmount ?? pi.paidAmount,
              paymentStatus: prevPi.paymentStatus ?? pi.paymentStatus,
              items: nextItems
            };
          });
        } else if ((canSyncPurchaseStatusOnly || canSettlePurchasesOnly) && Array.isArray(incomingData.purchaseInvoices)) {
          const incomingPiById = /* @__PURE__ */ new Map();
          incomingData.purchaseInvoices.forEach((pi) => {
            if (pi?.id) incomingPiById.set(pi.id, pi);
          });
          const allowedPurchaseStatuses = /* @__PURE__ */ new Set(["pending_receipt", "has_discrepancy", "completed", "cancelled"]);
          const allowedPayStatuses = /* @__PURE__ */ new Set(["paid", "partial", "unpaid"]);
          const allowedPayMethods = /* @__PURE__ */ new Set(["cash", "pos", "transfer", "cheque", "credit"]);
          finalPurchases = currentPurchasesList.map((prevPi) => {
            const incPi = prevPi?.id ? incomingPiById.get(prevPi.id) : null;
            if (!incPi) return prevPi;
            const nextPi = { ...prevPi };
            if (canSyncPurchaseStatusOnly && incPi.status !== void 0) {
              if (!allowedPurchaseStatuses.has(String(incPi.status))) {
                const err = new Error("\u0648\u0636\u0639\u06CC\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
                err.statusCode = 400;
                throw err;
              }
              nextPi.status = incPi.status;
            }
            if (canSettlePurchasesOnly) {
              const maxTotal = Math.max(0, Number(prevPi.finalTotal) || 0);
              if (incPi.paidAmount !== void 0) {
                const parsedPaid = Number(incPi.paidAmount);
                if (!Number.isFinite(parsedPaid) || parsedPaid < 0 || parsedPaid > maxTotal + 0.01) {
                  const err = new Error("\u0645\u0628\u0644\u063A \u067E\u0631\u062F\u0627\u062E\u062A\u06CC \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u0628\u0627\u06CC\u062F \u0639\u062F\u062F\u06CC \u0645\u0639\u062A\u0628\u0631 \u0628\u06CC\u0646 \u0635\u0641\u0631 \u062A\u0627 \u062C\u0645\u0639 \u06A9\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0628\u0627\u0634\u062F.");
                  err.statusCode = 400;
                  throw err;
                }
                nextPi.paidAmount = Math.min(parsedPaid, maxTotal);
              }
              if (incPi.paymentStatus !== void 0) {
                if (!allowedPayStatuses.has(String(incPi.paymentStatus))) {
                  const err = new Error("\u0648\u0636\u0639\u06CC\u062A \u062A\u0633\u0648\u06CC\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
                  err.statusCode = 400;
                  throw err;
                }
                nextPi.paymentStatus = incPi.paymentStatus;
              }
              if (incPi.paymentMethod !== void 0) {
                if (!allowedPayMethods.has(String(incPi.paymentMethod))) {
                  const err = new Error("\u0631\u0648\u0634 \u067E\u0631\u062F\u0627\u062E\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
                  err.statusCode = 400;
                  throw err;
                }
                nextPi.paymentMethod = incPi.paymentMethod;
              }
              const dueChanged = nextPi.paymentMethod === "cheque" && normalizeJalaliDateServer(incPi.chequeDueDate) !== normalizeJalaliDateServer(prevPi.chequeDueDate);
              nextPi.chequeNumber = incPi.chequeNumber !== void 0 ? incPi.chequeNumber ? String(incPi.chequeNumber).slice(0, 80) : void 0 : prevPi.chequeNumber;
              nextPi.chequeDueDate = incPi.chequeDueDate !== void 0 ? incPi.chequeDueDate ? String(incPi.chequeDueDate).slice(0, 30) : void 0 : prevPi.chequeDueDate;
              nextPi.chequeName = incPi.chequeName !== void 0 ? incPi.chequeName ? String(incPi.chequeName).slice(0, 120) : void 0 : prevPi.chequeName;
              nextPi.transferDescription = incPi.transferDescription !== void 0 ? incPi.transferDescription ? String(incPi.transferDescription).slice(0, 300) : void 0 : prevPi.transferDescription;
              if (dueChanged) {
                nextPi.chequeReminderSentAt = void 0;
                nextPi.chequeReminderSentForDate = void 0;
              }
            }
            nextPi.updatedAt = typeof incPi.updatedAt === "string" ? incPi.updatedAt.slice(0, 60) : prevPi.updatedAt;
            return nextPi;
          });
        } else {
          finalPurchases = currentPurchasesList;
        }
        let finalInbound;
        if (callerIsWarehouse) {
          const ALLOWED_INBOUND_STATUSES = /* @__PURE__ */ new Set([
            "pending_verification",
            "confirmed",
            "has_discrepancy",
            "rejected"
          ]);
          const incomingInboundById = /* @__PURE__ */ new Map();
          if (Array.isArray(incomingData.inboundReceipts)) {
            incomingData.inboundReceipts.forEach((r) => {
              if (r?.id) incomingInboundById.set(r.id, r);
            });
          }
          finalInbound = currentInboundList.map((prevR) => {
            if (!prevR || typeof prevR !== "object") return prevR;
            const incR = prevR.id ? incomingInboundById.get(prevR.id) : null;
            if (!incR) return prevR;
            const prevItemsById = /* @__PURE__ */ new Map();
            if (Array.isArray(prevR.items)) {
              prevR.items.forEach((it) => {
                if (it?.id) prevItemsById.set(it.id, it);
              });
            }
            const nextItems = Array.isArray(incR.items) ? incR.items.map((it) => {
              if (!it || typeof it !== "object") return it;
              const prevIt = it.id ? prevItemsById.get(it.id) : null;
              const serverBuy = prevIt && Number(prevIt.buyPrice) > 0 ? Number(prevIt.buyPrice) : lookupServerBuyPrice(it.productId, it.variantId);
              const prevExpected = Number(prevIt?.expectedQuantity ?? it.expectedQuantity);
              const safeExpected = Number.isFinite(prevExpected) ? Math.max(0, prevExpected) : 0;
              const rawReceived = it.receivedQuantity !== void 0 ? Number(it.receivedQuantity) : Number(prevIt?.receivedQuantity);
              const safeReceived = Number.isFinite(rawReceived) ? Math.max(0, rawReceived) : Math.max(0, Number(prevIt?.receivedQuantity) || 0);
              const rawDiscrepancy = it.discrepancy !== void 0 ? Number(it.discrepancy) : safeReceived - safeExpected;
              const safeDiscrepancy = Number.isFinite(rawDiscrepancy) ? rawDiscrepancy : safeReceived - safeExpected;
              return {
                ...prevIt || {},
                receivedQuantity: safeReceived,
                discrepancy: safeDiscrepancy,
                discrepancyReason: typeof it.discrepancyReason === "string" ? it.discrepancyReason.slice(0, 500) : prevIt?.discrepancyReason,
                buyPrice: serverBuy
              };
            }) : prevR.items;
            const computedTotalReceived = Array.isArray(nextItems) ? nextItems.reduce((sum, item) => sum + Math.max(0, Number(item?.receivedQuantity) || 0), 0) : Number(prevR.totalReceivedQuantity) || 0;
            const computedTotalDiscrepancy = Array.isArray(nextItems) ? nextItems.reduce((sum, item) => sum + (Number(item?.discrepancy) || 0), 0) : Number(prevR.totalDiscrepancy) || 0;
            const nextStatus = typeof incR.status === "string" && ALLOWED_INBOUND_STATUSES.has(incR.status) ? incR.status : prevR.status;
            return {
              ...prevR,
              items: nextItems,
              totalReceivedQuantity: computedTotalReceived,
              totalDiscrepancy: computedTotalDiscrepancy,
              status: nextStatus,
              warehouseNotes: typeof incR.warehouseNotes === "string" ? incR.warehouseNotes.slice(0, 1500) : prevR.warehouseNotes,
              verifiedBy: typeof incR.verifiedBy === "string" ? incR.verifiedBy.slice(0, 120) : prevR.verifiedBy,
              verifiedDate: typeof incR.verifiedDate === "string" ? incR.verifiedDate.slice(0, 60) : prevR.verifiedDate,
              updatedAt: typeof incR.updatedAt === "string" ? incR.updatedAt.slice(0, 60) : nowIso
            };
          });
          const updatedStatusByPurchaseId = /* @__PURE__ */ new Map();
          finalInbound.forEach((r) => {
            if (r?.purchaseInvoiceId && (r.status === "confirmed" || r.status === "has_discrepancy")) {
              updatedStatusByPurchaseId.set(
                r.purchaseInvoiceId,
                r.status === "has_discrepancy" ? "has_discrepancy" : "completed"
              );
            }
          });
          if (updatedStatusByPurchaseId.size > 0) {
            finalPurchases = finalPurchases.map((pi) => {
              if (!pi?.id) return pi;
              const syncedStatus = updatedStatusByPurchaseId.get(pi.id);
              if (!syncedStatus || pi.status === syncedStatus) return pi;
              return { ...pi, status: syncedStatus, updatedAt: nowIso };
            });
          }
        } else if (canWriteInboundReceipts) {
          const resolvedInbound = resolveCollection(currentInboundList, incomingData.inboundReceipts, inboundDelSet);
          const resolvedIds = new Set(resolvedInbound.map((r) => r?.id).filter(Boolean));
          const preservedServerTelegramReceipts = Array.isArray(incomingData.inboundReceipts) ? currentInboundList.filter(
            (r) => r && r.id && !resolvedIds.has(r.id) && !inboundDelSet.has(r.id) && (r.source === "telegram_photo" || r.source === "telegram_voice")
          ) : [];
          const combinedInbound = preservedServerTelegramReceipts.length > 0 ? [...preservedServerTelegramReceipts, ...resolvedInbound] : resolvedInbound;
          finalInbound = callerCanViewBuyPrices ? combinedInbound : combinedInbound.map((r) => {
            if (!r || !Array.isArray(r.items)) return r;
            const prevR = r.id ? currentInboundById.get(r.id) : null;
            const prevItemsById = /* @__PURE__ */ new Map();
            if (prevR && Array.isArray(prevR.items)) {
              prevR.items.forEach((it) => {
                if (it?.id) prevItemsById.set(it.id, it);
              });
            }
            return {
              ...r,
              items: r.items.map((it) => {
                if (!it || typeof it !== "object") return it;
                const prevIt = it.id ? prevItemsById.get(it.id) : null;
                const serverBuy = prevIt && Number(prevIt.buyPrice) > 0 ? Number(prevIt.buyPrice) : lookupServerBuyPrice(it.productId, it.variantId);
                return { ...it, buyPrice: serverBuy };
              })
            };
          });
        } else {
          finalInbound = currentInboundList;
        }
        const finalTransfers = canManageInv ? resolveCollection(currentDb.directTransfers, incomingData.directTransfers, transferDelSet) : callerIsWarehouse && Array.isArray(incomingData.directTransfers) ? (() => {
          const prevMap = /* @__PURE__ */ new Map();
          for (const t of Array.isArray(currentDb.directTransfers) ? currentDb.directTransfers : []) {
            if (t && t.id) prevMap.set(t.id, t);
          }
          return mergeCollectionById(currentDb.directTransfers, incomingData.directTransfers, transferDelSet).map((t) => {
            const prev = t?.id ? prevMap.get(t.id) : null;
            if (!prev) return t;
            return {
              ...t,
              id: prev.id,
              transferNumber: prev.transferNumber ?? t.transferNumber,
              createdAt: prev.createdAt ?? t.createdAt,
              createdBy: prev.createdBy ?? t.createdBy
            };
          });
        })() : Array.isArray(currentDb.directTransfers) ? currentDb.directTransfers : [];
        const finalVehicles = canWriteVehicles ? resolveCollection(currentDb.savedVehicles, incomingData.savedVehicles, vehicleDelSet) : Array.isArray(currentDb.savedVehicles) ? currentDb.savedVehicles : [];
        const finalTransactions = callerIsAdmin || canManageCust || canSettleInv ? preserveReminderMarkers(
          currentDb.customerTransactions,
          resolveCollection(currentDb.customerTransactions, incomingData.customerTransactions, transactionDelSet)
        ) : Array.isArray(currentDb.customerTransactions) ? currentDb.customerTransactions : [];
        const currentMovementsList = Array.isArray(currentDb.movements) ? currentDb.movements : [];
        let finalMovements;
        if (canWriteMovements && Array.isArray(incomingData.movements)) {
          if (isStaleRevision) {
            const movMap = /* @__PURE__ */ new Map();
            for (const m of incomingData.movements) {
              if (m && m.id && !movMap.has(m.id)) movMap.set(m.id, m);
            }
            for (const m of currentMovementsList) {
              if (m && m.id && !movMap.has(m.id)) movMap.set(m.id, m);
            }
            finalMovements = Array.from(movMap.values());
          } else {
            finalMovements = incomingData.movements;
          }
        } else {
          finalMovements = currentMovementsList;
        }
        const existingUsersById = /* @__PURE__ */ new Map();
        (Array.isArray(currentDb.users) ? currentDb.users : []).forEach((u) => {
          if (u?.id) existingUsersById.set(u.id, u);
        });
        let finalUsers;
        if (!callerCanManageUsers || !Array.isArray(incomingData.users)) {
          finalUsers = Array.isArray(currentDb.users) ? currentDb.users : [];
        } else {
          for (const delUid of userDelSet) {
            const prevTarget = existingUsersById.get(delUid);
            if (delUid === authUser?.userId) {
              const err = new Error("\u0627\u0645\u06A9\u0627\u0646 \u062D\u0630\u0641 \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u062C\u0627\u0631\u06CC \u062E\u0648\u062F\u062A\u0627\u0646 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.");
              err.statusCode = 403;
              throw err;
            }
            if (!callerIsAdmin && prevTarget && isAdminUser(prevTarget)) {
              const err = new Error("\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062D\u0630\u0641 \u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F.");
              err.statusCode = 403;
              throw err;
            }
          }
          const candidateUsers = isStaleRevision ? mergeCollectionById(currentDb.users, incomingData.users, userDelSet) : incomingData.users.filter((u) => !userDelSet.has(u?.id));
          const seenUsernames = /* @__PURE__ */ new Set();
          const WEAK_PASSWORDS = WEAK_PASSWORDS_SET;
          for (const u of candidateUsers) {
            const prev = u?.id ? existingUsersById.get(u.id) : null;
            const nextUsername = String(u?.username || "").trim().toLowerCase();
            if (!nextUsername || nextUsername.length < 3 || !/^[a-z0-9._-]+$/i.test(nextUsername)) {
              const err = new Error("\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F3 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0644\u0627\u062A\u06CC\u0646 (\u062D\u0631\u0648\u0641\u060C \u0627\u0639\u062F\u0627\u062F\u060C \u0646\u0642\u0637\u0647\u060C \u062E\u0637 \u062A\u06CC\u0631\u0647 \u06CC\u0627 \u0632\u06CC\u0631\u062E\u0637) \u0628\u0627\u0634\u062F.");
              err.statusCode = 400;
              throw err;
            }
            if (seenUsernames.has(nextUsername)) {
              const err = new Error(`\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \xAB${nextUsername}\xBB \u062A\u06A9\u0631\u0627\u0631\u06CC \u0627\u0633\u062A. \u0647\u0631 \u06A9\u0627\u0631\u0628\u0631 \u0628\u0627\u06CC\u062F \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06CC\u06A9\u062A\u0627 \u062F\u0627\u0634\u062A\u0647 \u0628\u0627\u0634\u062F.`);
              err.statusCode = 400;
              throw err;
            }
            seenUsernames.add(nextUsername);
            const nextNormPerms = normalizeUserPermissionsServer(String(u?.role || "cashier"), u?.permissions);
            const nextIsPrivileged = u?.role === "admin" || nextNormPerms.canAccessAdmin === true;
            if (!callerIsAdmin) {
              if (!prev && nextIsPrivileged) {
                const err = new Error("\u0641\u0642\u0637 \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0633\u06CC\u0633\u062A\u0645 \u0645\u062C\u0627\u0632 \u0628\u0647 \u062A\u0639\u0631\u06CC\u0641 \u06A9\u0627\u0631\u0628\u0631 \u0645\u062F\u06CC\u0631 \u06CC\u0627 \u0627\u0639\u0637\u0627\u06CC \u062F\u0633\u062A\u0631\u0633\u06CC \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0627\u0633\u062A.");
                err.statusCode = 403;
                throw err;
              }
              if (prev && isAdminUser(prev)) {
                const incomingPass = typeof u.password === "string" && u.password.trim() ? u.password.trim() : "";
                const incomingPin = typeof u.pin === "string" && u.pin.trim() ? u.pin.trim() : "";
                const prevPermsJson = JSON.stringify(normalizeUserPermissionsServer(prev.role, prev.permissions));
                const nextPermsJson = JSON.stringify(nextNormPerms);
                if (incomingPass || incomingPin || u.role !== prev.role || Boolean(u.isActive !== false) !== Boolean(prev.isActive !== false) || nextUsername !== String(prev.username || "").trim().toLowerCase() || String(u.fullName || "").trim() !== String(prev.fullName || "").trim() || String(u.roleTitle || "").trim() !== String(prev.roleTitle || "").trim() || String(u.phone || "").trim() !== String(prev.phone || "").trim() || String(u.avatarColor || "").trim() !== String(prev.avatarColor || "").trim() || prevPermsJson !== nextPermsJson) {
                  const err = new Error("\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u062A\u063A\u06CC\u06CC\u0631 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u06CC\u0627 \u0631\u0645\u0632 \u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F.");
                  err.statusCode = 403;
                  throw err;
                }
              }
              if (prev && !isAdminUser(prev) && nextIsPrivileged) {
                const err = new Error("\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u0627\u0631\u062A\u0642\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631 \u0628\u0647 \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u06CC\u0627 \u0627\u0639\u0637\u0627\u06CC \u062F\u0633\u062A\u0631\u0633\u06CC \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F.");
                err.statusCode = 403;
                throw err;
              }
            }
            if (prev && prev.id === authUser?.userId) {
              if (u.isActive === false) {
                const err = new Error("\u0627\u0645\u06A9\u0627\u0646 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0641\u0639\u0627\u0644 \u062E\u0648\u062F\u062A\u0627\u0646 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.");
                err.statusCode = 400;
                throw err;
              }
              if (callerIsAdmin && (!nextNormPerms.canAccessAdmin || prev.role === "admin" && u.role !== "admin")) {
                const err = new Error("\u0627\u0645\u06A9\u0627\u0646 \u0633\u0644\u0628 \u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0627\u0632 \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0641\u0639\u0644\u06CC \u062E\u0648\u062F\u062A\u0627\u0646 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.");
                err.statusCode = 400;
                throw err;
              }
              if (!callerIsAdmin && !nextNormPerms.canManageUsers) {
                const err = new Error("\u0627\u0645\u06A9\u0627\u0646 \u0633\u0644\u0628 \u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0627\u0632 \u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0641\u0639\u0644\u06CC \u062E\u0648\u062F\u062A\u0627\u0646 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.");
                err.statusCode = 400;
                throw err;
              }
            }
          }
          if (!callerIsAdmin) {
            for (const [id, prev] of existingUsersById.entries()) {
              if (isAdminUser(prev) && !candidateUsers.some((cu) => cu?.id === id)) {
                candidateUsers.push(prev);
              }
            }
          }
          finalUsers = candidateUsers.map((u) => {
            const prev = existingUsersById.get(u.id);
            const incomingPass = typeof u.password === "string" && u.password.trim() ? u.password.trim() : "";
            const incomingPin = typeof u.pin === "string" && u.pin.trim() ? u.pin.trim() : "";
            const chosenNewPass = incomingPass || incomingPin;
            if (chosenNewPass) {
              const normalizedNewPass = normalizePersianDigitsServer(chosenNewPass).toLowerCase();
              if (chosenNewPass.length < 6) {
                const err = new Error("\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u06A9\u0627\u0631\u0628\u0631 \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F6 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F.");
                err.statusCode = 400;
                throw err;
              }
              if (WEAK_PASSWORDS.has(normalizedNewPass)) {
                const err = new Error("\u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0627\u0632 \u0631\u0645\u0632\u0647\u0627\u06CC \u0633\u0627\u062F\u0647 \u0648 \u067E\u06CC\u0634\u200C\u0641\u0631\u0636 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0631\u0645\u0632 \u0642\u0648\u06CC\u062A\u0631\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.");
                err.statusCode = 400;
                throw err;
              }
            }
            const cleanUsername = String(u.username || prev?.username || "").trim().toLowerCase();
            const cleanFullName = String(u.fullName || u.name || prev?.fullName || cleanUsername).trim();
            if (chosenNewPass && cleanUsername) {
              for (const key of Array.from(loginAttemptsMap.keys())) {
                if (key.endsWith(`:${cleanUsername}`)) {
                  loginAttemptsMap.delete(key);
                }
              }
            }
            if (!chosenNewPass && !prev?.password && !prev?.pin) {
              const err = new Error("\u0628\u0631\u0627\u06CC \u0627\u06CC\u062C\u0627\u062F \u06A9\u0627\u0631\u0628\u0631 \u062C\u062F\u06CC\u062F\u060C \u062A\u0639\u06CC\u06CC\u0646 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A.");
              err.statusCode = 400;
              throw err;
            }
            const nextPassword = incomingPass ? hashSecret(incomingPass) : incomingPin ? hashSecret(incomingPin) : prev?.password ? isHashedSecret(prev.password) ? prev.password : hashSecret(prev.password) : isHashedSecret(prev.pin) ? prev.pin : hashSecret(prev.pin);
            const nextPin = incomingPin ? hashSecret(incomingPin) : incomingPass ? nextPassword : prev?.pin ? isHashedSecret(prev.pin) ? prev.pin : hashSecret(prev.pin) : nextPassword;
            const { hasPassword: _hp, ...cleanUser } = u;
            const normalizedPerms = normalizeUserPermissionsServer(String(cleanUser.role || "cashier"), cleanUser.permissions);
            return {
              ...cleanUser,
              username: cleanUsername,
              fullName: cleanFullName,
              name: cleanFullName,
              permissions: normalizedPerms,
              password: nextPassword,
              pin: nextPin
            };
          });
          const activeAdminCount = finalUsers.filter((u) => u?.role === "admin" && u?.isActive !== false).length;
          if (activeAdminCount < 1) {
            const err = new Error("\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0641\u0639\u0627\u0644 \u0628\u0627\u06CC\u062F \u062F\u0631 \u0633\u0627\u0645\u0627\u0646\u0647 \u0628\u0627\u0642\u06CC \u0628\u0645\u0627\u0646\u062F.");
            err.statusCode = 400;
            throw err;
          }
        }
        const rawCategories = canManageInv && Array.isArray(incomingData.categories) ? incomingData.categories : currentDb.categories || [];
        const seenCatKeys = /* @__PURE__ */ new Set();
        const finalCategories = [];
        for (const rawCat of rawCategories) {
          const clean = normalizeServerCategory(rawCat);
          if (!clean) continue;
          const key = clean.toLowerCase();
          if (key !== "\u0639\u0645\u0648\u0645\u06CC" && categoryDelSet.has(key)) continue;
          if (seenCatKeys.has(key)) continue;
          seenCatKeys.add(key);
          finalCategories.push(key === "\u0639\u0645\u0648\u0645\u06CC" ? "\u0639\u0645\u0648\u0645\u06CC" : clean);
        }
        if (!seenCatKeys.has("\u0639\u0645\u0648\u0645\u06CC")) {
          finalCategories.unshift("\u0639\u0645\u0648\u0645\u06CC");
        }
        const rawExitLogs = callerIsAdmin || canFullWriteSalesInvoices ? { ...currentDb.exitSlipLogs || {}, ...incomingData.exitSlipLogs || {} } : { ...currentDb.exitSlipLogs || {} };
        const reconciledExit = reconcileServerExitSlips(finalInvoices, finalProducts, rawExitLogs, invoiceDelSet);
        const finalActivityLogs = Array.isArray(incomingData.activityLogs) ? mergeActivityLogs(currentDb.activityLogs, incomingData.activityLogs) : mergeActivityLogs(currentDb.activityLogs, []);
        const updatedDb = {
          ...currentDb,
          invoices: reconciledExit.invoices,
          products: finalProducts,
          customers: finalCustomers,
          purchaseInvoices: finalPurchases,
          inboundReceipts: finalInbound,
          movements: finalMovements,
          directTransfers: finalTransfers,
          savedVehicles: finalVehicles,
          customerTransactions: finalTransactions,
          users: finalUsers,
          categories: finalCategories,
          activityLogs: finalActivityLogs,
          exitSlipLogs: reconciledExit.exitSlipLogs,
          deletedInvoiceIds: combinedTombstones.invoices,
          tombstones: combinedTombstones,
          ...mergedSettings ? { settings: mergedSettings } : {},
          revision: currentRev + 1,
          updatedAt: nowIso
        };
        delete updatedDb.reviveCategories;
        delete updatedDb.baseRevision;
        const successLocal = await writeDatabaseAsync(updatedDb, true, false);
        let pgSaved = false;
        if (getPostgresStatus().connected) {
          try {
            pgSaved = await saveStateToPostgres(updatedDb);
          } catch (err) {
            console.warn("[Postgres Save In Queue Warning]:", err.message);
          }
        }
        if (!successLocal && !pgSaved) {
          throw new Error("\u062E\u0637\u0627 \u062F\u0631 \u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u062F\u0627\u062F\u0647\u200C\u0647\u0627 \u062F\u0631 \u0633\u0631\u0648\u0631 (\u0647\u0627\u0631\u062F \u062F\u06CC\u0633\u06A9 \u0648 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A\u0646\u062F)");
        }
        const hadPreservedTelegramInbound = Array.isArray(incomingData?.inboundReceipts) && finalInbound.some((r) => r?.id && !incomingData.inboundReceipts.some((ir) => ir?.id === r.id));
        return {
          success: true,
          revision: updatedDb.revision,
          checksum: updatedDb.checksum,
          updatedAt: updatedDb.updatedAt,
          mergedConcurrentWrite: isStaleRevision || hadPreservedTelegramInbound,
          storage: {
            local: successLocal,
            postgresql: pgSaved,
            database: "mana_db"
          },
          message: "\u062F\u0627\u062F\u0647\u200C\u0647\u0627 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062F\u0631 \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u0646\u062F."
        };
      });
      res.json(result);
      deps.scheduleServerChequeReminderCheck();
    } catch (error) {
      const status = typeof error?.statusCode === "number" ? error.statusCode : 500;
      res.status(status).json({ success: false, message: error.message });
    }
  });
  registerActivityLogRoutes(app2, deps.requireAdmin);
  registerMessageRoutes(app2);
  registerDeleteItemRoute(app2);
}

// server/routes/backupRoutes.ts
var import_fs6 = __toESM(require("fs"), 1);
var import_path5 = __toESM(require("path"), 1);
function registerBackupRoutes(app2, deps) {
  const { requireAdmin: requireAdmin2 } = deps;
  app2.get("/api/security/status", requireAdmin2, (_req, res) => {
    const backups = getBackupsList();
    res.json({
      success: true,
      security: {
        helmet: true,
        hidePoweredBy: true,
        serverAuthentication: "HMAC-SHA256 Session + HttpOnly Cookie",
        passwordHashing: "scrypt (per-user salt + timingSafeEqual)",
        corsPolicy: ALLOWED_ORIGINS.length > 0 ? "Explicit Origin Allowlist" : "Same-Origin Only",
        rateLimiting: {
          generalApi: "300 req/min",
          databaseWrite: "300 req/min",
          authLogin: "25 req/min"
        },
        prototypePollutionGuard: true,
        bruteForceProtection: "Server-Side Active (5 attempts -> 60s lockout)",
        databaseHardening: {
          atomicWrites: true,
          schemaValidation: true,
          sha256Checksums: true,
          autoRecoveryOnCorruption: true
        },
        automatedBackups: {
          enabled: true,
          intervalHours: 4,
          maxRetainedSnapshots: 30,
          totalBackupsStored: backups.length,
          latestBackup: backups[0] || null
        }
      },
      serverTime: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app2.get("/api/backups", requireAdmin2, (_req, res) => {
    try {
      const backups = getBackupsList();
      res.json({
        success: true,
        total: backups.length,
        autoBackupIntervalHours: 4,
        backups,
        serverTime: (/* @__PURE__ */ new Date()).toISOString()
      });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  });
  app2.post("/api/backups/create", requireAdmin2, async (req, res) => {
    try {
      const label = req.body?.label?.trim() || "\u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u062F\u0633\u062A\u06CC \u06A9\u0627\u0631\u0628\u0631";
      const { data: currentData } = await getLatestConvergedDatabase();
      const result = createBackup("manual", label, currentData);
      if (!result.success) {
        return res.status(500).json({ success: false, message: result.error });
      }
      const authUser = req.authUser;
      const actor = (currentData?.users || []).find((u) => u.id === authUser?.userId);
      await recordServerActivityLog(req, {
        userId: authUser?.userId || "admin",
        userName: actor?.fullName || authUser?.username || "\u06A9\u0627\u0631\u0628\u0631",
        userRole: actor?.role || authUser?.role || "admin",
        userRoleTitle: actor?.roleTitle,
        category: "system",
        actionType: "create_backup",
        actionTitle: "\u0627\u06CC\u062C\u0627\u062F \u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u062F\u0633\u062A\u06CC \u062F\u0631 \u0633\u0631\u0648\u0631",
        details: `\u0627\u06CC\u062C\u0627\u062F \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \xAB${result.filename}\xBB \u0628\u0627 \u0628\u0631\u0686\u0633\u0628 \xAB${label}\xBB`,
        severity: "info",
        entityType: "backup",
        entityId: result.filename,
        entityLabel: label
      });
      const backups = getBackupsList();
      res.json({
        success: true,
        message: "\u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0631 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0627\u06CC\u062C\u0627\u062F \u0634\u062F.",
        filename: result.filename,
        backups
      });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  });
  app2.get("/api/backups/inspect/:filename", requireAdmin2, (req, res) => {
    try {
      const target = resolveSafeBackupPath(req.params.filename);
      if (!target) {
        return res.status(400).json({ success: false, message: "\u0646\u0627\u0645 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      }
      const { safeFilename, filePath: backupFilePath } = target;
      if (!import_fs6.default.existsSync(backupFilePath)) {
        return res.status(404).json({ success: false, message: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      }
      const stat = import_fs6.default.statSync(backupFilePath);
      const content = import_fs6.default.readFileSync(backupFilePath, "utf-8");
      const parsed = JSON.parse(content);
      const isEnvelope = Boolean(parsed.backupVersion && parsed.data);
      const actualData = isEnvelope ? parsed.data : parsed;
      const computedHash = computeChecksum(actualData);
      const recordedHash = isEnvelope && parsed.checksum ? parsed.checksum : computedHash;
      const checksumValid = !isEnvelope || !parsed.checksum || computedHash === recordedHash;
      const stats = computeBackupStats(actualData);
      res.json({
        success: true,
        filename: safeFilename,
        label: isEnvelope ? parsed.label : "\u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0633\u0631\u0648\u0631",
        trigger: isEnvelope ? parsed.trigger : "manual",
        createdAt: isEnvelope ? parsed.createdAt : stat.mtime.toISOString(),
        sizeBytes: stat.size,
        checksum: recordedHash,
        checksumValid,
        stats,
        storeName: actualData?.settings?.storeName || ""
      });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  });
  app2.post("/api/backups/prune", requireAdmin2, (req, res) => {
    try {
      const keepAutoCount = typeof req.body?.keepAutoCount === "number" ? Math.max(1, req.body.keepAutoCount) : 5;
      if (!import_fs6.default.existsSync(BACKUPS_DIR)) {
        return res.json({ success: true, deletedCount: 0, backups: [] });
      }
      const allBackups = getBackupsList();
      const autoBackups = allBackups.filter((b) => b.trigger === "auto");
      let deletedCount = 0;
      if (autoBackups.length > keepAutoCount) {
        const toRemove = autoBackups.slice(keepAutoCount);
        for (const b of toRemove) {
          try {
            const target = resolveSafeBackupPath(b.filename);
            if (target && import_fs6.default.existsSync(target.filePath)) {
              import_fs6.default.unlinkSync(target.filePath);
              deletedCount++;
            }
          } catch {
          }
        }
      }
      const updatedBackups = getBackupsList();
      res.json({
        success: true,
        deletedCount,
        message: deletedCount > 0 ? `${deletedCount} \u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0642\u062F\u06CC\u0645\u06CC \u067E\u0627\u06A9\u0633\u0627\u0632\u06CC \u0634\u062F.` : "\u0646\u0633\u062E\u0647 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0642\u062F\u06CC\u0645\u06CC \u0645\u0627\u0632\u0627\u062F \u0628\u0631\u0627\u06CC \u067E\u0627\u06A9\u0633\u0627\u0632\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0634\u062A.",
        backups: updatedBackups
      });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  });
  app2.post("/api/backups/restore", requireAdmin2, async (req, res) => {
    try {
      const rawFilename = req.body?.filename;
      const selectedModules = Array.isArray(req.body?.modules) ? req.body.modules : void 0;
      const target = resolveSafeBackupPath(rawFilename);
      if (!target) {
        return res.status(400).json({ success: false, message: "\u0646\u0627\u0645 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      }
      const { safeFilename, filePath: backupFilePath } = target;
      if (!import_fs6.default.existsSync(backupFilePath)) {
        return res.status(404).json({ success: false, message: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      }
      const content = await import_fs6.default.promises.readFile(backupFilePath, "utf-8");
      const parsed = JSON.parse(content);
      const targetData = parsed?.data && typeof parsed.data === "object" && !Array.isArray(parsed.data) ? parsed.data : parsed;
      const validation = validateDatabaseSchema(targetData);
      if (!validation.valid) {
        return res.status(400).json({ success: false, message: `\u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A: ${validation.error}` });
      }
      if (hasDangerousObjectKeysServer(targetData)) {
        return res.status(403).json({ success: false, message: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u062D\u0627\u0648\u06CC \u0633\u0627\u062E\u062A\u0627\u0631 \u063A\u06CC\u0631\u0645\u062C\u0627\u0632 \u0627\u0633\u062A." });
      }
      const authUser = req.authUser;
      const restoreMeta = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        createBackup("pre-restore", `\u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0636\u0637\u0631\u0627\u0631\u06CC \u0642\u0628\u0644 \u0627\u0632 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0646\u0633\u062E\u0647 ${safeFilename}`, currentDb);
        const meta = prepareRestoredDatabaseStateWithMeta(currentDb, targetData, selectedModules);
        const finalState = meta.state;
        if (Array.isArray(finalState.users)) {
          const hashed = ensureUsersPasswordsHashed(finalState.users);
          finalState.users = hashed.users;
        }
        const actor = (finalState?.users || currentDb?.users || []).find((u) => u.id === authUser?.userId);
        appendLogToDbObject(finalState, req, {
          userId: authUser?.userId || "admin",
          userName: actor?.fullName || authUser?.username || "\u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645",
          userRole: actor?.role || authUser?.role || "admin",
          userRoleTitle: actor?.roleTitle,
          category: "system",
          actionType: "restore_backup",
          actionTitle: selectedModules && selectedModules.length > 0 ? "\u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u06CC \u0627\u0632 \u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646" : "\u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u06A9\u0627\u0645\u0644 \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 \u0627\u0632 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646",
          details: `\u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0627\u0632 \u0641\u0627\u06CC\u0644 \xAB${safeFilename}\xBB${selectedModules && selectedModules.length > 0 ? ` (\u0628\u062E\u0634\u200C\u0647\u0627: ${selectedModules.join("\u060C ")})` : " (\u06A9\u0627\u0645\u0644)"}`,
          severity: "critical",
          entityType: "backup",
          entityId: safeFilename
        });
        const ok = await writeDatabaseAsync(finalState, false);
        if (!ok) {
          throw new Error("\u062E\u0637\u0627 \u062F\u0631 \u0627\u0639\u0645\u0627\u0644 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0631 \u0631\u0648\u06CC \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647.");
        }
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(finalState);
          } catch (pgErr) {
            console.warn("[PostgreSQL Restore Sync Notice]:", pgErr.message);
          }
        }
        const liveCallerAfter = (finalState.users || []).find((u) => u?.id === authUser?.userId);
        const reauthRequired = Boolean(
          authUser?.pwSig && (!liveCallerAfter || liveCallerAfter.isActive === false || computeSessionFingerprint(liveCallerAfter) !== authUser.pwSig)
        );
        return { ...meta, reauthRequired };
      });
      const warnings = [];
      if (restoreMeta.credentialsPreservedCount > 0) {
        warnings.push(
          `\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 ${restoreMeta.credentialsPreservedCount} \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0634\u062A\u061B \u0631\u0645\u0632\u0647\u0627\u06CC \u0641\u0639\u0644\u06CC \u0633\u0631\u0648\u0631 \u062D\u0641\u0638 \u0634\u062F\u0646\u062F.`
        );
      }
      if (restoreMeta.preservedAdminFallback) {
        warnings.push("\u0628\u0631\u0627\u06CC \u062C\u0644\u0648\u06AF\u06CC\u0631\u06CC \u0627\u0632 \u0642\u0641\u0644 \u0634\u062F\u0646 \u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A\u060C \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \u0641\u0639\u0627\u0644 \u0641\u0639\u0644\u06CC \u062F\u0631 \u0633\u06CC\u0633\u062A\u0645 \u062D\u0641\u0638 \u0634\u062F.");
      }
      if (restoreMeta.usersWithoutPasswordCount > 0) {
        warnings.push(
          `${restoreMeta.usersWithoutPasswordCount} \u06A9\u0627\u0631\u0628\u0631 \u062C\u062F\u06CC\u062F \u0641\u0627\u0642\u062F \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0628\u0648\u062F\u0646\u062F\u061B \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u0628\u062E\u0634 \u0645\u062F\u06CC\u0631\u06CC\u062A \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0628\u0631\u0627\u06CC \u0622\u0646\u200C\u0647\u0627 \u0631\u0645\u0632 \u062A\u0639\u06CC\u06CC\u0646 \u06A9\u0646\u06CC\u062F.`
        );
      }
      if (restoreMeta.secretsPreservedKeys.length > 0) {
        warnings.push("\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0627\u0645\u0646\u06CC\u062A\u06CC \u062E\u0627\u0644\u06CC \u062F\u0631 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 (\u0645\u0627\u0646\u0646\u062F \u062A\u0648\u06A9\u0646 \u062A\u0644\u06AF\u0631\u0627\u0645 \u06CC\u0627 \u06A9\u0644\u06CC\u062F \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC) \u0628\u0627 \u0645\u0642\u0627\u062F\u06CC\u0631 \u0641\u0639\u0644\u06CC \u0633\u0631\u0648\u0631 \u062D\u0641\u0638 \u0634\u062F\u0646\u062F.");
      }
      if (restoreMeta.reauthRequired) {
        warnings.push("\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0648\u0631\u0648\u062F \u062D\u0633\u0627\u0628 \u0641\u0639\u0644\u06CC \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u061B \u0644\u0637\u0641\u0627\u064B \u0628\u0627 \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0648 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0646\u0633\u062E\u0647 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC\u200C\u0634\u062F\u0647 \u0645\u062C\u062F\u062F\u0627\u064B \u0648\u0627\u0631\u062F \u0634\u0648\u06CC\u062F.");
      }
      const baseMessage = selectedModules && selectedModules.length > 0 ? "\u0628\u062E\u0634\u200C\u0647\u0627\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0632 \u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0634\u062F\u0646\u062F." : "\u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647 \u0646\u0633\u062E\u0647 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u0634\u062F.";
      const finalMessage = warnings.length > 0 ? `${baseMessage} ${warnings.join(" ")}` : baseMessage;
      const backups = getBackupsList();
      console.log(`[Backup Engine] Successfully restored database from backup: ${safeFilename}`);
      res.json({
        success: true,
        message: finalMessage,
        warnings,
        reauthRequired: restoreMeta.reauthRequired,
        restoredFrom: safeFilename,
        data: sanitizeDbForClient(restoreMeta.state, authUser),
        backups
      });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  });
  app2.get("/api/backups/download/:filename", requireAdmin2, (req, res) => {
    try {
      const target = resolveSafeBackupPath(req.params.filename);
      if (!target) {
        return res.status(400).json({ success: false, message: "\u0646\u0627\u0645 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      }
      const { safeFilename, filePath: backupFilePath } = target;
      if (!import_fs6.default.existsSync(backupFilePath)) {
        return res.status(404).json({ success: false, message: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      }
      res.setHeader("Content-Disposition", `attachment; filename="${safeFilename}"`);
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      const content = import_fs6.default.readFileSync(backupFilePath, "utf-8");
      res.send(content);
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  });
  app2.delete("/api/backups/:filename", requireAdmin2, async (req, res) => {
    try {
      const target = resolveSafeBackupPath(req.params.filename);
      if (!target) {
        return res.status(400).json({ success: false, message: "\u0646\u0627\u0645 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      }
      const { safeFilename, filePath: backupFilePath } = target;
      if (!import_fs6.default.existsSync(backupFilePath)) {
        return res.status(404).json({ success: false, message: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      }
      import_fs6.default.unlinkSync(backupFilePath);
      console.log(`[Backup Engine] Deleted backup file: ${safeFilename}`);
      const authUser = req.authUser;
      await recordServerActivityLog(req, {
        userId: authUser?.userId || "admin",
        userName: authUser?.username || "\u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645",
        userRole: authUser?.role || "admin",
        category: "system",
        actionType: "delete_backup",
        actionTitle: "\u062D\u0630\u0641 \u0641\u0627\u06CC\u0644 \u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0627\u0632 \u0633\u0631\u0648\u0631",
        details: `\u062D\u0630\u0641 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \xAB${safeFilename}\xBB \u0627\u0632 \u0622\u0631\u0634\u06CC\u0648 \u0633\u0631\u0648\u0631`,
        severity: "critical",
        entityType: "backup",
        entityId: safeFilename
      });
      const backups = getBackupsList();
      res.json({
        success: true,
        message: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062D\u0630\u0641 \u0634\u062F.",
        backups
      });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  });
  app2.post("/api/backups/upload", requireAdmin2, async (req, res) => {
    try {
      const { backupContent, restoreNow, label, modules } = req.body;
      const selectedModules = Array.isArray(modules) ? modules : void 0;
      if (!backupContent || typeof backupContent !== "string") {
        return res.status(400).json({ success: false, message: "\u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0627\u0631\u0633\u0627\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
      }
      let parsed;
      try {
        parsed = JSON.parse(backupContent);
      } catch {
        return res.status(400).json({ success: false, message: "\u0642\u0627\u0644\u0628 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 JSON \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      }
      const actualData = parsed?.data && typeof parsed.data === "object" && !Array.isArray(parsed.data) ? parsed.data : parsed;
      const validation = validateDatabaseSchema(actualData);
      if (!validation.valid) {
        return res.status(400).json({ success: false, message: `\u0641\u0627\u06CC\u0644 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A: ${validation.error}` });
      }
      if (hasDangerousObjectKeysServer(actualData)) {
        return res.status(403).json({ success: false, message: "\u0641\u0627\u06CC\u0644 \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647 \u062D\u0627\u0648\u06CC \u0633\u0627\u062E\u062A\u0627\u0631 \u063A\u06CC\u0631\u0645\u062C\u0627\u0632 \u0627\u0633\u062A." });
      }
      if (!import_fs6.default.existsSync(BACKUPS_DIR)) {
        import_fs6.default.mkdirSync(BACKUPS_DIR, { recursive: true });
      }
      const timestamp = /* @__PURE__ */ new Date();
      const pad = (n) => n.toString().padStart(2, "0");
      const timeStr = `${timestamp.getFullYear()}-${pad(timestamp.getMonth() + 1)}-${pad(timestamp.getDate())}_${pad(timestamp.getHours())}-${pad(timestamp.getMinutes())}-${pad(timestamp.getSeconds())}`;
      const filename = `backup_${timeStr}_manual_imported.json`;
      const targetPath = import_path5.default.join(BACKUPS_DIR, filename);
      const backupEnvelope = {
        backupVersion: 1,
        createdAt: timestamp.toISOString(),
        trigger: "manual",
        label: label?.trim() || "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647 \u0627\u0632 \u062F\u0633\u062A\u06AF\u0627\u0647",
        checksum: computeChecksum(actualData),
        stats: computeBackupStats(actualData),
        data: actualData
      };
      const tempPath = `${targetPath}.tmp.${Date.now()}`;
      import_fs6.default.writeFileSync(tempPath, JSON.stringify(backupEnvelope, null, 2), "utf-8");
      import_fs6.default.renameSync(tempPath, targetPath);
      const authUser = req.authUser;
      let restoreMeta = null;
      if (restoreNow) {
        restoreMeta = await enqueueDbWrite(async () => {
          const { data: currentDb } = await getLatestConvergedDatabase(true);
          createBackup("pre-restore", "\u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0642\u0628\u0644 \u0627\u0632 \u0627\u0639\u0645\u0627\u0644 \u0641\u0627\u06CC\u0644 \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647", currentDb);
          const meta = prepareRestoredDatabaseStateWithMeta(currentDb, actualData, selectedModules);
          const finalState = meta.state;
          if (Array.isArray(finalState.users)) {
            const hashed = ensureUsersPasswordsHashed(finalState.users);
            finalState.users = hashed.users;
          }
          const actor = (finalState?.users || currentDb?.users || []).find((u) => u.id === authUser?.userId);
          appendLogToDbObject(finalState, req, {
            userId: authUser?.userId || "admin",
            userName: actor?.fullName || authUser?.username || "\u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645",
            userRole: actor?.role || authUser?.role || "admin",
            userRoleTitle: actor?.roleTitle,
            category: "system",
            actionType: "upload_restore_backup",
            actionTitle: "\u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0648 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u062E\u0627\u0631\u062C\u06CC",
            details: `\u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0641\u0627\u06CC\u0644 \xAB${filename}\xBB \u0648 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC${selectedModules && selectedModules.length > 0 ? ` \u0628\u062E\u0634\u200C\u0647\u0627\u06CC (${selectedModules.join("\u060C ")})` : " \u06A9\u0627\u0645\u0644 \u0633\u06CC\u0633\u062A\u0645"}`,
            severity: "critical",
            entityType: "backup",
            entityId: filename
          });
          const ok = await writeDatabaseAsync(finalState, false);
          if (!ok) {
            throw new Error("\u062E\u0637\u0627 \u062F\u0631 \u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC\u200C\u0634\u062F\u0647 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631.");
          }
          if (getPostgresStatus().connected) {
            try {
              await saveStateToPostgres(finalState);
            } catch (pgErr) {
              console.warn("[PostgreSQL Upload-Restore Sync Notice]:", pgErr.message);
            }
          }
          const liveCallerAfter = (finalState.users || []).find((u) => u?.id === authUser?.userId);
          const reauthRequired = Boolean(
            authUser?.pwSig && (!liveCallerAfter || liveCallerAfter.isActive === false || computeSessionFingerprint(liveCallerAfter) !== authUser.pwSig)
          );
          return { ...meta, reauthRequired };
        });
      } else {
        await recordServerActivityLog(req, {
          userId: authUser?.userId || "admin",
          userName: authUser?.username || "\u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645",
          userRole: authUser?.role || "admin",
          category: "system",
          actionType: "upload_backup",
          actionTitle: "\u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u062F\u0631 \u0622\u0631\u0634\u06CC\u0648 \u0633\u0631\u0648\u0631",
          details: `\u0630\u062E\u06CC\u0631\u0647 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \xAB${filename}\xBB \u062F\u0631 \u0622\u0631\u0634\u06CC\u0648 \u0628\u062F\u0648\u0646 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0641\u0648\u0631\u06CC`,
          severity: "warning",
          entityType: "backup",
          entityId: filename
        });
      }
      const warnings = [];
      if (restoreMeta) {
        if (restoreMeta.credentialsPreservedCount > 0) {
          warnings.push(
            `\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 ${restoreMeta.credentialsPreservedCount} \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631 \u0641\u0627\u06CC\u0644 \u0622\u067E\u0644\u0648\u062F\u0634\u062F\u0647 \u0646\u0628\u0648\u062F\u061B \u0631\u0645\u0632\u0647\u0627\u06CC \u0641\u0639\u0644\u06CC \u0633\u0631\u0648\u0631 \u062D\u0641\u0638 \u0634\u062F\u0646\u062F.`
          );
        }
        if (restoreMeta.preservedAdminFallback) {
          warnings.push("\u0628\u0631\u0627\u06CC \u062C\u0644\u0648\u06AF\u06CC\u0631\u06CC \u0627\u0632 \u0642\u0641\u0644 \u0634\u062F\u0646 \u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A\u060C \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \u0641\u0639\u0627\u0644 \u0641\u0639\u0644\u06CC \u062F\u0631 \u0633\u06CC\u0633\u062A\u0645 \u062D\u0641\u0638 \u0634\u062F.");
        }
        if (restoreMeta.usersWithoutPasswordCount > 0) {
          warnings.push(
            `${restoreMeta.usersWithoutPasswordCount} \u06A9\u0627\u0631\u0628\u0631 \u062C\u062F\u06CC\u062F \u0641\u0627\u0642\u062F \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0628\u0648\u062F\u0646\u062F\u061B \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u0628\u062E\u0634 \u0645\u062F\u06CC\u0631\u06CC\u062A \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0631\u0645\u0632 \u062A\u0639\u06CC\u06CC\u0646 \u06A9\u0646\u06CC\u062F.`
          );
        }
        if (restoreMeta.secretsPreservedKeys.length > 0) {
          warnings.push("\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0627\u0645\u0646\u06CC\u062A\u06CC \u062E\u0627\u0644\u06CC \u062F\u0631 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0627 \u0645\u0642\u0627\u062F\u06CC\u0631 \u0641\u0639\u0644\u06CC \u0633\u0631\u0648\u0631 \u062D\u0641\u0638 \u0634\u062F\u0646\u062F.");
        }
        if (restoreMeta.reauthRequired) {
          warnings.push("\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0648\u0631\u0648\u062F \u062D\u0633\u0627\u0628 \u0641\u0639\u0644\u06CC \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u061B \u0644\u0637\u0641\u0627\u064B \u0628\u0627 \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0648 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0646\u0633\u062E\u0647 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC\u200C\u0634\u062F\u0647 \u0645\u062C\u062F\u062F\u0627\u064B \u0648\u0627\u0631\u062F \u0634\u0648\u06CC\u062F.");
        }
      }
      const baseMessage = restoreNow ? selectedModules && selectedModules.length > 0 ? "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0634\u062F \u0648 \u0628\u062E\u0634\u200C\u0647\u0627\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u06AF\u0631\u062F\u06CC\u062F." : "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0648 \u06A9\u0644\u06CC\u0647 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0634\u062F." : "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062F\u0631 \u0622\u0631\u0634\u06CC\u0648 \u0633\u0631\u0648\u0631 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.";
      const finalMessage = warnings.length > 0 ? `${baseMessage} ${warnings.join(" ")}` : baseMessage;
      const backups = getBackupsList();
      res.json({
        success: true,
        message: finalMessage,
        warnings,
        reauthRequired: Boolean(restoreMeta?.reauthRequired),
        filename,
        restored: !!restoreNow,
        ...restoreMeta ? { data: sanitizeDbForClient(restoreMeta.state, authUser) } : {},
        backups
      });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  });
  app2.get("/api/backup", requireAdmin2, async (_req, res) => {
    try {
      setNoCacheHeaders(_req ? res : res);
      const { data } = await getLatestConvergedDatabase(true);
      const exportData = { ...data || {} };
      if (Array.isArray(exportData.users)) {
        exportData.users = ensureUsersPasswordsHashed(exportData.users).users;
      }
      const now = /* @__PURE__ */ new Date();
      const dateStr = now.toISOString().slice(0, 10);
      const filename = `mana_backup_${dateStr}.json`;
      const envelope = {
        backupVersion: 1,
        createdAt: now.toISOString(),
        trigger: "manual",
        label: `\u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u06A9\u0627\u0645\u0644 \u0633\u0627\u0645\u0627\u0646\u0647 (${dateStr})`,
        checksum: computeChecksum(exportData),
        stats: computeBackupStats(exportData),
        data: exportData
      };
      res.setHeader("Content-disposition", `attachment; filename="${filename}"`);
      res.setHeader("Content-type", "application/json; charset=utf-8");
      res.send(JSON.stringify(envelope, null, 2));
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  });
}

// server/routes/peerSyncRoutes.ts
var import_crypto9 = __toESM(require("crypto"), 1);
var import_express_rate_limit2 = __toESM(require("express-rate-limit"), 1);
var peerSyncLimiter = (0, import_express_rate_limit2.default)({
  windowMs: 60 * 1e3,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    message: "\u062A\u0639\u062F\u0627\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0628\u06CC\u0646 \u062F\u0648 \u0633\u0631\u0648\u0631 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A."
  }
});
var requirePeerSyncAuth = (req, res, next) => {
  const cfg = loadNodeSyncConfig(DATA_DIR);
  const expectedSecret = getEffectiveSyncSecret(cfg);
  if (!expectedSecret || expectedSecret.length < 8) {
    return res.status(403).json({
      success: false,
      code: "SYNC_SECRET_NOT_CONFIGURED",
      message: "\u06A9\u0644\u06CC\u062F \u0627\u0645\u0646\u06CC\u062A\u06CC \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC (SYNC_SECRET) \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."
    });
  }
  const headerSecret = (typeof req.headers["x-sync-secret"] === "string" ? req.headers["x-sync-secret"] : "") || (typeof req.headers.authorization === "string" && req.headers.authorization.startsWith("Sync ") ? req.headers.authorization.slice(5) : "");
  if (!verifySyncSecretHeader(headerSecret, expectedSecret)) {
    return res.status(401).json({
      success: false,
      code: "INVALID_SYNC_SECRET",
      message: "\u06A9\u0644\u06CC\u062F \u0627\u0645\u0646\u06CC\u062A\u06CC \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0628\u06CC\u0646 \u062F\u0648 \u0633\u0631\u0648\u0631 \u0645\u0637\u0627\u0628\u0642\u062A \u0646\u062F\u0627\u0631\u062F."
    });
  }
  next();
};
function sanitizeNodeConfigForClient(cfg) {
  const envStatus = getEnvSyncSecretStatus();
  const effective = getEffectiveSyncSecret(cfg);
  return {
    serverLabel: cfg.serverLabel,
    nodeRole: cfg.nodeRole,
    peerUrl: cfg.peerUrl,
    syncSecretConfigured: effective.length >= 8,
    envSecretActive: envStatus.active,
    envSecretTooShort: envStatus.tooShort,
    storageWritable: isNodeSyncStorageWritable(DATA_DIR),
    autoSyncEnabled: cfg.autoSyncEnabled,
    autoSyncIntervalMinutes: cfg.autoSyncIntervalMinutes,
    autoSyncDirection: cfg.autoSyncDirection,
    lastSyncAt: cfg.lastSyncAt,
    lastSyncStatus: cfg.lastSyncStatus || "idle",
    lastSyncMessage: cfg.lastSyncMessage,
    splitBrainPaused: Boolean(cfg.splitBrainPaused)
  };
}
async function fetchFromVerifiedPeer(peerUrl, endpointPath, secret, options) {
  const check = await validateSafePeerUrl(peerUrl);
  if (!check.valid || !check.normalizedUrl) {
    return { ok: false, status: 400, error: check.error || "\u0622\u062F\u0631\u0633 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." };
  }
  if (!secret || secret.trim().length < 8) {
    return { ok: false, status: 400, error: "\u06A9\u0644\u06CC\u062F \u0627\u0645\u0646\u06CC\u062A\u06CC \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC (\u062D\u062F\u0627\u0642\u0644 \u06F8 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631) \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." };
  }
  const targetUrl = `${check.normalizedUrl}${endpointPath}`;
  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs ?? 2e4;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(targetUrl, {
      method: options?.method || "GET",
      redirect: "error",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "X-Sync-Secret": secret.trim()
      },
      ...options?.body !== void 0 ? { body: JSON.stringify(options.body) } : {}
    });
    const text = await response.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        data: parsed,
        error: parsed?.message || `\u067E\u0627\u0633\u062E \u0646\u0627\u0645\u0648\u0641\u0642 \u0627\u0632 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 (\u06A9\u062F ${response.status})`
      };
    }
    return { ok: true, status: response.status, data: parsed };
  } catch (err) {
    const isAbort = err?.name === "AbortError";
    return {
      ok: false,
      status: 504,
      error: isAbort ? "\u0632\u0645\u0627\u0646 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0627\u06CC \u067E\u0627\u0633\u062E \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0628\u0647 \u067E\u0627\u06CC\u0627\u0646 \u0631\u0633\u06CC\u062F (\u0639\u062F\u0645 \u062F\u0633\u062A\u0631\u0633\u06CC \u06CC\u0627 \u0627\u062E\u062A\u0644\u0627\u0644 \u0634\u0628\u06A9\u0647)." : `\u0639\u062F\u0645 \u0627\u0645\u06A9\u0627\u0646 \u0628\u0631\u0642\u0631\u0627\u0631\u06CC \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644: ${err?.message || "\u062E\u0637\u0627\u06CC \u0634\u0628\u06A9\u0647"}`
    };
  } finally {
    clearTimeout(timer);
  }
}
var PEER_SNAPSHOT_CACHE_TTL_MS = 10 * 60 * 1e3;
var cachedPeerSnapshot = null;
function setCachedPeerSnapshot(peerUrl, secret, checksum, remoteLabel, data) {
  if (!checksum || !data) return;
  cachedPeerSnapshot = {
    peerUrlNormalized: String(peerUrl || "").trim().replace(/\/+$/, "").toLowerCase(),
    secretDigest: import_crypto9.default.createHash("sha256").update(String(secret || "").trim()).digest("hex"),
    checksum,
    remoteLabel,
    data,
    fetchedAt: Date.now()
  };
}
function getCachedPeerSnapshot(peerUrl, secret, checksum) {
  if (!cachedPeerSnapshot) return null;
  if (Date.now() - cachedPeerSnapshot.fetchedAt > PEER_SNAPSHOT_CACHE_TTL_MS) {
    cachedPeerSnapshot = null;
    return null;
  }
  const urlNorm = String(peerUrl || "").trim().replace(/\/+$/, "").toLowerCase();
  const secDigest = import_crypto9.default.createHash("sha256").update(String(secret || "").trim()).digest("hex");
  if (cachedPeerSnapshot.peerUrlNormalized === urlNorm && cachedPeerSnapshot.secretDigest === secDigest && cachedPeerSnapshot.checksum === checksum) {
    return cachedPeerSnapshot;
  }
  return null;
}
function mapUpstreamPeerHttpStatus(upstreamStatus) {
  if (upstreamStatus === 400) return 400;
  if (upstreamStatus === 401 || upstreamStatus === 403) return 422;
  if (upstreamStatus === 404) return 502;
  if (upstreamStatus >= 400 && upstreamStatus < 500) return upstreamStatus;
  return 502;
}
function formatUpstreamPeerError(result, fallback) {
  if (result.status === 401 && result.data?.code === "UNAUTHORIZED") {
    return "\u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0647\u0646\u0648\u0632 \u0628\u0647 \u0646\u0633\u062E\u0647 \u062C\u062F\u06CC\u062F \u062F\u0627\u0631\u0627\u06CC \u0642\u0627\u0628\u0644\u06CC\u062A \xAB\u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062F\u0648 \u0633\u0631\u0648\u0631\xBB \u0622\u067E\u062F\u06CC\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A (\u067E\u0627\u0633\u062E \u0639\u062F\u0645 \u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0627\u0632 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644). \u0644\u0637\u0641\u0627\u064B \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0646\u06CC\u0632 ./deploy.sh \u0631\u0627 \u0627\u062C\u0631\u0627 \u06A9\u0646\u06CC\u062F.";
  }
  return result.error || fallback;
}
var isAutoSyncCycleRunning = false;
async function executeScheduledOrManualSyncCycle(forceAttempt = false) {
  if (isAutoSyncCycleRunning) {
    return { success: false, status: "busy", message: "\u06CC\u06A9 \u0639\u0645\u0644\u06CC\u0627\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627 \u0627\u0633\u062A." };
  }
  const cfg = loadNodeSyncConfig(DATA_DIR);
  const secret = getEffectiveSyncSecret(cfg);
  if (!cfg.peerUrl || secret.length < 8) {
    return { success: false, status: "error", message: "\u0622\u062F\u0631\u0633 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u06CC\u0627 \u06A9\u0644\u06CC\u062F \u0627\u0645\u0646\u06CC\u062A\u06CC \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." };
  }
  if (!forceAttempt && cfg.splitBrainPaused) {
    return { success: false, status: "conflict_paused", message: cfg.lastSyncMessage || "\u062A\u0648\u0642\u0641 \u0628\u0647 \u062F\u0644\u06CC\u0644 \u0648\u062C\u0648\u062F \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u0645\u062A\u0636\u0627\u062F." };
  }
  isAutoSyncCycleRunning = true;
  try {
    if (cfg.autoSyncDirection === "push_to_peer") {
      const { data: localDb } = await getLatestConvergedDatabase(true);
      const localBizChecksum = computeBusinessChecksum(localDb);
      const pingRes = await fetchFromVerifiedPeer(cfg.peerUrl, "/api/peer-sync/ping", secret, {
        method: "GET",
        timeoutMs: 12e3
      });
      if (pingRes.ok && pingRes.data?.businessChecksum && pingRes.data.businessChecksum === localBizChecksum) {
        saveNodeSyncBaseline(DATA_DIR, localDb);
        const updatedCfg2 = loadNodeSyncConfig(DATA_DIR);
        updatedCfg2.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
        updatedCfg2.lastSyncStatus = "success";
        updatedCfg2.splitBrainPaused = false;
        updatedCfg2.lastSyncMessage = "\u0633\u0631\u0648\u0631 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u06A9\u0627\u0645\u0644\u0627\u064B \u0628\u0647\u200C\u0631\u0648\u0632 \u0627\u0633\u062A (\u062A\u063A\u06CC\u06CC\u0631\u06CC \u0628\u0631\u0627\u06CC \u0627\u0631\u0633\u0627\u0644 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0634\u062A).";
        updatedCfg2.lastKnownPeerChecksum = String(pingRes.data?.checksum || "");
        updatedCfg2.lastKnownPeerBusinessChecksum = localBizChecksum;
        saveNodeSyncConfig(DATA_DIR, updatedCfg2);
        return { success: true, status: "up_to_date", message: updatedCfg2.lastSyncMessage };
      }
      const pushRes = await fetchFromVerifiedPeer(cfg.peerUrl, "/api/peer-sync/push", secret, {
        method: "POST",
        timeoutMs: 25e3,
        body: {
          mode: "auto_mirror",
          senderLabel: cfg.serverLabel,
          preserveNodeNetworkSettings: true,
          data: localDb
        }
      });
      const updatedCfg = loadNodeSyncConfig(DATA_DIR);
      updatedCfg.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
      if (pushRes.ok) {
        saveNodeSyncBaseline(DATA_DIR, localDb);
        updatedCfg.lastSyncStatus = "success";
        updatedCfg.splitBrainPaused = false;
        updatedCfg.lastSyncMessage = pushRes.data?.alreadyInSync ? "\u0633\u0631\u0648\u0631 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u06A9\u0627\u0645\u0644\u0627\u064B \u0628\u0647\u200C\u0631\u0648\u0632 \u0627\u0633\u062A." : `\u0627\u0631\u0633\u0627\u0644 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0647 \u0633\u0631\u0648\u0631 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0646\u062C\u0627\u0645 \u0634\u062F (\u0646\u0633\u062E\u0647 ${localDb?.revision || 1}).`;
        if (pushRes.data?.checksum) updatedCfg.lastKnownPeerChecksum = String(pushRes.data.checksum);
        updatedCfg.lastKnownPeerBusinessChecksum = localBizChecksum;
        saveNodeSyncConfig(DATA_DIR, updatedCfg);
        return { success: true, status: "success", message: updatedCfg.lastSyncMessage };
      }
      if (pushRes.status === 409) {
        updatedCfg.lastSyncStatus = "conflict_paused";
        updatedCfg.splitBrainPaused = true;
        updatedCfg.lastSyncMessage = pushRes.error || "\u0633\u0631\u0648\u0631 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u062F\u0627\u0631\u0627\u06CC \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u062C\u062F\u06CC\u062F \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u062F\u0631 \u0632\u0645\u0627\u0646 \u0642\u0637\u0639\u06CC \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0645\u0642\u0627\u06CC\u0633\u0647 \u0648 \u0627\u062F\u063A\u0627\u0645 \u062F\u0633\u062A\u06CC \u0627\u0646\u062C\u0627\u0645 \u062F\u0647\u06CC\u062F.";
        saveNodeSyncConfig(DATA_DIR, updatedCfg);
        return { success: false, status: "conflict_paused", message: updatedCfg.lastSyncMessage };
      }
      updatedCfg.lastSyncStatus = "error";
      updatedCfg.lastSyncMessage = pushRes.error || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u0633\u0627\u0644 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0647 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644.";
      saveNodeSyncConfig(DATA_DIR, updatedCfg);
      return { success: false, status: "error", message: updatedCfg.lastSyncMessage };
    } else {
      const pingRes = await fetchFromVerifiedPeer(cfg.peerUrl, "/api/peer-sync/ping", secret, {
        method: "GET",
        timeoutMs: 12e3
      });
      if (!pingRes.ok) {
        const updatedCfg2 = loadNodeSyncConfig(DATA_DIR);
        updatedCfg2.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
        updatedCfg2.lastSyncStatus = "error";
        updatedCfg2.lastSyncMessage = pingRes.error || "\u0633\u0631\u0648\u0631 \u0627\u0635\u0644\u06CC \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.";
        saveNodeSyncConfig(DATA_DIR, updatedCfg2);
        return { success: false, status: "error", message: updatedCfg2.lastSyncMessage };
      }
      const { data: preCheckDb } = await getLatestConvergedDatabase(true);
      const localBizChecksum = computeBusinessChecksum(preCheckDb);
      if (pingRes.data?.businessChecksum && pingRes.data.businessChecksum === localBizChecksum) {
        if (!loadNodeSyncBaseline(DATA_DIR)) {
          saveNodeSyncBaseline(DATA_DIR, preCheckDb);
        }
        const updatedCfg2 = loadNodeSyncConfig(DATA_DIR);
        updatedCfg2.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
        updatedCfg2.lastSyncStatus = "success";
        updatedCfg2.splitBrainPaused = false;
        updatedCfg2.lastSyncMessage = "\u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0627\u0635\u0644\u06CC \u06A9\u0627\u0645\u0644\u0627\u064B \u0647\u0645\u06AF\u0627\u0645 \u0627\u0633\u062A \u0648 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.";
        updatedCfg2.lastKnownPeerChecksum = String(pingRes.data?.checksum || "");
        updatedCfg2.lastKnownPeerBusinessChecksum = localBizChecksum;
        saveNodeSyncConfig(DATA_DIR, updatedCfg2);
        return { success: true, status: "up_to_date", message: updatedCfg2.lastSyncMessage };
      }
      const snapRes = await fetchFromVerifiedPeer(cfg.peerUrl, "/api/peer-sync/snapshot", secret, {
        method: "GET",
        timeoutMs: 25e3
      });
      if (!snapRes.ok || !snapRes.data?.data) {
        const updatedCfg2 = loadNodeSyncConfig(DATA_DIR);
        updatedCfg2.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
        updatedCfg2.lastSyncStatus = "error";
        updatedCfg2.lastSyncMessage = snapRes.error || "\u062E\u0637\u0627 \u062F\u0631 \u062F\u0631\u06CC\u0627\u0641\u062A \u0627\u0633\u0646\u067E\u200C\u0634\u0627\u062A \u0627\u0632 \u0633\u0631\u0648\u0631 \u0627\u0635\u0644\u06CC.";
        saveNodeSyncConfig(DATA_DIR, updatedCfg2);
        return { success: false, status: "error", message: updatedCfg2.lastSyncMessage };
      }
      const remoteDb = snapRes.data.data;
      const remoteLabel = String(snapRes.data.serverLabel || "\u0633\u0631\u0648\u0631 \u0627\u0635\u0644\u06CC");
      const remoteChecksum = String(remoteDb?.checksum || computeChecksum(remoteDb));
      const remoteBizChecksum = computeBusinessChecksum(remoteDb);
      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const baseline = loadNodeSyncBaseline(DATA_DIR);
        const div = detectStandbyDivergence(currentDb, remoteDb, baseline);
        if (div.alreadyInSync) {
          saveNodeSyncBaseline(DATA_DIR, currentDb);
          return { status: "up_to_date", message: "\u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 \u06A9\u0627\u0645\u0644\u0627\u064B \u0647\u0645\u06AF\u0627\u0645 \u0627\u0633\u062A \u0648 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F." };
        }
        if (div.diverged) {
          return {
            status: "conflict_paused",
            message: div.reason || `\u062A\u0648\u0642\u0641 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0631\u0627\u06CC \u0645\u062D\u0627\u0641\u0638\u062A \u0627\u0632 \u062F\u0627\u062F\u0647\u200C\u0647\u0627: ${div.report.totals.onlyLocal} \u0631\u06A9\u0648\u0631\u062F \u062C\u062F\u06CC\u062F \u0648 ${div.report.totals.conflicts} \u062A\u063A\u06CC\u06CC\u0631 \u0645\u062A\u0641\u0627\u0648\u062A \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0634\u0646\u0627\u0633\u0627\u06CC\u06CC \u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u0628\u062E\u0634 \u0645\u0642\u0627\u06CC\u0633\u0647 \u062F\u0648 \u0633\u0631\u0648\u0631 \u0627\u062F\u063A\u0627\u0645 \u0646\u0645\u0627\u06CC\u06CC\u062F.`
          };
        }
        createBackup("pre-restore", `\u0628\u06A9\u0627\u067E \u062E\u0648\u062F\u06A9\u0627\u0631 \u0642\u0628\u0644 \u0627\u0632 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062F\u0648\u0631\u0647\u200C\u0627\u06CC \u0627\u0632 ${remoteLabel}`, currentDb);
        const mirrored = applySyncMerge(
          currentDb,
          remoteDb,
          {
            strategy: "mirror_remote",
            conflictPolicy: "remote_wins",
            respectTombstones: true,
            preserveNodeNetworkSettings: true
          },
          {
            defaultSettings: DEFAULT_INITIAL_DATA.settings,
            reconcileExitSlips: reconcileServerExitSlips,
            ensureUsersPasswordsHashed,
            mergeActivityLogs
          }
        );
        await writeDatabaseAsync(mirrored, false);
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(mirrored).catch(() => {
          });
        }
        saveNodeSyncBaseline(DATA_DIR, mirrored);
        return {
          status: "success",
          message: `\u062F\u0631\u06CC\u0627\u0641\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0632 \xAB${remoteLabel}\xBB \u0627\u0646\u062C\u0627\u0645 \u0634\u062F (\u0646\u0633\u062E\u0647 ${mirrored.revision}).`
        };
      });
      const updatedCfg = loadNodeSyncConfig(DATA_DIR);
      updatedCfg.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
      if (result.status === "conflict_paused") {
        updatedCfg.lastSyncStatus = "conflict_paused";
        updatedCfg.splitBrainPaused = true;
        updatedCfg.lastSyncMessage = result.message;
        saveNodeSyncConfig(DATA_DIR, updatedCfg);
        return { success: false, status: "conflict_paused", message: result.message };
      }
      updatedCfg.lastSyncStatus = "success";
      updatedCfg.splitBrainPaused = false;
      updatedCfg.lastSyncMessage = result.message;
      updatedCfg.lastKnownPeerChecksum = remoteChecksum;
      updatedCfg.lastKnownPeerBusinessChecksum = remoteBizChecksum;
      saveNodeSyncConfig(DATA_DIR, updatedCfg);
      return { success: true, status: result.status, message: result.message };
    }
  } finally {
    isAutoSyncCycleRunning = false;
  }
}
function registerPeerSyncRoutes(app2, deps) {
  const { requireAdmin: requireAdmin2 } = deps;
  app2.get("/api/peer-sync/ping", peerSyncLimiter, requirePeerSyncAuth, async (_req, res) => {
    try {
      setNoCacheHeaders(res);
      const cfg = loadNodeSyncConfig(DATA_DIR);
      const { data } = await getLatestConvergedDatabase(true);
      res.json({
        success: true,
        serverLabel: cfg.serverLabel,
        nodeRole: cfg.nodeRole,
        revision: typeof data?.revision === "number" ? data.revision : 1,
        updatedAt: data?.updatedAt || "",
        checksum: data?.checksum || computeChecksum(data),
        businessChecksum: computeBusinessChecksum(data),
        counts: computeDbQuickCounts(data),
        serverTime: (/* @__PURE__ */ new Date()).toISOString()
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.get("/api/peer-sync/snapshot", peerSyncLimiter, requirePeerSyncAuth, async (_req, res) => {
    try {
      setNoCacheHeaders(res);
      const cfg = loadNodeSyncConfig(DATA_DIR);
      const { data } = await getLatestConvergedDatabase(true);
      res.json({
        success: true,
        serverLabel: cfg.serverLabel,
        nodeRole: cfg.nodeRole,
        revision: typeof data?.revision === "number" ? data.revision : 1,
        updatedAt: data?.updatedAt || "",
        checksum: data?.checksum || computeChecksum(data),
        businessChecksum: computeBusinessChecksum(data),
        data
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/peer-sync/push", peerSyncLimiter, requirePeerSyncAuth, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const mode = req.body?.mode === "auto_mirror" ? "auto_mirror" : "approved_overwrite";
      const senderLabel = String(req.body?.senderLabel || "\u0633\u0631\u0648\u0631 \u0647\u0645\u062A\u0627").slice(0, 80);
      const incomingData = req.body?.data;
      const requestedModules = mode === "approved_overwrite" && Array.isArray(req.body?.modules) ? req.body.modules : void 0;
      const preserveNodeNetworkSettings = req.body?.preserveNodeNetworkSettings !== false;
      const validation = validateDatabaseSchema(incomingData);
      if (!validation.valid) {
        return res.status(400).json({ success: false, message: `\u062F\u0627\u062F\u0647 \u0627\u0631\u0633\u0627\u0644\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A: ${validation.error}` });
      }
      if (hasDangerousObjectKeysServer(incomingData)) {
        return res.status(403).json({ success: false, message: "\u062F\u0627\u062F\u0647 \u0627\u0631\u0633\u0627\u0644\u06CC \u062D\u0627\u0648\u06CC \u0633\u0627\u062E\u062A\u0627\u0631 \u063A\u06CC\u0631\u0645\u062C\u0627\u0632 \u0627\u0633\u062A." });
      }
      const incomingBizChecksum = computeBusinessChecksum(incomingData);
      const pushResult = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const cfg = loadNodeSyncConfig(DATA_DIR);
        const baseline = loadNodeSyncBaseline(DATA_DIR);
        if (mode === "auto_mirror") {
          const div = detectStandbyDivergence(currentDb, incomingData, baseline);
          if (div.alreadyInSync) {
            saveNodeSyncBaseline(DATA_DIR, currentDb);
            cfg.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
            cfg.lastSyncStatus = "success";
            cfg.splitBrainPaused = false;
            cfg.lastSyncMessage = `\u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 \u0628\u0627 \xAB${senderLabel}\xBB \u06A9\u0627\u0645\u0644\u0627\u064B \u0647\u0645\u06AF\u0627\u0645 \u0627\u0633\u062A (\u0628\u062F\u0648\u0646 \u0646\u06CC\u0627\u0632 \u0628\u0647 \u062A\u063A\u06CC\u06CC\u0631).`;
            cfg.lastKnownPeerChecksum = String(incomingData?.checksum || "");
            cfg.lastKnownPeerBusinessChecksum = incomingBizChecksum;
            saveNodeSyncConfig(DATA_DIR, cfg);
            return {
              conflict: false,
              alreadyInSync: true,
              revision: currentDb.revision,
              checksum: currentDb.checksum,
              businessChecksum: incomingBizChecksum,
              updatedAt: currentDb.updatedAt
            };
          }
          if (div.diverged) {
            cfg.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
            cfg.lastSyncStatus = "conflict_paused";
            cfg.splitBrainPaused = true;
            cfg.lastSyncMessage = div.reason || `\u062A\u0648\u0642\u0641 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0631\u0627\u06CC \u062C\u0644\u0648\u06AF\u06CC\u0631\u06CC \u0627\u0632 \u062D\u0630\u0641 \u0627\u0637\u0644\u0627\u0639\u0627\u062A: ${div.report.totals.onlyLocal} \u0631\u06A9\u0648\u0631\u062F \u062C\u062F\u06CC\u062F \u0648 ${div.report.totals.conflicts} \u062A\u063A\u06CC\u06CC\u0631 \u0645\u062A\u0641\u0627\u0648\u062A \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0634\u0646\u0627\u0633\u0627\u06CC\u06CC \u0634\u062F.`;
            saveNodeSyncConfig(DATA_DIR, cfg);
            return {
              conflict: true,
              status: 409,
              message: cfg.lastSyncMessage,
              reportTotals: div.report.totals
            };
          }
        }
        createBackup("pre-restore", `\u0628\u06A9\u0627\u067E \u062E\u0648\u062F\u06A9\u0627\u0631 \u0642\u0628\u0644 \u0627\u0632 \u062F\u0631\u06CC\u0627\u0641\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0627\u0632 ${senderLabel}`, currentDb);
        const finalState = applySyncMerge(
          currentDb,
          incomingData,
          {
            strategy: "mirror_remote",
            conflictPolicy: "remote_wins",
            modules: requestedModules,
            respectTombstones: true,
            preserveNodeNetworkSettings
          },
          {
            defaultSettings: DEFAULT_INITIAL_DATA.settings,
            reconcileExitSlips: reconcileServerExitSlips,
            ensureUsersPasswordsHashed,
            mergeActivityLogs
          }
        );
        appendLogToDbObject(finalState, req, {
          userId: "system-peer-sync",
          userName: senderLabel,
          userRole: "admin",
          category: "system",
          actionType: "peer_sync_receive",
          actionTitle: mode === "auto_mirror" ? "\u062F\u0631\u06CC\u0627\u0641\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0633\u0631\u0648\u0631 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646" : "\u062F\u0631\u06CC\u0627\u0641\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062A\u0627\u06CC\u06CC\u062F\u0634\u062F\u0647 \u0627\u0632 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644",
          details: `\u0628\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 \u0627\u0632 \u0633\u0631\u0648\u0631 \xAB${senderLabel}\xBB (\u0646\u0633\u062E\u0647 \u062C\u062F\u06CC\u062F: ${finalState.revision})`,
          severity: "warning",
          entityType: "system"
        });
        const ok = await writeDatabaseAsync(finalState, false);
        if (!ok) {
          throw new Error("\u062E\u0637\u0627 \u062F\u0631 \u0630\u062E\u06CC\u0631\u0647 \u062F\u0627\u062F\u0647\u200C\u0647\u0627\u06CC \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0634\u062F\u0647 \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9 \u0633\u0631\u0648\u0631.");
        }
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(finalState).catch(() => {
          });
        }
        saveNodeSyncBaseline(DATA_DIR, finalState);
        cfg.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
        cfg.lastSyncStatus = "success";
        cfg.splitBrainPaused = false;
        cfg.lastSyncMessage = `\u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0645\u0648\u0641\u0642 \u0627\u0632 \xAB${senderLabel}\xBB (\u0646\u0633\u062E\u0647 ${finalState.revision})`;
        cfg.lastKnownPeerChecksum = String(incomingData?.checksum || "");
        cfg.lastKnownPeerBusinessChecksum = incomingBizChecksum;
        saveNodeSyncConfig(DATA_DIR, cfg);
        cachedPeerSnapshot = null;
        return {
          conflict: false,
          revision: finalState.revision,
          checksum: finalState.checksum,
          businessChecksum: computeBusinessChecksum(finalState),
          updatedAt: finalState.updatedAt
        };
      });
      if (pushResult.conflict) {
        return res.status(409).json({
          success: false,
          code: "SPLIT_BRAIN_CONFLICT",
          message: pushResult.message,
          totals: pushResult.reportTotals
        });
      }
      return res.json({
        success: true,
        alreadyInSync: Boolean(pushResult.alreadyInSync),
        message: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062F\u0631\u06CC\u0627\u0641\u062A \u0648 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.",
        revision: pushResult.revision,
        checksum: pushResult.checksum,
        businessChecksum: pushResult.businessChecksum,
        updatedAt: pushResult.updatedAt
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.get("/api/server-sync/config", requireAdmin2, async (_req, res) => {
    try {
      setNoCacheHeaders(res);
      const cfg = loadNodeSyncConfig(DATA_DIR);
      const { data } = await getLatestConvergedDatabase();
      res.json({
        success: true,
        config: sanitizeNodeConfigForClient(cfg),
        localMeta: {
          label: cfg.serverLabel,
          revision: typeof data?.revision === "number" ? data.revision : 1,
          updatedAt: data?.updatedAt || "",
          checksum: data?.checksum || computeChecksum(data),
          businessChecksum: computeBusinessChecksum(data),
          counts: computeDbQuickCounts(data)
        }
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/server-sync/config", requireAdmin2, async (req, res) => {
    try {
      const current = loadNodeSyncConfig(DATA_DIR);
      const rawPeerUrl = typeof req.body?.peerUrl === "string" ? req.body.peerUrl.trim() : current.peerUrl;
      let normalizedPeerUrl = "";
      if (rawPeerUrl) {
        const check = await validateSafePeerUrl(rawPeerUrl);
        if (!check.valid || !check.normalizedUrl) {
          return res.status(400).json({ success: false, message: check.error || "\u0622\u062F\u0631\u0633 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
        }
        normalizedPeerUrl = check.normalizedUrl;
      }
      const validRoles = ["primary", "standby", "standalone"];
      const nodeRole = validRoles.includes(req.body?.nodeRole) ? req.body.nodeRole : current.nodeRole;
      const autoSyncDirection = req.body?.autoSyncDirection === "push_to_peer" ? "push_to_peer" : "pull_from_peer";
      const incomingSecret = typeof req.body?.syncSecret === "string" ? req.body.syncSecret.trim() : "";
      if (incomingSecret && incomingSecret.length < 8) {
        return res.status(400).json({ success: false, message: "\u06A9\u0644\u06CC\u062F \u0627\u0645\u0646\u06CC\u062A\u06CC \u0645\u0634\u062A\u0631\u06A9 \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F8 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F." });
      }
      const updated = {
        ...current,
        serverLabel: typeof req.body?.serverLabel === "string" && req.body.serverLabel.trim() ? req.body.serverLabel.trim().slice(0, 80) : current.serverLabel,
        nodeRole,
        peerUrl: normalizedPeerUrl,
        syncSecret: incomingSecret ? incomingSecret : current.syncSecret,
        autoSyncEnabled: Boolean(req.body?.autoSyncEnabled),
        autoSyncIntervalMinutes: Math.max(1, Math.min(1440, Number(req.body?.autoSyncIntervalMinutes) || current.autoSyncIntervalMinutes || 10)),
        autoSyncDirection,
        ...req.body?.clearSplitBrainPause ? {
          splitBrainPaused: false,
          lastSyncStatus: current.lastSyncStatus === "conflict_paused" ? "idle" : current.lastSyncStatus,
          lastSyncMessage: current.lastSyncStatus === "conflict_paused" ? "\u062A\u0648\u0642\u0641 \u062E\u0648\u062F\u06A9\u0627\u0631 \u062A\u0648\u0633\u0637 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0644\u063A\u0648 \u0648 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0645\u062C\u062F\u062F\u0627\u064B \u0622\u0645\u0627\u062F\u0647 \u0634\u062F." : current.lastSyncMessage
        } : {}
      };
      if (updated.autoSyncEnabled && (!updated.peerUrl || getEffectiveSyncSecret(updated).length < 8)) {
        return res.status(400).json({
          success: false,
          message: "\u0628\u0631\u0627\u06CC \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631\u060C \u0622\u062F\u0631\u0633 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0648 \u06A9\u0644\u06CC\u062F \u0627\u0645\u0646\u06CC\u062A\u06CC (\u062D\u062F\u0627\u0642\u0644 \u06F8 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631) \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A."
        });
      }
      if (req.body?.clearSplitBrainPause) {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        saveNodeSyncBaseline(DATA_DIR, currentDb);
      }
      const saveResult = saveNodeSyncConfigWithError(DATA_DIR, updated);
      if (!saveResult.ok) {
        const isPermError = saveResult.code === "EACCES" || saveResult.code === "EPERM" || saveResult.code === "EROFS";
        return res.status(500).json({
          success: false,
          code: saveResult.code || "CONFIG_SAVE_FAILED",
          message: isPermError ? "\u062E\u0637\u0627 \u062F\u0631 \u0630\u062E\u06CC\u0631\u0647 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631: \u067E\u0648\u0634\u0647 data \u0645\u062C\u0648\u0632 \u0646\u0648\u0634\u062A\u0646 \u0646\u062F\u0627\u0631\u062F. \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062F\u0633\u062A\u0648\u0631 \xABchown -R 1000:1000 ./data\xBB \u0631\u0627 \u0627\u062C\u0631\u0627 \u06A9\u0646\u06CC\u062F \u06CC\u0627 SYNC_SECRET \u0631\u0627 \u062F\u0627\u062E\u0644 \u0641\u0627\u06CC\u0644 .env \u0642\u0631\u0627\u0631 \u062F\u0647\u06CC\u062F." : `\u062E\u0637\u0627 \u062F\u0631 \u0630\u062E\u06CC\u0631\u0647 \u0641\u0627\u06CC\u0644 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 (${saveResult.error || "\u062E\u0637\u0627\u06CC \u062F\u06CC\u0633\u06A9"}).`
        });
      }
      const authUser = req.authUser;
      await recordServerActivityLog(req, {
        userId: authUser?.userId || "admin",
        userName: authUser?.username || "\u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645",
        userRole: authUser?.role || "admin",
        category: "settings",
        actionType: "update_server_sync_config",
        actionTitle: "\u0628\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062F\u0648 \u0633\u0631\u0648\u0631",
        details: `\u0646\u0642\u0634: ${updated.nodeRole} | \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631: ${updated.autoSyncEnabled ? "\u0641\u0639\u0627\u0644" : "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644"}`,
        severity: "warning"
      });
      res.json({
        success: true,
        message: req.body?.clearSplitBrainPause ? "\u062A\u0648\u0642\u0641 \u0627\u0636\u0637\u0631\u0627\u0631\u06CC \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0628\u0631\u0637\u0631\u0641 \u0648 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F." : "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0633\u0631\u0648\u0631 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.",
        config: sanitizeNodeConfigForClient(updated)
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/server-sync/test-peer", requireAdmin2, async (req, res) => {
    try {
      const cfg = loadNodeSyncConfig(DATA_DIR);
      const targetUrl = typeof req.body?.peerUrl === "string" && req.body.peerUrl.trim() ? req.body.peerUrl.trim() : cfg.peerUrl;
      const targetSecret = typeof req.body?.syncSecret === "string" && req.body.syncSecret.trim() ? req.body.syncSecret.trim() : getEffectiveSyncSecret(cfg);
      const startedAt = Date.now();
      const result = await fetchFromVerifiedPeer(targetUrl, "/api/peer-sync/ping", targetSecret, {
        method: "GET",
        timeoutMs: 12e3
      });
      const latencyMs = Date.now() - startedAt;
      if (!result.ok) {
        return res.status(mapUpstreamPeerHttpStatus(result.status)).json({
          success: false,
          latencyMs,
          peerAuthFailed: result.status === 401 || result.status === 403,
          message: formatUpstreamPeerError(result, "\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F.")
        });
      }
      return res.json({
        success: true,
        latencyMs,
        peer: result.data,
        message: `\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \xAB${result.data?.serverLabel || "\u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644"}\xBB \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0631\u0642\u0631\u0627\u0631 \u0634\u062F (${latencyMs} \u0645\u06CC\u0644\u06CC\u200C\u062B\u0627\u0646\u06CC\u0647).`
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/server-sync/compare", requireAdmin2, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const cfg = loadNodeSyncConfig(DATA_DIR);
      const sourceType = req.body?.sourceType === "file" ? "file" : "peer";
      const { data: localDb } = await getLatestConvergedDatabase(true);
      let remoteDb = null;
      let remoteLabel = "\u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644";
      if (sourceType === "file") {
        const rawContent = req.body?.backupContent;
        if (!rawContent || typeof rawContent !== "string") {
          return res.status(400).json({ success: false, message: "\u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E JSON \u0628\u0631\u0627\u06CC \u0645\u0642\u0627\u06CC\u0633\u0647 \u0627\u0631\u0633\u0627\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
        }
        let parsed;
        try {
          parsed = JSON.parse(rawContent);
        } catch {
          return res.status(400).json({ success: false, message: "\u0641\u0627\u06CC\u0644 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 JSON \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
        }
        remoteDb = parsed?.data && typeof parsed.data === "object" ? parsed.data : parsed;
        remoteLabel = String(req.body?.fileLabel || parsed?.label || "\u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E \u0633\u0631\u0648\u0631 \u062F\u0648\u0645");
        const validation = validateDatabaseSchema(remoteDb);
        if (!validation.valid) {
          return res.status(400).json({ success: false, message: `\u0633\u0627\u062E\u062A\u0627\u0631 \u0641\u0627\u06CC\u0644 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A: ${validation.error}` });
        }
        if (!remoteDb.checksum) {
          remoteDb.checksum = computeChecksum(remoteDb);
        }
      } else {
        const targetUrl = typeof req.body?.peerUrl === "string" && req.body.peerUrl.trim() ? req.body.peerUrl.trim() : cfg.peerUrl;
        const targetSecret = typeof req.body?.syncSecret === "string" && req.body.syncSecret.trim() ? req.body.syncSecret.trim() : getEffectiveSyncSecret(cfg);
        const snapRes = await fetchFromVerifiedPeer(targetUrl, "/api/peer-sync/snapshot", targetSecret, {
          method: "GET",
          timeoutMs: 25e3
        });
        if (!snapRes.ok || !snapRes.data?.data) {
          return res.status(mapUpstreamPeerHttpStatus(snapRes.status)).json({
            success: false,
            peerAuthFailed: snapRes.status === 401 || snapRes.status === 403,
            message: formatUpstreamPeerError(snapRes, "\u062E\u0637\u0627 \u062F\u0631 \u062F\u0631\u06CC\u0627\u0641\u062A \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0627\u0632 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0628\u0631\u0627\u06CC \u0645\u0642\u0627\u06CC\u0633\u0647.")
          });
        }
        remoteDb = snapRes.data.data;
        remoteLabel = String(snapRes.data.serverLabel || "\u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644");
        const snapChecksum = String(remoteDb?.checksum || snapRes.data.checksum || computeChecksum(remoteDb));
        if (!remoteDb.checksum) remoteDb.checksum = snapChecksum;
        setCachedPeerSnapshot(targetUrl, targetSecret, snapChecksum, remoteLabel, remoteDb);
      }
      const report = diffDatabases(localDb, remoteDb, {
        sourceType,
        localLabel: cfg.serverLabel,
        remoteLabel,
        maxPreviewPerCollection: 100
      });
      return res.json({
        success: true,
        report
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/server-sync/apply", requireAdmin2, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const cfg = loadNodeSyncConfig(DATA_DIR);
      const sourceType = req.body?.sourceType === "file" ? "file" : "peer";
      const strategy = req.body?.strategy === "mirror_remote" ? "mirror_remote" : "smart_merge";
      const conflictPolicy = req.body?.conflictPolicy === "local_wins" || req.body?.conflictPolicy === "remote_wins" ? req.body.conflictPolicy : "newer_wins";
      const resolutionOverrides = req.body?.resolutionOverrides && typeof req.body.resolutionOverrides === "object" ? req.body.resolutionOverrides : {};
      const modules = Array.isArray(req.body?.modules) ? req.body.modules : void 0;
      const respectTombstones = req.body?.respectTombstones !== false;
      const preserveNodeNetworkSettings = req.body?.preserveNodeNetworkSettings !== false;
      const pushMergedToPeer = Boolean(req.body?.pushMergedToPeer) && sourceType === "peer";
      const expectedRemoteChecksum = String(req.body?.expectedRemoteChecksum || "").trim();
      let remoteDb = null;
      let remoteLabel = "\u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644";
      const targetUrl = typeof req.body?.peerUrl === "string" && req.body.peerUrl.trim() ? req.body.peerUrl.trim() : cfg.peerUrl;
      const targetSecret = typeof req.body?.syncSecret === "string" && req.body.syncSecret.trim() ? req.body.syncSecret.trim() : getEffectiveSyncSecret(cfg);
      if (sourceType === "file") {
        const rawContent = req.body?.backupContent;
        if (!rawContent || typeof rawContent !== "string") {
          return res.status(400).json({ success: false, message: "\u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
        }
        let parsed;
        try {
          parsed = JSON.parse(rawContent);
        } catch {
          return res.status(400).json({ success: false, message: "\u0641\u0627\u06CC\u0644 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 JSON \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
        }
        remoteDb = parsed?.data && typeof parsed.data === "object" ? parsed.data : parsed;
        const validation = validateDatabaseSchema(remoteDb);
        if (!validation.valid) {
          return res.status(400).json({ success: false, message: `\u0633\u0627\u062E\u062A\u0627\u0631 \u0641\u0627\u06CC\u0644 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A: ${validation.error}` });
        }
        remoteLabel = String(req.body?.fileLabel || parsed?.label || "\u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E \u0633\u0631\u0648\u0631 \u062F\u0648\u0645");
      } else {
        let usedCache = false;
        if (expectedRemoteChecksum) {
          const pingRes = await fetchFromVerifiedPeer(targetUrl, "/api/peer-sync/ping", targetSecret, {
            method: "GET",
            timeoutMs: 12e3
          });
          if (!pingRes.ok) {
            return res.status(502).json({
              success: false,
              message: pingRes.error || "\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u062C\u0647\u062A \u0628\u0631\u0631\u0633\u06CC \u0648\u0636\u0639\u06CC\u062A \u067E\u06CC\u0634 \u0627\u0632 \u0627\u0639\u0645\u0627\u0644 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."
            });
          }
          const liveChecksum = String(pingRes.data?.checksum || "");
          if (liveChecksum && liveChecksum !== expectedRemoteChecksum) {
            cachedPeerSnapshot = null;
            return res.status(409).json({
              success: false,
              code: "REMOTE_CHANGED_SINCE_COMPARE",
              message: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u067E\u0633 \u0627\u0632 \u0622\u062E\u0631\u06CC\u0646 \u0645\u0642\u0627\u06CC\u0633\u0647 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0645\u062C\u062F\u062F\u0627\u064B \u0645\u0642\u0627\u06CC\u0633\u0647 \u0631\u0627 \u0627\u062C\u0631\u0627 \u0648 \u062A\u0627\u06CC\u06CC\u062F \u0646\u0645\u0627\u06CC\u06CC\u062F."
            });
          }
          const cached = getCachedPeerSnapshot(targetUrl, targetSecret, expectedRemoteChecksum);
          if (cached) {
            remoteDb = cached.data;
            remoteLabel = cached.remoteLabel;
            usedCache = true;
          }
        }
        if (!usedCache) {
          const snapRes = await fetchFromVerifiedPeer(targetUrl, "/api/peer-sync/snapshot", targetSecret, {
            method: "GET",
            timeoutMs: 25e3
          });
          if (!snapRes.ok || !snapRes.data?.data) {
            return res.status(502).json({
              success: false,
              message: snapRes.error || "\u062E\u0637\u0627 \u062F\u0631 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0633\u062E\u0647 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u062C\u0647\u062A \u0627\u0639\u0645\u0627\u0644 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC."
            });
          }
          remoteDb = snapRes.data.data;
          remoteLabel = String(snapRes.data.serverLabel || "\u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644");
        }
      }
      const remoteChecksum = String(remoteDb?.checksum || computeChecksum(remoteDb));
      if (expectedRemoteChecksum && expectedRemoteChecksum !== remoteChecksum) {
        return res.status(409).json({
          success: false,
          code: "REMOTE_CHANGED_SINCE_COMPARE",
          message: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u067E\u0633 \u0627\u0632 \u0622\u062E\u0631\u06CC\u0646 \u0645\u0642\u0627\u06CC\u0633\u0647 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0645\u062C\u062F\u062F\u0627\u064B \u0645\u0642\u0627\u06CC\u0633\u0647 \u0631\u0627 \u0627\u062C\u0631\u0627 \u0648 \u062A\u0627\u06CC\u06CC\u062F \u0646\u0645\u0627\u06CC\u06CC\u062F."
        });
      }
      const remoteBizChecksum = computeBusinessChecksum(remoteDb);
      const mergedState = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        createBackup("pre-restore", `\u0628\u06A9\u0627\u067E \u0627\u06CC\u0645\u0646\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0642\u0628\u0644 \u0627\u0632 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0628\u0627 ${remoteLabel}`, currentDb);
        const nextState = applySyncMerge(
          currentDb,
          remoteDb,
          {
            strategy,
            conflictPolicy,
            resolutionOverrides,
            modules,
            respectTombstones,
            preserveNodeNetworkSettings
          },
          {
            defaultSettings: DEFAULT_INITIAL_DATA.settings,
            reconcileExitSlips: reconcileServerExitSlips,
            ensureUsersPasswordsHashed,
            mergeActivityLogs
          }
        );
        const authUser = req.authUser;
        const actor = (nextState?.users || currentDb?.users || []).find((u) => u.id === authUser?.userId);
        appendLogToDbObject(nextState, req, {
          userId: authUser?.userId || "admin",
          userName: actor?.fullName || authUser?.username || "\u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645",
          userRole: actor?.role || authUser?.role || "admin",
          userRoleTitle: actor?.roleTitle,
          category: "system",
          actionType: "apply_server_sync",
          actionTitle: strategy === "mirror_remote" ? "\u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646\u06CC \u06A9\u0627\u0645\u0644 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0627\u0632 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644" : "\u0627\u062F\u063A\u0627\u0645 \u0648 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062A\u0627\u06CC\u06CC\u062F\u0634\u062F\u0647 \u062F\u0648 \u0633\u0631\u0648\u0631",
          details: `\u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0628\u0627 \xAB${remoteLabel}\xBB | \u0631\u0648\u0634: ${strategy} | \u0633\u06CC\u0627\u0633\u062A \u062A\u0636\u0627\u062F: ${conflictPolicy}`,
          severity: "critical",
          entityType: "system"
        });
        const ok = await writeDatabaseAsync(nextState, false);
        if (!ok) {
          throw new Error("\u062E\u0637\u0627 \u062F\u0631 \u0630\u062E\u06CC\u0631\u0647\u200C\u0633\u0627\u0632\u06CC \u0646\u0633\u062E\u0647 \u0646\u0647\u0627\u06CC\u06CC \u0631\u0648\u06CC \u062F\u06CC\u0633\u06A9 \u0633\u0631\u0648\u0631.");
        }
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(nextState).catch(() => {
          });
        }
        saveNodeSyncBaseline(DATA_DIR, nextState);
        const freshCfg = loadNodeSyncConfig(DATA_DIR);
        freshCfg.lastSyncAt = (/* @__PURE__ */ new Date()).toISOString();
        freshCfg.lastSyncStatus = "success";
        freshCfg.splitBrainPaused = false;
        freshCfg.lastSyncMessage = `\u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0628\u0627 \xAB${remoteLabel}\xBB \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0639\u0645\u0627\u0644 \u0634\u062F (\u0646\u0633\u062E\u0647 ${nextState.revision})`;
        freshCfg.lastKnownPeerChecksum = remoteChecksum;
        freshCfg.lastKnownPeerBusinessChecksum = remoteBizChecksum;
        saveNodeSyncConfig(DATA_DIR, freshCfg);
        return nextState;
      });
      let peerPushWarning;
      let pushedToPeer = false;
      if (pushMergedToPeer) {
        const pushRes = await fetchFromVerifiedPeer(targetUrl, "/api/peer-sync/push", targetSecret, {
          method: "POST",
          timeoutMs: 3e4,
          body: {
            mode: "approved_overwrite",
            senderLabel: cfg.serverLabel,
            modules,
            preserveNodeNetworkSettings,
            data: mergedState
          }
        });
        if (pushRes.ok) {
          pushedToPeer = true;
          cachedPeerSnapshot = null;
          const freshCfg = loadNodeSyncConfig(DATA_DIR);
          if (pushRes.data?.checksum) freshCfg.lastKnownPeerChecksum = String(pushRes.data.checksum);
          if (pushRes.data?.businessChecksum) freshCfg.lastKnownPeerBusinessChecksum = String(pushRes.data.businessChecksum);
          saveNodeSyncConfig(DATA_DIR, freshCfg);
        } else {
          peerPushWarning = pushRes.error || "\u0646\u0633\u062E\u0647 \u0645\u062D\u0644\u06CC \u0627\u062F\u063A\u0627\u0645 \u0634\u062F \u0648\u0644\u06CC \u0627\u0631\u0633\u0627\u0644 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0647 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.";
        }
      }
      return res.json({
        success: true,
        pushedToPeer,
        peerPushWarning,
        message: pushedToPeer ? "\u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0648 \u0627\u062F\u063A\u0627\u0645 \u062F\u0631 \u0647\u0631 \u062F\u0648 \u0633\u0631\u0648\u0631 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u06A9\u0627\u0645\u0644 \u0627\u0646\u062C\u0627\u0645 \u0634\u062F." : peerPushWarning ? `\u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0627\u0646\u062C\u0627\u0645 \u0634\u062F\u060C \u0627\u0645\u0627 \u0627\u0631\u0633\u0627\u0644 \u0628\u0647 \u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u062E\u0637\u0627 \u062F\u0627\u062F: ${peerPushWarning}` : "\u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0648 \u0627\u062F\u063A\u0627\u0645 \u062F\u0627\u062F\u0647\u200C\u0647\u0627 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0627\u0639\u0645\u0627\u0644 \u0634\u062F.",
        data: sanitizeDbForClient(mergedState, req.authUser),
        config: sanitizeNodeConfigForClient(loadNodeSyncConfig(DATA_DIR))
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
  app2.post("/api/server-sync/run-now", requireAdmin2, async (_req, res) => {
    try {
      const result = await executeScheduledOrManualSyncCycle(true);
      const cfg = loadNodeSyncConfig(DATA_DIR);
      return res.status(result.status === "conflict_paused" ? 409 : result.success ? 200 : 502).json({
        success: result.success,
        status: result.status,
        message: result.message,
        config: sanitizeNodeConfigForClient(cfg)
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
}

// server/routes/telegramRoutes.ts
var import_fs7 = __toESM(require("fs"), 1);
var import_path6 = __toESM(require("path"), 1);
function registerTelegramRoutes(app2, deps) {
  const { requireAdmin: requireAdmin2 } = deps;
  app2.post("/api/telegram/test-connection", requireAdmin2, async (req, res) => {
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const serverSettings = dbData?.settings || {};
      const rawBotToken = req.body?.botToken || serverSettings.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || "";
      const botToken = sanitizeTelegramBotToken(rawBotToken);
      if (!botToken) {
        return res.status(400).json({ success: false, error: "\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
      }
      const apiUrl = req.body?.apiUrl ?? serverSettings.telegramApiUrl;
      const proxyUrl = req.body?.proxyUrl ?? serverSettings.telegramProxyUrl;
      const { ok, status, data } = await callTelegramApi("getMe", {
        token: botToken,
        apiUrl,
        proxyUrl
      });
      if (!ok || !data.ok) {
        let desc = data.description || "";
        if (status === 401 || desc.toLowerCase().includes("unauthorized")) {
          desc = "\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A (\u06A9\u062F \u06F4\u06F0\u06F1). \u0644\u0637\u0641\u0627\u064B \u062A\u0648\u06A9\u0646 \u062F\u0631\u06CC\u0627\u0641\u062A\u06CC \u0627\u0632 @BotFather \u0631\u0627 \u0645\u062C\u062F\u062F\u0627\u064B \u0628\u0631\u0631\u0633\u06CC \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F.";
        } else if (status === 404 || desc.toLowerCase().includes("not found")) {
          desc = "\u0622\u062F\u0631\u0633 \u06CC\u0627 \u0631\u0628\u0627\u062A \u062F\u0631 \u062A\u0644\u06AF\u0631\u0627\u0645 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F (\u06A9\u062F \u06F4\u06F0\u06F4). \u0644\u0637\u0641\u0627\u064B \u062A\u0648\u06A9\u0646 \u0631\u0627 \u0628\u0647 \u0634\u06A9\u0644 \u0635\u062D\u06CC\u062D \u0628\u062F\u0648\u0646 \u06A9\u0644\u0645\u0627\u062A \u0627\u0636\u0627\u0641\u0647 \u0648\u0627\u0631\u062F \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F.";
        }
        return res.status(400).json({
          success: false,
          error: desc || "\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u062A\u0648\u06A9\u0646 \u062F\u0631\u06CC\u0627\u0641\u062A\u06CC \u0627\u0632 BotFather \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u0646\u0645\u0627\u06CC\u06CC\u062F."
        });
      }
      return res.json({
        success: true,
        bot: data.result,
        message: `\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u0631\u0628\u0627\u062A \xAB${data.result.first_name}\xBB (@${data.result.username}) \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0631\u0642\u0631\u0627\u0631 \u0634\u062F.`
      });
    } catch (err) {
      console.error("[Telegram API] test-connection error:", err);
      return res.status(500).json({
        success: false,
        error: err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u062A\u0644\u06AF\u0631\u0627\u0645"
      });
    }
  });
  app2.post("/api/telegram/test-message", requireAdmin2, async (req, res) => {
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const serverSettings = dbData?.settings || {};
      const rawBotToken = req.body?.botToken || serverSettings.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || "";
      const botToken = sanitizeTelegramBotToken(rawBotToken);
      const chatId = (req.body?.chatId || serverSettings.telegramChatId || process.env.TELEGRAM_CHAT_ID || "").trim();
      const customText = req.body?.text;
      const apiUrl = req.body?.apiUrl ?? serverSettings.telegramApiUrl;
      const proxyUrl = req.body?.proxyUrl ?? serverSettings.telegramProxyUrl;
      if (!botToken) {
        return res.status(400).json({ success: false, error: "\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
      }
      if (!chatId) {
        return res.status(400).json({ success: false, error: "\u0634\u0646\u0627\u0633\u0647 \u0686\u062A / \u06AF\u0631\u0648\u0647 / \u06A9\u0627\u0646\u0627\u0644 \u0645\u0642\u0635\u062F \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
      }
      const text = customText || [
        "\u{1F514} <b>\u067E\u06CC\u0627\u0645 \u062A\u0633\u062A\u06CC \u0627\u062A\u0635\u0627\u0644 \u0633\u0627\u0645\u0627\u0646\u0647 \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645</b>",
        "",
        "\u2705 \u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u0627\u06CC\u0646 \u0686\u062A \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u062A\u0627\u06CC\u06CC\u062F \u0634\u062F.",
        "\u{1F4C4} \u0642\u0627\u0628\u0644\u06CC\u062A \u0627\u0631\u0633\u0627\u0644 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC PDF \u0641\u0627\u06A9\u062A\u0648\u0631 \u0648 \u062D\u0648\u0627\u0644\u0647 \u062E\u0631\u0648\u062C \u0627\u0646\u0628\u0627\u0631 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.",
        "",
        `\u{1F552} \u0632\u0645\u0627\u0646 \u062A\u0633\u062A: ${(/* @__PURE__ */ new Date()).toLocaleTimeString("fa-IR")}`
      ].join("\n");
      const { ok, data } = await callTelegramApi("sendMessage", {
        token: botToken,
        apiUrl,
        proxyUrl,
        body: {
          chat_id: chatId,
          text,
          parse_mode: "HTML"
        }
      });
      if (!ok || !data.ok) {
        return res.status(400).json({
          success: false,
          error: data.description || "\u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645 \u0628\u0627 \u062E\u0637\u0627 \u0645\u0648\u0627\u062C\u0647 \u0634\u062F. \u0627\u0637\u0645\u06CC\u0646\u0627\u0646 \u062D\u0627\u0635\u0644 \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F \u0631\u0628\u0627\u062A \u062F\u0631 \u0686\u062A/\u06A9\u0627\u0646\u0627\u0644 \u0639\u0636\u0648 \u0648 \u0627\u062F\u0645\u06CC\u0646 \u0628\u0627\u0634\u062F \u06CC\u0627 \u062F\u06A9\u0645\u0647 Start \u0631\u0627 \u0632\u062F\u0647 \u0628\u0627\u0634\u06CC\u062F."
        });
      }
      return res.json({
        success: true,
        message: "\u067E\u06CC\u0627\u0645 \u0622\u0632\u0645\u0627\u06CC\u0634\u06CC \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u06AF\u0631\u062F\u06CC\u062F.",
        result: data.result
      });
    } catch (err) {
      console.error("[Telegram API] test-message error:", err);
      return res.status(500).json({
        success: false,
        error: err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645"
      });
    }
  });
  app2.post("/api/telegram/send-message", async (req, res) => {
    try {
      const authUser = req.authUser;
      if (!canUserSendTelegram(authUser)) {
        return res.status(403).json({ success: false, error: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645 \u06CC\u0627 \u06AF\u0632\u0627\u0631\u0634 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
      }
      const callerIsAdmin = isAdminUser(authUser);
      const { data: dbData } = await getLatestConvergedDatabase();
      const serverSettings = dbData?.settings || {};
      const botToken = sanitizeTelegramBotToken(
        (callerIsAdmin ? req.body?.botToken : "") || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN
      );
      const chatId = resolveAuthorizedTelegramChatIdServer(
        dbData,
        serverSettings,
        callerIsAdmin,
        req.body?.chatId
      );
      const text = String(req.body?.text || "").trim();
      const parseMode = req.body?.parse_mode === "Markdown" ? "Markdown" : "HTML";
      const apiUrl = callerIsAdmin ? req.body?.apiUrl : serverSettings?.telegramApiUrl;
      const proxyUrl = callerIsAdmin ? req.body?.proxyUrl : serverSettings?.telegramProxyUrl;
      if (!botToken) {
        return res.status(400).json({ success: false, error: "\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
      }
      if (!chatId) {
        return res.status(400).json({ success: false, error: "\u0634\u0646\u0627\u0633\u0647 \u0686\u062A \u06CC\u0627 \u06A9\u0627\u0646\u0627\u0644 \u0645\u0642\u0635\u062F \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
      }
      if (!text) {
        return res.status(400).json({ success: false, error: "\u0645\u062A\u0646 \u067E\u06CC\u0627\u0645 \u062E\u0627\u0644\u06CC \u0627\u0633\u062A." });
      }
      if (text.length > 4096) {
        return res.status(400).json({ success: false, error: "\u0637\u0648\u0644 \u0645\u062A\u0646 \u067E\u06CC\u0627\u0645 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u062A\u0644\u06AF\u0631\u0627\u0645 (\u06F4\u06F0\u06F9\u06F6 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631) \u0627\u0633\u062A." });
      }
      let { ok, data } = await callTelegramApi("sendMessage", {
        token: botToken,
        apiUrl,
        proxyUrl,
        body: {
          chat_id: chatId,
          text,
          parse_mode: parseMode
        }
      });
      if (!ok && data?.description && data.description.includes("can't parse entities")) {
        console.warn("[Telegram API] send-message HTML entity parse error, retrying without parse_mode...");
        const fallbackRes = await callTelegramApi("sendMessage", {
          token: botToken,
          apiUrl,
          proxyUrl,
          body: {
            chat_id: chatId,
            text: text.replace(/<[^>]+>/g, "")
          }
        });
        ok = fallbackRes.ok;
        data = fallbackRes.data;
      }
      if (!ok || !data.ok) {
        return res.status(400).json({
          success: false,
          error: data.description || "\u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645 \u0645\u062A\u0646\u06CC \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."
        });
      }
      return res.json({
        success: true,
        message: "\u06AF\u0632\u0627\u0631\u0634 \u0645\u062A\u0646\u06CC \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u06AF\u0631\u062F\u06CC\u062F.",
        result: data.result
      });
    } catch (err) {
      console.error("[Telegram API] send-message error:", err);
      return res.status(500).json({
        success: false,
        error: err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645 \u0645\u062A\u0646\u06CC \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645"
      });
    }
  });
  app2.post("/api/telegram/check-proforma-reminders", requireAdmin2, async (req, res) => {
    try {
      const customBotToken = req.body?.botToken;
      const customChatId = req.body?.chatId;
      const result = await checkAndSendServerProformaReminders({
        botToken: customBotToken,
        chatId: customChatId
      });
      if (result.errors.length > 0 && result.sentCount === 0) {
        return res.json({
          success: false,
          result,
          error: result.errors.join(" | ")
        });
      }
      return res.json({
        success: true,
        result,
        message: result.sentCount > 0 ? `\u067E\u06CC\u0627\u0645 \u0647\u0634\u062F\u0627\u0631 \u0628\u0631\u0627\u06CC ${toPersianDigitsServer(result.sentCount)} \u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631 \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u067E\u06CC\u06AF\u06CC\u0631\u06CC \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F.` : result.dueCount > 0 ? `\u062A\u0645\u0627\u0645 \u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627\u06CC \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u067E\u06CC\u06AF\u06CC\u0631\u06CC \u0642\u0628\u0644\u0627\u064B \u0647\u0634\u062F\u0627\u0631 \u062A\u0644\u06AF\u0631\u0627\u0645 \u062F\u0631\u06CC\u0627\u0641\u062A \u06A9\u0631\u062F\u0647\u200C\u0627\u0646\u062F.` : `\u0628\u0631\u0631\u0633\u06CC \u0627\u0646\u062C\u0627\u0645 \u0634\u062F (${toPersianDigitsServer(result.checkedCount)} \u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631 \u0641\u0639\u0627\u0644): \u0647\u06CC\u0686 \u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631\u06CC \u0628\u0627 \u0628\u06CC\u0634 \u0627\u0632 \u06F7 \u0631\u0648\u0632 \u062A\u0627\u062E\u06CC\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.`
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: err?.message || "\u062E\u0637\u0627\u06CC \u0633\u0631\u0648\u0631" });
    }
  });
  app2.get("/api/telegram/proforma-reminders-status", requireAdmin2, async (_req, res) => {
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
      const activeProformas = invoices.filter(
        (inv) => (inv.isProforma === true || inv.isProforma === "true") && !inv.convertedAt && !inv.isDeleted && inv.deleted !== true
      );
      const dueList = activeProformas.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        customerName: inv.customerName,
        customerPhone: inv.customerPhone,
        date: inv.date,
        finalTotal: inv.finalTotal,
        daysPassed: calculateInvoiceDaysAgeServer(inv),
        reminderSentAt: inv.proformaReminderSentAt
      })).filter((item) => item.daysPassed >= 7);
      return res.json({
        success: true,
        totalActiveProformas: activeProformas.length,
        dueCount: dueList.length,
        dueList
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: err?.message || "\u062E\u0637\u0627\u06CC \u0633\u0631\u0648\u0631" });
    }
  });
  app2.post("/api/telegram/check-followup-reminders", async (req, res) => {
    try {
      const authUser = req.authUser;
      const callerIsAdmin = isAdminUser(authUser);
      if (isReadOnlyRoleUser(authUser) || authUser?.role === "warehouse" || !callerIsAdmin && !authUser?.permissions?.canManageCustomers) {
        return res.status(403).json({
          success: false,
          error: "\u0641\u0642\u0637 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u06CC\u0627 \u0645\u0633\u0626\u0648\u0644 \u0628\u062E\u0634 \u0645\u0634\u062A\u0631\u06CC\u0627\u0646 \u0645\u062C\u0627\u0632 \u0628\u0647 \u0627\u0631\u0633\u0627\u0644 \u06CC\u0627\u062F\u0622\u0648\u0631 \u067E\u06CC\u06AF\u06CC\u0631\u06CC \u0645\u0634\u062A\u0631\u06CC \u0627\u0633\u062A."
        });
      }
      const result = await checkAndSendCustomerFollowUpReminders({
        botToken: callerIsAdmin ? req.body?.botToken : void 0,
        chatId: callerIsAdmin ? req.body?.chatId : void 0,
        customerId: req.body?.customerId,
        noteId: req.body?.noteId,
        forceSend: Boolean(req.body?.forceSend)
      });
      if (result.errors.length > 0 && result.sentCount === 0) {
        return res.json({
          success: false,
          result,
          error: result.errors.join(" | ")
        });
      }
      return res.json({
        success: true,
        result,
        message: result.sentCount > 0 ? `\u067E\u06CC\u0627\u0645 \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u062A\u0645\u0627\u0633 \u0628\u0631\u0627\u06CC ${toPersianDigitsServer(result.sentCount)} \u0645\u0634\u062A\u0631\u06CC (${result.sentCustomerNames.join("\u060C ")}) \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F.` : result.dueCount > 0 ? "\u067E\u06CC\u0627\u0645 \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u062A\u0645\u0627\u0633 \u0628\u0631\u0627\u06CC \u0645\u0648\u0639\u062F\u0647\u0627\u06CC \u0627\u0645\u0631\u0648\u0632 \u0642\u0628\u0644\u0627\u064B \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A." : "\u0647\u06CC\u0686 \u06CC\u0627\u062F\u0622\u0648\u0631 \u062A\u0645\u0627\u0633\u06CC \u06A9\u0647 \u0645\u0648\u0639\u062F \u0622\u0646 \u0641\u0631\u0627 \u0631\u0633\u06CC\u062F\u0647 \u0628\u0627\u0634\u062F \u06CC\u0627\u0641\u062A \u0646\u0634\u062F."
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: err?.message || "\u062E\u0637\u0627\u06CC \u0633\u0631\u0648\u0631" });
    }
  });
  app2.post("/api/telegram/check-cheque-reminders", requireAdmin2, async (req, res) => {
    try {
      const result = await checkAndSendServerChequeReminders({
        botToken: req.body?.botToken,
        chatId: req.body?.chatId,
        forceSend: Boolean(req.body?.forceSend)
      });
      if (result.errors.length > 0 && result.sentCount === 0) {
        return res.json({
          success: false,
          result,
          error: result.errors.join(" | ")
        });
      }
      return res.json({
        success: true,
        result,
        message: result.sentCount > 0 ? `\u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u06CC\u06A9 \u0647\u0641\u062A\u0647 \u0642\u0628\u0644 \u0628\u0631\u0627\u06CC ${toPersianDigitsServer(result.sentCount)} \u0641\u0642\u0631\u0647 \u0686\u06A9 (\u062F\u0631\u06CC\u0627\u0641\u062A\u06CC \u0648 \u067E\u0631\u062F\u0627\u062E\u062A\u06CC) \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F.` : result.upcomingCount > 0 ? `\u062A\u0645\u0627\u0645 ${toPersianDigitsServer(result.upcomingCount)} \u0686\u06A9 \u062F\u0631 \u0628\u0627\u0632\u0647 \u06F7 \u0631\u0648\u0632 \u0622\u06CC\u0646\u062F\u0647 \u0642\u0628\u0644\u0627\u064B \u06CC\u0627\u062F\u0622\u0648\u0631\u06CC \u062A\u0644\u06AF\u0631\u0627\u0645 \u062F\u0631\u06CC\u0627\u0641\u062A \u06A9\u0631\u062F\u0647\u200C\u0627\u0646\u062F.` : `\u0628\u0631\u0631\u0633\u06CC \u0627\u0646\u062C\u0627\u0645 \u0634\u062F (${toPersianDigitsServer(result.checkedCount)} \u0686\u06A9 \u062B\u0628\u062A\u200C\u0634\u062F\u0647): \u0647\u06CC\u0686 \u0686\u06A9\u06CC \u0628\u0627 \u0633\u0631\u0631\u0633\u06CC\u062F \u062F\u0631 \u06F7 \u0631\u0648\u0632 \u0622\u06CC\u0646\u062F\u0647 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.`
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: err?.message || "\u062E\u0637\u0627\u06CC \u0633\u0631\u0648\u0631" });
    }
  });
  app2.get("/api/telegram/cheque-reminders-status", requireAdmin2, (_req, res) => {
    try {
      const dbData = readDatabase();
      const todayJalali = getTehranJalaliDateTime().dateOnly;
      const allCheques = collectActiveChequesForReminder(dbData, todayJalali);
      const upcomingList = allCheques.filter((c) => c.daysRemaining >= 0 && c.daysRemaining <= 7).map((c) => ({
        kind: c.kind,
        direction: c.direction,
        chequeNumber: c.chequeNumber,
        dueDate: c.dueDate,
        daysRemaining: c.daysRemaining,
        amount: c.amount,
        counterpartyName: c.counterpartyName,
        sourceLabel: c.sourceLabel,
        reminderSentAt: c.record?.chequeReminderSentAt || null,
        reminderSentForDate: c.record?.chequeReminderSentForDate || null
      }));
      return res.json({
        success: true,
        todayJalali,
        totalActiveCheques: allCheques.length,
        upcomingCount: upcomingList.length,
        upcomingList
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: err?.message || "\u062E\u0637\u0627\u06CC \u0633\u0631\u0648\u0631" });
    }
  });
  app2.post("/api/telegram/send-pdf", async (req, res) => {
    try {
      const authUser = req.authUser;
      if (!canUserSendTelegram(authUser)) {
        return res.status(403).json({ success: false, error: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u0627\u0631\u0633\u0627\u0644 \u0641\u0627\u06CC\u0644 PDF \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F." });
      }
      const callerIsAdmin = isAdminUser(authUser);
      const { data: dbData } = await getLatestConvergedDatabase();
      const serverSettings = dbData?.settings || {};
      const botToken = sanitizeTelegramBotToken(
        (callerIsAdmin ? req.body?.botToken : "") || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN
      );
      const chatId = resolveAuthorizedTelegramChatIdServer(
        dbData,
        serverSettings,
        callerIsAdmin,
        req.body?.chatId
      );
      const { pdfBase64, filename, caption } = req.body;
      const apiUrl = callerIsAdmin ? req.body?.apiUrl : serverSettings?.telegramApiUrl;
      const proxyUrl = callerIsAdmin ? req.body?.proxyUrl : serverSettings?.telegramProxyUrl;
      if (!botToken) {
        return res.status(400).json({ success: false, error: "\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
      }
      if (!chatId) {
        return res.status(400).json({ success: false, error: "\u0634\u0646\u0627\u0633\u0647 \u0686\u062A \u06CC\u0627 \u06A9\u0627\u0646\u0627\u0644 \u0645\u0642\u0635\u062F \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
      }
      if (!pdfBase64) {
        return res.status(400).json({ success: false, error: "\u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0627\u06CC\u0644 PDF \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      }
      const rawCaption = typeof caption === "string" ? caption.trim() : "";
      if (rawCaption.length > 2048) {
        return res.status(400).json({ success: false, error: "\u0637\u0648\u0644 \u062A\u0648\u0636\u06CC\u062D\u0627\u062A \u0647\u0645\u0631\u0627\u0647 \u0641\u0627\u06CC\u0644 PDF \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 \u0627\u0633\u062A." });
      }
      const safeCaption = rawCaption.slice(0, 1024);
      const rawBaseName = import_path6.default.basename(String(filename || "invoice.pdf")).replace(/["\\/\r\n\x00-\x1f]/g, "_").trim();
      const cleanedName = (rawBaseName || "invoice.pdf").slice(0, 120);
      const safeFilename = cleanedName.toLowerCase().endsWith(".pdf") ? cleanedName : `${cleanedName}.pdf`;
      const cleanBase64 = String(pdfBase64).replace(/^data:[^,]*;base64,/i, "").trim();
      const pdfBuffer = Buffer.from(cleanBase64, "base64");
      if (pdfBuffer.length === 0) {
        return res.status(400).json({ success: false, error: "\u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0627\u06CC\u0644 PDF \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      }
      if (pdfBuffer.length > 25 * 1024 * 1024) {
        return res.status(413).json({ success: false, error: "\u062D\u062C\u0645 \u0641\u0627\u06CC\u0644 PDF \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 (\u06F2\u06F5 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A) \u0627\u0633\u062A." });
      }
      const fileBlob = new Blob([pdfBuffer], { type: "application/pdf" });
      const formData = new FormData();
      formData.append("chat_id", chatId);
      formData.append("document", fileBlob, safeFilename);
      if (safeCaption) {
        formData.append("caption", safeCaption);
        formData.append("parse_mode", "HTML");
      }
      let { ok, data } = await callTelegramApi("sendDocument", {
        token: botToken,
        apiUrl,
        proxyUrl,
        formData
      });
      if (!ok && data?.description && data.description.includes("can't parse entities")) {
        console.warn("[Telegram API] HTML entity parse error, retrying without parse_mode...");
        const fallbackFd = new FormData();
        fallbackFd.append("chat_id", chatId);
        fallbackFd.append("document", fileBlob, safeFilename);
        if (safeCaption) {
          fallbackFd.append("caption", safeCaption.replace(/<[^>]+>/g, "").slice(0, 1024));
        }
        const retryRes = await callTelegramApi("sendDocument", {
          token: botToken,
          apiUrl,
          proxyUrl,
          formData: fallbackFd
        });
        ok = retryRes.ok;
        data = retryRes.data;
      }
      if (!ok || !data.ok) {
        console.error("[Telegram API] sendDocument failed:", data);
        return res.status(400).json({
          success: false,
          error: data.description || "\u0627\u0631\u0633\u0627\u0644 \u0641\u0627\u06CC\u0644 PDF \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0628\u0627 \u062E\u0637\u0627 \u0645\u0648\u0627\u062C\u0647 \u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u062F\u0633\u062A\u0631\u0633\u06CC \u0631\u0628\u0627\u062A \u0628\u0647 \u0627\u06CC\u0646 \u0686\u062A \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F."
        });
      }
      return res.json({
        success: true,
        message: `\u0641\u0627\u06CC\u0644 PDF \xAB${safeFilename}\xBB \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F.`,
        result: data.result
      });
    } catch (err) {
      console.error("[Telegram API] send-pdf exception:", err);
      return res.status(500).json({
        success: false,
        error: "\u062E\u0637\u0627\u06CC \u0633\u0631\u0648\u0631 \u062F\u0631 \u0627\u0631\u0633\u0627\u0644 \u0641\u0627\u06CC\u0644 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645: " + (err?.message || "")
      });
    }
  });
  app2.post("/api/telegram/send-backup", requireAdmin2, async (req, res) => {
    const MAX_TELEGRAM_DOC_BYTES = 49 * 1024 * 1024;
    try {
      const { data: dbData } = await getLatestConvergedDatabase(true);
      const serverSettings = dbData?.settings || {};
      const botToken = sanitizeTelegramBotToken(
        req.body?.botToken || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || ""
      );
      const chatId = String(
        req.body?.chatId || serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || ""
      ).trim();
      const apiUrl = serverSettings?.telegramApiUrl;
      const proxyUrl = serverSettings?.telegramProxyUrl;
      const rawRequestedFilename = req.body?.filename;
      const hasSpecificFilename = rawRequestedFilename !== void 0 && rawRequestedFilename !== null && rawRequestedFilename !== "";
      let specificTarget = null;
      if (hasSpecificFilename) {
        specificTarget = resolveSafeBackupPath(rawRequestedFilename);
        if (!specificTarget) {
          return res.status(400).json({
            success: false,
            error: "\u0646\u0627\u0645 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A."
          });
        }
      }
      if (!botToken) {
        return res.status(400).json({
          success: false,
          error: "\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0633\u06CC\u0633\u062A\u0645 \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0627\u0628\u062A\u062F\u0627 \u062F\u0631 \u0628\u062E\u0634 \xAB\u062A\u0646\u0638\u06CC\u0645\u0627\u062A > \u062A\u0644\u06AF\u0631\u0627\u0645\xBB\u060C \u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u0631\u0627 \u0648\u0627\u0631\u062F \u0648 \u0630\u062E\u06CC\u0631\u0647 \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F."
        });
      }
      if (!chatId) {
        return res.status(400).json({
          success: false,
          error: "\u0634\u0646\u0627\u0633\u0647 \u0686\u062A \u06CC\u0627 \u06A9\u0627\u0646\u0627\u0644 \u062A\u0644\u06AF\u0631\u0627\u0645 (Chat ID) \u062F\u0631 \u0633\u06CC\u0633\u062A\u0645 \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0627\u0628\u062A\u062F\u0627 \u062F\u0631 \xAB\u062A\u0646\u0638\u06CC\u0645\u0627\u062A > \u062A\u0644\u06AF\u0631\u0627\u0645\xBB\u060C \u0686\u062A\u200C\u0622\u06CC\u062F\u06CC \u0631\u0627 \u062B\u0628\u062A \u0641\u0631\u0645\u0627\u06CC\u06CC\u062F."
        });
      }
      let rawDbPayload = null;
      let sourceLabel = "\u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0632\u0646\u062F\u0647 \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647";
      let sourceCreatedAt = (/* @__PURE__ */ new Date()).toISOString();
      if (specificTarget) {
        if (!import_fs7.default.existsSync(specificTarget.filePath)) {
          return res.status(404).json({
            success: false,
            error: "\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F."
          });
        }
        try {
          const raw = import_fs7.default.readFileSync(specificTarget.filePath, "utf-8");
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object") {
            const isEnvelope = Boolean(parsed.backupVersion && parsed.data && typeof parsed.data === "object" && !Array.isArray(parsed.data));
            rawDbPayload = isEnvelope ? parsed.data : parsed;
            if (isEnvelope && parsed.label) sourceLabel = String(parsed.label);
            if (isEnvelope && parsed.createdAt) sourceCreatedAt = String(parsed.createdAt);
          }
        } catch (e) {
          console.warn("[Telegram Backup] Failed reading archive file:", e);
          return res.status(500).json({
            success: false,
            error: "\u062E\u0637\u0627 \u062F\u0631 \u062E\u0648\u0627\u0646\u062F\u0646 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647."
          });
        }
      }
      if (!rawDbPayload) {
        rawDbPayload = dbData || await loadStateFromPostgres() || readDatabase();
      }
      const exportData = { ...rawDbPayload || {} };
      if (Array.isArray(exportData.users)) {
        exportData.users = ensureUsersPasswordsHashed(exportData.users).users;
      }
      let sqlScript = "";
      if (!specificTarget) {
        try {
          const liveDump = await exportLiveDatabaseDump();
          if (liveDump?.sql) {
            sqlScript = liveDump.sql;
          }
        } catch (dumpErr) {
          console.warn("[Telegram Backup] Live database dump failed; falling back to SQL generator:", dumpErr?.message || dumpErr);
        }
      }
      if (!sqlScript) {
        try {
          sqlScript = generatePostgresSqlDump(exportData);
        } catch (sqlGenErr) {
          console.warn("[Telegram Backup] SQL dump generator failed:", sqlGenErr?.message || sqlGenErr);
        }
      }
      const tehranNow = getTehranJalaliDateTime();
      const jalaliDate = tehranNow.dateOnly;
      const jalaliStr = jalaliDate.replace(/\//g, "-");
      const jalaliTime = tehranNow.time.slice(0, 5);
      const timeStr = jalaliTime.replace(":", "-");
      const stats = computeBackupStats(exportData);
      const safeLabel = escapeTelegramHtml(sourceLabel);
      const sendDocumentWithRetry = async (blob, filename, captionHtml) => {
        const fd = new FormData();
        fd.append("chat_id", chatId);
        fd.append("document", blob, filename);
        fd.append("caption", captionHtml);
        fd.append("parse_mode", "HTML");
        let resp = await callTelegramApi("sendDocument", {
          token: botToken,
          apiUrl,
          proxyUrl,
          formData: fd,
          timeoutMs: 6e4
        });
        if (!resp.ok && resp.data?.description && String(resp.data.description).includes("can't parse entities")) {
          const plainFd = new FormData();
          plainFd.append("chat_id", chatId);
          plainFd.append("document", blob, filename);
          plainFd.append("caption", captionHtml.replace(/<[^>]+>/g, ""));
          resp = await callTelegramApi("sendDocument", {
            token: botToken,
            apiUrl,
            proxyUrl,
            formData: plainFd,
            timeoutMs: 6e4
          });
        }
        return resp;
      };
      let sqlSent = false;
      let sqlError = "";
      let sqlResult = null;
      if (sqlScript) {
        const sqlFilename = `mana_db_backup_${jalaliStr}_${timeStr}.sql`;
        const sqlBuffer = Buffer.from(sqlScript, "utf-8");
        if (sqlBuffer.length > MAX_TELEGRAM_DOC_BYTES) {
          sqlError = "\u062D\u062C\u0645 \u0641\u0627\u06CC\u0644 SQL \u0628\u06CC\u0634\u062A\u0631 \u0627\u0632 \u0633\u0642\u0641 \u0645\u062C\u0627\u0632 \u062A\u0644\u06AF\u0631\u0627\u0645 (\u06F5\u06F0 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A) \u0627\u0633\u062A.";
        } else {
          const sqlBlob = new Blob([sqlBuffer], { type: "application/sql" });
          const sqlSizeKb = Math.max(1, Math.round(sqlBuffer.length / 1024));
          const sqlCaption = [
            "\u{1F5C4} <b>\u0646\u0633\u062E\u0647 \u0627\u0633\u06A9\u0631\u06CC\u067E\u062A SQL \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 (PostgreSQL - mana_db)</b>",
            `\u{1F3F7} <b>\u0645\u0646\u0628\u0639:</b> ${safeLabel}`,
            `\u{1F4C5} <b>\u062A\u0627\u0631\u06CC\u062E:</b> ${escapeTelegramHtml(jalaliDate)} \u0633\u0627\u0639\u062A ${escapeTelegramHtml(jalaliTime)}`,
            `\u{1F4CA} <b>\u0622\u0645\u0627\u0631:</b> ${stats.productsCount} \u06A9\u0627\u0644\u0627 | ${stats.invoicesCount} \u0641\u0627\u06A9\u062A\u0648\u0631 | ${stats.customersCount} \u0637\u0631\u0641\u200C\u062D\u0633\u0627\u0628 | ${stats.usersCount} \u06A9\u0627\u0631\u0628\u0631`,
            `\u{1F4BE} <b>\u062D\u062C\u0645 \u0641\u0627\u06CC\u0644:</b> ${sqlSizeKb} \u06A9\u06CC\u0644\u0648\u0628\u0627\u06CC\u062A (\u0641\u0631\u0645\u062A .sql)`
          ].join("\n");
          try {
            const sqlResp = await sendDocumentWithRetry(sqlBlob, sqlFilename, sqlCaption);
            if (sqlResp.ok && sqlResp.data?.ok) {
              sqlSent = true;
              sqlResult = sqlResp.data.result;
            } else {
              sqlError = formatTelegramErrorMessage(sqlResp.status, sqlResp.data?.description);
              console.error("[Telegram API] send-backup SQL failed:", sqlResp.data);
            }
          } catch (err) {
            sqlError = err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u0633\u0627\u0644 \u0641\u0627\u06CC\u0644 SQL \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645.";
            console.error("[Telegram API] send-backup SQL exception:", err);
          }
        }
      } else {
        sqlError = "\u0627\u0645\u06A9\u0627\u0646 \u062A\u0648\u0644\u06CC\u062F \u0627\u0633\u06A9\u0631\u06CC\u067E\u062A SQL \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0634\u062A.";
      }
      let jsonSent = false;
      let jsonError = "";
      let jsonResult = null;
      const backupEnvelope = {
        backupVersion: 1,
        createdAt: sourceCreatedAt,
        trigger: "manual",
        label: sourceLabel,
        checksum: computeChecksum(exportData),
        stats,
        data: exportData
      };
      const jsonBuffer = Buffer.from(JSON.stringify(backupEnvelope, null, 2), "utf-8");
      if (jsonBuffer.length > MAX_TELEGRAM_DOC_BYTES) {
        jsonError = "\u062D\u062C\u0645 \u0641\u0627\u06CC\u0644 JSON \u0628\u06CC\u0634\u062A\u0631 \u0627\u0632 \u0633\u0642\u0641 \u0645\u062C\u0627\u0632 \u062A\u0644\u06AF\u0631\u0627\u0645 (\u06F5\u06F0 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A) \u0627\u0633\u062A.";
      } else {
        const jsonFilename = `mana_db_backup_${jalaliStr}_${timeStr}.json`;
        const jsonBlob = new Blob([jsonBuffer], { type: "application/json" });
        const jsonSizeKb = Math.max(1, Math.round(jsonBuffer.length / 1024));
        const jsonCaption = [
          "\u{1F4E6} <b>\u0646\u0633\u062E\u0647 \u06A9\u0627\u0645\u0644 \u0648 \u0642\u0627\u0628\u0644 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0633\u0627\u0645\u0627\u0646\u0647 (\u0641\u0631\u0645\u062A JSON)</b>",
          `\u{1F3F7} <b>\u0645\u0646\u0628\u0639:</b> ${safeLabel}`,
          `\u{1F4C5} <b>\u062A\u0627\u0631\u06CC\u062E:</b> ${escapeTelegramHtml(jalaliDate)} \u0633\u0627\u0639\u062A ${escapeTelegramHtml(jalaliTime)}`,
          `\u{1F4CA} <b>\u0622\u0645\u0627\u0631:</b> ${stats.productsCount} \u06A9\u0627\u0644\u0627 | ${stats.invoicesCount} \u0641\u0627\u06A9\u062A\u0648\u0631 | ${stats.customersCount} \u0637\u0631\u0641\u200C\u062D\u0633\u0627\u0628 | ${stats.usersCount} \u06A9\u0627\u0631\u0628\u0631`,
          `\u{1F4BE} <b>\u062D\u062C\u0645 \u0641\u0627\u06CC\u0644:</b> ${jsonSizeKb} \u06A9\u06CC\u0644\u0648\u0628\u0627\u06CC\u062A (\u0634\u0627\u0645\u0644 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u06A9\u0627\u0645\u0644 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646)`,
          "\u{1F504} <i>\u0645\u0633\u062A\u0642\u06CC\u0645\u0627\u064B \u0627\u0632 \u0628\u062E\u0634 \xAB\u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u200C\u06AF\u06CC\u0631\u06CC > \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0648 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0627\u0632 \u0641\u0627\u06CC\u0644\xBB \u0642\u0627\u0628\u0644 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0627\u0633\u062A.</i>"
        ].join("\n");
        try {
          const jsonResp = await sendDocumentWithRetry(jsonBlob, jsonFilename, jsonCaption);
          if (jsonResp.ok && jsonResp.data?.ok) {
            jsonSent = true;
            jsonResult = jsonResp.data.result;
          } else {
            jsonError = formatTelegramErrorMessage(jsonResp.status, jsonResp.data?.description);
            console.error("[Telegram API] send-backup JSON failed:", jsonResp.data);
          }
        } catch (err) {
          jsonError = err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u0633\u0627\u0644 \u0641\u0627\u06CC\u0644 JSON \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645.";
          console.error("[Telegram API] send-backup JSON exception:", err);
        }
      }
      if (!sqlSent && !jsonSent) {
        return res.status(400).json({
          success: false,
          error: jsonError || sqlError || "\u0627\u0631\u0633\u0627\u0644 \u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0628\u0627 \u062E\u0637\u0627 \u0645\u0648\u0627\u062C\u0647 \u0634\u062F.",
          sqlError,
          jsonError
        });
      }
      const message = sqlSent && jsonSent ? "\u0646\u0633\u062E\u0647\u200C\u0647\u0627\u06CC \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u067E\u0627\u06CC\u06AF\u0627\u0647\u200C\u062F\u0627\u062F\u0647 (\u0647\u0631 \u062F\u0648 \u0641\u0627\u06CC\u0644 SQL \u0648 JSON \u0642\u0627\u0628\u0644 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC) \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F\u0646\u062F." : jsonSent ? `\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 JSON \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F (\u0627\u0631\u0633\u0627\u0644 SQL \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F: ${sqlError}).` : `\u0641\u0627\u06CC\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 SQL \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F (\u0627\u0631\u0633\u0627\u0644 JSON \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F: ${jsonError}).`;
      return res.json({
        success: true,
        message,
        sqlSent,
        jsonSent,
        sqlError: sqlSent ? void 0 : sqlError,
        jsonError: jsonSent ? void 0 : jsonError,
        result: sqlResult || jsonResult,
        jsonResult
      });
    } catch (err) {
      console.error("[Telegram API] send-backup exception:", err);
      return res.status(500).json({
        success: false,
        error: "\u062E\u0637\u0627\u06CC \u0633\u0631\u0648\u0631 \u062F\u0631 \u0627\u0631\u0633\u0627\u0644 \u0646\u0633\u062E\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645: " + (err?.message || "")
      });
    }
  });
}

// server/services/aiVoiceService.ts
var import_child_process = require("child_process");
var import_fs8 = __toESM(require("fs"), 1);
var import_os = __toESM(require("os"), 1);
var import_path7 = __toESM(require("path"), 1);
var import_util = require("util");
var import_genai = require("@google/genai");
var execFileAsync = (0, import_util.promisify)(import_child_process.execFile);
var GEMINI_DEFAULT_EXTRACTION_MODEL = "gemini-4-hydrogen";
var GEMINI_TRANSCRIPTION_MODEL = "gemini-3.5-transcribe";
var MAX_VOICE_AUDIO_BYTES = 15 * 1024 * 1024;
var MAX_INVOICE_MEDIA_BYTES = 10 * 1024 * 1024;
var VOICE_DEDUP_TTL_MS = 10 * 60 * 1e3;
var recentAiVoiceLogs = [];
var processedTelegramUpdates = /* @__PURE__ */ new Map();
function recordAiVoiceLog(entry) {
  recentAiVoiceLogs.unshift({
    id: `vlog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    ...entry
  });
  if (recentAiVoiceLogs.length > 25) {
    recentAiVoiceLogs.length = 25;
  }
}
function getRecentAiVoiceLogs(limit = 10) {
  return recentAiVoiceLogs.slice(0, limit);
}
function isDuplicateTelegramVoiceUpdate(key) {
  const now = Date.now();
  if (processedTelegramUpdates.size > 500) {
    for (const [k, ts] of processedTelegramUpdates.entries()) {
      if (now - ts > VOICE_DEDUP_TTL_MS) {
        processedTelegramUpdates.delete(k);
      }
    }
  }
  const existing = processedTelegramUpdates.get(key);
  if (existing && now - existing < VOICE_DEDUP_TTL_MS) {
    return true;
  }
  processedTelegramUpdates.set(key, now);
  return false;
}
function createGeminiClient(apiKey) {
  return new import_genai.GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build"
      }
    }
  });
}
function createGeminiAudioClient(apiKey) {
  return new import_genai.GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build"
      }
    }
  });
}
function resolveGeminiExtractionModel(rawModel) {
  const cleaned = String(rawModel || "").trim();
  if (!cleaned) return GEMINI_DEFAULT_EXTRACTION_MODEL;
  const lower = cleaned.toLowerCase();
  if (lower.startsWith("gemini-1.") || lower.startsWith("gemini-2.0") || lower === "gemini-2.5-flash" || lower === "gemini-pro" || lower === "gemini-flash") {
    return GEMINI_DEFAULT_EXTRACTION_MODEL;
  }
  return cleaned;
}
function supportsThinkingConfig(modelName) {
  const lower = modelName.toLowerCase();
  return lower.startsWith("gemini-4") || lower.startsWith("gemini-3");
}
function formatAiErrorPersian(err) {
  const status = err?.status || err?.statusCode || err?.code;
  const rawMsg = String(err?.message || err || "");
  const lower = rawMsg.toLowerCase();
  if (status === 401 || lower.includes("api key not valid") || lower.includes("invalid api key") || lower.includes("unauthorized")) {
    return "\u06A9\u0644\u06CC\u062F API \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u06A9\u0644\u06CC\u062F \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u0648 \u0645\u062C\u062F\u062F\u0627\u064B \u0630\u062E\u06CC\u0631\u0647 \u06A9\u0646\u06CC\u062F.";
  }
  if (status === 403 || lower.includes("permission") || lower.includes("forbidden")) {
    return "\u062F\u0633\u062A\u0631\u0633\u06CC \u06A9\u0644\u06CC\u062F API \u0628\u0647 \u0627\u06CC\u0646 \u0645\u062F\u0644 \u06CC\u0627 \u0633\u0631\u0648\u06CC\u0633 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A (\u062E\u0637\u0627\u06CC \u06F4\u06F0\u06F3).";
  }
  if (status === 404 || lower.includes("not found")) {
    return "\u0645\u062F\u0644 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0645\u062F\u0644 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC gemini-4-hydrogen \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.";
  }
  if (status === 429 || lower.includes("quota") || lower.includes("rate limit") || lower.includes("resource_exhausted")) {
    return "\u0633\u0642\u0641 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0644\u062D\u0638\u0647\u200C\u0627\u06CC \u06CC\u0627 \u0633\u0647\u0645\u06CC\u0647 API \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062A\u06A9\u0645\u06CC\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0686\u0646\u062F \u0644\u062D\u0638\u0647 \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F.";
  }
  if (lower.includes("timeout") || lower.includes("aborted") || lower.includes("etimedout")) {
    return "\u0632\u0645\u0627\u0646 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u0633\u062E \u0627\u0632 \u0633\u0631\u0648\u0631 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0628\u0647 \u067E\u0627\u06CC\u0627\u0646 \u0631\u0633\u06CC\u062F. \u0644\u0637\u0641\u0627\u064B \u0627\u062A\u0635\u0627\u0644 \u0627\u06CC\u0646\u062A\u0631\u0646\u062A \u0633\u0631\u0648\u0631 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.";
  }
  if (lower.includes("fetch failed") || lower.includes("econnrefused") || lower.includes("enotfound")) {
    return "\u0627\u0645\u06A9\u0627\u0646 \u0628\u0631\u0642\u0631\u0627\u0631\u06CC \u0627\u0631\u062A\u0628\u0627\u0637 \u0634\u0628\u06A9\u0647 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F (\u0628\u0631\u0631\u0633\u06CC DNS \u06CC\u0627 \u067E\u0631\u0648\u06A9\u0633\u06CC \u0633\u0631\u0648\u0631).";
  }
  return rawMsg || "\u062E\u0637\u0627\u06CC \u063A\u06CC\u0631\u0645\u0646\u062A\u0638\u0631\u0647 \u062F\u0631 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC.";
}
async function withAiRetry(operation, maxRetries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      const status = err?.status || err?.statusCode;
      const msg = String(err?.message || "").toLowerCase();
      const isTransient = status === 429 || status === 500 || status === 502 || status === 503 || status === 504 || msg.includes("rate") || msg.includes("overloaded") || msg.includes("unavailable") || msg.includes("timeout") || msg.includes("econnreset");
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      const backoffMs = 600 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
  throw lastError;
}
function toAsciiDigits(input) {
  return String(input || "").replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));
}
function normalizePersianForMatch(text) {
  return toAsciiDigits(String(text || "")).replace(/[يیى]/g, "\u06CC").replace(/[كک]/g, "\u06A9").replace(/[ةۀ]/g, "\u0647").replace(/[أإآ]/g, "\u0627").replace(/[\u064B-\u065F\u0670\u200C]/g, " ").replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, " ").toLowerCase().replace(/\s+/g, " ").trim();
}
function normalizeUnitPersian(unit) {
  const norm = normalizePersianForMatch(unit || "");
  if (!norm) return "\u0639\u062F\u062F";
  if (["\u0639\u062F\u062F", "\u062F\u0648\u0646\u0647", "\u062F\u0627\u0646\u0647", "\u062A\u0639\u062F\u0627\u062F", "\u062A\u0627"].includes(norm)) return "\u0639\u062F\u062F";
  if (["\u067E\u0627\u06A9\u062A", "\u06A9\u06CC\u0633\u0647", "\u06AF\u0648\u0646\u06CC"].includes(norm)) return norm === "\u06AF\u0648\u0646\u06CC" ? "\u06AF\u0648\u0646\u06CC" : norm;
  if (["\u06A9\u06CC\u0644\u0648", "\u06A9\u06CC\u0644\u0648\u06AF\u0631\u0645", "\u06A9\u06AF", "kg"].includes(norm)) return "\u06A9\u06CC\u0644\u0648\u06AF\u0631\u0645";
  if (["\u06AF\u0631\u0645", "gr", "g"].includes(norm)) return "\u06AF\u0631\u0645";
  if (["\u062A\u0646", "ton"].includes(norm)) return "\u062A\u0646";
  if (["\u0645\u062A\u0631", "\u0645\u062A\u0631\u0645\u0631\u0628\u0639", "\u0645\u062A\u0631 \u0645\u0631\u0628\u0639", "m"].includes(norm)) return norm.includes("\u0645\u0631\u0628\u0639") ? "\u0645\u062A\u0631 \u0645\u0631\u0628\u0639" : "\u0645\u062A\u0631";
  if (["\u0634\u0627\u062E\u0647", "\u0628\u0646\u062F\u06CC\u0644", "\u0631\u0648\u0644", "\u062D\u0644\u0642\u0647", "\u06A9\u0627\u0631\u062A\u0646", "\u0628\u0633\u062A\u0647", "\u062C\u0639\u0628\u0647", "\u0644\u06CC\u062A\u0631", "\u06AF\u0627\u0644\u0646", "\u0633\u0637\u0644", "\u0648\u0631\u0642", "\u062A\u062E\u062A\u0647", "\u062C\u0641\u062A", "\u062F\u0633\u062A", "\u0633\u062A"].includes(norm)) {
    return norm;
  }
  return String(unit || "\u0639\u062F\u062F").trim();
}
function scoreProductSimilarity(queryRaw, product) {
  const query = normalizePersianForMatch(queryRaw);
  if (!query) return 0;
  const prodName = normalizePersianForMatch(product?.name || "");
  const prodCode = normalizePersianForMatch(product?.code || "");
  const prodCat = normalizePersianForMatch(product?.category || "");
  if (prodCode && (query === prodCode || query.includes(prodCode))) return 1;
  if (prodName && query === prodName) return 1;
  if (prodName && (prodName.includes(query) || query.includes(prodName))) {
    const ratio = Math.min(query.length, prodName.length) / Math.max(query.length, prodName.length);
    return 0.72 + ratio * 0.25;
  }
  const queryTokens = query.split(" ").filter((t) => t.length >= 2);
  const nameTokens = prodName.split(" ").filter((t) => t.length >= 2);
  if (queryTokens.length === 0 || nameTokens.length === 0) return 0;
  let matchedTokens = 0;
  for (const qt of queryTokens) {
    if (nameTokens.some((nt) => nt === qt || nt.includes(qt) || qt.includes(nt))) {
      matchedTokens += 1;
    } else if (prodCat && prodCat.includes(qt)) {
      matchedTokens += 0.35;
    }
  }
  const precision = matchedTokens / queryTokens.length;
  const recall = matchedTokens / nameTokens.length;
  if (precision + recall === 0) return 0;
  return 2 * precision * recall / (precision + recall);
}
function rankProductsForTranscript(transcript, existingProducts, limit = 120) {
  const all = Array.isArray(existingProducts) ? existingProducts.filter((p) => p && p.id && p.name) : [];
  if (all.length <= limit) return all;
  const normTranscript = normalizePersianForMatch(transcript);
  if (!normTranscript) return all.slice(0, limit);
  const transcriptTokens = new Set(normTranscript.split(" ").filter((t) => t.length >= 2));
  const scored = all.map((p, idx) => {
    const pName = normalizePersianForMatch(p.name);
    const pCode = normalizePersianForMatch(p.code || "");
    let score = 0;
    if (pCode && normTranscript.includes(pCode)) score += 10;
    if (pName && normTranscript.includes(pName)) score += 8;
    const pTokens = pName.split(" ").filter((t) => t.length >= 2);
    for (const pt of pTokens) {
      if (transcriptTokens.has(pt)) {
        score += 2.5;
      } else {
        for (const tt of transcriptTokens) {
          if (tt.length >= 3 && (pt.includes(tt) || tt.includes(pt))) {
            score += 1;
            break;
          }
        }
      }
    }
    return { p, score, idx };
  });
  scored.sort((a, b) => b.score !== a.score ? b.score - a.score : a.idx - b.idx);
  return scored.slice(0, limit).map((s) => s.p);
}
function matchItemToCatalogProduct(item, existingProducts, autoMatchEnabled) {
  if (!autoMatchEnabled || !Array.isArray(existingProducts) || existingProducts.length === 0) {
    return { product: null, confidence: "unmatched" };
  }
  if (item.matchedProductId) {
    const byId = existingProducts.find((p) => p && p.id === item.matchedProductId);
    if (byId) return { product: byId, confidence: "exact" };
  }
  const rawName = String(item.productName || "").trim();
  if (!rawName) return { product: null, confidence: "unmatched" };
  const normName = normalizePersianForMatch(rawName);
  const exact = existingProducts.find(
    (p) => p && (normalizePersianForMatch(p.name) === normName || p.code && normalizePersianForMatch(p.code) === normName)
  );
  if (exact) return { product: exact, confidence: "exact" };
  let bestProduct = null;
  let bestScore = 0;
  for (const p of existingProducts) {
    const score = scoreProductSimilarity(rawName, p);
    if (score > bestScore) {
      bestScore = score;
      bestProduct = p;
    }
  }
  if (bestProduct && bestScore >= 0.62) {
    return { product: bestProduct, confidence: bestScore >= 0.9 ? "exact" : "fuzzy" };
  }
  return { product: null, confidence: "unmatched" };
}
function getAudioFilenameForMime(mimeType) {
  const lower = String(mimeType || "audio/ogg").toLowerCase();
  if (lower.includes("mpeg") || lower.includes("mp3")) return "voice.mp3";
  if (lower.includes("wav")) return "voice.wav";
  if (lower.includes("mp4") || lower.includes("m4a") || lower.includes("aac")) return "voice.m4a";
  if (lower.includes("webm")) return "voice.webm";
  if (lower.includes("flac")) return "voice.flac";
  return "voice.ogg";
}
async function convertAudioBufferToMp3(audioBuffer, mimeType) {
  const lower = String(mimeType || "audio/ogg").toLowerCase();
  if (lower.includes("mpeg") || lower.includes("mp3")) {
    return { buffer: audioBuffer, mimeType: "audio/mp3", format: "mp3" };
  }
  if (lower.includes("wav")) {
    return { buffer: audioBuffer, mimeType: "audio/wav", format: "wav" };
  }
  const inputExt = getAudioFilenameForMime(lower).split(".").pop() || "ogg";
  const tempToken = `voice_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const tmpIn = import_path7.default.join(import_os.default.tmpdir(), `${tempToken}.${inputExt}`);
  const tmpOut = import_path7.default.join(import_os.default.tmpdir(), `${tempToken}.mp3`);
  try {
    await import_fs8.default.promises.writeFile(tmpIn, audioBuffer);
    await execFileAsync("ffmpeg", [
      "-y",
      "-i",
      tmpIn,
      "-vn",
      "-ar",
      "16000",
      "-ac",
      "1",
      "-b:a",
      "64k",
      "-f",
      "mp3",
      tmpOut
    ], { timeout: 15e3 });
    const mp3Buffer = await import_fs8.default.promises.readFile(tmpOut);
    if (mp3Buffer.length > 0) {
      return { buffer: mp3Buffer, mimeType: "audio/mp3", format: "mp3" };
    }
  } catch (ffmpegErr) {
    console.warn("[AI Voice] ffmpeg mp3 transcode fallback to original buffer:", ffmpegErr?.message);
  } finally {
    import_fs8.default.promises.unlink(tmpIn).catch(() => {
    });
    import_fs8.default.promises.unlink(tmpOut).catch(() => {
    });
  }
  const fallbackFormat = lower.includes("m4a") || lower.includes("mp4") ? "m4a" : lower.includes("webm") ? "webm" : lower.includes("flac") ? "flac" : "ogg";
  const cleanFallbackMime = String(mimeType || "audio/ogg").split(";")[0].trim() || "audio/ogg";
  return { buffer: audioBuffer, mimeType: cleanFallbackMime, format: fallbackFormat };
}
function extractInteractionOutputText(interaction) {
  const direct = String(interaction?.output_text || "").trim();
  if (direct) return direct;
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  const collected = [];
  for (const step of steps) {
    if (!step) continue;
    if (typeof step.text === "string" && step.text.trim()) {
      collected.push(step.text.trim());
    }
    const contentList = Array.isArray(step.content) ? step.content : [];
    for (const part of contentList) {
      if (part && part.type === "text" && typeof part.text === "string" && part.text.trim()) {
        collected.push(part.text.trim());
      }
    }
  }
  return collected.join("\n").trim();
}
async function transcribeAudioWithGemini(audioBase64, audioMimeType, apiKey, customPrompt) {
  const transcribePrompt = [
    "\u0645\u062A\u0646 \u0627\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u0635\u0648\u062A\u06CC \u0641\u0627\u0631\u0633\u06CC \u06A9\u0627\u0631\u06AF\u0627\u0647\u06CC/\u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631\u06CC \u0631\u0627 \u0628\u0627 \u062F\u0642\u062A \u0628\u0627\u0644\u0627 \u0648 \u062F\u0642\u06CC\u0642\u0627\u064B \u0645\u0637\u0627\u0628\u0642 \u06AF\u0641\u062A\u0627\u0631 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u06A9\u0646.",
    "\u0646\u0627\u0645 \u06A9\u0627\u0644\u0627\u0647\u0627\u060C \u0627\u0639\u062F\u0627\u062F\u060C \u0633\u0627\u06CC\u0632\u0647\u0627\u060C \u0642\u06CC\u0645\u062A\u200C\u0647\u0627 \u0648 \u0648\u0627\u062D\u062F\u0647\u0627 (\u067E\u0627\u06A9\u062A\u060C \u06A9\u06CC\u0633\u0647\u060C \u0634\u0627\u062E\u0647\u060C \u0645\u062A\u0631\u060C \u06A9\u06CC\u0644\u0648\u060C \u0639\u062F\u062F \u0648...) \u0631\u0627 \u0628\u0627 \u062F\u0642\u062A \u06A9\u0627\u0645\u0644 \u0628\u0646\u0648\u06CC\u0633. \u0641\u0642\u0637 \u0645\u062A\u0646 \u0631\u0648\u0646\u0648\u06CC\u0633\u06CC\u200C\u0634\u062F\u0647 \u0631\u0627 \u0628\u0631\u06AF\u0631\u062F\u0627\u0646.",
    customPrompt ? `\u0631\u0627\u0647\u0646\u0645\u0627\u06CC \u0627\u0635\u0637\u0644\u0627\u062D\u0627\u062A \u06A9\u0627\u0631\u06AF\u0627\u0647: ${customPrompt}` : ""
  ].filter(Boolean).join("\n");
  let lastError = "";
  let hadCompletedResponse = false;
  const audioAi = createGeminiAudioClient(apiKey);
  try {
    const interaction = await withAiRetry(
      () => audioAi.interactions.create({
        model: GEMINI_TRANSCRIPTION_MODEL,
        input: [
          { type: "audio", data: audioBase64, mime_type: audioMimeType },
          { type: "text", text: transcribePrompt }
        ],
        store: false
      }),
      1
    );
    hadCompletedResponse = true;
    const text = extractInteractionOutputText(interaction);
    if (text) {
      return { transcript: text, modelUsed: GEMINI_TRANSCRIPTION_MODEL };
    }
  } catch (err) {
    lastError = String(err?.message || err || "");
    console.warn(`[AI Voice] ${GEMINI_TRANSCRIPTION_MODEL} failed:`, lastError);
  }
  const ai = createGeminiClient(apiKey);
  for (const fallbackModel of ["gemini-helium", "gemini-4-hydrogen"]) {
    try {
      const interaction = await withAiRetry(
        () => ai.interactions.create({
          model: fallbackModel,
          input: [
            { type: "audio", data: audioBase64, mime_type: audioMimeType },
            { type: "text", text: transcribePrompt }
          ],
          ...supportsThinkingConfig(fallbackModel) ? { generation_config: { thinking_level: "low" } } : {},
          store: false
        }),
        1
      );
      hadCompletedResponse = true;
      const text = extractInteractionOutputText(interaction);
      if (text && !/^(no[_\s-]*speech|empty|none|صدا(یی)?\s*(نیست|تشخیص داده نشد))$/i.test(text)) {
        return { transcript: text, modelUsed: fallbackModel };
      }
    } catch (err) {
      lastError = String(err?.message || err || "");
      console.warn(`[AI Voice] ${fallbackModel} transcription fallback failed:`, lastError);
    }
  }
  return {
    transcript: "",
    modelUsed: "",
    lastError,
    noSpeechDetected: hadCompletedResponse && !lastError
  };
}
function parseJsonSafely(rawText) {
  const cleaned = String(rawText || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
    }
    throw new Error("\u067E\u0627\u0633\u062E \u0633\u0627\u062E\u062A\u0627\u0631\u06CC\u0627\u0641\u062A\u0647 \u0645\u0639\u062A\u0628\u0631 \u0627\u0632 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
  }
}
function parseAllowedChatIds(raw) {
  const set = /* @__PURE__ */ new Set();
  if (!raw) return set;
  String(raw).replace(/\u2212/g, "-").split(/[\s,،;\n]+/).map((s) => toAsciiDigits(s).trim().toLowerCase()).filter(Boolean).forEach((id) => set.add(id));
  return set;
}
var VOICE_EXTRACTION_INTERACTION_SCHEMA = {
  type: "object",
  properties: {
    transcript: {
      type: "string",
      description: "\u0645\u062A\u0646 \u062F\u0642\u06CC\u0642 \u0648 \u06A9\u0627\u0645\u0644 \u0641\u0627\u0631\u0633\u06CC \u0634\u0646\u06CC\u062F\u0647\u200C\u0634\u062F\u0647 \u06CC\u0627 \u062F\u0631\u06CC\u0627\u0641\u062A\u200C\u0634\u062F\u0647"
    },
    supplierName: {
      type: "string",
      description: "\u0646\u0627\u0645 \u062A\u0627\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647\u060C \u0641\u0631\u0648\u0634\u0646\u062F\u0647\u060C \u0631\u0627\u0646\u0646\u062F\u0647 \u06CC\u0627 \u06A9\u0627\u0631\u06AF\u0627\u0647 \u0645\u0628\u062F\u0623 \u062F\u0631 \u0635\u0648\u0631\u062A \u0630\u06A9\u0631 \u0634\u062F\u0646\u061B \u062F\u0631 \u063A\u06CC\u0631 \u0627\u06CC\u0646 \u0635\u0648\u0631\u062A \u0631\u0634\u062A\u0647 \u062E\u0627\u0644\u06CC"
    },
    items: {
      type: "array",
      description: "\u0644\u06CC\u0633\u062A \u0627\u0642\u0644\u0627\u0645 \u06A9\u0627\u0644\u0627\u06CC \u0648\u0631\u0648\u062F\u06CC \u0628\u0647 \u0627\u0646\u0628\u0627\u0631 \u06CC\u0627 \u06A9\u0627\u0631\u06AF\u0627\u0647",
      items: {
        type: "object",
        properties: {
          productName: {
            type: "string",
            description: "\u0646\u0627\u0645 \u06A9\u0627\u0645\u0644 \u0648 \u062F\u0642\u06CC\u0642 \u06A9\u0627\u0644\u0627 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC"
          },
          quantity: {
            type: "number",
            description: "\u062A\u0639\u062F\u0627\u062F \u06CC\u0627 \u0645\u0642\u062F\u0627\u0631 \u0639\u062F\u062F\u06CC \u06A9\u0627\u0644\u0627 (\u0628\u0632\u0631\u06AF\u062A\u0631 \u0627\u0632 \u0635\u0641\u0631)"
          },
          unit: {
            type: "string",
            description: "\u0648\u0627\u062D\u062F \u0634\u0645\u0627\u0631\u0634 \u06A9\u0627\u0644\u0627 \u0645\u0627\u0646\u0646\u062F \u0639\u062F\u062F\u060C \u067E\u0627\u06A9\u062A\u060C \u06A9\u06CC\u0633\u0647\u060C \u0634\u0627\u062E\u0647\u060C \u0645\u062A\u0631\u060C \u06A9\u06CC\u0644\u0648\u06AF\u0631\u0645\u060C \u06A9\u0627\u0631\u062A\u0646\u060C \u062A\u0646"
          },
          unitPrice: {
            type: "number",
            description: "\u0642\u06CC\u0645\u062A \u062E\u0631\u06CC\u062F \u0648\u0627\u062D\u062F \u0628\u0647 \u0639\u062F\u062F \u062F\u0631 \u0635\u0648\u0631\u062A \u0630\u06A9\u0631 \u0634\u062F\u0646 \u062F\u0631 \u067E\u06CC\u0627\u0645 \u06CC\u0627 \u0648\u06CC\u0633\u061B \u0648\u06AF\u0631\u0646\u0647 \u06F0"
          },
          category: {
            type: "string",
            description: "\u062F\u0633\u062A\u0647\u200C\u0628\u0646\u062F\u06CC \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC \u06A9\u0627\u0644\u0627 \u062F\u0631 \u0635\u0648\u0631\u062A \u0630\u06A9\u0631 \u0634\u062F\u0646 \u06CC\u0627 \u0642\u0627\u0628\u0644 \u062A\u0634\u062E\u06CC\u0635 \u0628\u0648\u062F\u0646\u061B \u0648\u06AF\u0631\u0646\u0647 \u0631\u0634\u062A\u0647 \u062E\u0627\u0644\u06CC"
          },
          matchedProductId: {
            type: "string",
            description: "\u0634\u0646\u0627\u0633\u0647 \u062F\u0642\u06CC\u0642 id \u06A9\u0627\u0644\u0627 \u0627\u0632 \u0644\u06CC\u0633\u062A \u0645\u0631\u062C\u0639 \u0627\u0646\u0628\u0627\u0631 \u062F\u0631 \u0635\u0648\u0631\u062A \u062A\u0637\u0628\u06CC\u0642 \u0642\u0637\u0639\u06CC \u06CC\u0627 \u0628\u0633\u06CC\u0627\u0631 \u0646\u0632\u062F\u06CC\u06A9\u061B \u062F\u0631 \u063A\u06CC\u0631 \u0627\u06CC\u0646 \u0635\u0648\u0631\u062A \u0631\u0634\u062A\u0647 \u062E\u0627\u0644\u06CC"
          },
          notes: {
            type: "string",
            description: "\u062A\u0648\u0636\u06CC\u062D\u0627\u062A \u062A\u06A9\u0645\u06CC\u0644\u06CC\u060C \u0628\u0631\u0646\u062F\u060C \u0633\u0627\u06CC\u0632 \u06CC\u0627 \u0648\u0636\u0639\u06CC\u062A \u0628\u0633\u062A\u0647\u200C\u0628\u0646\u062F\u06CC \u062F\u0631 \u0635\u0648\u0631\u062A \u0630\u06A9\u0631 \u0634\u062F\u0646"
          }
        },
        required: ["productName", "quantity", "unit"]
      }
    }
  },
  required: ["transcript", "items"]
};
var PLATE_ALLOWED_LETTERS = /* @__PURE__ */ new Set([
  "\u0639",
  "\u0628",
  "\u062C",
  "\u062F",
  "\u0633",
  "\u0635",
  "\u0637",
  "\u0642",
  "\u0644",
  "\u0645",
  "\u0646",
  "\u0648",
  "\u0647\u0640",
  "\u0647",
  "\u06CC",
  "\u062A",
  "\u0627\u0644\u0641",
  "\u067E",
  "\u062B",
  "\u0632",
  "\u0634",
  "\u0641",
  "\u06A9",
  "\u06AF",
  "D",
  "S"
]);
var PLATE_ALLOWED_VEHICLE_TYPES = [
  "\u0648\u0627\u0646\u062A \u0646\u06CC\u0633\u0627\u0646",
  "\u062E\u0627\u0648\u0631 / \u0627\u06CC\u0633\u0648\u0632\u0648",
  "\u0648\u0627\u0646\u062A \u067E\u0631\u0627\u06CC\u062F",
  "\u0648\u0627\u0646\u062A \u0622\u0631\u06CC\u0633\u0627\u0646",
  "\u0648\u0627\u0646\u062A \u0645\u0632\u062F\u0627 / \u067E\u06CC\u06A9\u0627\u0646",
  "\u06A9\u0627\u0645\u06CC\u0648\u0646 \u06F6 \u0686\u0631\u062E (\u062A\u06A9)",
  "\u06A9\u0627\u0645\u06CC\u0648\u0646 \u06F1\u06F0 \u0686\u0631\u062E (\u062C\u0641\u062A)",
  "\u062A\u0631\u06CC\u0644\u06CC / \u06A9\u0641\u06CC",
  "\u0633\u0648\u0627\u0631\u06CC \u0634\u062E\u0635\u06CC \u0645\u0634\u062A\u0631\u06CC",
  "\u067E\u06CC\u06A9 \u0645\u0648\u062A\u0648\u0631\u06CC",
  "\u0633\u0627\u06CC\u0631 / \u062F\u0633\u062A\u06CC"
];
var PLATE_OCR_JSON_SCHEMA = {
  type: "object",
  properties: {
    detected: {
      type: "boolean",
      description: "Whether an Iranian vehicle license plate was clearly found in the image"
    },
    part1: {
      type: "string",
      description: 'First 2 digits on the left side of the Iranian plate (ASCII digits only, e.g. "24")'
    },
    letter: {
      type: "string",
      description: 'Middle Persian letter on the plate (e.g. "\u0639", "\u0628", "\u062C", "\u062F", "\u0633", "\u0635", "\u0637", "\u0642", "\u0644", "\u0645", "\u0646", "\u0648", "\u0647\u0640", "\u06CC", "\u062A", "\u0627\u0644\u0641")'
    },
    part2: {
      type: "string",
      description: 'Three middle digits on the plate (ASCII digits only, e.g. "567")'
    },
    iranCode: {
      type: "string",
      description: 'Right-side 2-digit city code under IRAN (ASCII digits only, e.g. "68")'
    },
    vehicleType: {
      type: "string",
      description: "Approximate vehicle type in Persian if visible (prefer one of: \u0648\u0627\u0646\u062A \u0646\u06CC\u0633\u0627\u0646, \u062E\u0627\u0648\u0631 / \u0627\u06CC\u0633\u0648\u0632\u0648, \u0648\u0627\u0646\u062A \u067E\u0631\u0627\u06CC\u062F, \u0648\u0627\u0646\u062A \u0622\u0631\u06CC\u0633\u0627\u0646, \u0648\u0627\u0646\u062A \u0645\u0632\u062F\u0627 / \u067E\u06CC\u06A9\u0627\u0646, \u06A9\u0627\u0645\u06CC\u0648\u0646 \u06F6 \u0686\u0631\u062E (\u062A\u06A9), \u06A9\u0627\u0645\u06CC\u0648\u0646 \u06F1\u06F0 \u0686\u0631\u062E (\u062C\u0641\u062A), \u062A\u0631\u06CC\u0644\u06CC / \u06A9\u0641\u06CC, \u0633\u0648\u0627\u0631\u06CC \u0634\u062E\u0635\u06CC \u0645\u0634\u062A\u0631\u06CC, \u067E\u06CC\u06A9 \u0645\u0648\u062A\u0648\u0631\u06CC, \u0633\u0627\u06CC\u0631 / \u062F\u0633\u062A\u06CC), otherwise empty string"
    },
    colorDesc: {
      type: "string",
      description: "Approximate vehicle color in Persian if clearly visible (e.g. \u0622\u0628\u06CC, \u0633\u0641\u06CC\u062F, \u0645\u0634\u06A9\u06CC, \u0646\u0642\u0631\u0647\u200C\u0627\u06CC, \u06A9\u0631\u0645, \u0632\u0631\u062F, \u0642\u0631\u0645\u0632), otherwise empty string"
    },
    confidence: {
      type: "string",
      enum: ["high", "medium", "low"],
      description: "Confidence in the extracted plate digits and letter"
    }
  },
  required: ["detected", "part1", "letter", "part2", "iranCode", "vehicleType", "colorDesc", "confidence"]
};
function toPersianPlateDigits(input) {
  const persianMap = ["\u06F0", "\u06F1", "\u06F2", "\u06F3", "\u06F4", "\u06F5", "\u06F6", "\u06F7", "\u06F8", "\u06F9"];
  return String(input || "").replace(/[0-9]/g, (d) => persianMap[Number(d)]);
}
function normalizeIranPlateLetter(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (trimmed === "\u0647" || trimmed === "\u0647\u0640" || trimmed === "\u06BE") return "\u0647\u0640";
  if (trimmed === "\u0627" || trimmed === "\u0622" || trimmed === "\u0627\u0644\u0641") return "\u0627\u0644\u0641";
  if (trimmed === "\u064A") return "\u06CC";
  if (trimmed === "\u0643") return "\u06A9";
  if (PLATE_ALLOWED_LETTERS.has(trimmed)) return trimmed;
  return trimmed.slice(0, 3);
}
async function processVoiceWithAI(options, settings, existingProducts) {
  const startedAt = Date.now();
  const provider = settings?.aiProvider || "gemini";
  const apiKey = String(settings?.aiApiKey || (provider === "gemini" ? process.env.GEMINI_API_KEY : "") || "").trim();
  const baseUrl = String(settings?.aiBaseUrl || "").trim();
  const autoMatchEnabled = settings?.aiVoiceAutoMatchProducts !== false;
  const customPrompt = String(settings?.aiCustomPrompt || "").trim();
  const captionHint = String(options.captionHint || "").trim();
  const buildExtractionInstruction = (rankedProducts) => {
    const compactCatalog = autoMatchEnabled ? rankedProducts.map((p) => ({
      id: p.id,
      name: p.name,
      code: p.code || "",
      unit: p.unit || "\u0639\u062F\u062F",
      category: p.category || ""
    })) : [];
    return [
      "\u062A\u0648 \u062F\u0633\u062A\u06CC\u0627\u0631 \u062F\u0642\u06CC\u0642 \u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631\u06CC \u0648 \u062B\u0628\u062A \u062D\u0648\u0627\u0644\u0647 \u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627 \u062F\u0631 \u06A9\u0627\u0631\u06AF\u0627\u0647 \u0648 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0628\u0647 \u0632\u0628\u0627\u0646 \u0641\u0627\u0631\u0633\u06CC \u0647\u0633\u062A\u06CC.",
      "\u0627\u0632 \u0645\u062A\u0646 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC\u200C\u0634\u062F\u0647 (\u0648\u06CC\u0633 \u06CC\u0627 \u067E\u06CC\u0627\u0645 \u0645\u062A\u0646\u06CC \u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631)\u060C \u062A\u0645\u0627\u0645\u06CC \u0627\u0642\u0644\u0627\u0645 \u0648\u0631\u0648\u062F\u06CC \u06A9\u0627\u0644\u0627\u060C \u0645\u0642\u062F\u0627\u0631 \u0639\u062F\u062F\u06CC \u062F\u0642\u06CC\u0642\u060C \u0648\u0627\u062D\u062F \u0634\u0645\u0627\u0631\u0634 \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0641\u0627\u0631\u0633\u06CC\u060C \u0642\u06CC\u0645\u062A \u062E\u0631\u06CC\u062F \u0648\u0627\u062D\u062F \u0648 \u062F\u0633\u062A\u0647\u200C\u0628\u0646\u062F\u06CC (\u062F\u0631 \u0635\u0648\u0631\u062A \u0630\u06A9\u0631 \u0634\u062F\u0646)\u060C \u062A\u0648\u0636\u06CC\u062D\u0627\u062A \u062A\u06A9\u0645\u06CC\u0644\u06CC \u0648 \u0646\u0627\u0645 \u062A\u0627\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647/\u0631\u0627\u0646\u0646\u062F\u0647 \u0631\u0627 \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u06A9\u0646.",
      "\u0642\u0648\u0627\u0646\u06CC\u0646 \u0645\u0647\u0645:",
      "\u06F1. \u0627\u0639\u062F\u0627\u062F \u0641\u0627\u0631\u0633\u06CC \u0648 \u06AF\u0641\u062A\u0627\u0631\u06CC (\u0645\u062B\u0644 \xAB\u062F\u0647 \u062A\u0627\xBB\u060C \xAB\u062F\u0648 \u0648 \u0646\u06CC\u0645\xBB\u060C \xAB\u067E\u0627\u0646\u0632\u062F\u0647\xBB) \u0631\u0627 \u0628\u0647 \u0639\u062F\u062F \u0644\u0627\u062A\u06CC\u0646 \u0645\u0639\u062A\u0628\u0631 \u062A\u0628\u062F\u06CC\u0644 \u06A9\u0646. \u0645\u0642\u062F\u0627\u0631 \u062D\u062A\u0645\u0627\u064B \u0628\u0627\u06CC\u062F \u0639\u062F\u062F \u0645\u062B\u0628\u062A \u0628\u0627\u0634\u062F.",
      "\u06F2. \u0648\u0627\u062D\u062F \u0634\u0645\u0627\u0631\u0634 \u0631\u0627 \u062F\u0642\u06CC\u0642 \u0648 \u06A9\u0648\u062A\u0627\u0647 \u0628\u0646\u0648\u06CC\u0633 (\u0645\u062B\u0644: \u0639\u062F\u062F\u060C \u067E\u0627\u06A9\u062A\u060C \u06A9\u06CC\u0633\u0647\u060C \u0634\u0627\u062E\u0647\u060C \u0645\u062A\u0631\u060C \u06A9\u06CC\u0644\u0648\u06AF\u0631\u0645\u060C \u062A\u0646\u060C \u06A9\u0627\u0631\u062A\u0646\u060C \u0628\u0633\u062A\u0647\u060C \u0648\u0631\u0642\u060C \u0631\u0648\u0644). \u0627\u06AF\u0631 \u0648\u0627\u062D\u062F\u06CC \u0630\u06A9\u0631 \u0646\u0634\u062F \u0627\u0632 \u0648\u0627\u062D\u062F \u06A9\u0627\u0644\u0627\u06CC \u0645\u0631\u062C\u0639 \u06CC\u0627 \xAB\u0639\u062F\u062F\xBB \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.",
      "\u06F3. \u0627\u06AF\u0631 \u062F\u0631 \u0645\u062A\u0646 \u06A9\u0644\u0645\u0627\u062A\u06CC \u0645\u062B\u0644 \xAB\u0627\u0632 \u0634\u0631\u06A9\u062A ...\xBB\u060C \xAB\u0628\u0627\u0631\u0650 ...\xBB\u060C \xAB\u0627\u0632 \u0622\u0642\u0627\u06CC ...\xBB\u060C \xAB\u0631\u0627\u0646\u0646\u062F\u0647 \u0622\u0642\u0627\u06CC ...\xBB \u0622\u0645\u062F\u0647\u060C \u0622\u0646 \u0631\u0627 \u062F\u0631 supplierName \u0642\u0631\u0627\u0631 \u0628\u062F\u0647 \u0648\u06AF\u0631\u0646\u0647 \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631.",
      "\u06F4. \u0627\u06AF\u0631 \u0628\u0631\u0627\u06CC \u0642\u0644\u0645\u06CC \u0642\u06CC\u0645\u062A \u062E\u0631\u06CC\u062F \u0648\u0627\u062D\u062F \u06CC\u0627 \u0641\u06CC \u062E\u0631\u06CC\u062F \u0630\u06A9\u0631 \u0634\u062F\u0647 \u0628\u0648\u062F\u060C \u0639\u062F\u062F \u0622\u0646 \u0631\u0627 \u062F\u0631 unitPrice \u0642\u0631\u0627\u0631 \u0628\u062F\u0647 (\u0648\u06AF\u0631\u0646\u0647 \u06F0 \u0628\u06AF\u0630\u0627\u0631). \u0627\u06AF\u0631 \u062F\u0633\u062A\u0647\u200C\u0628\u0646\u062F\u06CC \u0645\u0634\u062E\u0635 \u0628\u0648\u062F \u062F\u0631 category \u0628\u0646\u0648\u06CC\u0633 (\u0648\u06AF\u0631\u0646\u0647 \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631).",
      autoMatchEnabled ? "\u06F5. \u062F\u0631 \u0635\u0648\u0631\u062A \u062A\u0637\u0628\u06CC\u0642 \u0642\u0637\u0639\u06CC \u06CC\u0627 \u0628\u0633\u06CC\u0627\u0631 \u0646\u0632\u062F\u06CC\u06A9 \u0646\u0627\u0645 \u06A9\u0627\u0644\u0627 \u0628\u0627 \u0644\u06CC\u0633\u062A \u0645\u0631\u062C\u0639 \u0627\u0646\u0628\u0627\u0631\u060C \u0634\u0646\u0627\u0633\u0647 \u062F\u0642\u06CC\u0642 id \u0622\u0646 \u0631\u0627 \u062F\u0631 matchedProductId \u0642\u0631\u0627\u0631 \u0628\u062F\u0647. \u0627\u06AF\u0631 \u0645\u0637\u0645\u0626\u0646 \u0646\u06CC\u0633\u062A\u06CC\u060C matchedProductId \u0631\u0627 \u0631\u0634\u062A\u0647 \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631." : "\u06F5. \u062A\u0637\u0628\u06CC\u0642 \u062E\u0648\u062F\u06A9\u0627\u0631 \u06A9\u0627\u0644\u0627 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A\u061B matchedProductId \u0631\u0627 \u0647\u0645\u06CC\u0634\u0647 \u0631\u0634\u062A\u0647 \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631.",
      customPrompt ? `\u06F6. \u0648\u0627\u0698\u06AF\u0627\u0646 \u0648 \u062F\u0633\u062A\u0648\u0631\u0627\u0644\u0639\u0645\u0644 \u0627\u062E\u062A\u0635\u0627\u0635\u06CC \u06A9\u0627\u0631\u06AF\u0627\u0647:
${customPrompt}` : "",
      autoMatchEnabled && compactCatalog.length > 0 ? `\u0644\u06CC\u0633\u062A \u06A9\u0627\u0644\u0627\u0647\u0627\u06CC \u0645\u0631\u062C\u0639 \u0627\u0646\u0628\u0627\u0631 (${compactCatalog.length} \u0642\u0644\u0645 \u0645\u0631\u062A\u0628\u0637):
${JSON.stringify(compactCatalog)}` : ""
    ].filter(Boolean).join("\n\n");
  };
  let transcript = String(options.textInput || "").trim();
  let parsed = null;
  let engineUsed = "";
  let transcriptionModel;
  if (provider === "gemini") {
    if (!apiKey) {
      throw new Error("\u06A9\u0644\u06CC\u062F Gemini API \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u06CC\u0627 \u0645\u062A\u063A\u06CC\u0631 \u0645\u062D\u06CC\u0637\u06CC GEMINI_API_KEY \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
    }
    const aiClient = createGeminiClient(apiKey);
    const extractionModel = resolveGeminiExtractionModel(settings?.aiModel);
    engineUsed = `gemini:${extractionModel}`;
    if (options.audioBuffer && options.audioBuffer.length > 0 && !transcript) {
      const preparedAudio = await convertAudioBufferToMp3(options.audioBuffer, options.mimeType || "audio/ogg");
      const base64Audio = preparedAudio.buffer.toString("base64");
      const sttResult = await transcribeAudioWithGemini(
        base64Audio,
        preparedAudio.mimeType,
        apiKey,
        customPrompt
      );
      if (sttResult.transcript) {
        transcript = sttResult.transcript;
        transcriptionModel = sttResult.modelUsed || GEMINI_TRANSCRIPTION_MODEL;
      }
      if (!transcript) {
        const rankedFallback = rankProductsForTranscript(captionHint, existingProducts, 120);
        const sysInst = buildExtractionInstruction(rankedFallback);
        const directPrompt = captionHint ? `\u0641\u0627\u06CC\u0644 \u0635\u0648\u062A\u06CC \u0648\u0631\u0648\u062F\u06CC \u0627\u0646\u0628\u0627\u0631 \u0647\u0645\u0631\u0627\u0647 \u0628\u0627 \u06A9\u067E\u0634\u0646: \xAB${captionHint}\xBB. \u0627\u0628\u062A\u062F\u0627 \u062F\u0642\u06CC\u0642 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC \u0631\u0648\u0646\u0648\u06CC\u0633\u06CC \u06A9\u0646 \u0648 \u0633\u067E\u0633 \u0627\u0642\u0644\u0627\u0645 \u0631\u0627 \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u0646\u0645\u0627.` : "\u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u0635\u0648\u062A\u06CC \u0648\u0631\u0648\u062F\u06CC \u0627\u0646\u0628\u0627\u0631 \u0631\u0627 \u062F\u0642\u06CC\u0642 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC \u0631\u0648\u0646\u0648\u06CC\u0633\u06CC \u06A9\u0646 \u0648 \u0627\u0642\u0644\u0627\u0645 \u0631\u0627 \u062F\u0631 \u0642\u0627\u0644\u0628 JSON \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u0646\u0645\u0627.";
        for (const modelCandidate of Array.from(/* @__PURE__ */ new Set([extractionModel, "gemini-helium"]))) {
          try {
            transcriptionModel = modelCandidate;
            const directInteraction = await withAiRetry(
              () => aiClient.interactions.create({
                model: modelCandidate,
                input: [
                  { type: "audio", data: base64Audio, mime_type: preparedAudio.mimeType },
                  { type: "text", text: directPrompt }
                ],
                system_instruction: sysInst,
                response_format: {
                  type: "text",
                  mime_type: "application/json",
                  schema: VOICE_EXTRACTION_INTERACTION_SCHEMA
                },
                ...supportsThinkingConfig(modelCandidate) ? { generation_config: { thinking_level: "low" } } : {},
                store: false
              })
            );
            parsed = parseJsonSafely(directInteraction?.output_text || "{}");
            transcript = String(parsed?.transcript || "").trim();
            if (parsed) break;
          } catch (directErr) {
            console.warn(`[AI Voice] Gemini direct extraction (${modelCandidate}) failed:`, directErr?.message);
          }
        }
      }
    }
    if (!parsed) {
      const combinedQuery = [transcript, captionHint].filter(Boolean).join(" ");
      const rankedProducts = rankProductsForTranscript(combinedQuery, existingProducts, 120);
      const sysInst = buildExtractionInstruction(rankedProducts);
      const extractionPrompt = captionHint ? `\u0645\u062A\u0646 \u06AF\u0632\u0627\u0631\u0634 \u0648\u0631\u0648\u062F\u06CC \u06A9\u0627\u0644\u0627:
\xAB${transcript}\xBB

\u062A\u0648\u0636\u06CC\u062D/\u06A9\u067E\u0634\u0646 \u0647\u0645\u0631\u0627\u0647 \u067E\u06CC\u0627\u0645:
\xAB${captionHint}\xBB` : `\u0645\u062A\u0646 \u06AF\u0632\u0627\u0631\u0634 \u0648\u0631\u0648\u062F\u06CC \u06A9\u0627\u0644\u0627:
\xAB${transcript}\xBB`;
      let stage2Err = null;
      for (const modelCandidate of Array.from(/* @__PURE__ */ new Set([extractionModel, "gemini-helium"]))) {
        try {
          const interactionRes = await withAiRetry(
            () => aiClient.interactions.create({
              model: modelCandidate,
              input: extractionPrompt,
              system_instruction: sysInst,
              response_format: {
                type: "text",
                mime_type: "application/json",
                schema: VOICE_EXTRACTION_INTERACTION_SCHEMA
              },
              ...supportsThinkingConfig(modelCandidate) ? { generation_config: { thinking_level: "low" } } : {},
              store: false
            })
          );
          parsed = parseJsonSafely(interactionRes?.output_text || "{}");
          engineUsed = `gemini:${modelCandidate}`;
          break;
        } catch (err) {
          stage2Err = err;
          console.warn(`[AI Voice] Gemini Stage 2 (${modelCandidate}) failed:`, err?.message);
        }
      }
      if (!parsed && stage2Err) {
        throw stage2Err;
      }
      if (!transcript && parsed?.transcript) {
        transcript = String(parsed.transcript).trim();
      }
    }
  } else if (provider === "openai" || provider === "custom") {
    const rawModel = String(settings?.aiModel || "").trim();
    const chatModel = rawModel && !rawModel.toLowerCase().includes("whisper") ? rawModel : provider === "openai" ? "gpt-4o-mini" : "custom-model";
    engineUsed = `${provider}:${chatModel}`;
    const cleanBaseUrl = baseUrl ? baseUrl.replace(/\/+$/, "").replace(/\/chat\/completions$/i, "").replace(/\/audio\/transcriptions$/i, "") : "";
    const chatUrl = await assertSafeOutboundUrlResolved(
      cleanBaseUrl ? `${cleanBaseUrl}/chat/completions` : "https://api.openai.com/v1/chat/completions",
      { allowLocalProxy: false }
    );
    if (options.audioBuffer && options.audioBuffer.length > 0 && !transcript) {
      transcriptionModel = "whisper-1";
      const normalizedMime = String(options.mimeType || "audio/ogg").split(";")[0].trim() || "audio/ogg";
      const preparedAudio = await convertAudioBufferToMp3(options.audioBuffer, normalizedMime);
      const mp3OrOrigBase64 = preparedAudio.buffer.toString("base64");
      const isOpenRouterGateway = Boolean(cleanBaseUrl && /openrouter\.ai/i.test(cleanBaseUrl));
      const fallbackGeminiKey = String(process.env.GEMINI_API_KEY || "").trim();
      let whisperErrMsg = "";
      let fallbackDiag = "";
      let noSpeechDetected = false;
      if (!isOpenRouterGateway) {
        const whisperUrl = await assertSafeOutboundUrlResolved(
          cleanBaseUrl ? `${cleanBaseUrl}/audio/transcriptions` : "https://api.openai.com/v1/audio/transcriptions",
          { allowLocalProxy: false }
        );
        const form = new FormData();
        const audioBlob = new Blob([new Uint8Array(preparedAudio.buffer)], { type: preparedAudio.mimeType });
        form.append("file", audioBlob, getAudioFilenameForMime(preparedAudio.mimeType));
        form.append("model", "whisper-1");
        form.append("language", "fa");
        if (customPrompt) {
          form.append("prompt", customPrompt.slice(0, 400));
        }
        try {
          const whisperRes = await fetch(whisperUrl, {
            method: "POST",
            redirect: "error",
            headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
            body: form,
            signal: AbortSignal.timeout(18e3)
          });
          const whisperData = await whisperRes.json().catch(() => ({}));
          if (whisperRes.ok) {
            transcript = String(whisperData?.text || "").trim();
          } else {
            whisperErrMsg = String(whisperData?.error?.message || whisperRes.statusText || `HTTP ${whisperRes.status}`);
            if (whisperRes.status === 401 && !fallbackGeminiKey) {
              throw new Error(`\u062E\u0637\u0627 \u062F\u0631 \u0631\u0648\u0646\u0648\u06CC\u0633\u06CC Whisper: ${whisperErrMsg}`);
            }
          }
        } catch (wErr) {
          whisperErrMsg = String(wErr?.message || wErr || "\u062E\u0637\u0627\u06CC \u0634\u0628\u06A9\u0647 Whisper");
          if (!fallbackGeminiKey && !/unknown endpoint|not found|unsupported|404|405|501/i.test(whisperErrMsg)) {
            throw wErr;
          }
        }
      } else {
        whisperErrMsg = "OpenRouter does not provide /v1/audio/transcriptions";
      }
      if (!transcript && fallbackGeminiKey) {
        const sttResult = await transcribeAudioWithGemini(
          mp3OrOrigBase64,
          preparedAudio.mimeType,
          fallbackGeminiKey,
          customPrompt
        );
        if (sttResult.transcript) {
          transcript = sttResult.transcript;
          transcriptionModel = sttResult.modelUsed;
        } else if (sttResult.noSpeechDetected) {
          noSpeechDetected = true;
        } else if (sttResult.lastError) {
          fallbackDiag = sttResult.lastError;
        }
      }
      if (!transcript && !noSpeechDetected) {
        const isInputAudioSupportedFormat = preparedAudio.format === "mp3" || preparedAudio.format === "wav";
        if (!isInputAudioSupportedFormat) {
          fallbackDiag = `\u062A\u0628\u062F\u06CC\u0644 \u0641\u0631\u0645\u062A \u0635\u0648\u062A\u06CC (${preparedAudio.format}) \u0628\u0647 mp3 \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0646\u0635\u0628 ffmpeg \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0627\u0633\u062A`;
          console.warn("[AI Voice] Skipping input_audio fallback because ffmpeg is unavailable for format:", preparedAudio.format);
        } else {
          const audioPromptText = [
            "\u0645\u062A\u0646 \u0627\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u0635\u0648\u062A\u06CC \u0641\u0627\u0631\u0633\u06CC \u06A9\u0627\u0631\u06AF\u0627\u0647\u06CC/\u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631\u06CC \u0631\u0627 \u0628\u0627 \u062F\u0642\u062A \u0628\u0627\u0644\u0627 \u0648 \u062F\u0642\u06CC\u0642\u0627\u064B \u0645\u0637\u0627\u0628\u0642 \u06AF\u0641\u062A\u0627\u0631 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u06A9\u0646.",
            "\u0646\u0627\u0645 \u06A9\u0627\u0644\u0627\u0647\u0627\u060C \u0627\u0639\u062F\u0627\u062F\u060C \u0642\u06CC\u0645\u062A\u200C\u0647\u0627 \u0648 \u0648\u0627\u062D\u062F\u0647\u0627 \u0631\u0627 \u0628\u0627 \u062F\u0642\u062A \u06A9\u0627\u0645\u0644 \u0628\u0646\u0648\u06CC\u0633. \u0641\u0642\u0637 \u0645\u062A\u0646 \u0631\u0648\u0646\u0648\u06CC\u0633\u06CC\u200C\u0634\u062F\u0647 \u0631\u0627 \u0628\u0631\u06AF\u0631\u062F\u0627\u0646.",
            customPrompt ? `\u0631\u0627\u0647\u0646\u0645\u0627\u06CC \u0627\u0635\u0637\u0644\u0627\u062D\u0627\u062A \u06A9\u0627\u0631\u06AF\u0627\u0647: ${customPrompt}` : ""
          ].filter(Boolean).join("\n");
          const candidateModels = isOpenRouterGateway ? Array.from(/* @__PURE__ */ new Set([chatModel, "google/gemini-2.5-flash", "google/gemini-2.0-flash-001"])) : [chatModel];
          const nonAudioRefusalRegex = /please upload|upload the audio|cannot (hear|listen|process|access) audio|do not have access to (audio|the audio)|don't have access to (audio|the audio)|unable to (hear|listen|process|transcribe) audio|no audio (was )?(provided|attached|uploaded)|send the audio|فایل صوتی ارسال نشده|امکان (شنیدن|پردازش) (فایل )?صوت/i;
          for (const candidateModel of candidateModels) {
            if (transcript) break;
            try {
              const audioChatRes = await fetch(chatUrl, {
                method: "POST",
                redirect: "error",
                headers: {
                  "Content-Type": "application/json",
                  ...apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
                },
                body: JSON.stringify({
                  model: candidateModel,
                  messages: [
                    {
                      role: "user",
                      content: [
                        { type: "text", text: audioPromptText },
                        {
                          type: "input_audio",
                          input_audio: {
                            data: mp3OrOrigBase64,
                            format: preparedAudio.format
                          }
                        }
                      ]
                    }
                  ]
                }),
                signal: AbortSignal.timeout(15e3)
              });
              const audioChatData = await audioChatRes.json().catch(() => ({}));
              if (audioChatRes.ok) {
                const candidateText = String(audioChatData?.choices?.[0]?.message?.content || "").trim();
                if (candidateText && !nonAudioRefusalRegex.test(candidateText)) {
                  transcript = candidateText;
                  transcriptionModel = `${candidateModel}:input_audio`;
                } else if (candidateText) {
                  fallbackDiag = "\u0645\u062F\u0644 \u0645\u062A\u0646\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0627\u0632 \u0648\u0631\u0648\u062F\u06CC \u0635\u0648\u062A\u06CC \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0646\u0645\u06CC\u200C\u06A9\u0646\u062F";
                }
              } else {
                fallbackDiag = String(audioChatData?.error?.message || `HTTP ${audioChatRes.status}`);
                console.warn("[AI Voice] input_audio fallback failed:", candidateModel, fallbackDiag);
              }
            } catch (audioChatErr) {
              fallbackDiag = String(audioChatErr?.message || audioChatErr || "");
              console.warn("[AI Voice] input_audio fallback error:", candidateModel, fallbackDiag);
            }
          }
        }
      }
      if (!transcript) {
        if (noSpeechDetected) {
          throw new Error(
            "\u0635\u062F\u0627\u06CC \u06AF\u0641\u062A\u0627\u0631 \u0648\u0627\u0636\u062D\u06CC \u062F\u0631 \u0641\u0627\u06CC\u0644 \u0635\u0648\u062A\u06CC \u062A\u0634\u062E\u06CC\u0635 \u062F\u0627\u062F\u0647 \u0646\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0646\u0632\u062F\u06CC\u06A9\u200C\u062A\u0631 \u0628\u0647 \u0645\u06CC\u06A9\u0631\u0648\u0641\u0648\u0646 \u0648 \u06A9\u0645\u06CC \u0628\u0644\u0646\u062F\u062A\u0631 \u0635\u062D\u0628\u062A \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u067E\u06CC\u0627\u0645 \u0631\u0627 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u0645\u062A\u0646\u06CC \u0628\u0627 \u06A9\u0644\u0645\u0647 \xAB\u0648\u0631\u0648\u062F\xBB \u0627\u0631\u0633\u0627\u0644 \u0646\u0645\u0627\u06CC\u06CC\u062F."
          );
        }
        throw new Error(
          `\u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0627\u0632 \u0631\u0648\u0646\u0648\u06CC\u0633\u06CC \u0635\u0648\u062A\u06CC Whisper (/audio/transcriptions) \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0646\u0645\u06CC\u200C\u06A9\u0646\u062F${fallbackDiag ? ` (${fallbackDiag})` : whisperErrMsg ? ` (${whisperErrMsg})` : ""}. \u0644\u0637\u0641\u0627\u064B \u062F\u0631 \xAB\u067E\u0646\u0644 \u0645\u062F\u06CC\u0631\u06CC\u062A \u203A \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC\xBB\u060C \u0627\u0631\u0627\u0626\u0647\u200C\u062F\u0647\u0646\u062F\u0647 \u0631\u0627 \u0631\u0648\u06CC Gemini \u062A\u0646\u0638\u06CC\u0645 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u067E\u06CC\u0627\u0645 \u0631\u0627 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u0645\u062A\u0646\u06CC \u0628\u0627 \u06A9\u0644\u0645\u0647 \xAB\u0648\u0631\u0648\u062F\xBB \u0627\u0631\u0633\u0627\u0644 \u0646\u0645\u0627\u06CC\u06CC\u062F.`
        );
      }
    }
    const combinedQuery = [transcript, captionHint].filter(Boolean).join(" ");
    const rankedProducts = rankProductsForTranscript(combinedQuery, existingProducts, 120);
    const sysInst = buildExtractionInstruction(rankedProducts) + "\n\n\u0641\u0642\u0637 \u0648 \u0641\u0642\u0637 \u06CC\u06A9 \u0622\u0628\u062C\u06A9\u062A JSON \u062E\u0627\u0644\u0635 \u0628\u0627 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC transcript, supplierName, items (\u0634\u0627\u0645\u0644 productName, quantity, unit, unitPrice, category, matchedProductId, notes) \u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646.";
    const buildChatBody = (includeResponseFormat) => JSON.stringify({
      model: chatModel,
      messages: [
        { role: "system", content: sysInst },
        {
          role: "user",
          content: captionHint ? `\u0645\u062A\u0646 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC\u200C\u0634\u062F\u0647: \xAB${transcript}\xBB
\u06A9\u067E\u0634\u0646 \u0647\u0645\u0631\u0627\u0647: \xAB${captionHint}\xBB` : `\u0645\u062A\u0646 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC\u200C\u0634\u062F\u0647: \xAB${transcript}\xBB`
        }
      ],
      ...includeResponseFormat ? { response_format: { type: "json_object" } } : {}
    });
    let chatRes = await withAiRetry(
      () => fetch(chatUrl, {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          ...apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
        },
        body: buildChatBody(true),
        signal: AbortSignal.timeout(35e3)
      })
    );
    let chatData = await chatRes.json().catch(() => ({}));
    if (!chatRes.ok && (chatRes.status === 400 || chatRes.status === 422)) {
      chatRes = await withAiRetry(
        () => fetch(chatUrl, {
          method: "POST",
          redirect: "error",
          headers: {
            "Content-Type": "application/json",
            ...apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
          },
          body: buildChatBody(false),
          signal: AbortSignal.timeout(35e3)
        })
      );
      chatData = await chatRes.json().catch(() => ({}));
    }
    if (!chatRes.ok) {
      throw new Error(`\u062E\u0637\u0627 \u062F\u0631 \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u0627\u0642\u0644\u0627\u0645: ${chatData?.error?.message || chatRes.statusText}`);
    }
    parsed = parseJsonSafely(chatData?.choices?.[0]?.message?.content || "{}");
  } else {
    throw new Error(`\u0627\u0631\u0627\u0626\u0647\u200C\u062F\u0647\u0646\u062F\u0647 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \xAB${provider}\xBB \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0646\u0645\u06CC\u200C\u0634\u0648\u062F.`);
  }
  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
  const normalizedItems = rawItems.map((raw) => {
    const productName = String(raw?.productName || "").trim();
    const qtyNum = Number(toAsciiDigits(String(raw?.quantity ?? "0")).replace(/[^\d.]/g, ""));
    if (!productName || !Number.isFinite(qtyNum) || qtyNum <= 0) return null;
    const { product: matched, confidence } = matchItemToCatalogProduct(
      { productName, matchedProductId: raw?.matchedProductId },
      existingProducts,
      autoMatchEnabled
    );
    const rawPrice = Number(toAsciiDigits(String(raw?.unitPrice ?? "0")).replace(/[^\d.]/g, ""));
    const cleanCategory = String(raw?.category || matched?.category || "").trim() || void 0;
    return {
      productName: matched ? matched.name : productName,
      quantity: Math.round(qtyNum * 1e3) / 1e3,
      unit: normalizeUnitPersian(raw?.unit || matched?.unit || "\u0639\u062F\u062F"),
      unitPrice: Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice) : 0,
      category: cleanCategory,
      notes: String(raw?.notes || "").trim() || void 0,
      matchedProductId: matched ? matched.id : void 0,
      matchedProductName: matched ? matched.name : void 0,
      matchedProductCode: matched ? matched.code : void 0,
      matchConfidence: confidence
    };
  }).filter(Boolean);
  return {
    transcript: transcript || String(parsed?.transcript || "\u0628\u062F\u0648\u0646 \u0645\u062A\u0646").trim(),
    supplierName: String(parsed?.supplierName || "").trim(),
    items: normalizedItems,
    engineUsed,
    transcriptionModel,
    durationMs: Date.now() - startedAt,
    rawJson: parsed
  };
}
var INVOICE_PHOTO_JSON_SCHEMA = {
  type: "object",
  properties: {
    supplierName: {
      type: "string",
      description: "\u0646\u0627\u0645 \u0641\u0631\u0648\u0634\u0646\u062F\u0647\u060C \u0634\u0631\u06A9\u062A \u06CC\u0627 \u062A\u0627\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647 \u062F\u0631\u062C\u200C\u0634\u062F\u0647 \u062F\u0631 \u0628\u0627\u0644\u0627\u06CC \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F (\u062F\u0631 \u0635\u0648\u0631\u062A \u0646\u0628\u0648\u062F\u060C \u0631\u0634\u062A\u0647 \u062E\u0627\u0644\u06CC)"
    },
    invoiceNumber: {
      type: "string",
      description: "\u0634\u0645\u0627\u0631\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 \u06CC\u0627 \u0634\u0645\u0627\u0631\u0647 \u067E\u06CC\u0634\u200C\u0641\u0627\u06A9\u062A\u0648\u0631/\u062D\u0648\u0627\u0644\u0647 (\u0628\u0627 \u0627\u0631\u0642\u0627\u0645 \u0627\u0646\u06AF\u0644\u06CC\u0633\u06CC\u061B \u062F\u0631 \u0635\u0648\u0631\u062A \u0646\u0628\u0648\u062F\u060C \u0631\u0634\u062A\u0647 \u062E\u0627\u0644\u06CC)"
    },
    invoiceDate: {
      type: "string",
      description: "\u062A\u0627\u0631\u06CC\u062E \u0641\u0627\u06A9\u062A\u0648\u0631 \u0628\u0647 \u0635\u0648\u0631\u062A \u0634\u0645\u0633\u06CC YYYY/MM/DD (\u062F\u0631 \u0635\u0648\u0631\u062A \u0646\u0628\u0648\u062F\u060C \u0631\u0634\u062A\u0647 \u062E\u0627\u0644\u06CC)"
    },
    summary: {
      type: "string",
      description: "\u062E\u0644\u0627\u0635\u0647 \u0628\u0633\u06CC\u0627\u0631 \u06A9\u0648\u062A\u0627\u0647 \u0641\u0627\u0631\u0633\u06CC \u0627\u0632 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u062E\u0648\u0627\u0646\u062F\u0647\u200C\u0634\u062F\u0647"
    },
    totalAmount: {
      type: "number",
      description: "\u062C\u0645\u0639 \u06A9\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0628\u0647 \u0639\u062F\u062F (\u062F\u0631 \u0635\u0648\u0631\u062A \u0646\u0628\u0648\u062F\u060C \u06F0)"
    },
    items: {
      type: "array",
      description: "\u062A\u0645\u0627\u0645\u06CC \u0631\u062F\u06CC\u0641\u200C\u0647\u0627\u06CC \u06A9\u0627\u0644\u0627\u06CC \u062F\u0631\u062C\u200C\u0634\u062F\u0647 \u062F\u0631 \u062C\u062F\u0648\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F",
      items: {
        type: "object",
        properties: {
          productName: { type: "string", description: "\u0634\u0631\u062D \u06CC\u0627 \u0646\u0627\u0645 \u062F\u0642\u06CC\u0642 \u06A9\u0627\u0644\u0627 \u0628\u0647 \u0641\u0627\u0631\u0633\u06CC" },
          quantity: { type: "number", description: "\u062A\u0639\u062F\u0627\u062F \u06CC\u0627 \u0645\u0642\u062F\u0627\u0631 \u0639\u062F\u062F\u06CC \u06A9\u0627\u0644\u0627 (\u0628\u0632\u0631\u06AF\u200C\u062A\u0631 \u0627\u0632 \u0635\u0641\u0631)" },
          unit: { type: "string", description: "\u0648\u0627\u062D\u062F \u0634\u0645\u0627\u0631\u0634 (\u0639\u062F\u062F\u060C \u067E\u0627\u06A9\u062A\u060C \u06A9\u06CC\u0633\u0647\u060C \u0634\u0627\u062E\u0647\u060C \u0645\u062A\u0631\u060C \u06A9\u06CC\u0644\u0648\u06AF\u0631\u0645\u060C \u06A9\u0627\u0631\u062A\u0646\u060C \u0628\u0633\u062A\u0647 \u0648...)" },
          unitPrice: { type: "number", description: "\u0642\u06CC\u0645\u062A \u0648\u0627\u062D\u062F \u06A9\u0627\u0644\u0627 \u062F\u0631 \u0635\u0648\u0631\u062A \u062F\u0631\u062C \u0634\u062F\u0646 \u0631\u0648\u06CC \u0641\u0627\u06A9\u062A\u0648\u0631\u061B \u062F\u0631 \u063A\u06CC\u0631 \u0627\u06CC\u0646 \u0635\u0648\u0631\u062A \u06F0" },
          matchedProductId: { type: "string", description: "\u0634\u0646\u0627\u0633\u0647 \u062F\u0642\u06CC\u0642 id \u0627\u0632 \u0644\u06CC\u0633\u062A \u0645\u0631\u062C\u0639 \u0627\u0646\u0628\u0627\u0631 \u062F\u0631 \u0635\u0648\u0631\u062A \u062A\u0637\u0628\u06CC\u0642 \u0642\u0637\u0639\u06CC \u06CC\u0627 \u0628\u0633\u06CC\u0627\u0631 \u0646\u0632\u062F\u06CC\u06A9\u061B \u0648\u06AF\u0631\u0646\u0647 \u0631\u0634\u062A\u0647 \u062E\u0627\u0644\u06CC" },
          notes: { type: "string", description: "\u062A\u0648\u0636\u06CC\u062D \u06A9\u0648\u062A\u0627\u0647 \u0631\u062F\u06CC\u0641 \u0645\u0627\u0646\u0646\u062F \u0633\u0627\u06CC\u0632\u060C \u0628\u0631\u0646\u062F \u06CC\u0627 \u0631\u0646\u06AF \u062F\u0631 \u0635\u0648\u0631\u062A \u0648\u062C\u0648\u062F" }
        },
        required: ["productName", "quantity", "unit"]
      }
    }
  },
  required: ["supplierName", "invoiceNumber", "summary", "items"]
};
async function processInvoicePhotoWithAI(options, settings, existingProducts) {
  const startedAt = Date.now();
  const provider = settings?.aiProvider || "gemini";
  const apiKey = String(settings?.aiApiKey || (provider === "gemini" ? process.env.GEMINI_API_KEY : "") || "").trim();
  const baseUrl = String(settings?.aiBaseUrl || "").trim();
  const autoMatchEnabled = settings?.aiVoiceAutoMatchProducts !== false;
  const customPrompt = String(settings?.aiCustomPrompt || "").trim();
  const captionHint = String(options.captionHint || "").trim();
  const rawMime = String(options.mimeType || "image/jpeg").toLowerCase().trim();
  const normalizedMime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  const isPdfDoc = normalizedMime === "application/pdf";
  const base64Media = options.mediaBuffer.toString("base64");
  const compactCatalog = autoMatchEnabled ? existingProducts.slice(0, 180).map((p) => ({
    id: p.id,
    name: p.name,
    code: p.code || "",
    unit: p.unit || "\u0639\u062F\u062F"
  })) : [];
  const systemInstruction = [
    "\u062A\u0648 \u0645\u062A\u062E\u0635\u0635 \u062F\u0642\u06CC\u0642 \u062E\u0648\u0627\u0646\u062F\u0646 (OCR) \u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627\u06CC \u062E\u0631\u06CC\u062F \u0641\u0627\u0631\u0633\u06CC \u0686\u0627\u067E\u06CC \u0648 \u062F\u0633\u062A\u200C\u0646\u0648\u06CC\u0633 \u0648 \u062A\u0628\u062F\u06CC\u0644 \u0622\u0646 \u0628\u0647 \u062D\u0648\u0627\u0644\u0647 \u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627 \u0628\u0647 \u0627\u0646\u0628\u0627\u0631 \u0647\u0633\u062A\u06CC.",
    "\u062A\u0645\u0627\u0645\u06CC \u0631\u062F\u06CC\u0641\u200C\u0647\u0627\u06CC \u06A9\u0627\u0644\u0627\u060C \u062A\u0639\u062F\u0627\u062F\u060C \u0648\u0627\u062D\u062F \u0634\u0645\u0627\u0631\u0634\u060C \u0642\u06CC\u0645\u062A \u0648\u0627\u062D\u062F\u060C \u0646\u0627\u0645 \u062A\u0627\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647\u060C \u0634\u0645\u0627\u0631\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0648 \u062A\u0627\u0631\u06CC\u062E \u0631\u0627 \u0628\u0627 \u062F\u0642\u062A \u06A9\u0627\u0645\u0644 \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u06A9\u0646.",
    "\u0642\u0648\u0627\u0646\u06CC\u0646 \u0645\u0647\u0645:",
    "\u06F1. \u0627\u0639\u062F\u0627\u062F \u0641\u0627\u0631\u0633\u06CC \u0648 \u0639\u0631\u0628\u06CC \u0631\u0627 \u0628\u0647 \u0639\u062F\u062F \u0644\u0627\u062A\u06CC\u0646 \u062A\u0628\u062F\u06CC\u0644 \u06A9\u0646. \u062C\u062F\u0627\u06A9\u0646\u0646\u062F\u0647 \u0647\u0632\u0627\u0631\u06AF\u0627\u0646 \u0631\u0627 \u062D\u0630\u0641 \u06A9\u0646.",
    "\u06F2. \u0641\u0642\u0637 \u0627\u0642\u0644\u0627\u0645 \u0648\u0627\u0642\u0639\u06CC \u062C\u062F\u0648\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0631\u0627 \u0628\u0631\u06AF\u0631\u062F\u0627\u0646\u061B \u0631\u062F\u06CC\u0641\u200C\u0647\u0627\u06CC \u062C\u0645\u0639 \u06A9\u0644\u060C \u062A\u062E\u0641\u06CC\u0641\u060C \u0645\u0627\u0644\u06CC\u0627\u062A\u060C \u062D\u0645\u0644 \u0648 \u062A\u0648\u0636\u06CC\u062D \u067E\u0627\u06CC\u0627\u0646\u06CC \u0631\u0627 \u0628\u0647 \u0639\u0646\u0648\u0627\u0646 \u06A9\u0627\u0644\u0627 \u0627\u0636\u0627\u0641\u0647 \u0646\u06A9\u0646.",
    "\u06F3. \u0627\u06AF\u0631 \u0648\u0627\u062D\u062F\u06CC \u0631\u0648\u06CC \u0641\u0627\u06A9\u062A\u0648\u0631 \u0645\u0634\u062E\u0635 \u0646\u06CC\u0633\u062A\u060C \u0627\u0632 \u0648\u0627\u062D\u062F \u06A9\u0627\u0644\u0627\u06CC \u0645\u0631\u062C\u0639 \u06CC\u0627 \xAB\u0639\u062F\u062F\xBB \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.",
    "\u06F4. \u0627\u06AF\u0631 \u0631\u0648\u06CC \u0641\u0627\u06A9\u062A\u0648\u0631 \u062F\u0633\u062A\u200C\u0646\u0648\u06CC\u0633 \u0628\u062E\u0634\u06CC \u06A9\u0645\u06CC \u0646\u0627\u062E\u0648\u0627\u0646\u0627 \u0628\u0648\u062F\u060C \u0628\u0647\u062A\u0631\u06CC\u0646 \u062E\u0648\u0627\u0646\u0634 \u0645\u062D\u062A\u0645\u0644 \u0631\u0627 \u0628\u0646\u0648\u06CC\u0633 \u0648 \u062F\u0631 notes \u0627\u0634\u0627\u0631\u0647 \u06A9\u0646.",
    autoMatchEnabled ? "\u06F5. \u0627\u06AF\u0631 \u0646\u0627\u0645 \u0647\u0631 \u06A9\u0627\u0644\u0627 \u0628\u0627 \u06CC\u06A9\u06CC \u0627\u0632 \u06A9\u0627\u0644\u0627\u0647\u0627\u06CC \u0644\u06CC\u0633\u062A \u0645\u0631\u062C\u0639 \u0627\u0646\u0628\u0627\u0631 \u062A\u0637\u0628\u06CC\u0642 \u0642\u0637\u0639\u06CC \u06CC\u0627 \u0628\u0633\u06CC\u0627\u0631 \u0646\u0632\u062F\u06CC\u06A9 \u062F\u0627\u0631\u062F\u060C id \u0622\u0646 \u0631\u0627 \u062F\u0631 matchedProductId \u0642\u0631\u0627\u0631 \u0628\u062F\u0647\u061B \u062F\u0631 \u063A\u06CC\u0631 \u0627\u06CC\u0646 \u0635\u0648\u0631\u062A \u0631\u0634\u062A\u0647 \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631." : "\u06F5. \u062A\u0637\u0628\u06CC\u0642 \u062E\u0648\u062F\u06A9\u0627\u0631 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A\u061B matchedProductId \u0631\u0627 \u0631\u0634\u062A\u0647 \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631.",
    customPrompt ? `\u06F6. \u0648\u0627\u0698\u06AF\u0627\u0646 \u0648 \u062F\u0633\u062A\u0648\u0631\u0627\u0644\u0639\u0645\u0644 \u0627\u062E\u062A\u0635\u0627\u0635\u06CC \u0641\u0631\u0648\u0634\u06AF\u0627\u0647:
${customPrompt}` : "",
    autoMatchEnabled && compactCatalog.length > 0 ? `\u0644\u06CC\u0633\u062A \u06A9\u0627\u0644\u0627\u0647\u0627\u06CC \u0645\u0631\u062C\u0639 \u0627\u0646\u0628\u0627\u0631 (${compactCatalog.length} \u0642\u0644\u0645):
${JSON.stringify(compactCatalog)}` : ""
  ].filter(Boolean).join("\n\n");
  const userPrompt = captionHint ? `\u0627\u06CC\u0646 ${isPdfDoc ? "\u0641\u0627\u06CC\u0644 PDF" : "\u062A\u0635\u0648\u06CC\u0631"} \u0645\u0631\u0628\u0648\u0637 \u0628\u0647 \u06CC\u06A9 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u0627\u0633\u062A. \u062A\u0648\u0636\u06CC\u062D/\u06A9\u067E\u0634\u0646 \u0641\u0631\u0633\u062A\u0646\u062F\u0647: \xAB${captionHint}\xBB. \u062A\u0645\u0627\u0645\u06CC \u0627\u0642\u0644\u0627\u0645\u060C \u0645\u0642\u0627\u062F\u06CC\u0631 \u0648 \u0645\u0634\u062E\u0635\u0627\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 \u0631\u0627 \u062F\u0642\u06CC\u0642 \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u06A9\u0646.` : `\u0627\u06CC\u0646 ${isPdfDoc ? "\u0641\u0627\u06CC\u0644 PDF" : "\u062A\u0635\u0648\u06CC\u0631"} \u0645\u0631\u0628\u0648\u0637 \u0628\u0647 \u06CC\u06A9 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u0627\u0633\u062A. \u062A\u0645\u0627\u0645\u06CC \u0627\u0642\u0644\u0627\u0645\u060C \u0645\u0642\u0627\u062F\u06CC\u0631\u060C \u0642\u06CC\u0645\u062A\u200C\u0647\u0627 \u0648 \u0645\u0634\u062E\u0635\u0627\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 \u0631\u0627 \u062F\u0642\u06CC\u0642 \u062F\u0631 \u0642\u0627\u0644\u0628 JSON \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u06A9\u0646.`;
  let parsed = null;
  let engineUsed = "";
  if (provider === "gemini") {
    if (!apiKey) {
      throw new Error("\u06A9\u0644\u06CC\u062F Gemini API \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u06CC\u0627 \u0645\u062A\u063A\u06CC\u0631 \u0645\u062D\u06CC\u0637\u06CC GEMINI_API_KEY \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
    }
    const aiClient = createGeminiClient(apiKey);
    const extractionModel = resolveGeminiExtractionModel(settings?.aiModel);
    engineUsed = `gemini:${extractionModel}`;
    const mediaBlock = isPdfDoc ? { type: "document", mime_type: "application/pdf", data: base64Media } : { type: "image", mime_type: normalizedMime, data: base64Media };
    const interaction = await withAiRetry(
      () => aiClient.interactions.create({
        model: extractionModel,
        input: [
          mediaBlock,
          { type: "text", text: userPrompt }
        ],
        system_instruction: systemInstruction,
        generation_config: supportsThinkingConfig(extractionModel) ? { thinking_level: "low" } : void 0,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: INVOICE_PHOTO_JSON_SCHEMA
        },
        store: false
      })
    );
    parsed = parseJsonSafely(interaction.output_text || "{}");
  } else if (provider === "openai" || provider === "custom") {
    if (isPdfDoc) {
      throw new Error("\u067E\u0631\u062F\u0627\u0632\u0634 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0641\u0627\u06CC\u0644 PDF \u0641\u0627\u06A9\u062A\u0648\u0631 \u062F\u0631 \u0627\u06CC\u0646 \u0627\u0631\u0627\u0626\u0647\u200C\u062F\u0647\u0646\u062F\u0647 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0646\u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u0644\u0637\u0641\u0627\u064B \u0639\u06A9\u0633 \u0641\u0627\u06A9\u062A\u0648\u0631 \u06CC\u0627 Gemini \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.");
    }
    const rawModel = String(settings?.aiModel || "").trim();
    const chatModel = rawModel && !rawModel.toLowerCase().includes("whisper") ? rawModel : provider === "openai" ? "gpt-4o-mini" : "custom-model";
    engineUsed = `${provider}:${chatModel}`;
    const chatUrl = await assertSafeOutboundUrlResolved(
      baseUrl ? `${baseUrl.replace(/\/$/, "")}/chat/completions` : "https://api.openai.com/v1/chat/completions",
      { allowLocalProxy: false }
    );
    const chatRes = await withAiRetry(
      () => fetch(chatUrl, {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          ...apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
        },
        body: JSON.stringify({
          model: chatModel,
          messages: [
            {
              role: "system",
              content: systemInstruction + "\n\n\u0641\u0642\u0637 \u0648 \u0641\u0642\u0637 \u06CC\u06A9 \u0622\u0628\u062C\u06A9\u062A JSON \u062E\u0627\u0644\u0635 \u0628\u0627 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC supplierName, invoiceNumber, invoiceDate, summary, totalAmount, items (\u0634\u0627\u0645\u0644 productName, quantity, unit, unitPrice, matchedProductId, notes) \u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646."
            },
            {
              role: "user",
              content: [
                { type: "text", text: userPrompt },
                {
                  type: "image_url",
                  image_url: { url: `data:${normalizedMime};base64,${base64Media}` }
                }
              ]
            }
          ],
          response_format: { type: "json_object" }
        }),
        signal: AbortSignal.timeout(45e3)
      })
    );
    const chatData = await chatRes.json().catch(() => ({}));
    if (!chatRes.ok) {
      throw new Error(`\u062E\u0637\u0627 \u062F\u0631 \u062A\u062D\u0644\u06CC\u0644 \u062A\u0635\u0648\u06CC\u0631 \u0641\u0627\u06A9\u062A\u0648\u0631: ${chatData?.error?.message || chatRes.statusText}`);
    }
    parsed = parseJsonSafely(chatData?.choices?.[0]?.message?.content || "{}");
  } else {
    throw new Error(`\u0627\u0631\u0627\u0626\u0647\u200C\u062F\u0647\u0646\u062F\u0647 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \xAB${provider}\xBB \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0646\u0645\u06CC\u200C\u0634\u0648\u062F.`);
  }
  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
  const normalizedItems = rawItems.map((raw) => {
    const productName = String(raw?.productName || "").trim();
    const qtyNum = Number(toAsciiDigits(String(raw?.quantity ?? "0")).replace(/[^\d.]/g, ""));
    if (!productName || !Number.isFinite(qtyNum) || qtyNum <= 0) return null;
    const rawPrice = Number(toAsciiDigits(String(raw?.unitPrice ?? "0")).replace(/[^\d.]/g, ""));
    const unitPrice = Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice) : 0;
    const { product: matched, confidence } = matchItemToCatalogProduct(
      { productName, matchedProductId: raw?.matchedProductId },
      existingProducts,
      autoMatchEnabled
    );
    return {
      productName: matched ? matched.name : productName,
      quantity: Math.round(qtyNum * 1e3) / 1e3,
      unit: normalizeUnitPersian(raw?.unit || matched?.unit || "\u0639\u062F\u062F"),
      unitPrice,
      notes: String(raw?.notes || "").trim() || void 0,
      matchedProductId: matched ? matched.id : void 0,
      matchedProductName: matched ? matched.name : void 0,
      matchedProductCode: matched ? matched.code : void 0,
      matchConfidence: confidence
    };
  }).filter(Boolean);
  const rawTotal = Number(toAsciiDigits(String(parsed?.totalAmount ?? "0")).replace(/[^\d.]/g, ""));
  const totalAmount = Number.isFinite(rawTotal) && rawTotal > 0 ? Math.round(rawTotal) : 0;
  return {
    summary: String(parsed?.summary || "").trim(),
    supplierName: String(parsed?.supplierName || "").trim(),
    invoiceNumber: toAsciiDigits(String(parsed?.invoiceNumber || "")).trim(),
    invoiceDate: toAsciiDigits(String(parsed?.invoiceDate || "")).trim(),
    totalAmount,
    items: normalizedItems,
    engineUsed,
    durationMs: Date.now() - startedAt,
    rawJson: parsed
  };
}

// server/routes/aiRoutes.ts
function registerAiRoutes(app2, deps) {
  const { requireAdmin: requireAdmin2, requireAdminOrInventory: requireAdminOrInventory2 } = deps;
  app2.get("/api/ai/status", requireAdmin2, async (_req, res) => {
    try {
      setNoCacheHeaders(res);
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      const provider = settings?.aiProvider || "gemini";
      const hasServerGeminiKey = Boolean((process.env.GEMINI_API_KEY || "").trim());
      const hasSettingsKey = Boolean((settings?.aiApiKey || "").trim());
      const effectiveModel = provider === "gemini" ? resolveGeminiExtractionModel(settings?.aiModel) : settings?.aiModel || (provider === "openai" ? "gpt-4o-mini" : "custom-model");
      return res.json({
        success: true,
        provider,
        effectiveModel,
        transcriptionModel: provider === "gemini" ? GEMINI_TRANSCRIPTION_MODEL : hasServerGeminiKey ? `whisper-1 / ${GEMINI_TRANSCRIPTION_MODEL}` : "whisper-1",
        hasServerGeminiKey,
        hasSettingsKey,
        isAiReady: provider === "gemini" ? hasServerGeminiKey || hasSettingsKey : provider === "custom" || hasSettingsKey,
        webhookSecretActive: Boolean((settings?.telegramWebhookSecret || "").trim()),
        voiceInboundEnabled: settings?.aiVoiceInboundEnabled !== false,
        plateOcrEnabled: settings?.aiPlateOcrEnabled !== false,
        catalogProductsCount: Array.isArray(dbData?.products) ? dbData.products.length : 0,
        recentLogs: getRecentAiVoiceLogs(10)
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u0636\u0639\u06CC\u062A \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC" });
    }
  });
  app2.post("/api/ai/scan-plate", async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = req.authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: "\u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." });
      }
      if (isReadOnlyRoleUser(authUser)) {
        return res.status(403).json({
          success: false,
          message: "\u06A9\u0627\u0631\u0628\u0631 \u0628\u0627 \u062F\u0633\u062A\u0631\u0633\u06CC \u0641\u0642\u0637\u200C\u062E\u0648\u0627\u0646\u062F\u0646\u06CC \u0645\u062C\u0627\u0632 \u0628\u0647 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0627\u0632 \u0627\u0633\u06A9\u0646 \u067E\u0644\u0627\u06A9 \u0646\u06CC\u0633\u062A."
        });
      }
      const canOperatePlateScan = isAdminUser(authUser) || authUser.role === "warehouse" || Boolean(authUser.permissions?.canManageInventory || authUser.permissions?.canCreateInvoice);
      if (!canOperatePlateScan) {
        return res.status(403).json({
          success: false,
          message: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0627\u0632 \u0627\u0633\u06A9\u0646 \u067E\u0644\u0627\u06A9 \u062E\u0648\u062F\u0631\u0648 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F."
        });
      }
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      if (settings?.aiPlateOcrEnabled === false) {
        return res.status(403).json({
          success: false,
          message: "\u0642\u0627\u0628\u0644\u06CC\u062A \u062E\u0648\u0627\u0646\u062F\u0646 \u062E\u0648\u062F\u06A9\u0627\u0631 \u067E\u0644\u0627\u06A9 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631\u06CC\u062A \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A."
        });
      }
      const rawImageBase64 = String(req.body?.imageBase64 || "").trim();
      let mimeType = String(req.body?.mimeType || "image/jpeg").trim().toLowerCase();
      if (!rawImageBase64) {
        return res.status(400).json({ success: false, message: "\u062A\u0635\u0648\u06CC\u0631 \u067E\u0644\u0627\u06A9 \u0627\u0631\u0633\u0627\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
      }
      let base64Data = rawImageBase64;
      const dataUriMatch = rawImageBase64.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
      if (dataUriMatch) {
        mimeType = dataUriMatch[1].toLowerCase();
        base64Data = dataUriMatch[2].trim();
      }
      if (mimeType === "image/jpg") mimeType = "image/jpeg";
      if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
        return res.status(400).json({
          success: false,
          message: "\u0641\u0631\u0645\u062A \u062A\u0635\u0648\u06CC\u0631 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0646\u0645\u06CC\u200C\u0634\u0648\u062F. \u0641\u0642\u0637 JPG\u060C PNG \u06CC\u0627 WebP \u0645\u062C\u0627\u0632 \u0627\u0633\u062A."
        });
      }
      const estimatedBytes = Math.floor(base64Data.length * 3 / 4);
      if (estimatedBytes < 500 || estimatedBytes > 5 * 1024 * 1024) {
        return res.status(400).json({
          success: false,
          message: "\u062D\u062C\u0645 \u062A\u0635\u0648\u06CC\u0631 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u0639\u06A9\u0633 \u0628\u06AF\u06CC\u0631\u06CC\u062F."
        });
      }
      const provider = String(settings?.aiProvider || "gemini").toLowerCase();
      const baseUrl = String(settings?.aiBaseUrl || "").trim();
      const apiKey = String(settings?.aiApiKey || "").trim() || (provider === "gemini" ? String(process.env.GEMINI_API_KEY || "").trim() : "");
      if (provider === "gemini" && !apiKey) {
        return res.status(503).json({
          success: false,
          message: "\u06A9\u0644\u06CC\u062F \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0631 \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631\u06CC\u062A \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."
        });
      }
      if (provider === "openai" && !apiKey && !baseUrl) {
        return res.status(503).json({
          success: false,
          message: "\u06A9\u0644\u06CC\u062F API \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u062F\u0631 \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631\u06CC\u062A \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."
        });
      }
      const systemInstruction = "\u0634\u0645\u0627 \u0645\u062A\u062E\u0635\u0635 \u062F\u0642\u06CC\u0642 \u062E\u0648\u0627\u0646\u062F\u0646 \u067E\u0644\u0627\u06A9 \u062E\u0648\u062F\u0631\u0648\u0647\u0627\u06CC \u0627\u06CC\u0631\u0627\u0646 \u0647\u0633\u062A\u06CC\u062F. \u0627\u0632 \u0631\u0648\u06CC \u062A\u0635\u0648\u06CC\u0631 \u0627\u0631\u0633\u0627\u0644\u06CC \u0641\u0642\u0637 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0642\u0627\u0628\u0644 \u0645\u0634\u0627\u0647\u062F\u0647 \u0631\u0627 \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u06A9\u0646\u06CC\u062F \u0648 \u0647\u06CC\u0686 \u0639\u062F\u062F\u06CC \u0631\u0627 \u062D\u062F\u0633 \u0646\u0632\u0646\u06CC\u062F.\n\u0633\u0627\u062E\u062A\u0627\u0631 \u067E\u0644\u0627\u06A9 \u0645\u0644\u06CC \u0627\u06CC\u0631\u0627\u0646 \u0627\u0632 \u0686\u067E \u0628\u0647 \u0631\u0627\u0633\u062A: [2 \u0631\u0642\u0645: part1] [\u062D\u0631\u0641 \u0641\u0627\u0631\u0633\u06CC: letter] [3 \u0631\u0642\u0645: part2] [\u06A9\u062F 2 \u0631\u0642\u0645\u06CC \u0627\u06CC\u0631\u0627\u0646: iranCode].\n\u0627\u06AF\u0631 \u067E\u0644\u0627\u06A9 \u062E\u0648\u0627\u0646\u0627 \u0646\u06CC\u0633\u062A \u06CC\u0627 \u062F\u0631 \u062A\u0635\u0648\u06CC\u0631 \u067E\u0644\u0627\u06A9\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F\u060C detected \u0631\u0627 false \u0628\u06AF\u0630\u0627\u0631\u06CC\u062F.\n\u0647\u0645\u0647 \u0627\u0639\u062F\u0627\u062F \u0631\u0627 \u0641\u0642\u0637 \u0628\u0627 \u0627\u0631\u0642\u0627\u0645 \u0627\u0646\u06AF\u0644\u06CC\u0633\u06CC (0-9) \u0628\u0631\u06AF\u0631\u062F\u0627\u0646\u06CC\u062F.\n\u0646\u0648\u0639 \u062E\u0648\u062F\u0631\u0648 \u0631\u0627 \u062F\u0631 \u0635\u0648\u0631\u062A \u062F\u06CC\u062F\u0647 \u0634\u062F\u0646 \u0627\u0632 \u0627\u06CC\u0646 \u06AF\u0632\u06CC\u0646\u0647\u200C\u0647\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F: " + PLATE_ALLOWED_VEHICLE_TYPES.join("\u060C ") + ".";
      let parsed = null;
      if (provider === "gemini") {
        const aiClient = createGeminiClient(apiKey);
        const visionModel = resolveGeminiExtractionModel(settings?.aiModel);
        const interaction = await withAiRetry(
          () => aiClient.interactions.create({
            model: visionModel,
            store: false,
            system_instruction: systemInstruction,
            input: [
              {
                type: "image",
                data: base64Data,
                mime_type: mimeType
              },
              {
                type: "text",
                text: "\u0634\u0645\u0627\u0631\u0647 \u067E\u0644\u0627\u06A9 \u0627\u06CC\u0631\u0627\u0646\u060C \u0646\u0648\u0639 \u0627\u062D\u062A\u0645\u0627\u0644\u06CC \u062E\u0648\u062F\u0631\u0648 \u0648 \u0631\u0646\u06AF \u0622\u0646 \u0631\u0627 \u0627\u0632 \u062A\u0635\u0648\u06CC\u0631 \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u06A9\u0646."
              }
            ],
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: PLATE_OCR_JSON_SCHEMA
            },
            ...supportsThinkingConfig(visionModel) ? { generation_config: { thinking_level: "low" } } : {}
          })
        );
        parsed = parseJsonSafely(interaction?.output_text || "{}");
      } else if (provider === "openai" || provider === "custom") {
        const chatModel = String(settings?.aiModel || "gpt-4o-mini").trim();
        const chatUrl = await assertSafeOutboundUrlResolved(
          baseUrl ? `${baseUrl.replace(/\/$/, "")}/chat/completions` : "https://api.openai.com/v1/chat/completions",
          { allowLocalProxy: false }
        );
        const chatRes = await withAiRetry(
          () => fetch(chatUrl, {
            method: "POST",
            redirect: "error",
            headers: {
              "Content-Type": "application/json",
              ...apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
            },
            body: JSON.stringify({
              model: chatModel,
              messages: [
                {
                  role: "system",
                  content: systemInstruction + '\n\n\u0641\u0642\u0637 \u0648 \u0641\u0642\u0637 \u06CC\u06A9 \u0622\u0628\u062C\u06A9\u062A JSON \u062E\u0627\u0644\u0635 \u0628\u0627 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC detected (boolean), part1, letter, part2, iranCode, vehicleType, colorDesc, confidence ("high"|"medium"|"low") \u0628\u0631\u06AF\u0631\u062F\u0627\u0646.'
                },
                {
                  role: "user",
                  content: [
                    {
                      type: "text",
                      text: "\u067E\u0644\u0627\u06A9 \u062E\u0648\u062F\u0631\u0648\u060C \u0646\u0648\u0639 \u0627\u062D\u062A\u0645\u0627\u0644\u06CC \u0648 \u0631\u0646\u06AF \u0622\u0646 \u0631\u0627 \u0627\u0632 \u0627\u06CC\u0646 \u0639\u06A9\u0633 \u0628\u062E\u0648\u0627\u0646."
                    },
                    {
                      type: "image_url",
                      image_url: {
                        url: `data:${mimeType};base64,${base64Data}`
                      }
                    }
                  ]
                }
              ],
              response_format: { type: "json_object" }
            }),
            signal: AbortSignal.timeout(3e4)
          })
        );
        const chatData = await chatRes.json().catch(() => ({}));
        if (!chatRes.ok) {
          throw new Error(chatData?.error?.message || `\u062E\u0637\u0627\u06CC \u0633\u0631\u0648\u06CC\u0633 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC (${chatRes.status})`);
        }
        parsed = parseJsonSafely(chatData?.choices?.[0]?.message?.content || "{}");
      } else {
        return res.status(400).json({
          success: false,
          message: `\u0627\u0631\u0627\u0626\u0647\u200C\u062F\u0647\u0646\u062F\u0647 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \xAB${provider}\xBB \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0646\u0645\u06CC\u200C\u0634\u0648\u062F.`
        });
      }
      const part1 = toAsciiDigits(String(parsed?.part1 || "")).replace(/\D/g, "").slice(0, 2);
      const letter = normalizeIranPlateLetter(String(parsed?.letter || ""));
      const part2 = toAsciiDigits(String(parsed?.part2 || "")).replace(/\D/g, "").slice(0, 3);
      const iranCode = toAsciiDigits(String(parsed?.iranCode || "")).replace(/\D/g, "").slice(0, 2);
      const rawVehicleType = String(parsed?.vehicleType || "").trim();
      const vehicleType = PLATE_ALLOWED_VEHICLE_TYPES.includes(rawVehicleType) ? rawVehicleType : "";
      const colorDesc = String(parsed?.colorDesc || "").trim().slice(0, 24);
      const confidence = ["high", "medium", "low"].includes(String(parsed?.confidence || "")) ? String(parsed.confidence) : "medium";
      const hasValidPlate = Boolean(parsed?.detected !== false && part1.length === 2 && part2.length === 3 && letter);
      if (!hasValidPlate) {
        return res.status(200).json({
          success: false,
          message: "\u067E\u0644\u0627\u06A9 \u0648\u0627\u0636\u062D\u06CC \u062F\u0631 \u0639\u06A9\u0633 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F. \u0646\u0632\u062F\u06CC\u06A9\u200C\u062A\u0631 \u0648 \u0628\u0627 \u0646\u0648\u0631 \u0628\u0647\u062A\u0631 \u062F\u0648\u0628\u0627\u0631\u0647 \u0639\u06A9\u0633 \u0628\u06AF\u06CC\u0631\u06CC\u062F \u06CC\u0627 \u062F\u0633\u062A\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F."
        });
      }
      const plateParts = `\u067E\u0644\u0627\u06A9: ${toPersianPlateDigits(part1)} ${letter} ${toPersianPlateDigits(part2)} \u0627\u06CC\u0631\u0627\u0646 ${iranCode ? toPersianPlateDigits(iranCode) : "\u2022\u2022"}`;
      const formattedVehicleInfo = [
        vehicleType && vehicleType !== "\u0633\u0627\u06CC\u0631 / \u062F\u0633\u062A\u06CC" ? vehicleType : "",
        colorDesc ? `(${colorDesc})` : "",
        plateParts
      ].filter(Boolean).join(" - ");
      return res.json({
        success: true,
        plate: {
          part1,
          letter,
          part2,
          iranCode,
          vehicleType,
          colorDesc,
          confidence,
          formattedPlate: `${part1} ${letter} ${part2}${iranCode ? ` \u0627\u06CC\u0631\u0627\u0646 ${iranCode}` : ""}`,
          formattedVehicleInfo
        }
      });
    } catch (err) {
      console.error("[AI Plate OCR] Error:", err?.message || err);
      return res.status(502).json({
        success: false,
        message: "\u062E\u0637\u0627 \u062F\u0631 \u062E\u0648\u0627\u0646\u062F\u0646 \u067E\u0644\u0627\u06A9 \u0628\u0627 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC. \u0644\u0637\u0641\u0627\u064B \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u062F\u0633\u062A\u06CC \u0648\u0627\u0631\u062F \u0646\u0645\u0627\u06CC\u06CC\u062F."
      });
    }
  });
  app2.post("/api/ai/test-connection", requireAdmin2, async (req, res) => {
    const startedAt = Date.now();
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      const provider = req.body?.provider || settings?.aiProvider || "gemini";
      const submittedKey = String(req.body?.apiKey || "").trim();
      const storedKey = String(settings?.aiApiKey || "").trim();
      const serverGeminiKey = String(process.env.GEMINI_API_KEY || "").trim();
      const apiKey = submittedKey || storedKey || (provider === "gemini" ? serverGeminiKey : "");
      const usedServerKey = provider === "gemini" && !submittedKey && !storedKey && Boolean(serverGeminiKey);
      const rawModel = String(req.body?.model || settings?.aiModel || "").trim();
      const baseUrl = String(req.body?.baseUrl || settings?.aiBaseUrl || "").trim();
      if (!apiKey && provider !== "custom") {
        return res.status(400).json({
          success: false,
          error: "\u06A9\u0644\u06CC\u062F API \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0628\u0631\u0627\u06CC Gemini \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u0645\u062A\u063A\u06CC\u0631 GEMINI_API_KEY \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062A\u0646\u0638\u06CC\u0645 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u06A9\u0644\u06CC\u062F \u0631\u0627 \u062B\u0628\u062A \u0646\u0645\u0627\u06CC\u06CC\u062F."
        });
      }
      if (provider === "gemini") {
        const aiClient = createGeminiClient(apiKey);
        const testModel = resolveGeminiExtractionModel(rawModel);
        const response = await withAiRetry(
          () => aiClient.models.generateContent({
            model: testModel,
            contents: 'Return JSON: {"status": "ok", "provider": "gemini"}',
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: import_genai.Type.OBJECT,
                properties: {
                  status: { type: import_genai.Type.STRING },
                  provider: { type: import_genai.Type.STRING }
                },
                required: ["status", "provider"]
              },
              ...supportsThinkingConfig(testModel) ? { thinkingConfig: { thinkingLevel: import_genai.ThinkingLevel.LOW } } : {}
            }
          })
        );
        const latencyMs = Date.now() - startedAt;
        const responseText = (response.text || "").trim();
        return res.json({
          success: true,
          provider: "gemini",
          model: testModel,
          transcriptionModel: GEMINI_TRANSCRIPTION_MODEL,
          usedServerKey,
          latencyMs,
          message: `\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 Gemini (${testModel} + ${GEMINI_TRANSCRIPTION_MODEL}) \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0631\u0642\u0631\u0627\u0631 \u0634\u062F (${latencyMs}ms).`,
          rawResponse: responseText
        });
      } else if (provider === "openai" || provider === "custom") {
        const targetUrl = await assertSafeOutboundUrlResolved(
          baseUrl ? `${baseUrl.replace(/\/$/, "")}/chat/completions` : "https://api.openai.com/v1/chat/completions",
          { allowLocalProxy: false }
        );
        const targetModel = rawModel || (provider === "openai" ? "gpt-4o-mini" : "custom-model");
        const response = await fetch(targetUrl, {
          method: "POST",
          redirect: "error",
          headers: {
            "Content-Type": "application/json",
            ...apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
          },
          body: JSON.stringify({
            model: targetModel,
            messages: [{ role: "user", content: 'Respond strictly with JSON: {"status":"ok"}' }],
            max_tokens: 30
          }),
          signal: AbortSignal.timeout(15e3)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          return res.status(400).json({
            success: false,
            error: data?.error?.message || `\u062E\u0637\u0627 \u062F\u0631 \u0628\u0631\u0642\u0631\u0627\u0631\u06CC \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 ${provider} (\u06A9\u062F ${response.status})`
          });
        }
        const latencyMs = Date.now() - startedAt;
        return res.json({
          success: true,
          provider,
          model: targetModel,
          latencyMs,
          message: `\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u0633\u0631\u0648\u06CC\u0633 ${provider} (${targetModel}) \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0631\u0642\u0631\u0627\u0631 \u0634\u062F (${latencyMs}ms).`,
          data: data.choices?.[0]?.message?.content
        });
      }
      return res.status(400).json({ success: false, error: "\u0627\u0631\u0627\u0626\u0647\u200C\u062F\u0647\u0646\u062F\u0647 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
    } catch (err) {
      console.error("[AI Test Connection] Error:", err);
      return res.status(500).json({
        success: false,
        error: formatAiErrorPersian(err)
      });
    }
  });
  app2.post("/api/ai/process-voice", requireAdminOrInventory2, async (req, res) => {
    const startedAt = Date.now();
    let activeProvider = "gemini";
    let activeModel = "-";
    try {
      const { audioBase64, mimeType, text } = req.body || {};
      const cleanText = String(text || "").trim();
      if (!audioBase64 && !cleanText) {
        return res.status(400).json({ success: false, error: "\u0641\u0627\u06CC\u0644 \u0635\u0648\u062A\u06CC \u06CC\u0627 \u0645\u062A\u0646 \u0646\u0645\u0648\u0646\u0647 \u0628\u0631\u0627\u06CC \u062A\u062D\u0644\u06CC\u0644 \u0627\u0631\u0633\u0627\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
      }
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      activeProvider = String(settings?.aiProvider || "gemini");
      activeModel = String(settings?.aiModel || "-");
      const products = Array.isArray(dbData?.products) ? dbData.products : [];
      let audioBuffer;
      if (audioBase64) {
        const cleanBase64 = String(audioBase64).replace(/^data:[^,]*;base64,/i, "").trim();
        audioBuffer = Buffer.from(cleanBase64, "base64");
        if (audioBuffer.length === 0) {
          return res.status(400).json({ success: false, error: "\u0641\u0627\u06CC\u0644 \u0635\u0648\u062A\u06CC \u0627\u0631\u0633\u0627\u0644\u06CC \u062E\u0627\u0644\u06CC \u0627\u0633\u062A." });
        }
        if (audioBuffer.length > MAX_VOICE_AUDIO_BYTES) {
          return res.status(413).json({ success: false, error: "\u062D\u062C\u0645 \u0641\u0627\u06CC\u0644 \u0635\u0648\u062A\u06CC \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 (\u06F1\u06F5 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A) \u0627\u0633\u062A." });
        }
      }
      const cleanMime = String(mimeType || "audio/ogg").split(";")[0].trim() || "audio/ogg";
      const result = await processVoiceWithAI(
        {
          audioBuffer,
          mimeType: cleanMime,
          textInput: cleanText || void 0
        },
        settings,
        products
      );
      recordAiVoiceLog({
        source: "studio_test",
        provider: activeProvider,
        model: result.engineUsed,
        transcriptionModel: result.transcriptionModel,
        durationMs: result.durationMs,
        status: "success",
        itemCount: result.items.length,
        matchedCount: result.items.filter((i) => i.matchConfidence !== "unmatched").length,
        sender: "\u0622\u0632\u0645\u0627\u06CC\u0634\u06AF\u0627\u0647 \u062A\u0633\u062A \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631\u06CC\u062A",
        transcriptPreview: result.transcript.slice(0, 120)
      });
      return res.json({ success: true, ...result });
    } catch (err) {
      console.error("[AI Process Voice] Error:", err);
      const friendlyError = formatAiErrorPersian(err);
      recordAiVoiceLog({
        source: "studio_test",
        provider: activeProvider,
        model: activeModel,
        durationMs: Date.now() - startedAt,
        status: "error",
        itemCount: 0,
        matchedCount: 0,
        sender: "\u0622\u0632\u0645\u0627\u06CC\u0634\u06AF\u0627\u0647 \u062A\u0633\u062A \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631\u06CC\u062A",
        error: friendlyError
      });
      return res.status(500).json({ success: false, error: friendlyError });
    }
  });
}

// server/routes/telegramWebhookRoutes.ts
var import_crypto10 = __toESM(require("crypto"), 1);
async function updateOrSendTelegramReply(botToken, chatId, replyToMessageId, statusMessageId, htmlText) {
  if (statusMessageId) {
    const edited = await callTelegramApi("editMessageText", {
      token: botToken,
      body: {
        chat_id: chatId,
        message_id: statusMessageId,
        text: htmlText,
        parse_mode: "HTML"
      }
    });
    if (edited.ok) {
      return {
        ok: true,
        messageId: Number(edited?.data?.result?.message_id || statusMessageId) || statusMessageId
      };
    }
  }
  const sent = await callTelegramApi("sendMessage", {
    token: botToken,
    body: {
      chat_id: chatId,
      ...replyToMessageId ? { reply_to_message_id: replyToMessageId } : {},
      text: htmlText,
      parse_mode: "HTML"
    }
  });
  return {
    ok: Boolean(sent?.ok),
    messageId: Number(sent?.data?.result?.message_id || 0) || void 0
  };
}
async function recordPendingTelegramMessagesOnReceipt(receiptId, pendingMessages) {
  if (!receiptId || pendingMessages.length === 0) return;
  try {
    await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const list = Array.isArray(currentDb.inboundReceipts) ? currentDb.inboundReceipts : [];
      const idx = list.findIndex((r) => r && r.id === receiptId);
      if (idx < 0) return;
      const existing = list[idx];
      if (existing.telegramPendingMessagesCleared || existing.status !== "pending_verification") return;
      list[idx] = {
        ...existing,
        telegramPendingMessages: pendingMessages
      };
      currentDb.inboundReceipts = list;
      currentDb.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      await writeDatabaseAsync(currentDb, true, true);
      if (getPostgresStatus().connected) {
        await saveStateToPostgres(currentDb);
      }
    });
  } catch (err) {
    console.warn("[Telegram Webhook] Failed to record pending Telegram message IDs:", err?.message || err);
  }
}
function buildInboundReceiptConfirmTelegramHtml(receipt, settings) {
  const storeName = String(settings?.storeName || "\u0633\u0627\u0645\u0627\u0646\u0647 \u0628\u0627\u0632\u0631\u06AF\u0627\u0646\u06CC \u0648 \u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631\u06CC");
  const hasDiscrepancy = receipt?.status === "has_discrepancy" || Number(receipt?.totalDiscrepancy || 0) !== 0;
  const items = Array.isArray(receipt?.items) ? receipt.items : [];
  const itemsLines = [];
  if (items.length > 0) {
    itemsLines.push(`\u{1F4E6} <b>\u0627\u0642\u0644\u0627\u0645 \u062A\u0627\u06CC\u06CC\u062F\u0634\u062F\u0647 (${toPersianDigitsServer(items.length)} \u0631\u062F\u06CC\u0641):</b>`);
    items.slice(0, 12).forEach((item, idx) => {
      const unit = item?.unit ? ` ${escapeTelegramHtml(String(item.unit))}` : "";
      const disc = Number(item?.discrepancy || 0);
      const diffNote = disc !== 0 ? ` (${disc > 0 ? "+" : ""}${toPersianDigitsServer(disc)} \u0645\u063A\u0627\u06CC\u0631\u062A)` : "";
      itemsLines.push(
        `  \u25AB\uFE0F ${toPersianDigitsServer(idx + 1)}. <b>${escapeTelegramHtml(String(item?.productName || "-"))}</b>: ${toPersianDigitsServer(Number(item?.receivedQuantity || 0))}${unit}${diffNote}`
      );
    });
    if (items.length > 12) {
      itemsLines.push(`  \u25AB\uFE0F <i>... \u0648 ${toPersianDigitsServer(items.length - 12)} \u0642\u0644\u0645 \u062F\u06CC\u06AF\u0631</i>`);
    }
  }
  return [
    `\u2705 <b>\u062A\u0627\u06CC\u06CC\u062F \u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627 \u0628\u0647 \u0627\u0646\u0628\u0627\u0631</b>`,
    `\u25AB\uFE0F \u0634\u0645\u0627\u0631\u0647 \u062D\u0648\u0627\u0644\u0647: <code>#${escapeTelegramHtml(toPersianDigitsServer(receipt?.receiptNumber || "-"))}</code>`,
    receipt?.supplierName ? `\u25AB\uFE0F \u062A\u0627\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647: <b>${escapeTelegramHtml(String(receipt.supplierName))}</b>` : "",
    receipt?.purchaseInvoiceNumber ? `\u25AB\uFE0F \u0645\u0631\u062C\u0639: <code>${escapeTelegramHtml(toPersianDigitsServer(receipt.purchaseInvoiceNumber))}</code>` : "",
    `\u25AB\uFE0F \u0648\u0636\u0639\u06CC\u062A: ${hasDiscrepancy ? `\u26A0\uFE0F \u062A\u0627\u06CC\u06CC\u062F \u0628\u0627 \u0645\u063A\u0627\u06CC\u0631\u062A (${toPersianDigitsServer(Math.abs(Number(receipt?.totalDiscrepancy || 0)))} \u0648\u0627\u062D\u062F)` : "\u2705 \u062A\u0627\u06CC\u06CC\u062F \u06A9\u0627\u0645\u0644 \u0648 \u062B\u0628\u062A \u062F\u0631 \u06A9\u0627\u0631\u062F\u06A9\u0633 \u0627\u0646\u0628\u0627\u0631"}`,
    `\u25AB\uFE0F \u062A\u0639\u062F\u0627\u062F \u062A\u062D\u0648\u06CC\u0644\u200C\u0634\u062F\u0647: <b>${toPersianDigitsServer(Number(receipt?.totalReceivedQuantity || 0))} \u0627\u0632 ${toPersianDigitsServer(Number(receipt?.totalExpectedQuantity || 0))} \u0648\u0627\u062D\u062F</b>`,
    ...itemsLines,
    receipt?.verifiedBy ? `\u25AB\uFE0F \u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631 \u062A\u0627\u06CC\u06CC\u062F\u06A9\u0646\u0646\u062F\u0647: <b>${escapeTelegramHtml(String(receipt.verifiedBy))}</b>` : "",
    receipt?.verifiedDate ? `\u25AB\uFE0F \u0632\u0645\u0627\u0646 \u062A\u0627\u06CC\u06CC\u062F: ${escapeTelegramHtml(toPersianDigitsServer(receipt.verifiedDate))}` : "",
    receipt?.warehouseNotes ? `\u25AB\uFE0F \u06CC\u0627\u062F\u062F\u0627\u0634\u062A \u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631: <i>\xAB${escapeTelegramHtml(String(receipt.warehouseNotes))}\xBB</i>` : "",
    storeName ? `\u{1F3EA} <i>${escapeTelegramHtml(storeName)}</i>` : ""
  ].filter(Boolean).join("\n");
}
function registerTelegramWebhookRoutes(app2, deps) {
  const { requireAdmin: requireAdmin2 } = deps;
  app2.post("/api/telegram/complete-inbound-notification", async (req, res) => {
    try {
      const authUser = req.authUser;
      const isAllowed = Boolean(authUser) && (isAdminUser(authUser) || authUser?.role === "warehouse" || Boolean(authUser?.permissions?.canManageInventory));
      if (!isAllowed) {
        return res.status(403).json({
          success: false,
          error: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u0627\u0631\u0633\u0627\u0644 \u062A\u0627\u06CC\u06CC\u062F\u06CC\u0647 \u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F."
        });
      }
      const receiptId = String(req.body?.receiptId || "").trim();
      if (!receiptId) {
        return res.status(400).json({ success: false, error: "\u0634\u0646\u0627\u0633\u0647 \u062D\u0648\u0627\u0644\u0647 \u0648\u0631\u0648\u062F \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A." });
      }
      const { data: dbData } = await getLatestConvergedDatabase();
      const serverSettings = dbData?.settings || {};
      const botToken = sanitizeTelegramBotToken(
        serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN
      );
      const apiUrl = serverSettings?.telegramApiUrl;
      const proxyUrl = serverSettings?.telegramProxyUrl;
      if (!botToken) {
        return res.json({
          success: false,
          skipped: true,
          deletedCount: 0,
          sentChatIds: [],
          error: "\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."
        });
      }
      const list = Array.isArray(dbData?.inboundReceipts) ? dbData.inboundReceipts : [];
      const serverReceipt = list.find((r) => r && r.id === receiptId);
      if (!serverReceipt) {
        return res.status(404).json({ success: false, error: "\u062D\u0648\u0627\u0644\u0647 \u0648\u0631\u0648\u062F \u062F\u0631 \u0633\u0631\u0648\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      }
      const isTelegramOrigin = serverReceipt.source === "telegram_photo" || serverReceipt.source === "telegram_voice";
      const pendingListRaw = Array.isArray(serverReceipt.telegramPendingMessages) ? serverReceipt.telegramPendingMessages : [];
      if (!isTelegramOrigin && pendingListRaw.length === 0) {
        return res.json({
          success: true,
          skipped: true,
          deletedCount: 0,
          sentChatIds: []
        });
      }
      const deletedKeys = /* @__PURE__ */ new Set();
      const targetChatIds = /* @__PURE__ */ new Set();
      let deletedCount = 0;
      const errors = [];
      for (const entry of pendingListRaw) {
        const cId = String(entry?.chatId || "").trim();
        const mId = Number(entry?.messageId || 0);
        if (!cId || !/^(?:-?\d+|@[a-zA-Z0-9_]{3,})$/.test(cId)) continue;
        targetChatIds.add(cId);
        if (mId > 0) {
          const key = `${cId}:${mId}`;
          if (deletedKeys.has(key)) continue;
          deletedKeys.add(key);
          try {
            const delRes = await callTelegramApi("deleteMessage", {
              token: botToken,
              apiUrl,
              proxyUrl,
              body: { chat_id: cId, message_id: mId }
            });
            if (delRes.ok) {
              deletedCount += 1;
            } else {
              console.warn("[Telegram] deleteMessage non-ok:", key, delRes?.data?.description);
            }
          } catch (delErr) {
            console.warn("[Telegram] deleteMessage error:", key, delErr?.message || delErr);
          }
        }
      }
      const senderChatId = String(serverReceipt?.voiceSender?.chatId || "").trim();
      if (isTelegramOrigin && senderChatId && /^(?:-?\d+|@[a-zA-Z0-9_]{3,})$/.test(senderChatId)) {
        targetChatIds.add(senderChatId);
      }
      const defaultChannelChatId = String(
        serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || ""
      ).trim();
      const shouldIncludeDefaultChannel = Boolean(
        serverSettings?.telegramBotEnabled && (serverSettings?.telegramAutoSendInboundReceiptConfirm ?? Boolean(serverSettings?.telegramAutoSendInboundReceipt)) && defaultChannelChatId
      );
      if (shouldIncludeDefaultChannel && defaultChannelChatId) {
        targetChatIds.add(defaultChannelChatId);
      }
      const clientSnap = req.body?.receiptSnapshot && typeof req.body.receiptSnapshot === "object" ? req.body.receiptSnapshot : null;
      const safeStatus = clientSnap?.status === "confirmed" || clientSnap?.status === "has_discrepancy" ? clientSnap.status : serverReceipt.status;
      const safeItems = Array.isArray(clientSnap?.items) ? clientSnap.items.slice(0, 100).map((it) => ({
        productName: String(it?.productName || "-").slice(0, 160),
        unit: it?.unit ? String(it.unit).slice(0, 30) : void 0,
        receivedQuantity: Math.max(0, Number(it?.receivedQuantity) || 0),
        discrepancy: Number.isFinite(Number(it?.discrepancy)) ? Number(it.discrepancy) : 0
      })) : serverReceipt.items;
      const receiptForMessage = {
        ...serverReceipt,
        status: safeStatus,
        supplierName: clientSnap?.supplierName ? String(clientSnap.supplierName).slice(0, 160) : serverReceipt.supplierName,
        purchaseInvoiceNumber: clientSnap?.purchaseInvoiceNumber ? String(clientSnap.purchaseInvoiceNumber).slice(0, 80) : serverReceipt.purchaseInvoiceNumber,
        verifiedBy: clientSnap?.verifiedBy ? String(clientSnap.verifiedBy).slice(0, 120) : serverReceipt.verifiedBy,
        verifiedDate: clientSnap?.verifiedDate ? String(clientSnap.verifiedDate).slice(0, 60) : serverReceipt.verifiedDate,
        warehouseNotes: clientSnap?.warehouseNotes ? String(clientSnap.warehouseNotes).slice(0, 500) : serverReceipt.warehouseNotes,
        totalReceivedQuantity: Number.isFinite(Number(clientSnap?.totalReceivedQuantity)) ? Math.max(0, Number(clientSnap.totalReceivedQuantity)) : serverReceipt.totalReceivedQuantity,
        totalExpectedQuantity: Number.isFinite(Number(clientSnap?.totalExpectedQuantity)) ? Math.max(0, Number(clientSnap.totalExpectedQuantity)) : serverReceipt.totalExpectedQuantity,
        totalDiscrepancy: Number.isFinite(Number(clientSnap?.totalDiscrepancy)) ? Number(clientSnap.totalDiscrepancy) : serverReceipt.totalDiscrepancy,
        items: safeItems
      };
      const htmlMessage = buildInboundReceiptConfirmTelegramHtml(receiptForMessage, serverSettings).slice(0, 4096);
      const sentChatIds = [];
      for (const cId of targetChatIds) {
        try {
          let sendRes = await callTelegramApi("sendMessage", {
            token: botToken,
            apiUrl,
            proxyUrl,
            body: {
              chat_id: cId,
              text: htmlMessage,
              parse_mode: "HTML"
            }
          });
          if (!sendRes.ok && sendRes?.data?.description?.includes("can't parse entities")) {
            sendRes = await callTelegramApi("sendMessage", {
              token: botToken,
              apiUrl,
              proxyUrl,
              body: {
                chat_id: cId,
                text: htmlMessage.replace(/<[^>]+>/g, "")
              }
            });
          }
          if (sendRes.ok) {
            sentChatIds.push(cId);
          } else {
            errors.push(`${cId}: ${sendRes?.data?.description || "\u062E\u0637\u0627 \u062F\u0631 \u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645"}`);
          }
        } catch (sendErr) {
          errors.push(`${cId}: ${sendErr?.message || "\u062E\u0637\u0627\u06CC \u0634\u0628\u06A9\u0647"}`);
        }
      }
      if (serverReceipt) {
        await enqueueDbWrite(async () => {
          const { data: currentDb } = await getLatestConvergedDatabase(true);
          const curList = Array.isArray(currentDb.inboundReceipts) ? currentDb.inboundReceipts : [];
          const idx = curList.findIndex((r) => r && r.id === receiptId);
          if (idx >= 0) {
            curList[idx] = {
              ...curList[idx],
              telegramPendingMessages: [],
              telegramPendingMessagesCleared: true
            };
            currentDb.inboundReceipts = curList;
            currentDb.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
            await writeDatabaseAsync(currentDb, true, true);
            if (getPostgresStatus().connected) {
              await saveStateToPostgres(currentDb);
            }
          }
        });
      }
      return res.json({
        success: sentChatIds.length > 0 || deletedCount > 0,
        deletedCount,
        sentChatIds,
        errors
      });
    } catch (err) {
      console.error("[Telegram] complete-inbound-notification error:", err);
      return res.status(500).json({
        success: false,
        deletedCount: 0,
        sentChatIds: [],
        error: err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u0628\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u06CC\u0627\u0645 \u062A\u0644\u06AF\u0631\u0627\u0645"
      });
    }
  });
  app2.post("/api/telegram/webhook", telegramWebhookLimiter, async (req, res) => {
    res.status(200).json({ ok: true });
    let activeBotToken = "";
    let activeChatId;
    let activeReplyMsgId;
    let statusMsgId;
    let senderLabel = "\u06A9\u0627\u0631\u0628\u0631 \u062A\u0644\u06AF\u0631\u0627\u0645";
    const webhookStartedAt = Date.now();
    try {
      const update = req.body;
      if (!update || typeof update !== "object") return;
      const message = update.message || update.edited_message;
      if (!message || !message.chat?.id) return;
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      const expectedSecret = String(settings?.telegramWebhookSecret || "").trim();
      const receivedSecret = String(req.headers["x-telegram-bot-api-secret-token"] || "").trim();
      const expectedSecretHash = import_crypto10.default.createHash("sha256").update(expectedSecret).digest();
      const receivedSecretHash = import_crypto10.default.createHash("sha256").update(receivedSecret).digest();
      if (!expectedSecret || !receivedSecret || !import_crypto10.default.timingSafeEqual(expectedSecretHash, receivedSecretHash)) {
        console.warn("[Telegram Webhook] Rejected request: missing or invalid secret token.");
        return;
      }
      const botToken = sanitizeTelegramBotToken(settings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);
      if (!botToken || !settings.telegramBotEnabled) {
        return;
      }
      activeBotToken = botToken;
      const chatId = message.chat.id;
      activeChatId = chatId;
      activeReplyMsgId = message.message_id;
      const sender = message.from || {};
      senderLabel = [sender.first_name, sender.last_name].filter(Boolean).join(" ").trim() || (sender.username ? `@${sender.username}` : `\u0686\u062A ${chatId}`);
      const rawText = String(message.text || "").trim();
      const captionHint = String(message.caption || "").trim();
      if (rawText.startsWith("/myid") || rawText === "/id") {
        await callTelegramApi("sendMessage", {
          token: botToken,
          body: {
            chat_id: chatId,
            reply_to_message_id: message.message_id,
            text: [
              "\u{1F194} <b>\u0634\u0646\u0627\u0633\u0647 \u0686\u062A (Chat ID) \u0634\u0645\u0627:</b>",
              `<code>${escapeTelegramHtml(String(chatId))}</code>`,
              "",
              "\u0628\u0631\u0627\u06CC \u0645\u062D\u062F\u0648\u062F\u0633\u0627\u0632\u06CC \u062F\u0633\u062A\u0631\u0633\u06CC \u062B\u0628\u062A \u0648\u06CC\u0633 \u062F\u0631 \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631\u06CC\u062A\u060C \u0627\u06CC\u0646 \u0639\u062F\u062F \u0631\u0627 \u062F\u0631 \u0628\u062E\u0634 \xAB\u0686\u062A\u200C\u0647\u0627\u06CC \u0645\u062C\u0627\u0632\xBB \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F."
            ].join("\n"),
            parse_mode: "HTML"
          }
        });
        return;
      }
      if (rawText.startsWith("/start") || rawText.startsWith("/help")) {
        const welcomeText = [
          "\u{1F44B} <b>\u062F\u0633\u062A\u06CC\u0627\u0631 \u0647\u0648\u0634\u0645\u0646\u062F \u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627 \u0628\u0647 \u0627\u0646\u0628\u0627\u0631</b>",
          "",
          "\u{1F4F8} <b>\u062B\u0628\u062A \u0628\u0627 \u0639\u06A9\u0633 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F (\u062C\u062F\u06CC\u062F):</b>",
          "\u0639\u06A9\u0633 \u06CC\u0627 \u0641\u0627\u06CC\u0644 PDF \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u0631\u0627 \u0645\u0633\u062A\u0642\u06CC\u0645 \u062F\u0631 \u0647\u0645\u06CC\u0646 \u06AF\u0631\u0648\u0647 \u0627\u0631\u0633\u0627\u0644 \u06A9\u0646\u06CC\u062F \u062A\u0627 \u0627\u0642\u0644\u0627\u0645 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u0648 \u062D\u0648\u0627\u0644\u0647 \u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627 \u062B\u0628\u062A \u0634\u0648\u062F.",
          "",
          "\u{1F399}\uFE0F <b>\u062B\u0628\u062A \u0628\u0627 \u067E\u06CC\u0627\u0645 \u0635\u0648\u062A\u06CC (Voice):</b>",
          "\u06A9\u0627\u0641\u06CC\u0633\u062A \u0648\u06CC\u0633 \u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627 \u0631\u0627 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F\u061B \u0645\u062B\u0644\u0627\u064B:",
          "<i>\xAB\u0633\u0644\u0627\u0645\u060C \u0627\u0645\u0631\u0648\u0632 \u06F2\u06F0 \u067E\u0627\u06A9\u062A \u0633\u06CC\u0645\u0627\u0646 \u062A\u06CC\u067E \u06F2 \u0648 \u06F5 \u0634\u0627\u062E\u0647 \u0644\u0648\u0644\u0647 \u067E\u0644\u06CC\u06A9\u0627 \u0627\u0632 \u0622\u0642\u0627\u06CC \u0631\u0636\u0627\u06CC\u06CC \u0648\u0627\u0631\u062F \u06A9\u0627\u0631\u06AF\u0627\u0647 \u0634\u062F.\xBB</i>",
          "",
          "\u270D\uFE0F <b>\u062B\u0628\u062A \u0628\u0627 \u067E\u06CC\u0627\u0645 \u0645\u062A\u0646\u06CC:</b>",
          "\u06A9\u0627\u0641\u06CC\u0633\u062A \u06A9\u0644\u0645\u0647 <b>\u0648\u0631\u0648\u062F</b> \u0631\u0627 \u062F\u0631 \u0627\u0628\u062A\u062F\u0627\u06CC \u067E\u06CC\u0627\u0645 \u0628\u0646\u0648\u06CC\u0633\u06CC\u062F (\u06CC\u0627 \u0627\u0632 <code>/in</code> \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F)\u061B \u0645\u062B\u0644\u0627\u064B:",
          "<code>\u0648\u0631\u0648\u062F \u06F2\u06F0 \u067E\u0627\u06A9\u062A \u0633\u06CC\u0645\u0627\u0646 \u062A\u06CC\u067E \u06F2 \u0648 \u06F5 \u0639\u062F\u062F \u06A9\u0644\u06CC\u062F \u0645\u06CC\u0646\u06CC\u0627\u062A\u0648\u0631\u06CC \u0627\u0632 \u0622\u0642\u0627\u06CC \u0631\u0636\u0627\u06CC\u06CC</code>",
          "",
          `\u{1F194} \u0634\u0646\u0627\u0633\u0647 \u0686\u062A \u0634\u0645\u0627: <code>${escapeTelegramHtml(String(chatId))}</code>`
        ].join("\n");
        await callTelegramApi("sendMessage", {
          token: botToken,
          body: { chat_id: chatId, text: welcomeText, parse_mode: "HTML" }
        });
        return;
      }
      const isVoice = Boolean(message.voice);
      const isAudio = Boolean(message.audio);
      const docMime = String(message.document?.mime_type || "").toLowerCase().trim();
      const docFileName = String(message.document?.file_name || "").toLowerCase().trim();
      const isDocumentAudio = Boolean(message.document && docMime.startsWith("audio/"));
      const isPhoto = Array.isArray(message.photo) && message.photo.length > 0;
      const isInvoiceDoc = Boolean(
        message.document && (/^(image\/(jpeg|jpg|png|webp|heic|heif)|application\/pdf)$/i.test(docMime) || (!docMime || docMime === "application/octet-stream") && /\.(jpe?g|png|webp|heic|heif|pdf)$/i.test(docFileName))
      );
      const isPhotoInbound = isPhoto || isInvoiceDoc;
      const normalizedLeadText = rawText.replace(/^[\s\u200B-\u200D\uFEFF]+/, "");
      const textInboundMatch = normalizedLeadText.match(
        /^(?:\/(?:in|ورود)|ورود(?:\s+کالا)?)(?:[:：\-،\s]+)([\s\S]+)/i
      );
      const isTextInbound = Boolean(textInboundMatch && textInboundMatch[1]?.trim());
      if (!isVoice && !isAudio && !isDocumentAudio && !isPhotoInbound && !isTextInbound) {
        return;
      }
      if (settings.aiVoiceInboundEnabled === false) {
        await callTelegramApi("sendMessage", {
          token: botToken,
          body: {
            chat_id: chatId,
            reply_to_message_id: message.message_id,
            text: "\u23F8\uFE0F \u0642\u0627\u0628\u0644\u06CC\u062A \u062B\u0628\u062A \u0647\u0648\u0634\u0645\u0646\u062F \u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0633\u06CC\u0633\u062A\u0645 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A.",
            parse_mode: "HTML"
          }
        });
        return;
      }
      const allowedChatIds = parseAllowedChatIds(settings.aiVoiceAllowedChatIds);
      if (allowedChatIds.size > 0) {
        const normalizedChatId = String(chatId).trim().toLowerCase();
        const chatUsername = message.chat?.username ? `@${String(message.chat.username).trim().toLowerCase()}` : "";
        const senderId = sender?.id ? String(sender.id).trim().toLowerCase() : "";
        const senderUsername = sender?.username ? `@${String(sender.username).trim().toLowerCase()}` : "";
        const isAuthorizedChat = allowedChatIds.has(normalizedChatId) || chatUsername && allowedChatIds.has(chatUsername) || senderId && allowedChatIds.has(senderId) || senderUsername && allowedChatIds.has(senderUsername);
        if (!isAuthorizedChat) {
          await callTelegramApi("sendMessage", {
            token: botToken,
            body: {
              chat_id: chatId,
              reply_to_message_id: message.message_id,
              text: [
                "\u26D4 <b>\u062F\u0633\u062A\u0631\u0633\u06CC \u062B\u0628\u062A \u0648\u0631\u0648\u062F\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0686\u062A \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A.</b>",
                `\u0634\u0646\u0627\u0633\u0647 \u0686\u062A \u0634\u0645\u0627: <code>${escapeTelegramHtml(String(chatId))}</code>`,
                "\u0644\u0637\u0641\u0627\u064B \u0627\u06CC\u0646 \u0634\u0646\u0627\u0633\u0647 \u0631\u0627 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0627\u0631\u0633\u0627\u0644 \u06A9\u0646\u06CC\u062F \u062A\u0627 \u062F\u0631 \u0644\u06CC\u0633\u062A \u0686\u062A\u200C\u0647\u0627\u06CC \u0645\u062C\u0627\u0632 \u062B\u0628\u062A \u0634\u0648\u062F."
              ].join("\n"),
              parse_mode: "HTML"
            }
          });
          return;
        }
      }
      const bestPhoto = isPhoto ? message.photo[message.photo.length - 1] : null;
      const fileUniqueId = bestPhoto?.file_unique_id || message.voice?.file_unique_id || message.audio?.file_unique_id || message.document?.file_unique_id || "";
      const dedupKey = update.update_id ? `upd:${update.update_id}` : fileUniqueId ? `file:${chatId}:${fileUniqueId}` : `msg:${chatId}:${message.message_id}`;
      if (isDuplicateTelegramVoiceUpdate(dedupKey)) {
        console.log(`[Telegram Webhook] Skipping duplicate update (${dedupKey}).`);
        return;
      }
      const ackText = isPhotoInbound ? "\u{1F4F8} <b>\u062A\u0635\u0648\u06CC\u0631 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u062F\u0631\u06CC\u0627\u0641\u062A \u0634\u062F.</b>\n\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u0627\u0642\u0644\u0627\u0645 \u0648 \u062A\u0637\u0628\u06CC\u0642 \u0628\u0627 \u0627\u0646\u0628\u0627\u0631 \u062A\u0648\u0633\u0637 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC..." : isTextInbound ? "\u{1F916} <b>\u067E\u06CC\u0627\u0645 \u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627 \u062F\u0631\u06CC\u0627\u0641\u062A \u0634\u062F.</b>\n\u062F\u0631 \u062D\u0627\u0644 \u062A\u062D\u0644\u06CC\u0644 \u0647\u0648\u0634\u0645\u0646\u062F \u0648 \u062A\u0637\u0628\u06CC\u0642 \u0627\u0642\u0644\u0627\u0645 \u0628\u0627 \u0627\u0646\u0628\u0627\u0631..." : "\u{1F399}\uFE0F <b>\u0648\u06CC\u0633 \u0634\u0645\u0627 \u062F\u0631\u06CC\u0627\u0641\u062A \u0634\u062F.</b>\n\u062F\u0631 \u062D\u0627\u0644 \u0631\u0648\u0646\u0648\u06CC\u0633\u06CC \u0641\u0627\u0631\u0633\u06CC \u0648 \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u0627\u0642\u0644\u0627\u0645 \u0648\u0631\u0648\u062F\u06CC \u0628\u0647 \u0627\u0646\u0628\u0627\u0631...";
      const ackRes = await callTelegramApi("sendMessage", {
        token: botToken,
        body: {
          chat_id: chatId,
          reply_to_message_id: message.message_id,
          text: ackText,
          parse_mode: "HTML"
        }
      });
      statusMsgId = ackRes?.data?.result?.message_id;
      const downloadTelegramMedia = async (fileId, reportedSize, maxBytes, label) => {
        if (!fileId) {
          throw new Error(`\u0634\u0646\u0627\u0633\u0647 ${label} \u062F\u0631 \u067E\u06CC\u0627\u0645 \u062A\u0644\u06AF\u0631\u0627\u0645 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.`);
        }
        if (reportedSize > maxBytes) {
          throw new Error(`\u062D\u062C\u0645 ${label} \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 (${Math.round(maxBytes / (1024 * 1024))} \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A) \u0627\u0633\u062A.`);
        }
        const { ok: fileOk, data: fileInfo } = await callTelegramApi(`getFile?file_id=${encodeURIComponent(fileId)}`, {
          token: botToken
        });
        const remotePath = String(fileInfo?.result?.file_path || "").trim();
        if (!fileOk || !remotePath || !/^[a-zA-Z0-9._\/-]+$/.test(remotePath) || remotePath.includes("..")) {
          throw new Error(`\u0627\u0645\u06A9\u0627\u0646 \u062F\u0631\u06CC\u0627\u0641\u062A \u0622\u062F\u0631\u0633 \u0645\u0639\u062A\u0628\u0631 ${label} \u0627\u0632 \u0633\u0631\u0648\u0631 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0634\u062A.`);
        }
        const rawTgBaseUrl = String(settings.telegramApiUrl || process.env.TELEGRAM_API_URL || "https://api.telegram.org").trim().replace(/\/+$/, "");
        const tgBaseUrl = (await assertSafeOutboundUrlResolved(rawTgBaseUrl, { allowLocalProxy: false })).replace(/\/+$/, "");
        const downloadUrl = `${tgBaseUrl}/file/bot${sanitizeTelegramBotToken(botToken)}/${remotePath}`;
        const proxyUrl = String(settings.telegramProxyUrl || "").trim();
        const dispatcher = await getTelegramDispatcher(proxyUrl);
        let buf = null;
        let lastDownloadError = null;
        try {
          const mediaRes = await fetch(downloadUrl, {
            redirect: "error",
            ...dispatcher ? { dispatcher } : {},
            signal: AbortSignal.timeout(3e4)
          });
          if (!mediaRes.ok) {
            throw new Error(`\u062E\u0637\u0627 \u062F\u0631 \u062F\u0627\u0646\u0644\u0648\u062F ${label} \u0627\u0632 \u062A\u0644\u06AF\u0631\u0627\u0645 (\u06A9\u062F ${mediaRes.status}).`);
          }
          buf = Buffer.from(await mediaRes.arrayBuffer());
        } catch (fetchErr) {
          lastDownloadError = fetchErr;
          if (proxyUrl && /(127\.0\.0\.1|localhost)/i.test(proxyUrl)) {
            try {
              const dockerHostProxy = proxyUrl.replace(/(127\.0\.0\.1|localhost)/i, "host.docker.internal");
              const dockerDispatcher = await getTelegramDispatcher(dockerHostProxy);
              if (dockerDispatcher) {
                const retryRes = await fetch(downloadUrl, {
                  redirect: "error",
                  dispatcher: dockerDispatcher,
                  signal: AbortSignal.timeout(3e4)
                });
                if (retryRes.ok) {
                  buf = Buffer.from(await retryRes.arrayBuffer());
                }
              }
            } catch (e) {
              lastDownloadError = e;
            }
          }
          if (!buf && !proxyUrl && tgBaseUrl.startsWith("https://")) {
            try {
              const fallbackRes = await downloadBufferWithHttpsFallback(downloadUrl, maxBytes, label);
              if (!fallbackRes.ok) {
                throw new Error(`\u062E\u0637\u0627 \u062F\u0631 \u062F\u0627\u0646\u0644\u0648\u062F ${label} \u0627\u0632 \u062A\u0644\u06AF\u0631\u0627\u0645 (\u06A9\u062F ${fallbackRes.status}).`);
              }
              buf = fallbackRes.buffer;
            } catch (e1) {
              lastDownloadError = e1;
              if (tgBaseUrl.includes("api.telegram.org")) {
                try {
                  const directRes = await downloadBufferWithHttpsFallback(downloadUrl, maxBytes, label, "149.154.167.220");
                  if (!directRes.ok) {
                    throw new Error(`\u062E\u0637\u0627 \u062F\u0631 \u062F\u0627\u0646\u0644\u0648\u062F ${label} \u0627\u0632 \u062A\u0644\u06AF\u0631\u0627\u0645 (\u06A9\u062F ${directRes.status}).`);
                  }
                  buf = directRes.buffer;
                } catch (e2) {
                  lastDownloadError = e2;
                }
              }
            }
          }
        }
        if (!buf) {
          throw lastDownloadError || new Error(`\u062E\u0637\u0627 \u062F\u0631 \u062F\u0627\u0646\u0644\u0648\u062F ${label} \u0627\u0632 \u062A\u0644\u06AF\u0631\u0627\u0645.`);
        }
        if (buf.length === 0) {
          throw new Error(`${label} \u062F\u0627\u0646\u0644\u0648\u062F\u0634\u062F\u0647 \u062E\u0627\u0644\u06CC \u0628\u0648\u062F.`);
        }
        if (buf.length > maxBytes) {
          throw new Error(`\u062D\u062C\u0645 ${label} \u0628\u06CC\u0634 \u0627\u0632 ${Math.round(maxBytes / (1024 * 1024))} \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A \u0627\u0633\u062A.`);
        }
        return buf;
      };
      const tehranNow = getTehranJalaliDateTime();
      const nowJalali = tehranNow.dateOnly;
      const nowTime = tehranNow.time.slice(0, 5);
      const productsList = Array.isArray(dbData?.products) ? dbData.products : [];
      if (isPhotoInbound) {
        const fileId = bestPhoto?.file_id || message.document?.file_id;
        const reportedSize = Number(bestPhoto?.file_size || message.document?.file_size || 0);
        const inferredExtMime = docFileName.endsWith(".pdf") ? "application/pdf" : docFileName.endsWith(".png") ? "image/png" : docFileName.endsWith(".webp") ? "image/webp" : "image/jpeg";
        const mediaMime = isPhoto ? "image/jpeg" : docMime && docMime !== "application/octet-stream" ? docMime : inferredExtMime;
        const mediaBuffer = await downloadTelegramMedia(
          fileId,
          reportedSize,
          MAX_INVOICE_MEDIA_BYTES,
          "\u062A\u0635\u0648\u06CC\u0631 \u0641\u0627\u06A9\u062A\u0648\u0631"
        );
        const photoResult = await processInvoicePhotoWithAI(
          {
            mediaBuffer,
            mimeType: mediaMime,
            captionHint: captionHint || void 0
          },
          settings,
          productsList
        );
        if (!photoResult.items || photoResult.items.length === 0) {
          recordAiVoiceLog({
            source: "telegram_photo",
            provider: settings?.aiProvider || "gemini",
            model: photoResult.engineUsed,
            durationMs: Date.now() - webhookStartedAt,
            status: "error",
            itemCount: 0,
            matchedCount: 0,
            sender: senderLabel,
            transcriptPreview: (photoResult.summary || captionHint || "\u062A\u0635\u0648\u06CC\u0631 \u0641\u0627\u06A9\u062A\u0648\u0631").slice(0, 120),
            error: "\u0647\u06CC\u0686 \u0631\u062F\u06CC\u0641 \u06A9\u0627\u0644\u0627\u06CC\u06CC \u062F\u0631 \u062A\u0635\u0648\u06CC\u0631 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062A\u0634\u062E\u06CC\u0635 \u062F\u0627\u062F\u0647 \u0646\u0634\u062F"
          });
          await updateOrSendTelegramReply(
            botToken,
            chatId,
            message.message_id,
            statusMsgId,
            [
              "\u26A0\uFE0F <b>\u0647\u06CC\u0686 \u0642\u0644\u0645 \u06A9\u0627\u0644\u0627\u06CC\u06CC \u062F\u0631 \u062A\u0635\u0648\u06CC\u0631 \u0627\u0631\u0633\u0627\u0644\u06CC \u062A\u0634\u062E\u06CC\u0635 \u062F\u0627\u062F\u0647 \u0646\u0634\u062F.</b>",
              photoResult.summary ? `
\u{1F4DD} <i>${escapeTelegramHtml(photoResult.summary)}</i>` : "",
              "",
              "\u{1F4A1} \u0644\u0637\u0641\u0627\u064B \u0639\u06A9\u0633\u06CC \u0648\u0627\u0636\u062D\u200C\u062A\u0631\u060C \u0628\u0627 \u0646\u0648\u0631 \u0645\u0646\u0627\u0633\u0628 \u0648 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u0645\u0633\u062A\u0642\u06CC\u0645 \u0627\u0632 \u062C\u062F\u0648\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u0627\u0631\u0633\u0627\u0644 \u06A9\u0646\u06CC\u062F."
            ].filter(Boolean).join("\n")
          );
          return;
        }
        const receiptCode2 = `REC-PH-${Date.now().toString().slice(-5)}`;
        const inboundItems2 = photoResult.items.map((it, idx) => {
          const matched = it.matchedProductId ? productsList.find((p) => p && p.id === it.matchedProductId) : null;
          const catalogPrice = matched ? Number(matched.buyPrice || matched.purchasePrice || 0) : 0;
          return {
            id: `item-${Date.now()}-${idx}`,
            productId: matched ? matched.id : `photo-prod-${Date.now()}-${idx}`,
            productName: matched ? matched.name : it.productName,
            productCode: matched ? matched.code || `PH-${idx + 1}` : "NEW-PHOTO",
            unit: it.unit || matched?.unit || "\u0639\u062F\u062F",
            expectedQuantity: Number(it.quantity) || 1,
            receivedQuantity: Number(it.quantity) || 1,
            discrepancy: 0,
            discrepancyReason: it.notes || "",
            buyPrice: it.unitPrice > 0 ? it.unitPrice : catalogPrice,
            matchConfidence: it.matchConfidence
          };
        });
        const allMatched2 = inboundItems2.every((it) => it.matchConfidence !== "unmatched");
        const autoConfirmAllowed2 = settings.aiVoiceRequireAdminApproval === false && allMatched2;
        const summaryText = photoResult.summary || `\u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F${photoResult.invoiceNumber ? ` \u0634\u0645\u0627\u0631\u0647 ${photoResult.invoiceNumber}` : ""}${photoResult.supplierName ? ` \u0627\u0632 ${photoResult.supplierName}` : ""} (${inboundItems2.length} \u0642\u0644\u0645 \u06A9\u0627\u0644\u0627)`;
        const parsedInvoiceDateMatch = String(photoResult.invoiceDate || "").trim().match(/^(1[34]\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
        const safePhotoDate = parsedInvoiceDateMatch ? `${parsedInvoiceDateMatch[1]}/${parsedInvoiceDateMatch[2].padStart(2, "0")}/${parsedInvoiceDateMatch[3].padStart(2, "0")}` : nowJalali;
        const newReceipt2 = {
          id: `inb-photo-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          receiptNumber: receiptCode2,
          purchaseInvoiceId: "",
          purchaseInvoiceNumber: photoResult.invoiceNumber || "\u0639\u06A9\u0633-\u062A\u0644\u06AF\u0631\u0627\u0645",
          supplierName: photoResult.supplierName || `${senderLabel} (\u062A\u0644\u06AF\u0631\u0627\u0645)`,
          date: safePhotoDate,
          status: autoConfirmAllowed2 ? "confirmed" : "pending_verification",
          ...autoConfirmAllowed2 ? { verifiedDate: nowJalali, verifiedBy: "\u062A\u0627\u06CC\u06CC\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC" } : {},
          items: inboundItems2,
          totalExpectedQuantity: inboundItems2.reduce((sum, i) => sum + i.expectedQuantity, 0),
          totalReceivedQuantity: inboundItems2.reduce((sum, i) => sum + i.receivedQuantity, 0),
          totalDiscrepancy: 0,
          source: "telegram_photo",
          ocrSummary: summaryText,
          voiceSender: {
            userId: sender.id,
            username: sender.username,
            firstName: senderLabel,
            chatId
          },
          ...!autoConfirmAllowed2 && statusMsgId ? { telegramPendingMessages: [{ chatId: String(chatId), messageId: Number(statusMsgId) }] } : {},
          createdByName: senderLabel,
          notes: `\u062B\u0628\u062A \u0647\u0648\u0634\u0645\u0646\u062F \u0627\u0632 \u062A\u0635\u0648\u06CC\u0631 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u062A\u0644\u06AF\u0631\u0627\u0645 (${senderLabel}).${photoResult.invoiceNumber ? ` \u0634\u0645\u0627\u0631\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631: ${photoResult.invoiceNumber}.` : ""}${photoResult.totalAmount > 0 ? ` \u062C\u0645\u0639 \u0641\u0627\u06A9\u062A\u0648\u0631: ${photoResult.totalAmount.toLocaleString("fa-IR")}.` : ""}${captionHint ? ` \u062A\u0648\u0636\u06CC\u062D \u0641\u0631\u0633\u062A\u0646\u062F\u0647: \xAB${captionHint}\xBB` : ""}`,
          warehouseNotes: autoConfirmAllowed2 ? "\u062B\u0628\u062A \u0648 \u0627\u0641\u0632\u0627\u06CC\u0634 \u0645\u0648\u062C\u0648\u062F\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0631 \u0627\u0633\u0627\u0633 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC" : "\u0627\u0633\u062A\u062E\u0631\u0627\u062C\u200C\u0634\u062F\u0647 \u0627\u0632 \u0639\u06A9\u0633 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u2014 \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC \u0648 \u062A\u0627\u06CC\u06CC\u062F \u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631",
          createdAt: nowJalali,
          createdAtMs: Date.now(),
          updatedAt: nowJalali
        };
        await enqueueDbWrite(async () => {
          const { data: currentDb } = await getLatestConvergedDatabase(true);
          const currentReceipts = Array.isArray(currentDb.inboundReceipts) ? [...currentDb.inboundReceipts] : [];
          currentReceipts.unshift(newReceipt2);
          currentDb.inboundReceipts = currentReceipts;
          if (autoConfirmAllowed2 && Array.isArray(currentDb.products)) {
            const currentMovements = Array.isArray(currentDb.movements) ? [...currentDb.movements] : [];
            for (const item of inboundItems2) {
              const prodIdx = currentDb.products.findIndex((p) => p && p.id === item.productId);
              if (prodIdx >= 0) {
                const prevStock = Number(currentDb.products[prodIdx].stock) || 0;
                const nextStock = prevStock + item.receivedQuantity;
                currentDb.products[prodIdx] = {
                  ...currentDb.products[prodIdx],
                  stock: nextStock,
                  updatedAt: nowJalali
                };
                currentMovements.unshift({
                  id: `mov-ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  productId: item.productId,
                  productName: item.productName,
                  type: "purchase",
                  quantity: item.receivedQuantity,
                  remainingStock: nextStock,
                  invoiceNumber: receiptCode2,
                  date: nowJalali,
                  note: `\u0648\u0631\u0648\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0632 \u0639\u06A9\u0633 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u062A\u0644\u06AF\u0631\u0627\u0645 (${receiptCode2}) \u062A\u0648\u0633\u0637 ${senderLabel}`
                });
              }
            }
            currentDb.movements = currentMovements;
          }
          const currentLogs = Array.isArray(currentDb.activityLogs) ? [...currentDb.activityLogs] : [];
          currentLogs.unshift({
            id: `log-ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            userId: "telegram-bot",
            userName: senderLabel,
            userRole: "system",
            userRoleTitle: "\u062F\u0633\u062A\u06CC\u0627\u0631 \u0647\u0648\u0634\u0645\u0646\u062F \u062A\u0644\u06AF\u0631\u0627\u0645",
            category: "warehouse",
            actionType: autoConfirmAllowed2 ? "telegram_photo_inbound_auto" : "telegram_photo_inbound_pending",
            actionTitle: autoConfirmAllowed2 ? "\u062B\u0628\u062A \u0648 \u062A\u0627\u06CC\u06CC\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0648\u0631\u0648\u062F \u0627\u0632 \u0639\u06A9\u0633 \u0641\u0627\u06A9\u062A\u0648\u0631" : "\u062B\u0628\u062A \u062D\u0648\u0627\u0644\u0647 \u0648\u0631\u0648\u062F \u0627\u0632 \u0639\u06A9\u0633 \u0641\u0627\u06A9\u062A\u0648\u0631 (\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0627\u06CC\u06CC\u062F)",
            details: `\u062D\u0648\u0627\u0644\u0647 ${receiptCode2} \u0634\u0627\u0645\u0644 ${inboundItems2.length} \u0642\u0644\u0645 \u06A9\u0627\u0644\u0627 \u0627\u0632 \u0639\u06A9\u0633 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0627\u0631\u0633\u0627\u0644\u06CC ${senderLabel}`,
            timestamp: `${nowJalali} - ${nowTime}`,
            dateOnly: nowJalali,
            createdAtMs: Date.now(),
            severity: allMatched2 ? "info" : "warning",
            entityType: "inbound_receipt",
            entityId: newReceipt2.id,
            entityLabel: receiptCode2
          });
          currentDb.activityLogs = currentLogs.slice(0, 2e3);
          currentDb.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
          await writeDatabaseAsync(currentDb, true, true);
          if (getPostgresStatus().connected) {
            await saveStateToPostgres(currentDb);
          }
        });
        const matchedCount2 = inboundItems2.filter((i) => i.matchConfidence !== "unmatched").length;
        const totalDurationMs2 = Date.now() - webhookStartedAt;
        recordAiVoiceLog({
          source: "telegram_photo",
          provider: settings?.aiProvider || "gemini",
          model: photoResult.engineUsed,
          durationMs: totalDurationMs2,
          status: "success",
          itemCount: inboundItems2.length,
          matchedCount: matchedCount2,
          sender: senderLabel,
          transcriptPreview: summaryText.slice(0, 120)
        });
        const itemsSummary2 = inboundItems2.map((it, idx) => {
          const badge = it.matchConfidence === "exact" ? "\u2705" : it.matchConfidence === "fuzzy" ? "\u{1F50E}" : "\u{1F195}";
          const priceNote = it.buyPrice > 0 ? ` \u2022 \u0641\u06CC ${it.buyPrice.toLocaleString("fa-IR")}` : "";
          return `  ${idx + 1}. ${badge} <b>${escapeTelegramHtml(it.productName)}</b>: ${it.expectedQuantity} ${escapeTelegramHtml(it.unit)}${priceNote}`;
        }).join("\n");
        const unmatchedNote2 = matchedCount2 < inboundItems2.length ? "\n\u26A0\uFE0F <i>\u0627\u0642\u0644\u0627\u0645 \u0628\u0627 \u0639\u0644\u0627\u0645\u062A \u{1F195} \u062F\u0631 \u0627\u0646\u0628\u0627\u0631 \u062A\u0637\u0628\u06CC\u0642 \u0642\u0637\u0639\u06CC \u0646\u062F\u0627\u0634\u062A\u0646\u062F \u0648 \u0647\u0646\u06AF\u0627\u0645 \u062A\u0627\u06CC\u06CC\u062F \u0642\u0627\u0628\u0644 \u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u06A9\u0627\u0644\u0627\u06CC \u0645\u0648\u062C\u0648\u062F \u0647\u0633\u062A\u0646\u062F.</i>" : "";
        const replyText2 = [
          `\u{1F4F8} <b>\u062D\u0648\u0627\u0644\u0647 \u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627 \u0627\u0632 \u0639\u06A9\u0633 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062B\u0628\u062A \u0634\u062F</b> (<code>${escapeTelegramHtml(receiptCode2)}</code>)`,
          photoResult.invoiceNumber ? `\u{1F9FE} <b>\u0634\u0645\u0627\u0631\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631:</b> <code>${escapeTelegramHtml(photoResult.invoiceNumber)}</code>` : "",
          photoResult.supplierName ? `\u{1F3E2} <b>\u062A\u0627\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647:</b> ${escapeTelegramHtml(photoResult.supplierName)}` : "",
          photoResult.totalAmount > 0 ? `\u{1F4B0} <b>\u062C\u0645\u0639 \u06A9\u0644 \u0641\u0627\u06A9\u062A\u0648\u0631:</b> ${photoResult.totalAmount.toLocaleString("fa-IR")}` : "",
          senderLabel ? `\u{1F468}\u200D\u{1F4BC} <b>\u062B\u0628\u062A\u200C\u06A9\u0646\u0646\u062F\u0647:</b> <b>${escapeTelegramHtml(senderLabel)}</b>` : "",
          "",
          `\u{1F4E6} <b>\u0627\u0642\u0644\u0627\u0645 \u0627\u0633\u062A\u062E\u0631\u0627\u062C\u200C\u0634\u062F\u0647 (${inboundItems2.length} \u0631\u062F\u06CC\u0641):</b>`,
          itemsSummary2,
          unmatchedNote2,
          "",
          autoConfirmAllowed2 ? "\u{1F7E2} <b>\u0648\u0636\u0639\u06CC\u062A:</b> \u062A\u0627\u06CC\u06CC\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0646\u062C\u0627\u0645 \u0634\u062F \u0648 \u0645\u0648\u062C\u0648\u062F\u06CC \u0627\u0646\u0628\u0627\u0631 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u06AF\u0631\u062F\u06CC\u062F." : "\u23F3 <b>\u0648\u0636\u0639\u06CC\u062A:</b> \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC \u0648 \u062A\u0627\u06CC\u06CC\u062F \u0646\u0647\u0627\u06CC\u06CC \u062F\u0631 \u0628\u062E\u0634 \xAB\u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631\u06CC \u203A \u062D\u0648\u0627\u0644\u0647\u200C\u0647\u0627\u06CC \u0648\u0631\u0648\u062F\xBB",
          `\u26A1 \u0632\u0645\u0627\u0646 \u067E\u0631\u062F\u0627\u0632\u0634: ${(totalDurationMs2 / 1e3).toFixed(1)} \u062B\u0627\u0646\u06CC\u0647`
        ].filter((line) => line !== "").join("\n");
        const replyResult2 = await updateOrSendTelegramReply(botToken, chatId, message.message_id, statusMsgId, replyText2);
        const pendingPhotoMsgs = [];
        if (!autoConfirmAllowed2 && replyResult2.messageId) {
          pendingPhotoMsgs.push({ chatId: String(chatId), messageId: replyResult2.messageId });
        }
        const defaultChannelChatId2 = String(settings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || "").trim();
        const shouldForwardWebhookInbound2 = autoConfirmAllowed2 ? settings?.telegramAutoSendInboundReceiptConfirm ?? Boolean(settings?.telegramAutoSendInboundReceipt) : settings?.telegramAutoSendInboundReceiptIssue ?? Boolean(settings?.telegramAutoSendInboundReceipt);
        if (settings?.telegramBotEnabled && shouldForwardWebhookInbound2 && defaultChannelChatId2 && defaultChannelChatId2 !== String(chatId).trim()) {
          const fwdRes = await callTelegramApi("sendMessage", {
            token: botToken,
            apiUrl: settings?.telegramApiUrl,
            proxyUrl: settings?.telegramProxyUrl,
            body: {
              chat_id: defaultChannelChatId2,
              text: replyText2,
              parse_mode: "HTML"
            }
          }).catch((e) => {
            console.warn("[Telegram Webhook] Forward photo inbound notification error:", e);
            return null;
          });
          const fwdMsgId = Number(fwdRes?.data?.result?.message_id || 0);
          if (!autoConfirmAllowed2 && fwdRes?.ok && fwdMsgId > 0) {
            pendingPhotoMsgs.push({
              chatId: String(defaultChannelChatId2),
              messageId: fwdMsgId,
              isForwardedChannel: true
            });
          }
        }
        if (!autoConfirmAllowed2 && pendingPhotoMsgs.length > 0) {
          const seededMatches = pendingPhotoMsgs.length === 1 && statusMsgId && pendingPhotoMsgs[0].chatId === String(chatId) && pendingPhotoMsgs[0].messageId === Number(statusMsgId);
          if (!seededMatches) {
            await recordPendingTelegramMessagesOnReceipt(newReceipt2.id, pendingPhotoMsgs);
          }
        }
        return;
      }
      let audioBuffer;
      let mimeType = "audio/ogg";
      if (!isTextInbound) {
        const fileId = message.voice?.file_id || message.audio?.file_id || message.document?.file_id;
        const reportedSize = Number(message.voice?.file_size || message.audio?.file_size || message.document?.file_size || 0);
        mimeType = message.voice?.mime_type || message.audio?.mime_type || message.document?.mime_type || "audio/ogg";
        audioBuffer = await downloadTelegramMedia(
          fileId,
          reportedSize,
          MAX_VOICE_AUDIO_BYTES,
          "\u0641\u0627\u06CC\u0644 \u0635\u0648\u062A\u06CC"
        );
      }
      const aiResult = await processVoiceWithAI(
        {
          audioBuffer,
          mimeType,
          textInput: isTextInbound ? textInboundMatch?.[1]?.trim() : void 0,
          captionHint: captionHint || void 0
        },
        settings,
        productsList
      );
      if (!aiResult.items || aiResult.items.length === 0) {
        recordAiVoiceLog({
          source: isTextInbound ? "telegram_text" : "telegram_voice",
          provider: settings?.aiProvider || "gemini",
          model: aiResult.engineUsed,
          transcriptionModel: aiResult.transcriptionModel,
          durationMs: Date.now() - webhookStartedAt,
          status: "error",
          itemCount: 0,
          matchedCount: 0,
          sender: senderLabel,
          transcriptPreview: aiResult.transcript.slice(0, 120),
          error: "\u0647\u06CC\u0686 \u0642\u0644\u0645 \u06A9\u0627\u0644\u0627\u06CC\u06CC \u062A\u0634\u062E\u06CC\u0635 \u062F\u0627\u062F\u0647 \u0646\u0634\u062F"
        });
        await updateOrSendTelegramReply(
          botToken,
          chatId,
          message.message_id,
          statusMsgId,
          [
            "\u26A0\uFE0F <b>\u0647\u06CC\u0686 \u0642\u0644\u0645 \u06A9\u0627\u0644\u0627\u06CC\u06CC \u062F\u0631 \u0627\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u062A\u0634\u062E\u06CC\u0635 \u062F\u0627\u062F\u0647 \u0646\u0634\u062F.</b>",
            "",
            "\u{1F4DD} <b>\u0645\u062A\u0646 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC\u200C\u0634\u062F\u0647:</b>",
            `<i>\xAB${escapeTelegramHtml(aiResult.transcript)}\xBB</i>`,
            "",
            "\u{1F4A1} \u0644\u0637\u0641\u0627\u064B \u0646\u0627\u0645 \u06A9\u0627\u0644\u0627 \u0648 \u062A\u0639\u062F\u0627\u062F \u0622\u0646 \u0631\u0627 \u0648\u0627\u0636\u062D\u200C\u062A\u0631 \u0628\u06CC\u0627\u0646 \u06A9\u0646\u06CC\u062F (\u0645\u062B\u0627\u0644: \xAB\u06F1\u06F0 \u067E\u0627\u06A9\u062A \u0633\u06CC\u0645\u0627\u0646 \u062A\u06CC\u067E \u06F2\xBB)."
          ].join("\n")
        );
        return;
      }
      const receiptCode = `REC-VC-${Date.now().toString().slice(-5)}`;
      const inboundItems = aiResult.items.map((it, idx) => {
        const matched = it.matchedProductId ? productsList.find((p) => p && p.id === it.matchedProductId) : null;
        const catalogPrice = matched ? Number(matched.buyPrice || matched.purchasePrice || 0) : 0;
        const resolvedCategory = matched?.category || it.category || "";
        return {
          id: `item-${Date.now()}-${idx}`,
          productId: matched ? matched.id : `voice-prod-${Date.now()}-${idx}`,
          productName: matched ? matched.name : it.productName,
          productCode: matched ? matched.code || `VC-${idx + 1}` : "NEW-VOICE",
          unit: it.unit || matched?.unit || "\u0639\u062F\u062F",
          ...resolvedCategory ? { category: resolvedCategory } : {},
          expectedQuantity: Number(it.quantity) || 1,
          receivedQuantity: Number(it.quantity) || 1,
          discrepancy: 0,
          discrepancyReason: "",
          buyPrice: it.unitPrice && it.unitPrice > 0 ? it.unitPrice : catalogPrice,
          matchConfidence: it.matchConfidence
        };
      });
      const allMatched = inboundItems.every((it) => it.matchConfidence !== "unmatched");
      const autoConfirmAllowed = settings.aiVoiceRequireAdminApproval === false && allMatched;
      const newReceipt = {
        id: `inb-voice-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        receiptNumber: receiptCode,
        purchaseInvoiceId: "",
        purchaseInvoiceNumber: isTextInbound ? "\u0645\u062A\u0646\u06CC-\u062A\u0644\u06AF\u0631\u0627\u0645" : "\u0635\u0648\u062A\u06CC-\u062A\u0644\u06AF\u0631\u0627\u0645",
        supplierName: aiResult.supplierName || `${senderLabel} (\u062A\u0644\u06AF\u0631\u0627\u0645)`,
        date: nowJalali,
        status: autoConfirmAllowed ? "confirmed" : "pending_verification",
        ...autoConfirmAllowed ? { verifiedDate: nowJalali, verifiedBy: "\u062A\u0627\u06CC\u06CC\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC" } : {},
        items: inboundItems,
        totalExpectedQuantity: inboundItems.reduce((sum, i) => sum + i.expectedQuantity, 0),
        totalReceivedQuantity: inboundItems.reduce((sum, i) => sum + i.receivedQuantity, 0),
        totalDiscrepancy: 0,
        source: "telegram_voice",
        voiceTranscription: aiResult.transcript,
        voiceSender: {
          userId: sender.id,
          username: sender.username,
          firstName: senderLabel,
          chatId
        },
        ...!autoConfirmAllowed && statusMsgId ? { telegramPendingMessages: [{ chatId: String(chatId), messageId: Number(statusMsgId) }] } : {},
        createdByName: senderLabel,
        notes: `\u062B\u0628\u062A \u0647\u0648\u0634\u0645\u0646\u062F \u0627\u0632 ${isTextInbound ? "\u067E\u06CC\u0627\u0645 \u0645\u062A\u0646\u06CC" : "\u0648\u06CC\u0633"} \u062A\u0644\u06AF\u0631\u0627\u0645 (${senderLabel}). \u0645\u062A\u0646: \xAB${aiResult.transcript}\xBB`,
        warehouseNotes: autoConfirmAllowed ? "\u062B\u0628\u062A \u0648 \u0627\u0641\u0632\u0627\u06CC\u0634 \u0645\u0648\u062C\u0648\u062F\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0631 \u0627\u0633\u0627\u0633 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0648\u0634 \u0645\u0635\u0646\u0648\u0639\u06CC" : "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC \u0648 \u062A\u0627\u06CC\u06CC\u062F \u0646\u0647\u0627\u06CC\u06CC \u0645\u062F\u06CC\u0631 \u06CC\u0627 \u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631",
        createdAt: nowJalali,
        createdAtMs: Date.now(),
        updatedAt: nowJalali
      };
      await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const currentReceipts = Array.isArray(currentDb.inboundReceipts) ? [...currentDb.inboundReceipts] : [];
        currentReceipts.unshift(newReceipt);
        currentDb.inboundReceipts = currentReceipts;
        if (autoConfirmAllowed && Array.isArray(currentDb.products)) {
          const currentMovements = Array.isArray(currentDb.movements) ? [...currentDb.movements] : [];
          for (const item of inboundItems) {
            const prodIdx = currentDb.products.findIndex((p) => p && p.id === item.productId);
            if (prodIdx >= 0) {
              const prevStock = Number(currentDb.products[prodIdx].stock) || 0;
              const nextStock = prevStock + item.receivedQuantity;
              currentDb.products[prodIdx] = {
                ...currentDb.products[prodIdx],
                stock: nextStock,
                updatedAt: nowJalali
              };
              currentMovements.unshift({
                id: `mov-vc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                productId: item.productId,
                productName: item.productName,
                type: "purchase",
                quantity: item.receivedQuantity,
                remainingStock: nextStock,
                invoiceNumber: receiptCode,
                date: nowJalali,
                note: `\u0648\u0631\u0648\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0632 ${isTextInbound ? "\u067E\u06CC\u0627\u0645 \u0645\u062A\u0646\u06CC" : "\u0648\u06CC\u0633"} \u062A\u0644\u06AF\u0631\u0627\u0645 (${receiptCode}) \u062A\u0648\u0633\u0637 ${senderLabel}`
              });
            }
          }
          currentDb.movements = currentMovements;
        }
        const currentLogs = Array.isArray(currentDb.activityLogs) ? [...currentDb.activityLogs] : [];
        currentLogs.unshift({
          id: `log-vc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          userId: "telegram-bot",
          userName: senderLabel,
          userRole: "system",
          userRoleTitle: isTextInbound ? "\u062F\u0633\u062A\u06CC\u0627\u0631 \u0645\u062A\u0646\u06CC \u062A\u0644\u06AF\u0631\u0627\u0645" : "\u062F\u0633\u062A\u06CC\u0627\u0631 \u0635\u0648\u062A\u06CC \u062A\u0644\u06AF\u0631\u0627\u0645",
          category: "warehouse",
          actionType: autoConfirmAllowed ? "telegram_voice_inbound_auto" : "telegram_voice_inbound_pending",
          actionTitle: autoConfirmAllowed ? isTextInbound ? "\u062B\u0628\u062A \u0648 \u062A\u0627\u06CC\u06CC\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0648\u0631\u0648\u062F \u0645\u062A\u0646\u06CC" : "\u062B\u0628\u062A \u0648 \u062A\u0627\u06CC\u06CC\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0648\u0631\u0648\u062F \u0635\u0648\u062A\u06CC" : isTextInbound ? "\u062B\u0628\u062A \u062D\u0648\u0627\u0644\u0647 \u0648\u0631\u0648\u062F \u0645\u062A\u0646\u06CC (\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0627\u06CC\u06CC\u062F)" : "\u062B\u0628\u062A \u062D\u0648\u0627\u0644\u0647 \u0648\u0631\u0648\u062F \u0635\u0648\u062A\u06CC (\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0627\u06CC\u06CC\u062F)",
          details: `\u062D\u0648\u0627\u0644\u0647 ${receiptCode} \u0634\u0627\u0645\u0644 ${inboundItems.length} \u0642\u0644\u0645 \u06A9\u0627\u0644\u0627 \u0627\u0632 ${senderLabel} \u2014 \u0645\u062A\u0646: \xAB${aiResult.transcript.slice(0, 140)}\xBB`,
          timestamp: `${nowJalali} - ${nowTime}`,
          dateOnly: nowJalali,
          createdAtMs: Date.now(),
          severity: allMatched ? "info" : "warning",
          entityType: "inbound_receipt",
          entityId: newReceipt.id,
          entityLabel: receiptCode
        });
        currentDb.activityLogs = currentLogs.slice(0, 2e3);
        currentDb.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        await writeDatabaseAsync(currentDb, true, true);
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(currentDb);
        }
      });
      const matchedCount = inboundItems.filter((i) => i.matchConfidence !== "unmatched").length;
      const totalDurationMs = Date.now() - webhookStartedAt;
      recordAiVoiceLog({
        source: isTextInbound ? "telegram_text" : "telegram_voice",
        provider: settings?.aiProvider || "gemini",
        model: aiResult.engineUsed,
        transcriptionModel: aiResult.transcriptionModel,
        durationMs: totalDurationMs,
        status: "success",
        itemCount: inboundItems.length,
        matchedCount,
        sender: senderLabel,
        transcriptPreview: aiResult.transcript.slice(0, 120)
      });
      const itemsSummary = inboundItems.map((it, idx) => {
        const badge = it.matchConfidence === "exact" ? "\u2705" : it.matchConfidence === "fuzzy" ? "\u{1F50E}" : "\u{1F195}";
        return `  ${idx + 1}. ${badge} <b>${escapeTelegramHtml(it.productName)}</b>: ${it.expectedQuantity} ${escapeTelegramHtml(it.unit)}`;
      }).join("\n");
      const unmatchedNote = matchedCount < inboundItems.length ? "\n\u26A0\uFE0F <i>\u0627\u0642\u0644\u0627\u0645 \u0628\u0627 \u0639\u0644\u0627\u0645\u062A \u{1F195} \u062F\u0631 \u0627\u0646\u0628\u0627\u0631 \u062A\u0637\u0628\u06CC\u0642 \u0642\u0637\u0639\u06CC \u0646\u062F\u0627\u0634\u062A\u0646\u062F \u0648 \u0647\u0646\u06AF\u0627\u0645 \u062A\u0627\u06CC\u06CC\u062F \u0642\u0627\u0628\u0644 \u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u06A9\u0627\u0644\u0627\u06CC \u0645\u0648\u062C\u0648\u062F \u0647\u0633\u062A\u0646\u062F.</i>" : "";
      const replyText = [
        `\u2705 <b>\u062D\u0648\u0627\u0644\u0647 \u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627 \u062B\u0628\u062A \u0634\u062F</b> (<code>${escapeTelegramHtml(receiptCode)}</code>)`,
        aiResult.supplierName ? `\u{1F3E2} <b>\u062A\u0627\u0645\u06CC\u0646\u200C\u06A9\u0646\u0646\u062F\u0647/\u0645\u0628\u062F\u0623:</b> ${escapeTelegramHtml(aiResult.supplierName)}` : "",
        senderLabel ? `\u{1F468}\u200D\u{1F4BC} <b>\u062B\u0628\u062A\u200C\u06A9\u0646\u0646\u062F\u0647:</b> <b>${escapeTelegramHtml(senderLabel)}</b>` : "",
        "",
        isTextInbound ? `\u{1F4DD} <b>\u0645\u062A\u0646 \u067E\u06CC\u0627\u0645 \u0648\u0631\u0648\u062F\u06CC:</b>` : `\u{1F4DD} <b>\u0645\u062A\u0646 \u067E\u06CC\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC\u200C\u0634\u062F\u0647:</b>`,
        `<i>\xAB${escapeTelegramHtml(aiResult.transcript)}\xBB</i>`,
        "",
        `\u{1F4E6} <b>\u0627\u0642\u0644\u0627\u0645 \u0627\u0633\u062A\u062E\u0631\u0627\u062C\u200C\u0634\u062F\u0647 (${inboundItems.length} \u0631\u062F\u06CC\u0641):</b>`,
        itemsSummary,
        unmatchedNote,
        "",
        autoConfirmAllowed ? "\u{1F7E2} <b>\u0648\u0636\u0639\u06CC\u062A:</b> \u062A\u0627\u06CC\u06CC\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0646\u062C\u0627\u0645 \u0634\u062F \u0648 \u0645\u0648\u062C\u0648\u062F\u06CC \u0627\u0646\u0628\u0627\u0631 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u06AF\u0631\u062F\u06CC\u062F." : "\u23F3 <b>\u0648\u0636\u0639\u06CC\u062A:</b> \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC \u0648 \u062A\u0627\u06CC\u06CC\u062F \u0646\u0647\u0627\u06CC\u06CC \u062F\u0631 \u0628\u062E\u0634 \xAB\u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631\u06CC \u203A \u062D\u0648\u0627\u0644\u0647\u200C\u0647\u0627\u06CC \u0648\u0631\u0648\u062F\xBB",
        `\u26A1 \u0632\u0645\u0627\u0646 \u067E\u0631\u062F\u0627\u0632\u0634: ${(totalDurationMs / 1e3).toFixed(1)} \u062B\u0627\u0646\u06CC\u0647`
      ].filter((line) => line !== "").join("\n");
      const replyResult = await updateOrSendTelegramReply(botToken, chatId, message.message_id, statusMsgId, replyText);
      const pendingVoiceMsgs = [];
      if (!autoConfirmAllowed && replyResult.messageId) {
        pendingVoiceMsgs.push({ chatId: String(chatId), messageId: replyResult.messageId });
      }
      const defaultChannelChatId = String(settings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || "").trim();
      const shouldForwardWebhookInbound = autoConfirmAllowed ? settings?.telegramAutoSendInboundReceiptConfirm ?? Boolean(settings?.telegramAutoSendInboundReceipt) : settings?.telegramAutoSendInboundReceiptIssue ?? Boolean(settings?.telegramAutoSendInboundReceipt);
      if (settings?.telegramBotEnabled && shouldForwardWebhookInbound && defaultChannelChatId && defaultChannelChatId !== String(chatId).trim()) {
        const fwdRes = await callTelegramApi("sendMessage", {
          token: botToken,
          apiUrl: settings?.telegramApiUrl,
          proxyUrl: settings?.telegramProxyUrl,
          body: {
            chat_id: defaultChannelChatId,
            text: replyText,
            parse_mode: "HTML"
          }
        }).catch((e) => {
          console.warn("[Telegram Webhook] Forward inbound notification error:", e);
          return null;
        });
        const fwdMsgId = Number(fwdRes?.data?.result?.message_id || 0);
        if (!autoConfirmAllowed && fwdRes?.ok && fwdMsgId > 0) {
          pendingVoiceMsgs.push({
            chatId: String(defaultChannelChatId),
            messageId: fwdMsgId,
            isForwardedChannel: true
          });
        }
      }
      if (!autoConfirmAllowed && pendingVoiceMsgs.length > 0) {
        const seededMatches = pendingVoiceMsgs.length === 1 && statusMsgId && pendingVoiceMsgs[0].chatId === String(chatId) && pendingVoiceMsgs[0].messageId === Number(statusMsgId);
        if (!seededMatches) {
          await recordPendingTelegramMessagesOnReceipt(newReceipt.id, pendingVoiceMsgs);
        }
      }
    } catch (webhookErr) {
      console.error("[Telegram Webhook Processing] Error:", webhookErr);
      const friendlyError = formatAiErrorPersian(webhookErr);
      recordAiVoiceLog({
        source: "telegram_voice",
        provider: "telegram",
        model: "-",
        durationMs: Date.now() - webhookStartedAt,
        status: "error",
        itemCount: 0,
        matchedCount: 0,
        sender: senderLabel,
        error: friendlyError
      });
      if (activeBotToken && activeChatId) {
        await updateOrSendTelegramReply(
          activeBotToken,
          activeChatId,
          activeReplyMsgId,
          statusMsgId,
          `\u274C <b>\u062E\u0637\u0627 \u062F\u0631 \u067E\u0631\u062F\u0627\u0632\u0634 \u067E\u06CC\u0627\u0645 \u0648\u0631\u0648\u062F \u06A9\u0627\u0644\u0627</b>

${escapeTelegramHtml(friendlyError)}

\u0644\u0637\u0641\u0627\u064B \u0644\u062D\u0638\u0627\u062A\u06CC \u062F\u06CC\u06AF\u0631 \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0631\u0633\u0627\u0644 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u0628\u0647 \u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645 \u0627\u0637\u0644\u0627\u0639 \u062F\u0647\u06CC\u062F.`
        ).catch(() => {
        });
      }
    }
  });
  app2.post("/api/telegram/set-webhook", requireAdmin2, async (req, res) => {
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      const botToken = sanitizeTelegramBotToken(req.body?.botToken || settings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);
      const webhookUrl = String(req.body?.webhookUrl || "").trim();
      if (!botToken) {
        return res.status(400).json({ ok: false, success: false, description: "\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0645\u0634\u062E\u0635 \u0646\u06CC\u0633\u062A." });
      }
      if (!webhookUrl || !/^https:\/\//i.test(webhookUrl)) {
        return res.status(400).json({
          ok: false,
          success: false,
          description: "\u0622\u062F\u0631\u0633 \u0648\u0628\u0647\u0648\u06A9 \u0628\u0627\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0648 \u0628\u0627 \u067E\u0631\u0648\u062A\u06A9\u0644 \u0627\u0645\u0646 https:// \u0634\u0631\u0648\u0639 \u0634\u0648\u062F."
        });
      }
      let secretToken = String(settings?.telegramWebhookSecret || "").trim();
      if (!secretToken || secretToken.length < 16) {
        secretToken = `whsec_${import_crypto10.default.randomBytes(20).toString("hex")}`;
      }
      const { data } = await callTelegramApi("setWebhook", {
        token: botToken,
        body: {
          url: webhookUrl,
          secret_token: secretToken,
          max_connections: 40,
          allowed_updates: ["message", "edited_message"],
          drop_pending_updates: true
        }
      });
      if (data?.ok) {
        await enqueueDbWrite(async () => {
          const { data: currentDb } = await getLatestConvergedDatabase(true);
          currentDb.settings = {
            ...currentDb.settings || {},
            telegramWebhookSecret: secretToken
          };
          currentDb.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
          await writeDatabaseAsync(currentDb, false, true);
          if (getPostgresStatus().connected) {
            await saveStateToPostgres(currentDb);
          }
        });
      }
      return res.json({ ...data, secretTokenProtected: Boolean(data?.ok) });
    } catch (err) {
      console.error("[Telegram Set Webhook] Error:", err);
      return res.status(500).json({ ok: false, success: false, description: err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u062B\u0628\u062A \u0648\u0628\u0647\u0648\u06A9 \u062A\u0644\u06AF\u0631\u0627\u0645" });
    }
  });
  app2.post("/api/telegram/delete-webhook", requireAdmin2, async (req, res) => {
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      const botToken = sanitizeTelegramBotToken(req.body?.botToken || settings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);
      if (!botToken) {
        return res.status(400).json({ ok: false, success: false, description: "\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0645\u0634\u062E\u0635 \u0646\u06CC\u0633\u062A." });
      }
      const { data } = await callTelegramApi("deleteWebhook", {
        token: botToken,
        body: { drop_pending_updates: true }
      });
      return res.json(data);
    } catch (err) {
      return res.status(500).json({ ok: false, success: false, description: err?.message || "\u062E\u0637\u0627 \u062F\u0631 \u062D\u0630\u0641 \u0648\u0628\u0647\u0648\u06A9 \u062A\u0644\u06AF\u0631\u0627\u0645" });
    }
  });
  app2.get("/api/telegram/webhook-info", requireAdmin2, async (req, res) => {
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      const botToken = sanitizeTelegramBotToken(req.query?.botToken || settings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);
      if (!botToken) {
        return res.status(400).json({ ok: false, success: false, description: "\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u0645\u0634\u062E\u0635 \u0646\u06CC\u0633\u062A." });
      }
      const { data } = await callTelegramApi("getWebhookInfo", {
        token: botToken
      });
      return res.json(data);
    } catch (err) {
      return res.status(500).json({ ok: false, success: false, description: err?.message });
    }
  });
}

// server/routes/publicInvoiceRoutes.ts
var import_crypto11 = __toESM(require("crypto"), 1);
function generateShareToken() {
  return `inv_${import_crypto11.default.randomBytes(16).toString("base64url")}`;
}
function timingSafeComparePin(providedPin, requiredPin) {
  const aHash = import_crypto11.default.createHash("sha256").update(providedPin.trim()).digest();
  const bHash = import_crypto11.default.createHash("sha256").update(requiredPin.trim()).digest();
  return import_crypto11.default.timingSafeEqual(aHash, bHash);
}
var recentPublicViewCache = /* @__PURE__ */ new Map();
function shouldIncrementPublicView(clientKey, isOneTime, isSilentRefresh) {
  if (isSilentRefresh) return false;
  const now = Date.now();
  const windowMs = isOneTime ? 3e3 : 1e4;
  const prev = recentPublicViewCache.get(clientKey);
  if (prev && now - prev < windowMs) {
    return false;
  }
  recentPublicViewCache.set(clientKey, now);
  if (recentPublicViewCache.size > 2e3) {
    for (const [k, ts] of recentPublicViewCache.entries()) {
      if (now - ts > 6e4) recentPublicViewCache.delete(k);
    }
  }
  return true;
}
var handlePublicInvoiceRequest = async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const token = String(req.params.token || "").trim();
    if (!token || token.length > 120 || !/^[a-zA-Z0-9_-]+$/.test(token)) {
      return res.status(400).json({
        success: false,
        code: "INVALID_TOKEN",
        message: "\u0634\u0646\u0627\u0633\u0647 \u0644\u06CC\u0646\u06A9 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A."
      });
    }
    const { data: dbData } = await getLatestConvergedDatabase();
    const storeSettings = dbData?.settings || {};
    if (storeSettings.webInvoiceEnabled === false) {
      return res.status(403).json({
        success: false,
        code: "WEB_INVOICE_DISABLED",
        message: "\u0633\u0631\u0648\u06CC\u0633 \u0645\u0634\u0627\u0647\u062F\u0647 \u0622\u0646\u0644\u0627\u06CC\u0646 \u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627 \u062F\u0631 \u062D\u0627\u0644 \u062D\u0627\u0636\u0631 \u062A\u0648\u0633\u0637 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A."
      });
    }
    const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
    const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];
    const invoiceIndex = invoices.findIndex((inv) => inv?.shareLink?.token === token);
    const customerIndex = invoiceIndex === -1 ? customers.findIndex((c) => c?.shareLink?.token === token) : -1;
    if (invoiceIndex === -1 && customerIndex === -1) {
      return res.status(404).json({
        success: false,
        code: "NOT_FOUND",
        message: "\u0641\u0627\u06A9\u062A\u0648\u0631 \u06CC\u0627 \u0635\u0648\u0631\u062A\u062D\u0633\u0627\u0628 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F \u06CC\u0627 \u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u067E\u06CC\u0648\u0646\u062F \u062A\u0648\u0633\u0637 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u0628\u0627\u0637\u0644 \u06AF\u0631\u062F\u06CC\u062F\u0647 \u0627\u0633\u062A."
      });
    }
    const matchedCustomer = customerIndex !== -1 ? customers[customerIndex] : null;
    const isCustomerPortalOnly = invoiceIndex === -1 && !!matchedCustomer;
    const invoice = invoiceIndex !== -1 ? invoices[invoiceIndex] : {
      id: `cust-portal-${matchedCustomer.id}`,
      invoiceNumber: "\u0635\u0648\u0631\u062A\u062D\u0633\u0627\u0628",
      type: "standard",
      customerId: matchedCustomer.id,
      customerName: matchedCustomer.name,
      customerPhone: matchedCustomer.phone || "",
      customerAddress: matchedCustomer.address || "",
      customerNationalId: matchedCustomer.nationalId || "",
      date: matchedCustomer.createdAt || "",
      items: [],
      subtotal: 0,
      totalDiscount: 0,
      taxRate: 0,
      taxAmount: 0,
      finalTotal: 0,
      paidAmount: 0,
      paymentStatus: "paid",
      paymentMethod: "cash",
      notes: matchedCustomer.notes || "",
      createdAt: matchedCustomer.createdAt || (/* @__PURE__ */ new Date()).toISOString(),
      shareLink: matchedCustomer.shareLink
    };
    const shareLink = invoice.shareLink;
    if (!shareLink || shareLink.enabled === false) {
      return res.status(403).json({
        success: false,
        code: "LINK_DISABLED",
        message: "\u0645\u0634\u0627\u0647\u062F\u0647 \u0622\u0646\u0644\u0627\u06CC\u0646 \u0627\u06CC\u0646 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062F\u0631 \u062D\u0627\u0644 \u062D\u0627\u0636\u0631 \u062A\u0648\u0633\u0637 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A."
      });
    }
    if (shareLink.expiresAt) {
      const expTime = new Date(shareLink.expiresAt).getTime();
      if (!isNaN(expTime) && expTime < Date.now()) {
        return res.status(410).json({
          success: false,
          code: "LINK_EXPIRED",
          message: "\u0645\u0647\u0644\u062A \u0632\u0645\u0627\u0646\u06CC \u0645\u0634\u0627\u0647\u062F\u0647 \u0627\u06CC\u0646 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0628\u0647 \u067E\u0627\u06CC\u0627\u0646 \u0631\u0633\u06CC\u062F\u0647 \u0627\u0633\u062A. \u062C\u0647\u062A \u062F\u0631\u06CC\u0627\u0641\u062A \u0645\u062C\u062F\u062F \u0628\u0627 \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u062A\u0645\u0627\u0633 \u0628\u06AF\u06CC\u0631\u06CC\u062F."
        });
      }
    }
    const currentViewCount = Number(shareLink.viewCount) || 0;
    const isSilentRefresh = String(req.headers["x-invoice-refresh"] || "") === "1" || String(req.query.refresh || "") === "1";
    if (shareLink.isOneTime && currentViewCount >= 1) {
      return res.status(410).json({
        success: false,
        code: "ONE_TIME_EXHAUSTED",
        message: "\u0627\u06CC\u0646 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062F\u0627\u0631\u0627\u06CC \u067E\u06CC\u0648\u0646\u062F \u06CC\u06A9\u0628\u0627\u0631\u0645\u0635\u0631\u0641 \u0627\u0645\u0646 \u0628\u0648\u062F\u0647 \u0648 \u067E\u06CC\u0634\u200C\u062A\u0631 \u0645\u0634\u0627\u0647\u062F\u0647 \u0634\u062F\u0647 \u0627\u0633\u062A."
      });
    }
    if (shareLink.maxViews && shareLink.maxViews > 0 && currentViewCount >= shareLink.maxViews && !isSilentRefresh) {
      return res.status(410).json({
        success: false,
        code: "MAX_VIEWS_EXCEEDED",
        message: "\u0633\u0642\u0641 \u062A\u0639\u062F\u0627\u062F \u062F\u0641\u0639\u0627\u062A \u0645\u062C\u0627\u0632 \u0628\u0631\u0627\u06CC \u0645\u0634\u0627\u0647\u062F\u0647 \u0627\u06CC\u0646 \u0644\u06CC\u0646\u06A9 \u062A\u06A9\u0645\u06CC\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A."
      });
    }
    const hasConfiguredPin = Boolean(
      shareLink.pinHash || shareLink.pinCodeEncrypted || shareLink.pinCode && String(shareLink.pinCode).trim().length > 0
    );
    if (shareLink.pinRequired) {
      if (!hasConfiguredPin) {
        return res.status(403).json({
          success: false,
          code: "PIN_NOT_CONFIGURED",
          pinRequired: true,
          message: "\u067E\u06CC\u0646\u200C\u06A9\u062F \u0627\u0645\u0646\u06CC\u062A\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0644\u06CC\u0646\u06A9 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u0627\u0632 \u0641\u0631\u0648\u0634\u0646\u062F\u0647 \u0644\u06CC\u0646\u06A9 \u062C\u062F\u06CC\u062F \u062F\u0631\u06CC\u0627\u0641\u062A \u06A9\u0646\u06CC\u062F."
        });
      }
      const bodyPin = typeof req.body?.pin === "string" ? req.body.pin : "";
      const headerPin = typeof req.headers["x-invoice-pin"] === "string" ? req.headers["x-invoice-pin"] : "";
      const clientPin = (bodyPin || headerPin).trim();
      const plainPin = decryptSharePinServer(shareLink.pinCodeEncrypted) || (typeof shareLink.pinCode === "string" ? shareLink.pinCode.trim() : "");
      const isPinValid = Boolean(
        clientPin && (shareLink.pinHash && verifySecret(clientPin, shareLink.pinHash) || plainPin && timingSafeComparePin(clientPin, plainPin))
      );
      if (!isPinValid) {
        return res.status(clientPin ? 401 : 200).json({
          success: false,
          code: clientPin ? "INVALID_PIN" : "PIN_REQUIRED",
          pinRequired: true,
          message: clientPin ? "\u067E\u06CC\u0646\u200C\u06A9\u062F \u0648\u0627\u0631\u062F \u0634\u062F\u0647 \u0635\u062D\u06CC\u062D \u0646\u0645\u06CC\u200C\u0628\u0627\u0634\u062F. \u0644\u0637\u0641\u0627\u064B \u0645\u062C\u062F\u062F\u0627\u064B \u0628\u0631\u0631\u0633\u06CC \u0646\u0645\u0627\u06CC\u06CC\u062F." : "\u0645\u0634\u0627\u0647\u062F\u0647 \u0627\u06CC\u0646 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0645\u0633\u062A\u0644\u0632\u0645 \u0648\u0631\u0648\u062F \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 (\u067E\u06CC\u0646\u200C\u06A9\u062F) \u0645\u06CC\u200C\u0628\u0627\u0634\u062F.",
          storeName: storeSettings.storeName || "\u0633\u0627\u0645\u0627\u0646\u0647 \u062D\u0633\u0627\u0628\u062F\u0627\u0631\u06CC \u0633\u067E\u0647\u0631",
          storeLogo: storeSettings.logo || storeSettings.storeLogo || "",
          invoiceNumber: isCustomerPortalOnly ? "\u0635\u0648\u0631\u062A\u062D\u0633\u0627\u0628" : invoice.invoiceNumber,
          isCustomerPortal: isCustomerPortalOnly
        });
      }
    }
    const clientIp = req.ip || "unknown";
    const shouldCount = shareLink.isOneTime ? true : shouldIncrementPublicView(`${clientIp}:${token}`, false, isSilentRefresh);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    let newViewCount = currentViewCount;
    if (shareLink.isOneTime) {
      let oneTimeRejected = false;
      await enqueueDbWrite(async () => {
        const { data: current } = await getLatestConvergedDatabase(true);
        const targetObj = invoiceIndex !== -1 && Array.isArray(current.invoices) ? current.invoices.find((i) => i.id === invoice.id) : customerIndex !== -1 && Array.isArray(current.customers) ? current.customers.find((c) => c.id === matchedCustomer.id) : null;
        const latestShareLink = targetObj?.shareLink;
        const latestViews = Number(latestShareLink?.viewCount) || 0;
        if (!latestShareLink || latestShareLink.enabled === false || latestShareLink.isOneTime && latestViews >= 1) {
          oneTimeRejected = true;
          return;
        }
        const consumedShareLink = {
          ...latestShareLink,
          viewCount: latestViews + 1,
          lastViewedAt: nowIso,
          enabled: false
        };
        newViewCount = consumedShareLink.viewCount;
        targetObj.shareLink = consumedShareLink;
        invoice.shareLink = consumedShareLink;
        await writeDatabaseAsync(current, false, true);
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(current).catch((e) => console.warn("[Postgres Public View Sync]:", e?.message));
        }
      });
      if (oneTimeRejected) {
        return res.status(410).json({
          success: false,
          code: "ONE_TIME_EXHAUSTED",
          message: "\u0627\u06CC\u0646 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062F\u0627\u0631\u0627\u06CC \u067E\u06CC\u0648\u0646\u062F \u06CC\u06A9\u0628\u0627\u0631\u0645\u0635\u0631\u0641 \u0627\u0645\u0646 \u0628\u0648\u062F\u0647 \u0648 \u067E\u06CC\u0634\u200C\u062A\u0631 \u0645\u0634\u0627\u0647\u062F\u0647 \u0634\u062F\u0647 \u0627\u0633\u062A."
        });
      }
    } else if (shouldCount) {
      const hasMaxViewsLimit = Boolean(shareLink.maxViews && Number(shareLink.maxViews) > 0);
      if (hasMaxViewsLimit) {
        let maxViewsRejected = false;
        let disabledRejected = false;
        await enqueueDbWrite(async () => {
          const { data: current } = await getLatestConvergedDatabase(true);
          const targetObj = invoiceIndex !== -1 && Array.isArray(current.invoices) ? current.invoices.find((i) => i.id === invoice.id) : customerIndex !== -1 && Array.isArray(current.customers) ? current.customers.find((c) => c.id === matchedCustomer.id) : null;
          const latestShareLink = targetObj?.shareLink;
          if (!latestShareLink || latestShareLink.enabled === false) {
            disabledRejected = true;
            return;
          }
          const latestViews = Number(latestShareLink.viewCount) || 0;
          const limit = Number(latestShareLink.maxViews) || 0;
          if (limit > 0 && latestViews >= limit) {
            maxViewsRejected = true;
            return;
          }
          newViewCount = latestViews + 1;
          const updatedShareLink = {
            ...latestShareLink,
            viewCount: newViewCount,
            lastViewedAt: nowIso,
            enabled: latestShareLink.enabled
          };
          targetObj.shareLink = updatedShareLink;
          invoice.shareLink = updatedShareLink;
          await writeDatabaseAsync(current, false, true);
          if (getPostgresStatus().connected) {
            await saveStateToPostgres(current).catch((e) => console.warn("[Postgres Public View Sync]:", e?.message));
          }
        });
        if (disabledRejected) {
          return res.status(403).json({
            success: false,
            code: "LINK_DISABLED",
            message: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u0644\u06CC\u0646\u06A9 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A."
          });
        }
        if (maxViewsRejected) {
          return res.status(410).json({
            success: false,
            code: "MAX_VIEWS_EXCEEDED",
            message: "\u0633\u0642\u0641 \u062A\u0639\u062F\u0627\u062F \u062F\u0641\u0639\u0627\u062A \u0645\u062C\u0627\u0632 \u0628\u0631\u0627\u06CC \u0645\u0634\u0627\u0647\u062F\u0647 \u0627\u06CC\u0646 \u0644\u06CC\u0646\u06A9 \u062A\u06A9\u0645\u06CC\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A."
          });
        }
      } else {
        newViewCount = currentViewCount + 1;
        invoice.shareLink = {
          ...shareLink,
          viewCount: newViewCount,
          lastViewedAt: nowIso,
          enabled: shareLink.enabled
        };
        if (invoiceIndex !== -1) {
          invoices[invoiceIndex] = invoice;
        } else if (customerIndex !== -1) {
          customers[customerIndex].shareLink = invoice.shareLink;
        }
        enqueueDbWrite(async () => {
          const { data: current } = await getLatestConvergedDatabase(true);
          if (invoiceIndex !== -1 && Array.isArray(current.invoices)) {
            const idx = current.invoices.findIndex((i) => i.id === invoice.id);
            if (idx !== -1) {
              current.invoices[idx].shareLink = invoice.shareLink;
              await writeDatabaseAsync(current, false, true);
              if (getPostgresStatus().connected) {
                await saveStateToPostgres(current).catch((e) => console.warn("[Postgres Public View Sync]:", e?.message));
              }
            }
          } else if (customerIndex !== -1 && Array.isArray(current.customers)) {
            const cIdx = current.customers.findIndex((c) => c.id === matchedCustomer.id);
            if (cIdx !== -1) {
              current.customers[cIdx].shareLink = invoice.shareLink;
              await writeDatabaseAsync(current, false, true);
              if (getPostgresStatus().connected) {
                await saveStateToPostgres(current).catch((e) => console.warn("[Postgres Public View Sync]:", e?.message));
              }
            }
          }
        }).catch(() => {
        });
      }
    }
    const sanitizeItem = (item) => ({
      id: item.id,
      productId: item.productId,
      productName: item.productName || item.name || "",
      productCode: item.productCode || item.code || "",
      barcode: item.barcode || "",
      unit: item.unit || "\u0639\u062F\u062F",
      quantity: Number(item.quantity) || 0,
      unitPrice: Number(item.unitPrice || item.price) || 0,
      discount: Number(item.discount) || 0,
      total: Number(item.total) || 0,
      variantName: item.variantName || "",
      description: item.description || item.notes || "",
      isService: !!item.isService,
      itemType: item.itemType || void 0
    });
    const dbUsersList = Array.isArray(dbData?.users) ? dbData.users : [];
    const SERVER_ROLE_LABELS = {
      admin: "\u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0633\u06CC\u0633\u062A\u0645",
      accountant: "\u062D\u0633\u0627\u0628\u062F\u0627\u0631 \u0648 \u0627\u0645\u0648\u0631 \u0645\u0627\u0644\u06CC",
      cashier: "\u0635\u0646\u062F\u0648\u0642\u200C\u062F\u0627\u0631 \u0648 \u0641\u0631\u0648\u0634\u0646\u062F\u0647",
      warehouse: "\u0627\u0646\u0628\u0627\u0631\u062F\u0627\u0631 \u0648 \u0644\u062C\u0633\u062A\u06CC\u06A9",
      viewer: "\u0646\u0627\u0638\u0631 \u0648 \u06AF\u0632\u0627\u0631\u0634\u200C\u06AF\u06CC\u0631"
    };
    const resolvePublicCreator = (inv) => {
      const matchedUser = inv.createdById ? dbUsersList.find((u) => u.id === inv.createdById) : inv.createdByName && inv.createdByName !== "\u0645\u062F\u06CC\u0631 \u0633\u06CC\u0633\u062A\u0645" ? dbUsersList.find(
        (u) => String(u.fullName || u.name || "").trim().toLowerCase() === String(inv.createdByName || "").trim().toLowerCase()
      ) : void 0;
      return {
        createdByName: String(inv.createdByName || matchedUser?.fullName || matchedUser?.name || "").trim(),
        createdByRole: String(
          inv.createdByRole || matchedUser?.roleTitle || (matchedUser?.role ? SERVER_ROLE_LABELS[matchedUser.role] : "") || ""
        ).trim(),
        convertedByName: String(inv.convertedByName || "").trim()
      };
    };
    const sanitizeInvoiceForPublic = (inv) => {
      const creatorMeta = resolvePublicCreator(inv);
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        type: inv.type || "standard",
        customerId: inv.customerId,
        customerName: inv.customerName,
        customerPhone: inv.customerPhone || "",
        customerAddress: inv.customerAddress || "",
        customerNationalId: inv.customerNationalId || "",
        sellerName: inv.sellerName || "",
        sellerEconomicCode: inv.sellerEconomicCode || "",
        sellerRegistrationNumber: inv.sellerRegistrationNumber || "",
        sellerNationalCode: inv.sellerNationalCode || "",
        sellerPhone: inv.sellerPhone || "",
        sellerAddress: inv.sellerAddress || "",
        createdByName: creatorMeta.createdByName || void 0,
        createdByRole: creatorMeta.createdByRole || void 0,
        convertedByName: creatorMeta.convertedByName || void 0,
        date: inv.date,
        dueDate: inv.dueDate || "",
        items: (inv.items || []).map(sanitizeItem),
        subtotal: Number(inv.subtotal) || 0,
        totalDiscount: Number(inv.totalDiscount) || 0,
        taxRate: Number(inv.taxRate) || 0,
        taxAmount: Number(inv.taxAmount) || 0,
        finalTotal: Number(inv.finalTotal) || 0,
        paymentStatus: inv.paymentStatus || "unpaid",
        paymentMethod: inv.paymentMethod || "cash",
        paidAmount: Number(inv.paidAmount) || 0,
        chequeNumber: inv.chequeNumber || "",
        chequeDueDate: inv.chequeDueDate || "",
        chequeName: inv.chequeName || "",
        transferDescription: inv.transferDescription || "",
        notes: inv.notes || "",
        isProforma: !!inv.isProforma,
        convertedAt: inv.convertedAt || "",
        convertedFromProforma: inv.convertedFromProforma || "",
        createdAt: inv.createdAt,
        exitSlip: inv.exitSlip && typeof inv.exitSlip === "object" ? {
          slipNumber: inv.exitSlip.slipNumber,
          isDelivered: Boolean(inv.exitSlip.isDelivered),
          deliveryStatus: inv.exitSlip.deliveryStatus,
          deliveredAt: inv.exitSlip.deliveredAt || void 0,
          receiverName: inv.exitSlip.receiverName || void 0,
          vehicleInfo: inv.exitSlip.vehicleInfo || void 0,
          deliveryNotes: inv.exitSlip.deliveryNotes || void 0
        } : void 0
      };
    };
    const sanitizedInvoice = sanitizeInvoiceForPublic(invoice);
    const customerId = String(invoice.customerId || "").trim();
    const customerNameNorm = (invoice.customerName || "").trim().toLowerCase();
    const customerPhoneNorm = (invoice.customerPhone || "").replace(/[^0-9]/g, "");
    const isMatchCustomer = (cId, cName, cPhone, requirePhoneIfNoId = false) => {
      const targetId = String(cId || "").trim();
      if (customerId && targetId) {
        return targetId === customerId;
      }
      const pClean = String(cPhone || "").replace(/[^0-9]/g, "");
      if (customerPhoneNorm.length >= 7 && pClean.length >= 7) {
        return pClean === customerPhoneNorm;
      }
      if (requirePhoneIfNoId || customerId || customerPhoneNorm.length >= 7) {
        return false;
      }
      if (!targetId && pClean.length < 7 && customerNameNorm && cName && cName.trim().toLowerCase() === customerNameNorm) {
        return true;
      }
      return false;
    };
    const customerInvoices = invoices.filter((inv) => isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone)).map(sanitizeInvoiceForPublic).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const allCustomerTxns = Array.isArray(dbData?.customerTransactions) ? dbData.customerTransactions : [];
    const directDeposits = allCustomerTxns.filter((tx) => isMatchCustomer(tx.customerId, tx.customerName)).map((tx) => ({
      id: tx.id,
      type: tx.type || "deposit",
      amount: Number(tx.amount) || 0,
      date: tx.date,
      title: tx.title || (tx.type === "deposit" ? "\u0648\u0627\u0631\u06CC\u0632 \u0648\u062C\u0647 \u0628\u0647 \u062D\u0633\u0627\u0628" : "\u062B\u0628\u062A \u0628\u062F\u0647\u06CC \u062F\u0633\u062A\u06CC"),
      paymentMethod: tx.paymentMethod || "transfer",
      trackingNumber: tx.trackingNumber || "",
      bankName: tx.bankName || "",
      chequeDueDate: tx.chequeDueDate || "",
      invoiceNumber: tx.invoiceNumber || "",
      notes: tx.notes || ""
    }));
    const invoicePayments = [];
    invoices.filter(
      (inv) => !inv.isProforma && isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone) && Number(inv.paidAmount) > 0
    ).forEach((inv) => {
      const historyList = Array.isArray(inv.paymentHistory) ? inv.paymentHistory.filter((p) => p && Number(p.amount) > 0) : [];
      if (historyList.length > 0) {
        let historySum = 0;
        historyList.forEach((rec, idx) => {
          const recAmount = Math.max(0, Number(rec.amount) || 0);
          historySum += recAmount;
          invoicePayments.push({
            id: `inv-pay-${inv.id}-${rec.id || idx}`,
            type: "deposit",
            amount: recAmount,
            date: rec.date || inv.paidDate || inv.date,
            title: `\u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u062C\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 ${inv.invoiceNumber}`,
            paymentMethod: rec.paymentMethod || inv.paymentMethod || "cash",
            trackingNumber: rec.trackingNumber || rec.chequeNumber || "",
            bankName: rec.chequeName || (rec.notes ? "\u062D\u0633\u0627\u0628 \u0628\u0627\u0646\u06A9\u06CC" : ""),
            chequeDueDate: rec.chequeDueDate || "",
            invoiceNumber: inv.invoiceNumber,
            notes: rec.notes || ""
          });
        });
        const gap = Math.max(0, (Number(inv.paidAmount) || 0) - historySum);
        if (gap > 0.01) {
          invoicePayments.push({
            id: `inv-pay-${inv.id}-legacy`,
            type: "deposit",
            amount: gap,
            date: inv.paidDate || inv.date,
            title: `\u067E\u0631\u062F\u0627\u062E\u062A \u0648\u062C\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 ${inv.invoiceNumber}`,
            paymentMethod: inv.paymentMethod || "cash",
            trackingNumber: inv.chequeNumber || "",
            bankName: inv.chequeName || (inv.transferDescription ? "\u062D\u0633\u0627\u0628 \u0628\u0627\u0646\u06A9\u06CC" : ""),
            chequeDueDate: inv.chequeDueDate || "",
            invoiceNumber: inv.invoiceNumber,
            notes: inv.transferDescription || inv.notes || ""
          });
        }
      } else {
        invoicePayments.push({
          id: `inv-pay-${inv.id}`,
          type: "deposit",
          amount: Number(inv.paidAmount) || 0,
          date: inv.paidDate || inv.date,
          title: `\u067E\u0631\u062F\u0627\u062E\u062A \u0648\u062C\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631 ${inv.invoiceNumber}`,
          paymentMethod: inv.paymentMethod || "cash",
          trackingNumber: inv.chequeNumber || "",
          bankName: inv.chequeName || (inv.transferDescription ? "\u062D\u0633\u0627\u0628 \u0628\u0627\u0646\u06A9\u06CC" : ""),
          chequeDueDate: inv.chequeDueDate || "",
          invoiceNumber: inv.invoiceNumber,
          notes: inv.transferDescription || inv.notes || ""
        });
      }
    });
    const allDeposits = [...directDeposits, ...invoicePayments].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const serverExitLogsMap = dbData?.exitSlipLogs && typeof dbData.exitSlipLogs === "object" ? dbData.exitSlipLogs : {};
    const exitSlipRemittances = invoices.filter((inv) => {
      if (inv.isProforma || !isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone)) {
        return false;
      }
      const es = inv.exitSlip || serverExitLogsMap[inv.id];
      return Boolean(
        es && (es.slipNumber || es.isDelivered || es.deliveryStatus === "partial" || Array.isArray(es.deliveryBatches) && es.deliveryBatches.length > 0 || es.deliveredAt || es.receiverName)
      );
    }).map((inv) => {
      const es = inv.exitSlip || serverExitLogsMap[inv.id];
      const isPartial = !es.isDelivered && (es.deliveryStatus === "partial" || Array.isArray(es.deliveryBatches) && es.deliveryBatches.length > 0);
      return {
        id: `es-${inv.id}`,
        remittanceNumber: es.slipNumber || `\u062D\u0648\u0627\u0644\u0647-${inv.invoiceNumber}`,
        sourceType: "invoice_exit_slip",
        invoiceNumber: inv.invoiceNumber,
        invoiceId: inv.id,
        date: es.deliveredAt || inv.date,
        receiverName: es.receiverName || inv.customerName,
        receiverPhone: es.receiverPhone || inv.customerPhone || "",
        vehicleInfo: es.vehicleInfo || "",
        deliveredBy: es.deliveredBy || "",
        deliveryNotes: es.deliveryNotes || "",
        status: es.isDelivered ? "delivered" : "dispatched",
        statusTitle: es.isDelivered ? "\u062A\u062D\u0648\u06CC\u0644 \u062F\u0627\u062F\u0647 \u0634\u062F\u0647 \u0628\u0647 \u0645\u0634\u062A\u0631\u06CC" : isPartial ? "\u062A\u062D\u0648\u06CC\u0644 \u062C\u0632\u0626\u06CC (\u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC)" : "\u0635\u0627\u062F\u0631 \u0634\u062F\u0647 / \u062F\u0631 \u062D\u0627\u0644 \u0627\u0631\u0633\u0627\u0644",
        items: (inv.items || []).map((it) => ({
          productName: it.productName || it.name || "",
          quantity: Number(it.quantity) || 0,
          unit: it.unit || "\u0639\u062F\u062F"
        }))
      };
    });
    const allDirectTransfers = Array.isArray(dbData?.directTransfers) ? dbData.directTransfers : [];
    const directTransferRemittances = allDirectTransfers.filter((trf) => isMatchCustomer(void 0, trf.receiverName, trf.receiverPhone, true)).map((trf) => ({
      id: `trf-${trf.id}`,
      remittanceNumber: trf.transferNumber || trf.id,
      sourceType: "direct_transfer",
      invoiceNumber: "",
      invoiceId: "",
      date: trf.dispatchedAt || trf.createdAt,
      receiverName: trf.receiverName,
      receiverPhone: trf.receiverPhone || "",
      vehicleInfo: trf.dispatchVehicleInfo || "",
      deliveredBy: trf.dispatchedBy || "",
      deliveryNotes: trf.dispatchNotes || trf.title || "",
      status: trf.status === "returned" ? "returned" : "dispatched",
      statusTitle: trf.status === "returned" ? "\u0639\u0648\u062F\u062A \u062F\u0627\u062F\u0647 \u0634\u062F\u0647" : "\u0627\u0631\u0633\u0627\u0644 \u0634\u062F\u0647 \u0628\u0647 \u0645\u0634\u062A\u0631\u06CC/\u067E\u0631\u0648\u0698\u0647",
      items: (trf.items || []).map((it) => ({
        productName: it.productName || "",
        quantity: Number(it.quantity) || 0,
        unit: it.unit || "\u0639\u062F\u062F"
      }))
    }));
    const allRemittances = [...exitSlipRemittances, ...directTransferRemittances].sort(
      (a, b) => (b.date || "").localeCompare(a.date || "")
    );
    const paymentMethodLabels = {
      cash: "\u0646\u0642\u062F\u06CC",
      transfer: "\u0648\u0627\u0631\u06CC\u0632 \u0628\u0647 \u062D\u0633\u0627\u0628 / \u06A9\u0627\u0631\u062A \u0628\u0647 \u06A9\u0627\u0631\u062A",
      pos: "\u06A9\u0627\u0631\u062A\u062E\u0648\u0627\u0646 (POS)",
      cheque: "\u0686\u06A9 \u0628\u0627\u0646\u06A9\u06CC",
      card: "\u06A9\u0627\u0631\u062A \u0628\u0647 \u06A9\u0627\u0631\u062A",
      credit: "\u0646\u0633\u06CC\u0647 / \u0627\u0639\u062A\u0628\u0627\u0631\u06CC",
      other: "\u0633\u0627\u06CC\u0631"
    };
    const nonProformas = customerInvoices.filter((inv) => !inv.isProforma);
    let unpaidInvoicesCount = 0;
    const rawLedgerEntries = [];
    nonProformas.forEach((inv) => {
      const rem = Math.max(0, (Number(inv.finalTotal) || 0) - (Number(inv.paidAmount) || 0));
      if (rem > 0) unpaidInvoicesCount++;
      const itemsList = Array.isArray(inv.items) ? inv.items : [];
      const isItemSrv = (it) => Boolean(
        it.isService || it.itemType === "service" || String(it.id || "").startsWith("service-") || String(it.productCode || it.code || "").toUpperCase().startsWith("SRV-") || !it.productId
      );
      const srvItems = itemsList.filter(isItemSrv);
      const prodItems = itemsList.filter((it) => !isItemSrv(it));
      const hasServices = srvItems.length > 0;
      const isOnlyServices = hasServices && prodItems.length === 0;
      const itemsSummary = itemsList.map((it) => `${it.productName || it.name || ""} (${it.quantity || 1} ${it.unit || "\u0639\u062F\u062F"})`).filter(Boolean).join(" \u060C ");
      let docLabel = inv.type === "official" ? "\u0641\u0627\u06A9\u062A\u0648\u0631 \u0631\u0633\u0645\u06CC \u0641\u0631\u0648\u0634" : "\u0641\u0627\u06A9\u062A\u0648\u0631 \u0641\u0631\u0648\u0634";
      let invDesc = `\u062E\u0631\u06CC\u062F \u06A9\u0627\u0644\u0627 \u0637\u0628\u0642 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0634\u0645\u0627\u0631\u0647 ${inv.invoiceNumber} (${itemsList.length} \u0631\u062F\u06CC\u0641)${itemsSummary ? `: ${itemsSummary}` : ""}${inv.notes ? ` - ${inv.notes}` : ""}`;
      if (isOnlyServices) {
        docLabel = inv.type === "official" ? "\u0641\u0627\u06A9\u062A\u0648\u0631 \u0631\u0633\u0645\u06CC \u062E\u062F\u0645\u0627\u062A\u06CC" : "\u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u062F\u0645\u0627\u062A\u06CC";
        invDesc = `\u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u062F\u0645\u0627\u062A\u06CC \u0634\u0645\u0627\u0631\u0647 ${inv.invoiceNumber} (${srvItems.length} \u0645\u0648\u0631\u062F \u062E\u062F\u0645\u0627\u062A)${itemsSummary ? `: ${itemsSummary}` : ""}${inv.notes ? ` - ${inv.notes}` : ""}`;
      } else if (hasServices) {
        docLabel = inv.type === "official" ? "\u0641\u0627\u06A9\u062A\u0648\u0631 \u0631\u0633\u0645\u06CC \u0641\u0631\u0648\u0634 \u0648 \u062E\u062F\u0645\u0627\u062A" : "\u0641\u0627\u06A9\u062A\u0648\u0631 \u0641\u0631\u0648\u0634 \u0648 \u062E\u062F\u0645\u0627\u062A";
        invDesc = `\u0641\u0627\u06A9\u062A\u0648\u0631 \u0641\u0631\u0648\u0634 \u0648 \u062E\u062F\u0645\u0627\u062A \u0634\u0645\u0627\u0631\u0647 ${inv.invoiceNumber} (${prodItems.length} \u0642\u0644\u0645 \u06A9\u0627\u0644\u0627 \u0648 ${srvItems.length} \u062E\u062F\u0645\u062A)${itemsSummary ? `: ${itemsSummary}` : ""}${inv.notes ? ` - ${inv.notes}` : ""}`;
      }
      rawLedgerEntries.push({
        id: `inv-deb-${inv.id}`,
        date: inv.date || "",
        documentNumber: String(inv.invoiceNumber || ""),
        documentType: "invoice",
        documentTypeLabel: docLabel,
        description: invDesc,
        debit: Number(inv.finalTotal) || 0,
        credit: 0,
        paymentMethod: inv.paymentMethod ? paymentMethodLabels[inv.paymentMethod] || inv.paymentMethod : void 0,
        paymentMethodKey: inv.paymentMethod || void 0,
        notes: inv.notes || "",
        invoiceId: inv.id,
        itemsSummary,
        hasService: hasServices,
        isOnlyService: isOnlyServices
      });
      const historyList = Array.isArray(inv.paymentHistory) ? inv.paymentHistory.filter((p) => p && Number(p.amount) > 0) : [];
      if (historyList.length > 0) {
        let historySum = 0;
        historyList.forEach((rec, idx) => {
          const recAmount = Math.max(0, Number(rec.amount) || 0);
          historySum += recAmount;
          const recMethodKey = rec.paymentMethod || inv.paymentMethod || "cash";
          const payMethodTxt = paymentMethodLabels[recMethodKey] || recMethodKey;
          const effectivePayDate = rec.date || inv.paidDate || inv.date || "";
          const isDeferredPay = Boolean(effectivePayDate && effectivePayDate !== inv.date);
          rawLedgerEntries.push({
            id: `inv-pay-${inv.id}-${rec.id || idx}`,
            date: effectivePayDate,
            documentNumber: String(rec.trackingNumber || rec.chequeNumber || inv.invoiceNumber || ""),
            documentType: "invoice_payment",
            documentTypeLabel: isDeferredPay ? "\u062F\u0631\u06CC\u0627\u0641\u062A / \u062A\u0633\u0648\u06CC\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631" : "\u0648\u0627\u0631\u06CC\u0632 \u0647\u0645\u0632\u0645\u0627\u0646 \u0628\u0627 \u0641\u0627\u06A9\u062A\u0648\u0631",
            description: `${isDeferredPay ? "\u062F\u0631\u06CC\u0627\u0641\u062A \u0642\u0633\u0637 / \u062A\u0633\u0648\u06CC\u0647" : "\u067E\u0631\u062F\u0627\u062E\u062A \u0648\u062C\u0647"} \u0641\u0627\u06A9\u062A\u0648\u0631 \u0634\u0645\u0627\u0631\u0647 ${inv.invoiceNumber} [${payMethodTxt}]${rec.notes ? ` (${rec.notes})` : ""}`,
            debit: 0,
            credit: recAmount,
            paymentMethod: payMethodTxt,
            paymentMethodKey: recMethodKey,
            trackingNumber: rec.trackingNumber || rec.chequeNumber || "",
            chequeDueDate: rec.chequeDueDate || "",
            bankName: rec.chequeName || "",
            notes: rec.notes || inv.notes || "",
            invoiceId: inv.id
          });
        });
        const gap = Math.max(0, (Number(inv.paidAmount) || 0) - historySum);
        if (gap > 0.01) {
          const payMethodTxt = inv.paymentMethod ? paymentMethodLabels[inv.paymentMethod] || inv.paymentMethod : "\u0646\u0642\u062F\u06CC";
          const effectivePayDate = inv.paidDate || inv.date || "";
          const isDeferredPay = Boolean(inv.paidDate && inv.paidDate !== inv.date);
          rawLedgerEntries.push({
            id: `inv-pay-${inv.id}-legacy`,
            date: effectivePayDate,
            documentNumber: String(inv.invoiceNumber || ""),
            documentType: "invoice_payment",
            documentTypeLabel: isDeferredPay ? "\u0648\u0627\u0631\u06CC\u0632 \u062A\u0633\u0648\u06CC\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631" : "\u0648\u0627\u0631\u06CC\u0632 \u0647\u0645\u0632\u0645\u0627\u0646 \u0628\u0627 \u0641\u0627\u06A9\u062A\u0648\u0631",
            description: `${isDeferredPay ? "\u067E\u0631\u062F\u0627\u062E\u062A \u0648 \u062A\u0633\u0648\u06CC\u0647" : "\u067E\u0631\u062F\u0627\u062E\u062A \u0648\u062C\u0647 \u0647\u0645\u0632\u0645\u0627\u0646 \u0628\u0627 \u0635\u062F\u0648\u0631"} \u0641\u0627\u06A9\u062A\u0648\u0631 \u0634\u0645\u0627\u0631\u0647 ${inv.invoiceNumber} [${payMethodTxt}]${inv.transferDescription ? ` (${inv.transferDescription})` : ""}`,
            debit: 0,
            credit: gap,
            paymentMethod: payMethodTxt,
            paymentMethodKey: inv.paymentMethod || "cash",
            trackingNumber: inv.chequeNumber || "",
            chequeDueDate: inv.chequeDueDate || "",
            bankName: inv.chequeName || "",
            notes: inv.transferDescription || inv.notes || "",
            invoiceId: inv.id
          });
        }
      } else if (Number(inv.paidAmount) > 0) {
        const payMethodTxt = inv.paymentMethod ? paymentMethodLabels[inv.paymentMethod] || inv.paymentMethod : "\u0646\u0642\u062F\u06CC";
        const effectivePayDate = inv.paidDate || inv.date || "";
        const isDeferredPay = Boolean(inv.paidDate && inv.paidDate !== inv.date);
        rawLedgerEntries.push({
          id: `inv-pay-${inv.id}`,
          date: effectivePayDate,
          documentNumber: String(inv.invoiceNumber || ""),
          documentType: "invoice_payment",
          documentTypeLabel: isDeferredPay ? "\u0648\u0627\u0631\u06CC\u0632 \u062A\u0633\u0648\u06CC\u0647 \u0641\u0627\u06A9\u062A\u0648\u0631" : "\u0648\u0627\u0631\u06CC\u0632 \u0647\u0645\u0632\u0645\u0627\u0646 \u0628\u0627 \u0641\u0627\u06A9\u062A\u0648\u0631",
          description: `${isDeferredPay ? "\u067E\u0631\u062F\u0627\u062E\u062A \u0648 \u062A\u0633\u0648\u06CC\u0647" : "\u067E\u0631\u062F\u0627\u062E\u062A \u0648\u062C\u0647 \u0647\u0645\u0632\u0645\u0627\u0646 \u0628\u0627 \u0635\u062F\u0648\u0631"} \u0641\u0627\u06A9\u062A\u0648\u0631 \u0634\u0645\u0627\u0631\u0647 ${inv.invoiceNumber} [${payMethodTxt}]${inv.transferDescription ? ` (${inv.transferDescription})` : ""}`,
          debit: 0,
          credit: Number(inv.paidAmount) || 0,
          paymentMethod: payMethodTxt,
          paymentMethodKey: inv.paymentMethod || "cash",
          trackingNumber: inv.chequeNumber || "",
          chequeDueDate: inv.chequeDueDate || "",
          bankName: inv.chequeName || "",
          notes: inv.transferDescription || inv.notes || "",
          invoiceId: inv.id
        });
      }
    });
    directDeposits.forEach((tx) => {
      const payMethodTxt = tx.paymentMethod ? paymentMethodLabels[tx.paymentMethod] || tx.paymentMethod : "\u0648\u0627\u0631\u06CC\u0632 \u0628\u0647 \u062D\u0633\u0627\u0628";
      if (tx.type === "deposit") {
        rawLedgerEntries.push({
          id: `txn-${tx.id}`,
          date: tx.date || "",
          documentNumber: String(tx.trackingNumber || String(tx.id || "").substring(0, 8)),
          documentType: "deposit",
          documentTypeLabel: "\u0648\u0627\u0631\u06CC\u0632",
          description: `${tx.title || "\u0648\u0627\u0631\u06CC\u0632 \u0648\u062C\u0647 \u0645\u0634\u062A\u0631\u06CC"}${tx.bankName ? ` - \u0628\u0627\u0646\u06A9 ${tx.bankName}` : ""}${tx.invoiceNumber ? ` (\u0628\u0627\u0628\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 ${tx.invoiceNumber})` : ""}${tx.notes ? ` - ${tx.notes}` : ""}`,
          debit: 0,
          credit: Number(tx.amount) || 0,
          paymentMethod: payMethodTxt,
          paymentMethodKey: tx.paymentMethod || "transfer",
          trackingNumber: tx.trackingNumber || "",
          bankName: tx.bankName || "",
          chequeDueDate: tx.chequeDueDate || "",
          notes: tx.notes || ""
        });
      } else {
        rawLedgerEntries.push({
          id: `txn-${tx.id}`,
          date: tx.date || "",
          documentNumber: String(tx.trackingNumber || String(tx.id || "").substring(0, 8)),
          documentType: "debt",
          documentTypeLabel: "\u062B\u0628\u062A \u0628\u062F\u0647\u06CC \u062F\u0633\u062A\u06CC / \u0645\u0627\u0646\u062F\u0647",
          description: `${tx.title || "\u0633\u0646\u062F \u0627\u0641\u0632\u0627\u06CC\u0634 \u0628\u062F\u0647\u06CC"}${tx.notes ? ` - ${tx.notes}` : ""}`,
          debit: Number(tx.amount) || 0,
          credit: 0,
          trackingNumber: tx.trackingNumber || "",
          notes: tx.notes || ""
        });
      }
    });
    const allPurchases = Array.isArray(dbData?.purchaseInvoices) ? dbData.purchaseInvoices : [];
    const customerPurchases = allPurchases.filter(
      (pur) => isMatchCustomer(void 0, pur.supplierName, pur.supplierPhone, true)
    );
    customerPurchases.forEach((pur) => {
      const remPur = Math.max(0, (Number(pur.finalTotal) || 0) - (Number(pur.paidAmount) || 0));
      if (remPur > 0) unpaidInvoicesCount++;
      const purItems = Array.isArray(pur.items) ? pur.items : [];
      const itemsSummary = purItems.map((it) => `${it.productName || ""} (${it.quantity || 1} ${it.unit || "\u0639\u062F\u062F"})`).filter(Boolean).join(" \u060C ");
      rawLedgerEntries.push({
        id: `pur-cred-${pur.id}`,
        date: pur.date || "",
        documentNumber: String(pur.invoiceNumber || ""),
        documentType: "purchase_invoice",
        documentTypeLabel: pur.isServiceOnly ? "\u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u062E\u062F\u0645\u0627\u062A" : "\u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u06A9\u0627\u0644\u0627",
        description: `\u062E\u0631\u06CC\u062F \u0627\u0632 \u0637\u0631\u0641\u200C\u062D\u0633\u0627\u0628 \u0637\u0628\u0642 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0634\u0645\u0627\u0631\u0647 ${pur.invoiceNumber} (${purItems.length} \u0631\u062F\u06CC\u0641)${itemsSummary ? `: ${itemsSummary}` : ""}${pur.notes ? ` - ${pur.notes}` : ""}`,
        debit: 0,
        credit: Number(pur.finalTotal) || 0,
        paymentMethod: pur.paymentMethod ? paymentMethodLabels[pur.paymentMethod] || pur.paymentMethod : void 0,
        paymentMethodKey: pur.paymentMethod || void 0,
        notes: pur.notes || "",
        itemsSummary
      });
      if (Number(pur.paidAmount) > 0) {
        const payMethodTxt = pur.paymentMethod ? paymentMethodLabels[pur.paymentMethod] || pur.paymentMethod : "\u0646\u0642\u062F\u06CC";
        rawLedgerEntries.push({
          id: `pur-pay-${pur.id}`,
          date: pur.date || "",
          documentNumber: String(pur.invoiceNumber || ""),
          documentType: "purchase_payment",
          documentTypeLabel: "\u067E\u0631\u062F\u0627\u062E\u062A \u0648\u062C\u0647 \u062E\u0631\u06CC\u062F",
          description: `\u067E\u0631\u062F\u0627\u062E\u062A \u0648\u062C\u0647 \u0628\u0627\u0628\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 \u062E\u0631\u06CC\u062F \u0634\u0645\u0627\u0631\u0647 ${pur.invoiceNumber} [${payMethodTxt}]${pur.transferDescription ? ` (${pur.transferDescription})` : ""}`,
          debit: Number(pur.paidAmount) || 0,
          credit: 0,
          paymentMethod: payMethodTxt,
          paymentMethodKey: pur.paymentMethod || void 0,
          trackingNumber: pur.chequeNumber || "",
          notes: pur.transferDescription || pur.notes || ""
        });
      }
    });
    rawLedgerEntries.sort((a, b) => {
      const cmp = String(a.date || "").localeCompare(String(b.date || ""));
      if (cmp !== 0) return cmp;
      const isBaseA = a.documentType === "invoice" || a.documentType === "purchase_invoice";
      const isBaseB = b.documentType === "invoice" || b.documentType === "purchase_invoice";
      if (isBaseA && !isBaseB) return -1;
      if (!isBaseA && isBaseB) return 1;
      if (a.debit > 0 && b.credit > 0) return -1;
      if (a.credit > 0 && b.debit > 0) return 1;
      return 0;
    });
    let runningBalance = 0;
    let totalDebit = 0;
    let totalCredit = 0;
    const ledgerEntries = rawLedgerEntries.map((entry) => {
      totalDebit += entry.debit;
      totalCredit += entry.credit;
      runningBalance += entry.debit - entry.credit;
      const balanceStatus = runningBalance > 0 ? "debtor" : runningBalance < 0 ? "creditor" : "settled";
      return {
        ...entry,
        balance: runningBalance,
        balanceStatus
      };
    });
    const totalPurchases = nonProformas.reduce((sum, inv) => sum + (inv.finalTotal || 0), 0);
    const netBalance = totalDebit - totalCredit;
    const customerLedger = {
      customerName: invoice.customerName,
      customerPhone: invoice.customerPhone || "",
      customerAddress: invoice.customerAddress || "",
      customerNationalId: invoice.customerNationalId || "",
      totalInvoicesCount: customerInvoices.length,
      unpaidInvoicesCount,
      totalPurchases,
      totalDebit,
      totalPaid: totalCredit,
      totalCredit,
      balance: netBalance,
      balanceStatus: netBalance > 0 ? "debtor" : netBalance < 0 ? "creditor" : "settled",
      entries: shareLink.includeCustomerStatement !== false ? ledgerEntries : []
    };
    const publicSettings = {
      storeName: storeSettings.storeName || "\u0628\u0627\u0632\u0631\u06AF\u0627\u0646\u06CC \u0633\u067E\u0647\u0631",
      tagline: storeSettings.tagline || storeSettings.storeTagline || "",
      logo: storeSettings.logo || storeSettings.storeLogo || "",
      sellerName: storeSettings.sellerName || "",
      phone: storeSettings.phone || storeSettings.storePhone || "",
      mobile: storeSettings.mobile || "",
      whatsappNumber: storeSettings.whatsappNumber || "",
      address: storeSettings.address || storeSettings.storeAddress || "",
      postalCode: storeSettings.postalCode || storeSettings.storePostalCode || "",
      economicCode: storeSettings.economicCode || "",
      registrationNumber: storeSettings.registrationNumber || "",
      nationalCode: storeSettings.nationalCode || storeSettings.storeNationalId || "",
      currency: storeSettings.currency || "\u062A\u0648\u0645\u0627\u0646",
      invoiceFooterText: storeSettings.invoiceFooterText || storeSettings.invoiceFooterNote || "",
      taxEnabled: !!storeSettings.taxEnabled || !!storeSettings.enableTax,
      taxPercent: Number(storeSettings.taxPercent) || 0,
      officialTaxPercent: Number(storeSettings.officialTaxPercent ?? storeSettings.taxPercent ?? 10),
      autoApplyOfficialTax: storeSettings.autoApplyOfficialTax !== false,
      printLayout: storeSettings.printLayout || void 0
    };
    const publicShareMeta = {
      token: shareLink.token,
      allowPdfDownload: shareLink.allowPdfDownload !== false,
      includeCustomerStatement: shareLink.includeCustomerStatement !== false,
      isOneTime: !!shareLink.isOneTime,
      maxViews: shareLink.maxViews || void 0,
      expiresAt: shareLink.expiresAt || null,
      viewCount: newViewCount,
      lastViewedAt: shouldCount ? nowIso : shareLink.lastViewedAt
    };
    return res.json({
      success: true,
      invoice: sanitizedInvoice,
      settings: publicSettings,
      shareLink: publicShareMeta,
      customerInvoices,
      deposits: allDeposits,
      remittances: allRemittances,
      customerLedger
    });
  } catch (err) {
    console.error("[Public Invoice API] error:", err);
    return res.status(500).json({
      success: false,
      code: "SERVER_ERROR",
      message: "\u062E\u0637\u0627\u06CC \u0633\u06CC\u0633\u062A\u0645\u06CC \u062F\u0631 \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0641\u0627\u06A9\u062A\u0648\u0631 \u0622\u0646\u0644\u0627\u06CC\u0646."
    });
  }
};
function registerPublicInvoiceRoutes(app2) {
  app2.get("/api/public/invoice/:token", publicInvoiceFetchLimiter, handlePublicInvoiceRequest);
  app2.post("/api/public/invoice/:token", publicInvoicePinLimiter, handlePublicInvoiceRequest);
  app2.post("/api/invoices/:id/share-link", async (req, res) => {
    try {
      const authUser = req.authUser;
      if (isReadOnlyRoleUser(authUser) || authUser?.role === "warehouse" || !isAdminUser(authUser) && !authUser?.permissions?.canCreateInvoice && !authUser?.permissions?.canManageCustomers) {
        return res.status(403).json({
          success: false,
          message: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u0635\u062F\u0648\u0631 \u06CC\u0627 \u0645\u062F\u06CC\u0631\u06CC\u062A \u067E\u06CC\u0648\u0646\u062F \u062A\u062D\u062A \u0648\u0628 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F."
        });
      }
      const invoiceId = req.params.id;
      const body = req.body || {};
      const { data: dbData } = await getLatestConvergedDatabase();
      const storeSettings = dbData?.settings || {};
      if (storeSettings.webInvoiceEnabled === false) {
        return res.status(403).json({
          success: false,
          message: "\u0642\u0627\u0628\u0644\u06CC\u062A \u0635\u062F\u0648\u0631 \u0644\u06CC\u0646\u06A9 \u0646\u0633\u062E\u0647 \u0622\u0646\u0644\u0627\u06CC\u0646 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0641\u0631\u0648\u0634\u06AF\u0627\u0647 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A."
        });
      }
      const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
      const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];
      const isCustomerPortalId = invoiceId.startsWith("cust-portal-");
      const rawCustomerId = isCustomerPortalId ? invoiceId.replace("cust-portal-", "") : invoiceId;
      const invoiceIndex = invoices.findIndex((inv) => inv?.id === invoiceId);
      const customerIndex = invoiceIndex === -1 ? customers.findIndex((c) => c?.id === rawCustomerId) : -1;
      if (invoiceIndex === -1 && customerIndex === -1) {
        return res.status(404).json({ success: false, message: "\u0641\u0627\u06A9\u062A\u0648\u0631 \u06CC\u0627 \u0645\u0634\u062A\u0631\u06CC \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      }
      const existingShareLink = invoiceIndex !== -1 ? invoices[invoiceIndex].shareLink : customers[customerIndex].shareLink;
      const regenerateToken = !!body.regenerateToken;
      let token = existingShareLink?.token;
      if (!token || regenerateToken) {
        token = generateShareToken();
      }
      const defaultExpiryHours = Number(storeSettings.webInvoiceDefaultExpiryHours) || 0;
      const defaultExpiresAt = !existingShareLink && defaultExpiryHours > 0 ? new Date(Date.now() + defaultExpiryHours * 3600 * 1e3).toISOString() : null;
      let resolvedExpiresAt = existingShareLink ? existingShareLink.expiresAt || null : defaultExpiresAt;
      if (body.expiresAt !== void 0) {
        if (body.expiresAt === null || body.expiresAt === "") {
          resolvedExpiresAt = null;
        } else {
          const expMs = Date.parse(String(body.expiresAt));
          if (!Number.isFinite(expMs)) {
            return res.status(400).json({ success: false, message: "\u062A\u0627\u0631\u06CC\u062E \u0627\u0646\u0642\u0636\u0627\u06CC \u0644\u06CC\u0646\u06A9 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
          }
          resolvedExpiresAt = new Date(expMs).toISOString();
        }
      }
      const resolvedIsOneTime = body.isOneTime !== void 0 ? !!body.isOneTime : !!existingShareLink?.isOneTime;
      const rawMaxViews = body.maxViews !== void 0 ? Number(body.maxViews) : existingShareLink?.maxViews;
      const resolvedMaxViews = resolvedIsOneTime ? 1 : rawMaxViews && Number.isFinite(rawMaxViews) && rawMaxViews > 0 ? Math.min(1e5, Math.floor(rawMaxViews)) : void 0;
      const resolvedPinRequired = body.pinRequired !== void 0 ? !!body.pinRequired : existingShareLink ? !!existingShareLink.pinRequired : !!storeSettings.webInvoiceRequirePinDefault;
      const rawPin = body.pinCode !== void 0 ? String(body.pinCode || "").trim() : decryptSharePinServer(existingShareLink?.pinCodeEncrypted) || existingShareLink?.pinCode;
      const resolvedPinCode = rawPin ? String(rawPin).trim().slice(0, 32) : void 0;
      const resolvedAllowPdf = body.allowPdfDownload !== void 0 ? body.allowPdfDownload !== false : existingShareLink ? existingShareLink.allowPdfDownload !== false : storeSettings.webInvoiceAllowPdfDownload !== false;
      const resolvedIncludeStatement = body.includeCustomerStatement !== void 0 ? body.includeCustomerStatement !== false : existingShareLink ? existingShareLink.includeCustomerStatement !== false : true;
      const updatedShareLink = sealShareLinkServer(
        {
          token,
          enabled: body.enabled !== void 0 ? body.enabled !== false : true,
          createdAt: existingShareLink?.createdAt || (/* @__PURE__ */ new Date()).toISOString(),
          expiresAt: resolvedExpiresAt,
          isOneTime: resolvedIsOneTime,
          maxViews: resolvedMaxViews,
          viewCount: regenerateToken ? 0 : Number(existingShareLink?.viewCount) || 0,
          lastViewedAt: regenerateToken ? void 0 : existingShareLink?.lastViewedAt,
          pinRequired: resolvedPinRequired,
          pinCode: resolvedPinCode,
          allowPdfDownload: resolvedAllowPdf,
          includeCustomerStatement: resolvedIncludeStatement
        },
        existingShareLink
      );
      if (invoiceIndex !== -1) {
        const currentInvoice = invoices[invoiceIndex];
        currentInvoice.shareLink = updatedShareLink;
        invoices[invoiceIndex] = currentInvoice;
      } else if (customerIndex !== -1) {
        customers[customerIndex].shareLink = updatedShareLink;
      }
      await enqueueDbWrite(async () => {
        const { data: current } = await getLatestConvergedDatabase(true);
        const actor = (current?.users || []).find((u) => u.id === authUser?.userId);
        const targetLabel = invoiceIndex !== -1 ? `\u0641\u0627\u06A9\u062A\u0648\u0631 #${invoices[invoiceIndex]?.invoiceNumber || invoiceId}` : `\u067E\u0648\u0631\u062A\u0627\u0644 \u0645\u0634\u062A\u0631\u06CC \xAB${customers[customerIndex]?.name || rawCustomerId}\xBB`;
        if (invoiceIndex !== -1 && Array.isArray(current.invoices)) {
          const idx = current.invoices.findIndex((i) => i.id === invoiceId);
          if (idx !== -1) {
            current.invoices[idx].shareLink = updatedShareLink;
            appendLogToDbObject(current, req, {
              userId: authUser?.userId || "sys",
              userName: actor?.fullName || authUser?.username || "\u06A9\u0627\u0631\u0628\u0631",
              userRole: actor?.role || authUser?.role || "cashier",
              userRoleTitle: actor?.roleTitle,
              category: "sales",
              actionType: updatedShareLink.enabled ? "share_link_update" : "share_link_revoke",
              actionTitle: updatedShareLink.enabled ? "\u0635\u062F\u0648\u0631 \u06CC\u0627 \u062A\u0646\u0638\u06CC\u0645 \u0644\u06CC\u0646\u06A9 \u0627\u0634\u062A\u0631\u0627\u06A9 \u062A\u062D\u062A \u0648\u0628" : "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u0644\u06CC\u0646\u06A9 \u0627\u0634\u062A\u0631\u0627\u06A9 \u0641\u0627\u06A9\u062A\u0648\u0631",
              details: `${updatedShareLink.enabled ? "\u062A\u0646\u0638\u06CC\u0645 \u0644\u06CC\u0646\u06A9 \u062A\u062D\u062A \u0648\u0628 \u0628\u0631\u0627\u06CC" : "\u0627\u0628\u0637\u0627\u0644 \u0644\u06CC\u0646\u06A9 \u062A\u062D\u062A \u0648\u0628"} ${targetLabel}`,
              severity: "warning",
              entityType: "invoice",
              entityId: invoiceId,
              entityLabel: targetLabel
            });
            await writeDatabaseAsync(current, false, true);
            if (getPostgresStatus().connected) {
              await saveStateToPostgres(current).catch((e) => console.warn("[Postgres ShareLink Sync]:", e?.message));
            }
          }
        } else if (customerIndex !== -1 && Array.isArray(current.customers)) {
          const cIdx = current.customers.findIndex((c) => c.id === rawCustomerId);
          if (cIdx !== -1) {
            current.customers[cIdx].shareLink = updatedShareLink;
            appendLogToDbObject(current, req, {
              userId: authUser?.userId || "sys",
              userName: actor?.fullName || authUser?.username || "\u06A9\u0627\u0631\u0628\u0631",
              userRole: actor?.role || authUser?.role || "cashier",
              userRoleTitle: actor?.roleTitle,
              category: "customer",
              actionType: updatedShareLink.enabled ? "share_link_update" : "share_link_revoke",
              actionTitle: updatedShareLink.enabled ? "\u0635\u062F\u0648\u0631 \u0644\u06CC\u0646\u06A9 \u067E\u0648\u0631\u062A\u0627\u0644 \u062D\u0633\u0627\u0628 \u0645\u0634\u062A\u0631\u06CC" : "\u0644\u063A\u0648 \u0644\u06CC\u0646\u06A9 \u067E\u0648\u0631\u062A\u0627\u0644 \u062D\u0633\u0627\u0628 \u0645\u0634\u062A\u0631\u06CC",
              details: `${updatedShareLink.enabled ? "\u062A\u0646\u0638\u06CC\u0645 \u0644\u06CC\u0646\u06A9 \u0627\u0634\u062A\u0631\u0627\u06A9 \u0628\u0631\u0627\u06CC" : "\u0644\u063A\u0648 \u0644\u06CC\u0646\u06A9 \u0627\u0634\u062A\u0631\u0627\u06A9"} ${targetLabel}`,
              severity: "warning",
              entityType: "customer",
              entityId: rawCustomerId,
              entityLabel: targetLabel
            });
            await writeDatabaseAsync(current, false, true);
            if (getPostgresStatus().connected) {
              await saveStateToPostgres(current).catch((e) => console.warn("[Postgres ShareLink Sync]:", e?.message));
            }
          }
        }
      });
      const configuredAppUrl = (() => {
        const raw = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
        if (!raw) return "";
        try {
          const u = new URL(raw);
          if (u.protocol === "http:" || u.protocol === "https:") {
            return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
          }
        } catch {
        }
        return "";
      })();
      const forwardedHost = sanitizeHostHeaderServer(req.get("x-forwarded-host"));
      const directHost = sanitizeHostHeaderServer(req.get("host"));
      const host = forwardedHost || directHost || "localhost:3000";
      const protocol = sanitizeHttpProtocolServer(req.get("x-forwarded-proto"), req.protocol);
      const baseOrigin = configuredAppUrl || `${protocol}://${host}`;
      const fullUrl = `${baseOrigin}/v/${token}`;
      return res.json({
        success: true,
        message: "\u067E\u06CC\u0648\u0646\u062F \u0646\u0633\u062E\u0647 \u062A\u062D\u062A \u0648\u0628 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0635\u0627\u062F\u0631 \u0648 \u062A\u0646\u0638\u06CC\u0645 \u0634\u062F.",
        shareLink: sanitizeShareLinkForClient(updatedShareLink, true),
        fullUrl
      });
    } catch (err) {
      console.error("[Share Link API] create/update error:", err);
      return res.status(500).json({ success: false, message: err.message || "\u062E\u0637\u0627 \u062F\u0631 \u0635\u062F\u0648\u0631 \u0644\u06CC\u0646\u06A9 \u0622\u0646\u0644\u0627\u06CC\u0646 \u0641\u0627\u06A9\u062A\u0648\u0631" });
    }
  });
  app2.delete("/api/invoices/:id/share-link", async (req, res) => {
    try {
      const authUser = req.authUser;
      if (isReadOnlyRoleUser(authUser) || authUser?.role === "warehouse" || !isAdminUser(authUser) && !authUser?.permissions?.canCreateInvoice && !authUser?.permissions?.canManageCustomers) {
        return res.status(403).json({
          success: false,
          message: "\u0634\u0645\u0627 \u0645\u062C\u0648\u0632 \u0644\u063A\u0648 \u067E\u06CC\u0648\u0646\u062F \u062A\u062D\u062A \u0648\u0628 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F."
        });
      }
      const invoiceId = req.params.id;
      const isCustomerPortalId = invoiceId.startsWith("cust-portal-");
      const rawCustomerId = isCustomerPortalId ? invoiceId.replace("cust-portal-", "") : invoiceId;
      const { data: dbData } = await getLatestConvergedDatabase();
      const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
      const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];
      const invoiceIndex = invoices.findIndex((inv) => inv?.id === invoiceId);
      const customerIndex = invoiceIndex === -1 ? customers.findIndex((c) => c?.id === rawCustomerId) : -1;
      if (invoiceIndex === -1 && customerIndex === -1) {
        return res.status(404).json({ success: false, message: "\u0641\u0627\u06A9\u062A\u0648\u0631 \u06CC\u0627 \u0645\u0634\u062A\u0631\u06CC \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F." });
      }
      await enqueueDbWrite(async () => {
        const { data: current } = await getLatestConvergedDatabase(true);
        const actor = (current?.users || []).find((u) => u.id === authUser?.userId);
        if (invoiceIndex !== -1 && Array.isArray(current.invoices)) {
          const idx = current.invoices.findIndex((i) => i.id === invoiceId);
          if (idx !== -1 && current.invoices[idx].shareLink) {
            current.invoices[idx].shareLink.enabled = false;
            appendLogToDbObject(current, req, {
              userId: authUser?.userId || "sys",
              userName: actor?.fullName || authUser?.username || "\u06A9\u0627\u0631\u0628\u0631",
              userRole: actor?.role || authUser?.role || "cashier",
              userRoleTitle: actor?.roleTitle,
              category: "sales",
              actionType: "share_link_revoke",
              actionTitle: "\u0644\u063A\u0648 \u0644\u06CC\u0646\u06A9 \u0627\u0634\u062A\u0631\u0627\u06A9 \u0641\u0627\u06A9\u062A\u0648\u0631",
              details: `\u0644\u063A\u0648 \u062F\u0633\u062A\u0631\u0633\u06CC \u067E\u06CC\u0648\u0646\u062F \u0622\u0646\u0644\u0627\u06CC\u0646 \u0641\u0627\u06A9\u062A\u0648\u0631 #${current.invoices[idx].invoiceNumber || invoiceId}`,
              severity: "warning",
              entityType: "invoice",
              entityId: invoiceId,
              entityLabel: `\u0641\u0627\u06A9\u062A\u0648\u0631 #${current.invoices[idx].invoiceNumber || invoiceId}`
            });
            await writeDatabaseAsync(current, false, true);
            if (getPostgresStatus().connected) {
              await saveStateToPostgres(current).catch((e) => console.warn("[Postgres ShareLink Revoke Sync]:", e?.message));
            }
          }
        } else if (customerIndex !== -1 && Array.isArray(current.customers)) {
          const cIdx = current.customers.findIndex((c) => c.id === rawCustomerId);
          if (cIdx !== -1 && current.customers[cIdx].shareLink) {
            current.customers[cIdx].shareLink.enabled = false;
            appendLogToDbObject(current, req, {
              userId: authUser?.userId || "sys",
              userName: actor?.fullName || authUser?.username || "\u06A9\u0627\u0631\u0628\u0631",
              userRole: actor?.role || authUser?.role || "cashier",
              userRoleTitle: actor?.roleTitle,
              category: "customer",
              actionType: "share_link_revoke",
              actionTitle: "\u0644\u063A\u0648 \u0644\u06CC\u0646\u06A9 \u067E\u0648\u0631\u062A\u0627\u0644 \u0645\u0634\u062A\u0631\u06CC",
              details: `\u0644\u063A\u0648 \u062F\u0633\u062A\u0631\u0633\u06CC \u067E\u06CC\u0648\u0646\u062F \u0622\u0646\u0644\u0627\u06CC\u0646 \u067E\u0648\u0631\u062A\u0627\u0644 \u0645\u0634\u062A\u0631\u06CC \xAB${current.customers[cIdx].name || rawCustomerId}\xBB`,
              severity: "warning",
              entityType: "customer",
              entityId: rawCustomerId,
              entityLabel: `\u067E\u0648\u0631\u062A\u0627\u0644 \u0645\u0634\u062A\u0631\u06CC \xAB${current.customers[cIdx].name || rawCustomerId}\xBB`
            });
            await writeDatabaseAsync(current, false, true);
            if (getPostgresStatus().connected) {
              await saveStateToPostgres(current).catch((e) => console.warn("[Postgres ShareLink Revoke Sync]:", e?.message));
            }
          }
        }
      });
      return res.json({
        success: true,
        message: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0644\u06CC\u0646\u06A9 \u0622\u0646\u0644\u0627\u06CC\u0646 \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0644\u063A\u0648 \u0648 \u0645\u0633\u062F\u0648\u062F \u0634\u062F."
      });
    } catch (err) {
      console.error("[Share Link API] delete error:", err);
      return res.status(500).json({ success: false, message: err.message });
    }
  });
}

// server.ts
try {
  import_dns3.default.setDefaultResultOrder("ipv4first");
} catch {
}
ensureDataDirectories();
var app = (0, import_express2.default)();
app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS) || 1);
app.disable("x-powered-by");
app.use(
  (0, import_helmet.default)({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
    frameguard: false
  })
);
app.use(import_express2.default.json({ limit: "30mb" }));
app.use(import_express2.default.urlencoded({ extended: true, limit: "30mb" }));
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const host = sanitizeHostHeaderServer(req.headers.host);
  const forwardedHost = sanitizeHostHeaderServer(req.headers["x-forwarded-host"]);
  const isSameOrigin = Boolean(
    origin && (host && (origin === `https://${host}` || origin === `http://${host}`) || forwardedHost && (origin === `https://${forwardedHost}` || origin === `http://${forwardedHost}`))
  );
  const isAllowedExternal = Boolean(origin && ALLOWED_ORIGINS.includes(origin));
  if (origin && (isSameOrigin || isAllowedExternal)) {
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Vary", "Origin");
    res.header("Access-Control-Allow-Credentials", "true");
  }
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Invoice-Pin, X-Invoice-Refresh");
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});
app.use("/api/", apiGeneralLimiter);
registerHealthRoute(app, { dbFile: DB_FILE, backupsDir: BACKUPS_DIR, getPostgresStatus });
var { stopAuthCleanupTimer } = registerPublicAuthRoutes(app, { callTelegramApi });
app.use("/api", authGuardMiddleware);
app.use("/api", readOnlyAccountantGuard);
registerAuthenticatedAuthRoutes(app);
registerDatabaseDiagnosticRoutes(app, {
  dbFile: DB_FILE,
  testPostgresConnectionDetails,
  getBackupsList,
  requireAdmin
});
registerDatabaseMaintenanceRoutes(app, {
  testPostgresConnectionDetails,
  requireAdmin
});
registerDbSyncRoutes(app, {
  requireAdmin,
  scheduleServerChequeReminderCheck
});
registerBackupRoutes(app, { requireAdmin });
registerPeerSyncRoutes(app, { requireAdmin });
registerTelegramRoutes(app, { requireAdmin });
registerAiRoutes(app, { requireAdmin, requireAdminOrInventory });
registerTelegramWebhookRoutes(app, { requireAdmin });
registerPublicInvoiceRoutes(app);
async function startServer() {
  const server = import_http.default.createServer(app);
  server.keepAliveTimeout = 65e3;
  server.headersTimeout = 66e3;
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = import_path8.default.join(process.cwd(), "dist");
    app.use((req, res, next) => {
      const reqPath = (req.path || "").toLowerCase();
      if (reqPath === "/server.cjs" || reqPath.endsWith(".cjs") || reqPath.endsWith(".map")) {
        return res.status(404).end();
      }
      next();
    });
    app.use(
      import_express2.default.static(distPath, {
        setHeaders: (res, filePath) => {
          const base = import_path8.default.basename(filePath);
          if (base === "index.html" || base === "sw.js" || base === "registerSW.js" || base === "manifest.webmanifest" || base.startsWith("workbox-")) {
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
          }
        }
      })
    );
    app.get("*", (req, res) => {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
      res.sendFile(import_path8.default.join(distPath, "index.html"));
    });
  }
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`[Factor Server] Centralized multi-user server running on http://0.0.0.0:${PORT}`);
    console.log(`[Factor Server] Persistent storage mounted at: ${DATA_DIR}`);
    (async () => {
      try {
        await testAndInitPostgres().catch((err) => {
          console.warn("[PostgreSQL Bootstrap Warning]:", err.message);
        });
        let envBootstrapValid = true;
        try {
          validateBootstrapEnvPasswords();
        } catch (err) {
          envBootstrapValid = false;
          console.error(`[Security] ${err?.message || err}`);
          if (process.env.NODE_ENV === "production") {
            process.exit(1);
          }
        }
        await enqueueDbWrite(async () => {
          const { data: current } = await getLatestConvergedDatabase(true);
          let dbChanged = false;
          const migrated = ensureUsersPasswordsHashed(current.users || []);
          if (migrated.changed) {
            current.users = migrated.users;
            dbChanged = true;
            console.log("[Security] Migrated legacy plaintext user passwords to scrypt hashes.");
          }
          if (envBootstrapValid && INITIAL_ADMIN_PASSWORD && !hasConfiguredAdminPassword(current.users || [])) {
            const adminIdx = (current.users || []).findIndex((u) => u?.role === "admin" && u?.isActive !== false);
            if (adminIdx >= 0) {
              const hashedInitial = hashSecret(INITIAL_ADMIN_PASSWORD);
              current.users[adminIdx] = {
                ...current.users[adminIdx],
                password: hashedInitial,
                pin: hashedInitial,
                mustChangePassword: true
              };
              dbChanged = true;
              console.log("[Security] Applied INITIAL_ADMIN_PASSWORD to initial admin account (password change required on first login).");
            }
          }
          if (dbChanged) {
            await writeDatabaseAsync(current, false, false);
            if (getPostgresStatus().connected) {
              await saveStateToPostgres(current).catch(() => {
              });
            }
          }
          if (!hasConfiguredAdminPassword(current.users || []) && !(envBootstrapValid && INITIAL_ADMIN_PASSWORD)) {
            console.log("[Security] No admin password configured yet. Open the app to complete one-time first-run admin setup.");
          }
          const existingBackups = getBackupsList();
          if (existingBackups.length === 0) {
            createBackup("startup", "\u0646\u0633\u062E\u0647 \u0627\u0648\u0644\u06CC\u0647 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0633\u06CC\u0633\u062A\u0645 \u0648 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633");
          }
        });
      } catch (e) {
        console.error("[Backup Engine] Failed initial startup tasks:", e);
      }
    })();
    const stopTelegramSchedulers = startTelegramReminderSchedulers();
    const autoBackupInterval = setInterval(() => {
      try {
        createBackup("auto", "\u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u200C\u06AF\u06CC\u0631\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u062F\u0648\u0631\u0647\u200C\u0627\u06CC \u0633\u06CC\u0633\u062A\u0645");
      } catch (err) {
        console.error("[Backup Engine] Scheduled auto-backup error:", err);
      }
    }, 4 * 60 * 60 * 1e3);
    autoBackupInterval.unref();
    const serverSyncInterval = setInterval(() => {
      try {
        const cfg = loadNodeSyncConfig(DATA_DIR);
        if (!cfg.autoSyncEnabled || !cfg.peerUrl || cfg.splitBrainPaused) return;
        const intervalMs = Math.max(1, cfg.autoSyncIntervalMinutes || 10) * 60 * 1e3;
        const lastMs = cfg.lastSyncAt ? Date.parse(cfg.lastSyncAt) : 0;
        if (!lastMs || Date.now() - lastMs >= intervalMs) {
          executeScheduledOrManualSyncCycle(false).catch((err) => {
            console.warn("[ServerSync] Background auto-sync error:", err?.message || err);
          });
        }
      } catch (err) {
        console.warn("[ServerSync] Auto-sync scheduler error:", err);
      }
    }, 60 * 1e3);
    serverSyncInterval.unref();
    let isShuttingDown = false;
    const handleShutdown = (signal) => {
      if (isShuttingDown) return;
      isShuttingDown = true;
      console.log(`[Factor Server] Received ${signal}, draining in-flight writes and shutting down...`);
      stopAuthCleanupTimer();
      stopTelegramSchedulers();
      clearInterval(autoBackupInterval);
      clearInterval(serverSyncInterval);
      const forceExitTimer = setTimeout(() => process.exit(0), 3e3);
      forceExitTimer.unref();
      server.close(() => {
        waitForPendingDbWrites().catch(() => {
        }).finally(() => {
          clearTimeout(forceExitTimer);
          process.exit(0);
        });
      });
    };
    process.on("SIGTERM", () => handleShutdown("SIGTERM"));
    process.on("SIGINT", () => handleShutdown("SIGINT"));
  });
}
startServer();
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  sanitizeTelegramBotToken
});
//# sourceMappingURL=server.cjs.map
